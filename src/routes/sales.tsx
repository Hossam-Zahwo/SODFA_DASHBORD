import { useCompany } from "@/lib/company";
import { useCallback, useMemo, useState } from "react";

import { createFileRoute } from "@tanstack/react-router";

import {
  BarChart3,
  Boxes,
  Camera,
  Layers,
  Minus,
  Package,
  Plus,
  ScanLine,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";

import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { SalesProfitReport } from "@/components/SalesProfitReport";
import { reportExpenseLines, scopeReturnRows } from "@/lib/profitReport";
import { Blocks } from "@/components/blocks-export";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

import { ProductImage } from "@/components/ProductImage";
import { CameraScanner } from "@/components/CameraScanner";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableFooter,
  TableRow,
} from "@/components/ui/table";

import {
  useApiMutation,
  useInventory,
  useSales,
  useSalesReportCosts,
  useSalesReportReturns,
  useSalesReportDamages,
  useSalesReportExpenses,
  useSalesReportWarehouses,
  useWarehouses,
} from "@/hooks/useSodfa";

import { useUsbScanner } from "@/hooks/useUsbScanner";

import { api, type Product, type Sale } from "@/lib/api";

import {
  errorMessage,
  useI18n,
  type TKey,
} from "@/lib/i18n";

import {
  fmtMoney,
  fmtTime,
  type RangeKey,
} from "@/lib/dates";

import { warehouseName } from "@/lib/warehouse";
import {
  filterReportSales,
  makeSalesCostMap,
  resolveSalesPeriod,
  scopeSalesByCompany,
  saleUnitCost,
  salesDay,
  summarizeSalesReport,
  type SalesCostMap,
  type SalesPeriod,
  type SalesReportStats,
} from "@/lib/salesReport";

import {
  ALL_WAREHOUSES,
  WarehouseSelect,
} from "@/components/WarehouseSelect";

/* ============================================================
   SODFA BRAND COLORS

   Primary Purple: #9B4BA8
   Dark Purple:   #7B2C8E
   Light Purple:  #C084CC
   Black:         #050505
   White:         #FFFFFF
   ============================================================ */

/* ============================================================
   ROUTE
   ============================================================ */

export const Route = createFileRoute("/sales")({
  head: () => ({
    meta: [
      {
        title: "Sales — SODFA صدفة",
      },
      {
        name: "description",
        content:
          "Sell products by USB scanner, phone camera or manual search, and track history.",
      },
      {
        property: "og:title",
        content: "Sales — SODFA صدفة",
      },
      {
        property: "og:description",
        content: "Barcode selling and full sales history.",
      },
    ],
  }),
  component: SalesPage,
});

/* ============================================================
   TYPES
   ============================================================ */

interface CartLine {
  product: Product;
  qty: number;
}

interface SalesRange {
  key: RangeKey;
  label: TKey;
}

const RANGES: SalesRange[] = [
  {
    key: "today",
    label: "today",
  },
  {
    key: "week",
    label: "this_week",
  },
  {
    key: "month",
    label: "this_month",
  },
  {
    key: "year",
    label: "this_year",
  },
  {
    key: "all",
    label: "all_time",
  },
  {
    key: "custom",
    label: "custom_range",
  },
];

/* ============================================================
   MAIN PAGE
   ============================================================ */

function SalesPage() {
  const { t, lang } = useI18n();

  const { selectedCompanyId, selectedCompany } = useCompany();
  const companyLabel = selectedCompany.name === "MEME" ? "ميمي (MEME)" : "صدفة (SODFA)";
  const inventory = useInventory(selectedCompanyId);
  const warehouses = useWarehouses(selectedCompanyId);
  const sales = useSales();
  const reportCosts = useSalesReportCosts();
  const reportWarehouses = useSalesReportWarehouses();
  const reportReturns = useSalesReportReturns();
  const reportDamages = useSalesReportDamages();
  const reportExpenses = useSalesReportExpenses(selectedCompanyId);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [manual, setManual] = useState("");
  const [camera, setCamera] = useState(false);

  const [range, setRange] =
    useState<RangeKey>("month");

  const [from, setFrom] = useState(() => resolveSalesPeriod("month").from);
  const [to, setTo] = useState(() => resolveSalesPeriod("month").to);

  const [warehouseState, setWarehouseState] = useState({
    companyId: selectedCompanyId,
    draft: ALL_WAREHOUSES,
    applied: ALL_WAREHOUSES,
  });
  // Reset warehouse selection before rendering a new company, retaining the
  // applied date range. No other company's warehouse filter can carry over.
  if (warehouseState.companyId !== selectedCompanyId) {
    setWarehouseState({ companyId: selectedCompanyId, draft: ALL_WAREHOUSES, applied: ALL_WAREHOUSES });
  }

  const wh = warehouseState.companyId === selectedCompanyId ? warehouseState.draft : ALL_WAREHOUSES;
  const appliedWarehouse = warehouseState.companyId === selectedCompanyId ? warehouseState.applied : ALL_WAREHOUSES;
  const setWh = (value: string) => setWarehouseState(current =>
    current.companyId === selectedCompanyId ? { ...current, draft: value } : current
  );

  const [applied, setApplied] = useState(() => ({
    range: "month" as RangeKey,
    period: resolveSalesPeriod("month"),
  }));
  const [isApplying, setIsApplying] = useState(false);

  const [activeDeleteSaleId, setActiveDeleteSaleId] =
    useState<string | null>(null);

  /* ============================================================
     RECORD SALE
     ============================================================ */

  const record = useApiMutation(
    (p: {
      product_id: string;
      qty: number;
      warehouse: string;
    }) => api.recordSale(p),
  );

  const deleteSale = useApiMutation(
    (saleId: string) => api.deleteSale(saleId),
  );

  /* ============================================================
     ADD PRODUCT TO CART
     ============================================================ */

  const addToCart = useCallback(
    (product: Product) => {
      setCart((prev) => {
        const existing = prev.find(
          (line) =>
            line.product.product_id ===
            product.product_id,
        );

        const nextQty =
          (existing?.qty ?? 0) + 1;

        if (
          nextQty >
          product.remaining_qty
        ) {
          toast.error(
            t("insufficient_stock"),
          );

          return prev;
        }

        return existing
          ? prev.map((line) =>
              line.product.product_id ===
              product.product_id
                ? {
                    ...line,
                    qty: nextQty,
                  }
                : line,
            )
          : [
              ...prev,
              {
                product,
                qty: 1,
              },
            ];
      });
    },
    [t],
  );

  /* ============================================================
     BARCODE HANDLER
     ============================================================ */

  const handleCode = useCallback(
    (code: string) => {
      const clean =
        code.trim().toLowerCase();

      const found = (
        inventory.data ?? []
      ).find(
        (p) =>
          p.barcode.toLowerCase() ===
            clean ||
          p.product_id.toLowerCase() ===
            clean,
      );

      if (!found) {
        toast.error(
          t("not_found_barcode"),
        );

        return;
      }

      addToCart(found);

      toast.success(
        found.product_name,
      );
    },
    [
      inventory.data,
      addToCart,
      t,
    ],
  );

  /* ============================================================
     USB SCANNER
     ============================================================ */

  useUsbScanner(handleCode);

  /* ============================================================
     MANUAL SEARCH

     - No result limit.
     - All matching products are returned.
     ============================================================ */

  const matches = useMemo(() => {
    const term =
      manual.trim().toLowerCase();

    if (!term) {
      return [];
    }

    return (
      inventory.data ?? []
    ).filter((p) => {
      const haystack = [
        p.product_name,
        p.name_ar,
        p.name_en,
        p.product_id,
        p.barcode,
        p.category_name,
        ...(p.keywords ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(term);
    });
  }, [
    manual,
    inventory.data,
  ]);

  /* ============================================================
     CART TOTAL
     ============================================================ */

  const total = cart.reduce(
    (sum, line) =>
      sum +
      line.qty *
        (line.product.selling_price != null
          ? Number(
              line.product.selling_price,
            )
          : Number(
              line.product.price,
            )),
    0,
  );

  /* ============================================================
     SET CART QUANTITY
     ============================================================ */

  const setQty = (
    id: string,
    qty: number,
  ) =>
    setCart((prev) =>
      prev.flatMap((line) => {
        if (
          line.product.product_id !==
          id
        ) {
          return [line];
        }

        if (qty <= 0) {
          return [];
        }

        if (
          qty >
          line.product.remaining_qty
        ) {
          toast.error(
            t("insufficient_stock"),
          );

          return [line];
        }

        return [
          {
            ...line,
            qty,
          },
        ];
      }),
    );

  /* ============================================================
     COMPLETE SALE
     ============================================================ */

  const completeSale = async () => {
    if (cart.length === 0) {
      return;
    }

    try {
      for (const line of cart) {
        await record.mutateAsync({
          product_id:
            line.product.product_id,
          qty: line.qty,
          warehouse:
            line.product.warehouse,
        });
      }

      toast.success(
        t("sale_recorded"),
      );

      setCart([]);

      await sales.refetch();
      await inventory.refetch();
    } catch (e) {
      toast.error(
        errorMessage(e, lang),
      );
    }
  };

  /* ============================================================
     DELETE SALE
     ============================================================ */

  const handleDeleteSale = async (sale: Sale) => {
    const confirmed = window.confirm(
      `${t("confirm_delete_sale")}\n\n${sale.product_name} × ${sale.qty}\n${sale.sale_id}`
    );

    if (!confirmed) return;

    setActiveDeleteSaleId(sale.sale_id);

    try {
      await deleteSale.mutateAsync(sale.sale_id);
      toast.success(t("sale_deleted"));
      await Promise.all([sales.refetch(), inventory.refetch()]);
    } catch (e) {
      toast.error(errorMessage(e, lang));
    } finally {
      setActiveDeleteSaleId(null);
    }
  };

  /* ============================================================
     FILTERED SALES
     ============================================================ */

  const draftPeriod = resolveSalesPeriod(range, from, to);
  const period = applied.period;
  const pending = range !== applied.range || draftPeriod.from !== period.from ||
    draftPeriod.to !== period.to || wh !== appliedWarehouse || !!draftPeriod.error;

  const applyFilters = async () => {
    if (draftPeriod.error || isApplying || !reportWarehouses.isSuccess) return;
    setIsApplying(true);
    setApplied({ range, period: draftPeriod });
    setWarehouseState(current => current.companyId === selectedCompanyId ? { ...current, applied: wh } : current);
    try {
      await Promise.all([sales.refetch(), reportCosts.refetch(), reportWarehouses.refetch(),
        reportReturns.refetch(), reportDamages.refetch(), reportExpenses.refetch()]);
    } finally {
      setIsApplying(false);
    }
  };
  const companyWarehouses = useMemo(
    () => (reportWarehouses.data ?? []).filter(w => w.business_id === selectedCompanyId)
      .sort((a, b) => a.warehouse_name.localeCompare(b.warehouse_name)),
    [reportWarehouses.data, selectedCompanyId],
  );
  const ownership = useMemo(
    () => scopeSalesByCompany(sales.data ?? [], reportWarehouses.data ?? [], selectedCompanyId),
    [sales.data, reportWarehouses.data, selectedCompanyId],
  );
  const filteredSales = useMemo(
    () => filterReportSales(ownership.companySales, period, appliedWarehouse, ALL_WAREHOUSES),
    [ownership.companySales, period, appliedWarehouse],
  );
  const unassignedCount = useMemo(
    () => filterReportSales(ownership.unassignedSales, period, ALL_WAREHOUSES, ALL_WAREHOUSES).length,
    [ownership.unassignedSales, period],
  );
  const costMap = useMemo(
    () => makeSalesCostMap(reportCosts.isSuccess ? reportCosts.data ?? [] : []),
    [reportCosts.data, reportCosts.isSuccess],
  );
  const salesStats = useMemo(
    () => summarizeSalesReport(filteredSales, costMap),
    [filteredSales, costMap],
  );
  const returnScope = useMemo(() =>
    scopeReturnRows(reportReturns.data ?? [], reportWarehouses.data ?? [], selectedCompanyId, period, appliedWarehouse, ALL_WAREHOUSES),
    [reportReturns.data, reportWarehouses.data, selectedCompanyId, period, appliedWarehouse]);
  const damageScope = useMemo(() =>
    scopeReturnRows(reportDamages.data ?? [], reportWarehouses.data ?? [], selectedCompanyId, period, appliedWarehouse, ALL_WAREHOUSES),
    [reportDamages.data, reportWarehouses.data, selectedCompanyId, period, appliedWarehouse]);
  const expenseScope = useMemo(() =>
    reportExpenseLines(reportExpenses.data ?? [], selectedCompanyId, period),
    [reportExpenses.data, selectedCompanyId, period]);
  const reportReady = !isApplying && sales.isSuccess && reportWarehouses.isSuccess;

  /* ============================================================
     PAGE
     ============================================================ */

  return (
    <AppShell title={t("sales")}>
      <div className="space-y-10 pb-10">

        {/* HEADER */}

        <div className="relative overflow-hidden rounded-3xl border border-[#9B4BA8]/30 bg-gradient-to-br from-[#050505] via-[#151019] to-[#7B2C8E] p-6 text-white shadow-xl">
          <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[#C084CC]/30 blur-3xl" />

          <div className="absolute -bottom-20 -left-10 h-40 w-40 rounded-full bg-[#7B2C8E]/30 blur-3xl" />

          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2">
                <div className="rounded-xl border border-white/10 bg-white/10 p-2 backdrop-blur">
                  <ShoppingCart className="h-5 w-5" />
                </div>

                <span className="text-sm font-medium text-[#C084CC]">
                  SODFA POS
                </span>
              </div>

              <h1 className="text-2xl font-bold sm:text-3xl">
                إدارة المبيعات
              </h1>

              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/70">
                راقب أداء المبيعات ونفّذ عمليات البيع
                بسرعة باستخدام الباركود أو البحث اليدوي.
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur">
              <div className="rounded-xl bg-[#9B4BA8]/20 p-3">
                <TrendingUp className="h-6 w-6 text-[#C084CC]" />
              </div>

              <div>
                <p className="text-xs text-white/50">
                  إجمالي البيع للفترة — {companyLabel}
                </p>

                <p className="mt-1 text-xl font-bold">
                  {reportReady ? fmtMoney(salesStats.totalSales, lang) : "—"}
                </p>
              </div>
            </div>
          </div>
        </div>

        <SalesFilters
          range={range}
          setRange={setRange}
          from={from}
          setFrom={setFrom}
          to={to}
          setTo={setTo}
          wh={wh}
          setWh={setWh}
          warehouses={companyWarehouses}
          companyLabel={companyLabel}
          membershipReady={reportWarehouses.isSuccess}
          t={t}
          period={period}
          draftPeriod={draftPeriod}
          appliedWarehouse={appliedWarehouse}
          pending={pending}
          isApplying={isApplying}
          onApply={applyFilters}
          resultCount={reportReady ? salesStats.transactions : null}
        />

        {isApplying || sales.isLoading || reportWarehouses.isLoading ? (
          <Blocks.Loading label="جاري تحميل مبيعات الشركة المختارة..." />
        ) : reportWarehouses.isError ? (
          <Card className="p-4">
            <p role="alert">تعذر تحميل ربط المخازن بالشركات؛ لا يمكن عرض إجماليات دقيقة.</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => void reportWarehouses.refetch()}>إعادة المحاولة</Button>
          </Card>
        ) : sales.isError ? (
          <Blocks.Error label={errorMessage(sales.error, lang)} />
        ) : reportReady ? (
          <SalesOverview stats={salesStats} lang={lang} costsReady={reportCosts.isSuccess} />
        ) : null}

        {reportReady && (
          <SalesProfitReport
            key={selectedCompanyId}
            companyLabel={companyLabel}
            specificWarehouse={appliedWarehouse !== ALL_WAREHOUSES}
            sales={salesStats}
            returns={returnScope.rows}
            returnsReady={reportReturns.isSuccess}
            returnsError={reportReturns.isError}
            retryReturns={() => void reportReturns.refetch()}
            unassignedReturns={returnScope.unassigned}
            unassignedSales={unassignedCount}
            costs={costMap}
            costsReady={reportCosts.isSuccess}
            expenses={expenseScope.lines}
            expensesReady={reportExpenses.isSuccess}
            expensesError={reportExpenses.isError}
            retryExpenses={() => void reportExpenses.refetch()}
            pendingExpenses={expenseScope.pending}
            invalidExpenses={expenseScope.invalid}
            damaged={damageScope.rows}
            damagedReady={reportDamages.isSuccess}
            damagedError={reportDamages.isError}
            retryDamaged={() => void reportDamages.refetch()}
            unassignedDamage={damageScope.unassigned}
            warehouses={companyWarehouses}
            lang={lang}
          />
        )}

        <SellingSection
          camera={camera}
          setCamera={setCamera}
          manual={manual}
          setManual={setManual}
          matches={matches}
          cart={cart}
          total={total}
          warehouses={
            warehouses.data ?? []
          }
          lang={lang}
          t={t}
          handleCode={handleCode}
          addToCart={addToCart}
          setQty={setQty}
          completeSale={completeSale}
          recordPending={
            record.isPending
          }
        />

        {reportReady && (
          <>
            <Card className="border-[#9B4BA8]/30 bg-[#151019] p-4 text-sm leading-6 text-slate-100">
              <p>التكلفة محسوبة بسعر التكلفة الحالي المسجل لكل منتج في المخزون، لأن سجل البيع لا يحفظ تكلفة القطعة وقت البيع. سعر البيع والإجماليات مأخوذة من سجل المبيعات نفسه.</p>
              {unassignedCount > 0 && (
                <p role="status" className="mt-2 font-semibold">
                  توجد {unassignedCount.toLocaleString("en-US")} عملية بيع في الفترة لا ترتبط بمخزن تابع لشركة معروفة، لذلك لا تدخل في إجماليات أي شركة.
                </p>
              )}
              {reportCosts.isLoading ? <p role="status">جاري تحميل أسعار التكلفة...</p> : reportCosts.isError ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span role="alert">تعذر تحميل أسعار التكلفة؛ لا تُعتبر التكلفة صفرًا.</span>
                  <Button size="sm" variant="outline" onClick={() => void reportCosts.refetch()}>إعادة المحاولة</Button>
                </div>
              ) : salesStats.missingCostRows > 0 ? (
                <p className="font-semibold" role="status">
                  لا تتوفر تكلفة لـ {salesStats.missingCostQty.toLocaleString("en-US")} قطعة من {salesStats.missingCostRows.toLocaleString("en-US")} عملية. إجمالي التكلفة المتاح جزئي ولا يشمل هذه القطع.
                </p>
              ) : null}
            </Card>

            <SoldProductsSection
              stats={salesStats}
              inventory={inventory.data ?? []}
              lang={lang}
              costsReady={reportCosts.isSuccess}
            />

            <SalesAnalytics stats={salesStats} lang={lang} />

            <SalesHistory
              sales={sales}
              filteredSales={filteredSales}
              costs={costMap}
              warehouses={companyWarehouses}
              inventory={
                inventory.data ?? []
              }
              lang={lang}
              t={t}
              activeDeleteSaleId={activeDeleteSaleId}
              onDeleteSale={handleDeleteSale}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}

/* ============================================================
   FIND PRODUCT
   ============================================================ */

function findProductForSale(
  sale: { product_id: string; product_name: string },
  inventory: Product[],
): Product | null {
  // Never resolve a sale back to inventory by name. Product names are not
  // unique and two products/variants can legitimately share the same name.
  const productId = sale.product_id.trim();
  if (productId) {
    return (
      inventory.find(
        (product) => product.product_id === productId,
      ) ?? null
    );
  }

  // If a historical row has no product_id, do not guess by name.
  // Showing no linked product is safer than showing the wrong product/image.
  return null;
}

/* ============================================================
   FILTERS
   ============================================================ */

function SalesFilters({
  range,
  setRange,
  from,
  setFrom,
  to,
  setTo,
  wh,
  setWh,
  warehouses,
  companyLabel,
  membershipReady,
  t,
  period,
  draftPeriod,
  appliedWarehouse,
  pending,
  isApplying,
  onApply,
  resultCount,
}: {
  range: RangeKey;
  setRange: (
    value: RangeKey,
  ) => void;
  from: string;
  setFrom: (
    value: string,
  ) => void;
  to: string;
  setTo: (
    value: string,
  ) => void;
  wh: string;
  setWh: (
    value: string,
  ) => void;
  warehouses: any[];
  companyLabel: string;
  membershipReady: boolean;
  t: any;
  period: SalesPeriod;
  draftPeriod: SalesPeriod;
  appliedWarehouse: string;
  pending: boolean;
  isApplying: boolean;
  onApply: () => void;
  resultCount: number | null;
}) {
  return (
    <Card className="overflow-hidden border-[#9B4BA8]/15 bg-white p-0 shadow-sm dark:border-[#9B4BA8]/20 dark:bg-[#0B080D]">
      <div className="border-b border-[#9B4BA8]/10 bg-[#9B4BA8]/5 p-5 dark:border-[#9B4BA8]/20 dark:bg-[#9B4BA8]/10">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#9B4BA8]/10 p-2.5 dark:bg-[#9B4BA8]/20">
            <BarChart3 className="h-5 w-5 text-[#9B4BA8] dark:text-[#C084CC]" />
          </div>

          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">
              تحليل المبيعات — {companyLabel}
            </h2>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              اختر الشركة من أعلى الصفحة، ثم اختر الفترة والمخزن واضغط تطبيق.
            </p>
          </div>
        </div>
      </div>

      <div className="p-5">
        <div className="flex flex-wrap gap-2">
          {RANGES.map((item) => (
            <Button
              key={item.key}
              type="button"
              aria-pressed={range === item.key}
              size="sm"
              variant={
                range === item.key
                  ? "default"
                  : "outline"
              }
              className={
                range === item.key
                  ? "bg-[#9B4BA8] text-white shadow-sm hover:bg-[#7B2C8E]"
                  : "border-slate-200 hover:border-[#9B4BA8]/40 hover:bg-[#9B4BA8]/5 dark:border-slate-700 dark:hover:border-[#9B4BA8]/50 dark:hover:bg-[#9B4BA8]/10"
              }
              onClick={() =>
                setRange(item.key)
              }
            >
              {t(item.label)}
            </Button>
          ))}

          <WarehouseSelect
            value={wh}
            onChange={setWh}
            warehouses={warehouses}
            includeAll
            className="w-full sm:w-56"
          />
        </div>

        {range === "custom" && (
          <div className="mt-5 rounded-xl border border-[#9B4BA8]/25 bg-[#9B4BA8]/5 p-4 dark:bg-[#9B4BA8]/10">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="sales-from" className="font-semibold">من تاريخ</Label>
                <Input
                  id="sales-from"
                  type="date"
                  required
                  dir="ltr"
                  value={from}
                  aria-invalid={draftPeriod.error !== null}
                  aria-describedby="sales-period-validation"
                  onChange={(e) => setFrom(e.target.value)}
                  className="mt-2 h-11 min-w-0 bg-background text-foreground focus-visible:ring-[#9B4BA8] dark:[color-scheme:dark]"
                />
              </div>
              <div className="min-w-0">
                <Label htmlFor="sales-to" className="font-semibold">إلى تاريخ</Label>
                <Input
                  id="sales-to"
                  type="date"
                  required
                  dir="ltr"
                  value={to}
                  aria-invalid={draftPeriod.error !== null}
                  aria-describedby="sales-period-validation"
                  onChange={(e) => setTo(e.target.value)}
                  className="mt-2 h-11 min-w-0 bg-background text-foreground focus-visible:ring-[#9B4BA8] dark:[color-scheme:dark]"
                />
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">يشمل التقرير يوم البداية ويوم النهاية بالكامل.</p>
          </div>
        )}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button type="button" disabled={!!draftPeriod.error || isApplying || !membershipReady}
            onClick={onApply}
            className="h-12 w-full bg-[#9B4BA8] px-10 text-base font-bold text-white shadow-sm hover:bg-[#7B2C8E] sm:w-auto">
            {isApplying ? "جاري التطبيق..." : "تطبيق"}
          </Button>
          <div id="sales-period-validation" aria-live="polite" className="text-sm">
            {draftPeriod.error ? (
              <span role="alert" className="font-semibold text-red-600 dark:text-red-400">
                {draftPeriod.error === "order" ? "تاريخ البداية يجب ألا يكون بعد تاريخ النهاية." : "اختر تاريخ البداية وتاريخ النهاية لعرض التقرير."}
              </span>
            ) : pending ? (
              <span className="text-amber-700 dark:text-amber-300">اضغط تطبيق لتحديث النتائج بالفترة والمخزن المختارين.</span>
            ) : null}
          </div>
        </div>
        <div id="sales-period-status" aria-live="polite" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-muted/60 p-3 text-sm">
          <span className="font-bold text-[#7B2C8E] dark:text-[#C084CC]">الشركة: {companyLabel}</span>
          <span className="font-semibold">الفترة المطبقة: {period.from ? <span dir="ltr" className="inline-block tabular-nums">{period.from} — {period.to}</span> : t("all_time")}</span>
          <span className="text-muted-foreground">{appliedWarehouse === ALL_WAREHOUSES ? "كل مخازن الشركة" : warehouseName(warehouses, appliedWarehouse)}</span>
          {resultCount !== null && <span className="font-medium">{resultCount.toLocaleString("en-US")} عملية بيع</span>}
        </div>
      </div>
    </Card>
  );
}

/* ============================================================
   OVERVIEW
   ============================================================ */

function SalesOverview({
  stats,
  lang,
  costsReady,
}: {
  stats: SalesReportStats;
  lang: string;
  costsReady: boolean;
}) {
  const cards = [
    {
      id: "sold-quantity",
      title: "إجمالي عدد القطع المباعة",
      value: stats.totalQty.toLocaleString("en-US"),
      description: "قطعة مباعة خلال الفترة المطبقة.",
      icon: ShoppingCart,
      box: "bg-[#9B4BA8]/10 text-[#9B4BA8] dark:bg-[#9B4BA8]/20 dark:text-[#C084CC]",
      accent: "from-[#9B4BA8] to-[#C084CC]",
    },
    {
      id: "sold-cost",
      title: "إجمالي تكلفة القطع المباعة",
      value: reportCostTotal(stats, costsReady, lang),
      description: !costsReady ? "أسعار التكلفة غير متاحة حاليًا." : stats.missingCostRows > 0 ? "التكلفة المتاحة فقط (غير مكتملة)." : "بسعر التكلفة الحالي المسجل في المخزون.",
      icon: Boxes,
      box: "bg-[#9B4BA8]/10 text-[#9B4BA8] dark:bg-[#9B4BA8]/20 dark:text-[#C084CC]",
      accent: "from-[#7B2C8E] via-[#9B4BA8] to-[#C084CC]",
    },
    {
      id: "sold-revenue",
      title: "إجمالي سعر البيع",
      value: fmtMoney(stats.totalSales, lang),
      description: "قيمة البيع الفعلية المسجلة للفترة.",
      icon: Wallet,
      box: "bg-[#9B4BA8]/10 text-[#9B4BA8] dark:bg-[#9B4BA8]/20 dark:text-[#C084CC]",
      accent: "from-[#7B2C8E] via-[#9B4BA8] to-[#C084CC]",
    },
  ];

  return (
    <section aria-label="إجماليات الفترة المطبقة" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;

          return (
            <Card
              key={card.title}
              data-testid={card.id}
              className="group relative overflow-hidden border-slate-200 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-[#9B4BA8]/30 hover:shadow-lg dark:border-slate-800 dark:bg-[#0B080D]"
            >
              <div
                className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${card.accent}`}
              />

              <div className="flex items-start gap-4">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${card.box}`}
                >
                  <Icon className="h-6 w-6" />
                </div>

                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {card.title}
                  </p>

                  <p className="mt-1 break-words text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {card.value}
                  </p>

                  <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                    {card.description}
                  </p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

/* ============================================================
   ANALYTICS
   ============================================================ */

function SalesAnalytics({
  stats,
  lang,
}: {
  stats: {
    totalSales: number;
    totalQty: number;
    transactions: number;
    averageSale: number;
  };
  lang: any;
}) {
  return (
    <section className="space-y-4">
      <SectionTitle
        icon={BarChart3}
        title="التحليل البياني للمبيعات"
        description="نظرة سريعة على قيمة المبيعات وحركة المنتجات."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0B080D]">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#9B4BA8]/10 p-2.5 dark:bg-[#9B4BA8]/20">
              <Wallet className="h-5 w-5 text-[#9B4BA8] dark:text-[#C084CC]" />
            </div>

            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">
                قيمة المبيعات
              </h3>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                إجمالي قيمة البيع خلال الفترة.
              </p>
            </div>
          </div>

          <div className="mt-7">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">
                إجمالي المبيعات
              </span>

              <strong className="text-slate-900 dark:text-white">
                {fmtMoney(
                  stats.totalSales,
                  lang,
                )}
              </strong>
            </div>

            <div className="h-3 overflow-hidden rounded-full bg-[#9B4BA8]/10 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#7B2C8E] via-[#9B4BA8] to-[#C084CC] transition-all duration-700"
                style={{
                  width:
                    stats.totalSales > 0
                      ? "100%"
                      : "0%",
                }}
              />
            </div>
          </div>

          <Explanation>
            هذا الشريط يمثل إجمالي قيمة المبيعات للفترة
            المحددة.
          </Explanation>
        </Card>

        <Card className="border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0B080D]">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#9B4BA8]/10 p-2.5 dark:bg-[#9B4BA8]/20">
              <Boxes className="h-5 w-5 text-[#9B4BA8] dark:text-[#C084CC]" />
            </div>

            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">
                الوحدات المباعة
              </h3>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                إجمالي المنتجات التي خرجت من المخزون.
              </p>
            </div>
          </div>

          <div className="mt-7">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">
                عدد الوحدات
              </span>

              <strong className="text-slate-900 dark:text-white">
                {stats.totalQty.toLocaleString()}
              </strong>
            </div>

            <div className="h-3 overflow-hidden rounded-full bg-[#9B4BA8]/10 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#7B2C8E] to-[#C084CC] transition-all duration-700"
                style={{
                  width:
                    stats.totalQty > 0
                      ? "100%"
                      : "0%",
                }}
              />
            </div>
          </div>

          <Explanation>
            زيادة عدد الوحدات المباعة تعني زيادة حركة
            المنتجات.
          </Explanation>
        </Card>
      </div>
    </section>
  );
}

/* ============================================================
   SOLD PRODUCTS
   ============================================================ */

function reportCostTotal(stats: SalesReportStats, ready: boolean, lang: string) {
  if (!ready || (stats.transactions > 0 && stats.missingCostRows === stats.transactions)) return "غير متاح";
  return fmtMoney(stats.totalCost ?? stats.knownCost, lang) + (stats.totalCost === null ? " (جزئي)" : "");
}

function costMoney(value: number | null, lang: string) {
  return value === null ? "غير متاح" : fmtMoney(value, lang);
}

function SoldProductsSection({
  stats,
  inventory,
  lang,
  costsReady,
}: {
  stats: SalesReportStats;
  inventory: Product[];
  lang: string;
  costsReady: boolean;
}) {
  const images = useMemo(() => new Map(inventory.map((product) => [product.product_id, product])), [inventory]);
  return (
    <section className="space-y-4">
      <SectionTitle
        icon={Package}
        title="تفاصيل المنتجات المباعة"
        description="كل المنتجات في الفترة المحددة، مرتبة حسب عدد القطع. سعر بيع القطعة هو متوسط البيع المسجل مرجحًا بالكمية."
      />
      {stats.soldProducts.length === 0 ? (
        <Blocks.Empty label="لا توجد مبيعات في الفترة المحددة" />
      ) : (
        <>
        <Card className="hidden overflow-hidden border-slate-200 p-0 shadow-sm dark:border-slate-800 lg:block">
          <Table aria-label="تفاصيل المنتجات المباعة" className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-[#9B4BA8]/5 dark:bg-slate-900">
                <TableHead className="text-start">المنتج</TableHead>
                <TableHead className="text-center whitespace-nowrap">عدد القطع</TableHead>
                <TableHead className="text-start whitespace-nowrap">تكلفة القطعة الحالية</TableHead>
                <TableHead className="text-start whitespace-nowrap">متوسط بيع القطعة</TableHead>
                <TableHead className="text-start whitespace-nowrap">إجمالي التكلفة المقدّرة</TableHead>
                <TableHead className="text-start whitespace-nowrap">إجمالي البيع</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.soldProducts.map((item) => {
                const product = images.get(item.productId);
                return (
                  <TableRow key={item.key} className="hover:bg-[#9B4BA8]/5">
                    <TableCell>
                      <div className="flex items-center gap-3 min-w-[180px]">
                        {product ? <ProductImage url={product.image_url} alt={item.productName} className="h-12 w-12 shrink-0 rounded-xl border object-cover" /> :
                          <Package className="h-7 w-7 shrink-0 text-[#9B4BA8]/60" />}
                        <div>
                          <p className="font-semibold">{item.productName}</p>
                          {item.productId && <p className="text-xs text-muted-foreground" dir="ltr">SKU: {item.productId}</p>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-center font-semibold tabular-nums">{item.qty.toLocaleString("en-US")}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{costMoney(item.unitCost, lang)}</TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{costMoney(item.averageSalePrice, lang)}</TableCell>
                    <TableCell className="whitespace-nowrap font-medium tabular-nums">{costMoney(item.totalCost, lang)}</TableCell>
                    <TableCell className="whitespace-nowrap font-bold text-[#7B2C8E] dark:text-[#C084CC] tabular-nums">{fmtMoney(item.totalSales, lang)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow className="bg-[#9B4BA8]/10 text-base">
                <TableCell className="font-bold">الإجمالي ({stats.soldProducts.length.toLocaleString("en-US")} منتج)</TableCell>
                <TableCell className="text-center font-bold">{stats.totalQty.toLocaleString("en-US")}</TableCell>
                <TableCell>—</TableCell>
                <TableCell>—</TableCell>
                <TableCell className="font-bold whitespace-nowrap">{reportCostTotal(stats, costsReady, lang)}</TableCell>
                <TableCell className="font-bold whitespace-nowrap">{fmtMoney(stats.totalSales, lang)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </Card>
        <div role="region" aria-label="تفاصيل المنتجات المباعة للموبايل" className="space-y-3 lg:hidden">
          {stats.soldProducts.map((item) => {
            const product = images.get(item.productId);
            return (
              <Card key={item.key} className="border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B080D]">
                <div className="flex items-center gap-3">
                  {product ? <ProductImage url={product.image_url} alt={item.productName} className="h-12 w-12 shrink-0 rounded-xl border object-cover" /> :
                    <Package className="h-7 w-7 shrink-0 text-[#9B4BA8]/60" />}
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold text-slate-900 dark:text-white">{item.productName}</p>
                    {item.productId && <p className="break-all text-xs text-muted-foreground" dir="ltr">SKU: {item.productId}</p>}
                  </div>
                  <span className="shrink-0 rounded-lg bg-[#9B4BA8]/10 px-2 py-1 text-sm font-bold">{item.qty.toLocaleString("en-US")} قطعة</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <MobileReportValue label="تكلفة القطعة الحالية" value={costMoney(item.unitCost, lang)} />
                  <MobileReportValue label="متوسط بيع القطعة" value={costMoney(item.averageSalePrice, lang)} />
                  <MobileReportValue label="إجمالي التكلفة المقدّرة" value={costMoney(item.totalCost, lang)} />
                  <MobileReportValue label="إجمالي البيع" value={fmtMoney(item.totalSales, lang)} />
                </dl>
              </Card>
            );
          })}
          <Card className="border-[#9B4BA8]/30 bg-white p-4 dark:bg-[#0B080D]">
            <p className="font-bold">الإجمالي ({stats.soldProducts.length.toLocaleString("en-US")} منتج)</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <MobileReportValue label="عدد القطع" value={stats.totalQty.toLocaleString("en-US")} />
              <MobileReportValue label="إجمالي البيع" value={fmtMoney(stats.totalSales, lang)} />
              <div className="col-span-2">
                <MobileReportValue label="إجمالي التكلفة المقدّرة" value={reportCostTotal(stats, costsReady, lang)} />
              </div>
            </dl>
          </Card>
        </div>
        </>
      )}
    </section>
  );
}

function MobileReportValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[#9B4BA8]/5 p-3 dark:bg-slate-900">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-semibold tabular-nums text-slate-900 dark:text-white">{value}</dd>
    </div>
  );
}

/* ============================================================
   SELLING AREA
   ============================================================ */

function SellingSection({
  camera,
  setCamera,
  manual,
  setManual,
  matches,
  cart,
  total,
  warehouses,
  lang,
  t,
  handleCode,
  addToCart,
  setQty,
  completeSale,
  recordPending,
}: {
  camera: boolean;
  setCamera: (
    value: boolean,
  ) => void;
  manual: string;
  setManual: (
    value: string,
  ) => void;
  matches: Product[];
  cart: CartLine[];
  total: number;
  warehouses: any[];
  lang: any;
  t: any;
  handleCode: (
    code: string,
  ) => void;
  addToCart: (
    product: Product,
  ) => void;
  setQty: (
    id: string,
    qty: number,
  ) => void;
  completeSale: () => void;
  recordPending: boolean;
}) {
  return (
    <section className="space-y-4">
      <SectionTitle
        icon={ScanLine}
        title="تنفيذ عملية بيع"
        description="استخدم السكانر أو الكاميرا أو البحث اليدوي لإضافة المنتجات إلى السلة."
      />

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        {/* SEARCH SIDE */}

        <div className="space-y-4">
          <Card className="border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0B080D]">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-xl bg-[#9B4BA8]/10 p-2.5 dark:bg-[#9B4BA8]/20">
                <ScanLine className="h-5 w-5 text-[#9B4BA8] dark:text-[#C084CC]" />
              </div>

              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">
                  السكانر والبيع السريع
                </h2>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  USB Scanner أو كاميرا الهاتف
                </p>
              </div>
            </div>

            <Input
              data-scanner-input="true"
              placeholder={t("usb_hint")}
              className="h-12 border-[#9B4BA8]/20 bg-[#9B4BA8]/5 focus-visible:ring-[#9B4BA8] dark:border-slate-700 dark:bg-slate-900"
              onKeyDown={(e) => {
                if (
                  e.key ===
                  "Enter"
                ) {
                  handleCode(
                    e.currentTarget
                      .value,
                  );

                  e.currentTarget.value =
                    "";
                }
              }}
            />

            <Button
              variant="outline"
              className="mt-3 w-full border-[#9B4BA8]/30 text-[#7B2C8E] hover:bg-[#9B4BA8]/10 hover:text-[#7B2C8E] dark:border-[#9B4BA8]/40 dark:text-[#C084CC]"
              onClick={() =>
                setCamera(
                  !camera,
                )
              }
            >
              {camera ? (
                <X className="me-1 h-4 w-4" />
              ) : (
                <Camera className="me-1 h-4 w-4" />
              )}

              {camera
                ? t(
                    "close_camera",
                  )
                : t(
                    "open_camera",
                  )}
            </Button>

            {camera && (
              <div className="mt-4 overflow-hidden rounded-2xl border border-[#9B4BA8]/20">
                <CameraScanner
                  onDetected={
                    handleCode
                  }
                />
              </div>
            )}
          </Card>

          {/* MANUAL SEARCH */}

          <Card className="border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0B080D]">
            <div className="mb-4">
              <Label>
                {t(
                  "manual_search",
                )}
              </Label>

              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ابحث بالاسم أو SKU أو الباركود.
              </p>
            </div>

            <Input
              value={manual}
              onChange={(e) =>
                setManual(
                  e.target.value,
                )
              }
              placeholder={t(
                "search_placeholder",
              )}
              className="h-12 focus-visible:ring-[#9B4BA8]"
            />

            {matches.length > 0 && (
              <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto pe-1">
                {matches.map(
                  (product) => {
                    const displayPrice =
                      product.selling_price !=
                      null
                        ? Number(
                            product.selling_price,
                          )
                        : Number(
                            product.price,
                          );

                    return (
                      <button
                        key={
                          product.product_id
                        }
                        type="button"
                        onClick={() =>
                          addToCart(
                            product,
                          )
                        }
                        className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-start transition-all hover:-translate-y-0.5 hover:border-[#9B4BA8]/50 hover:bg-[#9B4BA8]/5 hover:shadow-sm dark:border-slate-800 dark:bg-slate-950 dark:hover:border-[#9B4BA8]/60 dark:hover:bg-[#9B4BA8]/10"
                      >
                        <ProductImage
                          url={
                            product.image_url
                          }
                          alt={
                            product.product_name
                          }
                          className="h-14 w-14 shrink-0 rounded-xl object-cover"
                        />

                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {
                              product.product_name
                            }
                          </span>

                          <span className="block text-xs text-slate-500">
                            {
                              product.product_id
                            }{" "}
                            •{" "}
                            {t(
                              "remaining",
                            )}
                            :{" "}
                            {
                              product.remaining_qty
                            }
                          </span>
                        </span>

                        <span className="shrink-0 text-sm font-bold text-[#9B4BA8] dark:text-[#C084CC]">
                          {fmtMoney(
                            displayPrice,
                            lang,
                          )}
                        </span>
                      </button>
                    );
                  },
                )}
              </div>
            )}

            {manual.trim() &&
              matches.length === 0 && (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-900/50">
                  <Package className="mx-auto h-8 w-8 text-slate-400" />

                  <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    لا توجد منتجات مطابقة
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    جرّب البحث باسم مختلف أو باستخدام SKU أو الباركود.
                  </p>
                </div>
              )}
          </Card>
        </div>

        {/* CART */}

        <Card className="border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0B080D]">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {t("cart")}
              </h2>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                المنتجات التي سيتم تسجيل بيعها.
              </p>
            </div>

            <span className="rounded-full bg-[#9B4BA8]/10 px-3 py-1 text-xs font-bold text-[#7B2C8E] dark:bg-[#9B4BA8]/20 dark:text-[#C084CC]">
              {cart.length} منتجات
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#9B4BA8]/30 bg-[#9B4BA8]/5 p-10 text-center dark:border-slate-700 dark:bg-slate-900/50">
              <ShoppingCart className="mx-auto h-10 w-10 text-[#9B4BA8]/50" />

              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                {t("cart_empty")}
              </p>

              <p className="mt-1 text-xs text-slate-500">
                امسح باركود أو اختر منتجًا من البحث.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {cart.map((line) => (
                <div
                  key={
                    line.product
                      .product_id
                  }
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-[#9B4BA8]/5 p-3 dark:border-slate-800 dark:bg-slate-900/50"
                >
                  <ProductImage
                    url={
                      line.product
                        .image_url
                    }
                    alt={
                      line.product
                        .product_name
                    }
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {
                        line.product
                          .product_name
                      }
                    </p>

                    <p className="text-xs text-slate-500">
                      {fmtMoney(
                        line.product
                          .selling_price !=
                          null
                          ? Number(
                              line.product
                                .selling_price,
                            )
                          : Number(
                              line.product
                                .price,
                            ),
                        lang,
                      )}
                      {" • "}
                      {warehouseName(
                        warehouses,
                        line.product
                          .warehouse,
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 hover:border-[#9B4BA8] hover:text-[#9B4BA8]"
                      onClick={() =>
                        setQty(
                          line.product
                            .product_id,
                          line.qty - 1,
                        )
                      }
                    >
                      <Minus className="h-4 w-4" />
                    </Button>

                    <span className="w-8 text-center text-sm font-bold">
                      {line.qty}
                    </span>

                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 hover:border-[#9B4BA8] hover:text-[#9B4BA8]"
                      onClick={() =>
                        setQty(
                          line.product
                            .product_id,
                          line.qty + 1,
                        )
                      }
                    >
                      <Plus className="h-4 w-4" />
                    </Button>

                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 hover:bg-[#9B4BA8]/10"
                      onClick={() =>
                        setQty(
                          line.product
                            .product_id,
                          0,
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4 text-[#7B2C8E]" />
                    </Button>
                  </div>
                </div>
              ))}

              <div className="mt-5 rounded-2xl bg-gradient-to-r from-[#050505] via-[#7B2C8E] to-[#9B4BA8] p-5 text-white shadow-lg shadow-[#9B4BA8]/20">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    {t("total")}
                  </span>

                  <span className="text-2xl font-bold">
                    {fmtMoney(
                      total,
                      lang,
                    )}
                  </span>
                </div>
              </div>

              <Button
                className="mt-2 h-12 w-full bg-[#9B4BA8] text-white shadow-lg shadow-[#9B4BA8]/20 hover:bg-[#7B2C8E]"
                size="lg"
                onClick={() =>
                  completeSale()
                }
                disabled={
                  recordPending
                }
              >
                {recordPending
                  ? t("saving")
                  : t(
                      "complete_sale",
                    )}
              </Button>
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}

/* ============================================================
   SALES HISTORY
   ============================================================ */

function SalesHistory({
  sales,
  filteredSales,
  costs,
  warehouses,
  inventory,
  lang,
  t,
  activeDeleteSaleId,
  onDeleteSale,
}: {
  sales: any;
  filteredSales: Sale[];
  costs: SalesCostMap;
  warehouses: any[];
  inventory: Product[];
  lang: any;
  t: any;
  activeDeleteSaleId: string | null;
  onDeleteSale: (sale: Sale) => void | Promise<void>;
}) {
  // Every row returned from the Supabase `sales` table is a real sale.
  // Do not hide historical/imported rows based on their ID prefix.
  const sodfaSales = filteredSales;

  return (
    <section className="space-y-4">
      <SectionTitle
        icon={Layers}
        title={t("sales_history")}
        description="سجل عمليات البيع المسجلة في النظام."
      />

      <Tabs defaultValue="history">
        <TabsList className="border border-[#9B4BA8]/20 bg-[#9B4BA8]/5 dark:border-slate-800 dark:bg-slate-900">
          <TabsTrigger
            value="history"
            className="data-[state=active]:bg-[#9B4BA8] data-[state=active]:text-white"
          >
            {t("sales_history")}
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="history"
          className="mt-4"
        >
          {sales.isLoading ? (
            <Blocks.Loading
              label={t(
                "loading_sales",
              )}
            />
          ) : sales.isError ? (
            <Blocks.Error
              label={errorMessage(
                sales.error,
                lang,
              )}
            />
          ) : sodfaSales.length ===
            0 ? (
            <Blocks.Empty
              label={t(
                "no_results",
              )}
            />
          ) : (
            <Card className="overflow-x-auto border-slate-200 p-0 shadow-sm dark:border-slate-800">
              <Table aria-label="سجل عمليات البيع" className="min-w-[1060px]">
                <TableHeader>
                  <TableRow className="bg-[#9B4BA8]/5 dark:bg-slate-900">
                    <TableHead>
                      {t("sale_id")}
                    </TableHead>

                    <TableHead>
                      {t("product")}
                    </TableHead>

                    <TableHead>
                      {t("warehouse")}
                    </TableHead>

                    <TableHead>
                      {t("quantity")}
                    </TableHead>

                    <TableHead className="whitespace-nowrap">تكلفة القطعة الحالية</TableHead>
                    <TableHead className="whitespace-nowrap">سعر بيع القطعة</TableHead>
                    <TableHead className="whitespace-nowrap">إجمالي التكلفة المقدّرة</TableHead>
                    <TableHead className="whitespace-nowrap">إجمالي البيع</TableHead>

                    <TableHead>
                      {t("date")}
                    </TableHead>

                    <TableHead className="text-center">
                      {t("actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {[...sodfaSales]
                    .reverse()
                    .map(
                      (sale) => (
                        <TableRow
                          key={
                            sale.sale_id
                          }
                          className="transition-colors hover:bg-[#9B4BA8]/5 dark:hover:bg-[#9B4BA8]/10"
                        >
                          <TableCell className="font-mono text-xs">
                            {
                              sale.sale_id
                            }
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center gap-3">
                              <SaleHistoryImage
                                productId={sale.product_id}
                                productName={sale.product_name}
                                inventory={inventory}
                              />

                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 dark:text-white">
                                  {
                                    sale.product_name
                                  }
                                </p>

                                {findProductForSale(
                                  { product_id: sale.product_id, product_name: sale.product_name },
                                  inventory,
                                ) && (
                                  <p className="text-xs text-slate-500">
                                    SKU:{" "}
                                    {
                                      findProductForSale(
                                        { product_id: sale.product_id, product_name: sale.product_name },
                                        inventory,
                                      )!
                                        .product_id
                                    }
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell>
                            {warehouseName(
                              warehouses,
                              sale.warehouse,
                            )}
                          </TableCell>

                          <TableCell>
                            {sale.qty}
                          </TableCell>

                          <TableCell className="whitespace-nowrap">
                            {costMoney(saleUnitCost(sale, costs), lang)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {fmtMoney(sale.price, lang)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {costMoney(saleUnitCost(sale, costs) === null ? null : saleUnitCost(sale, costs)! * sale.qty, lang)}
                          </TableCell>

                          <TableCell className="whitespace-nowrap font-bold text-[#9B4BA8] dark:text-[#C084CC]">
                            {fmtMoney(
                              sale.total,
                              lang,
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-xs">
                            {salesDay(sale.sale_date) ?? sale.sale_date ?? "—"}

                            {" "}

                            {sale.sale_time
                              ? fmtTime(
                                  sale.sale_time,
                                  lang,
                                )
                              : ""}
                          </TableCell>

                          <TableCell className="text-center">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title={t("delete_sale")}
                              disabled={activeDeleteSaleId === sale.sale_id}
                              onClick={() => void onDeleteSale(sale)}
                              className="hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                            >
                              {activeDeleteSaleId === sale.sale_id ? (
                                <span className="text-xs">…</span>
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ),
                    )}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

/* ============================================================
   SALES HISTORY IMAGE
   ============================================================ */

function SaleHistoryImage({
  productId,
  productName,
  inventory,
}: {
  productId: string;
  productName: string;
  inventory: Product[];
}) {
  const product =
    findProductForSale(
      { product_id: productId, product_name: productName },
      inventory,
    );

  if (!product) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#9B4BA8]/5 dark:bg-slate-800">
        <Package className="h-5 w-5 text-[#9B4BA8]/50" />
      </div>
    );
  }

  return (
    <ProductImage
      url={product.image_url}
      alt={product.product_name}
      className="h-12 w-12 shrink-0 rounded-xl border object-cover"
    />
  );
}

/* ============================================================
   SECTION TITLE
   ============================================================ */

function SectionTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: any;
  title: string;
  description: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-[#9B4BA8]/10 p-2 dark:bg-[#9B4BA8]/20">
          <Icon className="h-5 w-5 text-[#9B4BA8] dark:text-[#C084CC]" />
        </div>

        <h2 className="text-xl font-bold text-white">
          {title}
        </h2>
      </div>

      <p className="mt-2 text-sm text-slate-300">
        {description}
      </p>
    </div>
  );
}

/* ============================================================
   EXPLANATION
   ============================================================ */

function Explanation({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="mt-6 rounded-2xl border border-[#9B4BA8]/10 bg-[#9B4BA8]/5 p-4 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm leading-6 text-slate-500 dark:text-slate-400">
        <span className="font-bold text-slate-900 dark:text-white">
          شرح:
        </span>{" "}
        {children}
      </p>
    </div>
  );
}