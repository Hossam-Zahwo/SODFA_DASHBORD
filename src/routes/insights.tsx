import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  BarChart3,
  Boxes,
  Calculator,
  CircleAlert,
  Search,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useBusinessInsightInventory,
  useSales,
  useSalesReportReturns,
  useSalesReportWarehouses,
} from "@/hooks/useSodfa";
import { useCompany } from "@/lib/company";
import { useI18n } from "@/lib/i18n";
import { resolveSalesPeriod, salesDay } from "@/lib/salesReport";
import {
  buildBusinessInsights,
  csvCell,
  parseScenario,
  priceScenario,
  priorPeriod,
  rollingPeriod,
  summarizeInsights,
  type InsightRow,
  type PriceScenario,
} from "@/lib/businessInsights";

export const Route = createFileRoute("/insights")({
  head: () => ({ meta: [{ title: "Business insights — SODFA صدفة" }] }),
  component: InsightsPage,
});

const initialFees = { commission: "", ads: "", shipping: "", packaging: "", target: "15" };
const cell = "px-3 py-3 text-start align-top whitespace-nowrap";
const panel = "rounded-2xl border border-zinc-800 bg-[#111114] p-4 sm:p-5 min-w-0";
const control =
  "h-10 w-full rounded-lg border border-zinc-700 bg-[#18181b] px-3 text-sm text-white min-w-0";
const outline = "border-zinc-700 bg-[#18181b] text-zinc-200 hover:bg-[#302136] hover:text-white";
const fmt = (v: number | null, digits = 2) =>
  v === null
    ? "—"
    : v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
type View = "profit" | "stock" | "pricing" | "warehouses";

function InsightsPage() {
  const { selectedCompany, selectedCompanyId } = useCompany();
  const { lang, t } = useI18n();
  const tr = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const title = t("business_insights");
  const inv = useBusinessInsightInventory(),
    sales = useSales(),
    returns = useSalesReportReturns(),
    warehouses = useSalesReportWarehouses();
  const [applied, setApplied] = useState(() => rollingPeriod(30));
  const [start, setStart] = useState(() => rollingPeriod(30).from);
  const [end, setEnd] = useState(() => rollingPeriod(30).to);
  const [scope, setScope] = useState({
    companyId: selectedCompanyId,
    warehouse: "",
    draftWarehouse: "",
    fees: initialFees,
  });
  if (scope.companyId !== selectedCompanyId) {
    setScope({
      companyId: selectedCompanyId,
      warehouse: "",
      draftWarehouse: "",
      fees: initialFees,
    });
  }
  const companyScope =
    scope.companyId === selectedCompanyId
      ? scope
      : { companyId: selectedCompanyId, warehouse: "", draftWarehouse: "", fees: initialFees };
  const [view, setView] = useState<View>("profit");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("revenue");
  const [page, setPage] = useState(1);
  const [lowDays, setLowDays] = useState(14);
  const queryError = [inv, sales, returns, warehouses].some((q) => q.isError);
  const loading = [inv, sales, returns, warehouses].some((q) => !q.data || q.isFetching);
  const ready = !queryError && !loading;
  const today = salesDay(new Date())!;
  const draft = resolveSalesPeriod("custom", start, end);
  const invalidPeriod = !!draft.error || end > today;
  const changed =
    start !== applied.from ||
    end !== applied.to ||
    companyScope.draftWarehouse !== companyScope.warehouse;
  const previous = priorPeriod(applied);
  const scenario = parseScenario(companyScope.fees);
  const whNames = useMemo(
    () =>
      new Map(
        (warehouses.data || [])
          .filter((w) => w.business_id === selectedCompanyId)
          .map((w) => [w.warehouse_id, w.warehouse_name]),
      ),
    [warehouses.data, selectedCompanyId],
  );
  const scoped = useMemo(
    () =>
      ready
        ? buildBusinessInsights({
            inventory: inv.data!,
            sales: sales.data!,
            returns: returns.data!,
            warehouses: warehouses.data!,
            companyId: selectedCompanyId,
            period: applied,
            selectedWarehouse: companyScope.warehouse,
            lowDays,
          })
        : null,
    [
      ready,
      inv.data,
      sales.data,
      returns.data,
      warehouses.data,
      selectedCompanyId,
      applied,
      companyScope.warehouse,
      lowDays,
    ],
  );
  const rows = scoped?.rows ?? [];
  const summary = summarizeInsights(rows, scenario);

  function apply() {
    if (invalidPeriod) return;
    setApplied(draft);
    setScope({ ...companyScope, warehouse: companyScope.draftWarehouse });
    setPage(1);
    void Promise.all([inv.refetch(), sales.refetch(), returns.refetch(), warehouses.refetch()]);
  }
  function preset(days: number) {
    const p = rollingPeriod(days);
    setStart(p.from);
    setEnd(p.to);
  }
  function switchView(value: View) {
    setView(value);
    setStatus("all");
    setSearch("");
    setPage(1);
    setSort(value === "stock" ? "stockValue" : value === "pricing" ? "margin" : "revenue");
  }
  const stockLabel = (s: InsightRow["stockState"]) =>
    ({
      out: tr("نفد المخزون", "Out of stock"),
      low: tr("قرب النفاد", "Low coverage"),
      "no-sales": tr("بلا مبيعات بالفترة", "No sales in period"),
      healthy: tr("متاح", "Available"),
      unknown: tr("كمية غير معروفة", "Unknown stock"),
      historical: tr("سجل تاريخي فقط", "Historical only"),
    })[s];
  const filtered = rows.filter((r) => {
    if ((view === "stock" || view === "pricing") && !r.inventory) return false;
    if (
      view === "profit" &&
      r.sold === 0 &&
      r.returned === 0 &&
      r.refunds === 0 &&
      r.previousSold === 0 &&
      r.previousRefunds === 0
    )
      return false;
    const needle = search.trim().toLowerCase();
    if (
      needle &&
      ![r.name, r.productId, r.barcode, whNames.get(r.warehouse) || ""].some((v) =>
        v.toLowerCase().includes(needle),
      )
    )
      return false;
    if (status === "loss") return r.profit !== null && r.profit < 0;
    if (status === "thin") return r.margin !== null && r.margin >= 0 && r.margin < 15;
    if (status === "returns") return r.returned === null || r.returned > 0;
    if (status === "missing")
      return (
        r.unitCost === null || r.profit === null || (r.inventory !== null && r.stockValue === null)
      );
    if (status === "below-target") {
      const target = priceScenario(r, scenario).targetPrice;
      return (
        target !== null && r.inventory?.sellingPrice != null && r.inventory.sellingPrice < target
      );
    }
    if (["out", "low", "no-sales"].includes(status)) return r.stockState === status;
    return true;
  });
  const sortVal = (r: InsightRow) => {
    if (sort === "profit") return r.profit;
    if (sort === "margin") return r.margin;
    if (sort === "sold") return r.sold;
    if (sort === "returns") return r.returned;
    if (sort === "stockValue") return r.stockValue;
    if (sort === "coverDays") return r.coverDays;
    return r.netRevenue;
  };
  filtered.sort((a, b) => {
    const av = sortVal(a),
      bv = sortVal(b);
    if (av === null) return bv === null ? a.name.localeCompare(b.name) : 1;
    if (bv === null) return -1;
    return (
      (["margin", "coverDays"].includes(sort) ? av - bv : bv - av) || a.name.localeCompare(b.name)
    );
  });
  const pageSize = 25,
    pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    currentPage = Math.min(page, pages);
  const displayed = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const groups = [...whNames.entries()]
    .filter(([id]) => !companyScope.warehouse || id === companyScope.warehouse)
    .map(([id, name]) => ({
      id,
      name,
      ...summarizeInsights(
        rows.filter((r) => r.warehouse === id),
        scenario,
      ),
    }))
    .sort((a, b) => (b.netRevenue ?? -Infinity) - (a.netRevenue ?? -Infinity));
  const delta =
    summary.netRevenue !== null && summary.previousNetRevenue !== null
      ? summary.netRevenue - summary.previousNetRevenue
      : null;
  const pctChange =
    delta !== null && summary.previousNetRevenue !== null && summary.previousNetRevenue > 0
      ? (100 * delta) / summary.previousNetRevenue
      : null;

  function download() {
    const header = [
      "الشركة",
      "من",
      "إلى",
      "المخزن",
      "كود المنتج",
      "الباركود",
      "المنتج",
      "المباع",
      "المرتجع",
      "صافي الكمية",
      "إجمالي المبيعات",
      "قيمة المرتجعات",
      "صافي المبيعات",
      "صافي الفترة السابقة",
      "متوسط سعر البيع",
      "تكلفة الوحدة الحالية",
      "تكلفة المباع الصافية التقديرية",
      "مجمل الربح التقديري",
      "هامش الربح %",
      "المخزون الحالي",
      "قيمة المخزون",
      "أيام تغطية المخزون",
      "حالة المخزون",
      "سعر البيع الحالي",
      "ربح الفترة بعد الرسوم المفترضة",
      "ربح الوحدة المفترض",
      "سعر التعادل المفترض",
      "سعر الهدف المفترض",
      "عمولة مفترضة %",
      "إعلان مفترض %",
      "شحن مفترض للوحدة",
      "تغليف مفترض للوحدة",
      "الهامش المستهدف %",
    ];
    const exportRows = view === "warehouses" ? rows : filtered;
    const records = exportRows.map((r) => {
      const p = priceScenario(r, scenario);
      return [
        selectedCompany.name,
        applied.from,
        applied.to,
        whNames.get(r.warehouse) || r.warehouse,
        r.productId,
        r.barcode,
        r.name,
        r.sold,
        r.returned,
        r.netUnits,
        r.sales,
        r.refunds,
        r.netRevenue,
        r.previousNetRevenue,
        r.averagePrice,
        r.unitCost,
        r.cogs,
        r.profit,
        r.margin,
        r.inventory?.stock ?? null,
        r.stockValue,
        r.coverDays,
        stockLabel(r.stockState),
        r.inventory?.sellingPrice ?? null,
        p.periodProfit,
        p.unitProfit,
        p.breakEven,
        p.targetPrice,
        scenario?.commission ?? null,
        scenario?.ads ?? null,
        scenario?.shipping ?? null,
        scenario?.packaging ?? null,
        scenario?.target ?? null,
      ];
    });
    const csv = "\uFEFF" + [header, ...records].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `SODFA-${selectedCompany.name}-insights-${applied.from}-${applied.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const money = (v: number | null) =>
    v === null ? tr("غير متاح", "Unavailable") : fmt(v) + tr(" ج.م", " EGP");
  const kpi = (label: string, value: string, id: string, note?: string, tone = "") => (
    <div
      className="min-w-0 rounded-xl border border-zinc-800 bg-[#151518] p-3 sm:p-4"
      data-testid={id}
    >
      <p className="text-xs font-medium text-zinc-400">{label}</p>
      <p className={`mt-2 break-words text-xl font-bold tabular-nums sm:text-2xl ${tone}`}>
        {value}
      </p>
      {note && <p className="mt-1 text-xs text-zinc-400">{note}</p>}
    </div>
  );
  const sign = (n: number | null) =>
    n === null ? "text-zinc-400" : n < 0 ? "text-rose-400" : n > 0 ? "text-emerald-400" : "";
  const rowName = (r: InsightRow) => (
    <td className="px-3 py-3 min-w-[190px] max-w-[250px] whitespace-normal">
      <div className="font-semibold">{r.name}</div>
      <div className="text-xs text-zinc-400">{whNames.get(r.warehouse) || r.warehouse}</div>
      <div className="text-[10px] text-zinc-500 break-all">
        {r.productId || tr("بدون كود", "No ID")}
      </div>
    </td>
  );
  const scenarioFields: [keyof PriceScenario, string, string][] = [
    ["commission", tr("عمولة البيع %", "Selling fees %"), "16"],
    ["ads", tr("الإعلانات % من المبيعات", "Ads % of sales"), "14"],
    ["shipping", tr("الشحن / قطعة", "Shipping / unit"), "20"],
    ["packaging", tr("التغليف / قطعة", "Packing / unit"), "5"],
    ["target", tr("هامش الربح المستهدف %", "Target margin %"), "15"],
  ];

  return (
    <AppShell title={title}>
      <div className="space-y-5 min-w-0" dir={lang === "ar" ? "rtl" : "ltr"}>
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[#C084CC] text-sm font-semibold">
                <BarChart3 size={18} />
                {selectedCompany.name}
              </div>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold">
                {tr("الربحية والمخزون", "Profitability & inventory")}
              </h1>
            </div>
            <Link
              to="/sales"
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:border-purple-400"
            >
              {tr("تقرير المبيعات والمصروفات", "Sales & expense report")}
            </Link>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {[7, 30, 90].map((d) => (
              <Button
                key={d}
                size="sm"
                variant="outline"
                className={outline}
                onClick={() => preset(d)}
              >
                {tr("آخر", "Last")} {d} {tr("يوم", "days")}
              </Button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1.2fr_auto] gap-3 items-end">
            <label className="text-sm min-w-0">
              {tr("من تاريخ", "From")}
              <Input
                className="mt-1 block w-full min-w-0 [color-scheme:dark]"
                type="date"
                value={start}
                max={today}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label className="text-sm min-w-0">
              {tr("إلى تاريخ", "To")}
              <Input
                className="mt-1 block w-full min-w-0 [color-scheme:dark]"
                type="date"
                value={end}
                max={today}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
            <label className="text-sm min-w-0">
              {tr("المخزن", "Warehouse")}
              <select
                className={control + " mt-1"}
                value={companyScope.draftWarehouse}
                onChange={(e) => setScope({ ...companyScope, draftWarehouse: e.target.value })}
              >
                <option value="">{tr("كل مخازن الشركة", "All company warehouses")}</option>
                {[...whNames].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              onClick={apply}
              disabled={invalidPeriod || loading}
              className="bg-[#9B4BA8] hover:bg-[#7B2C8E] h-10"
            >
              {tr("تطبيق", "Apply")}
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-zinc-400">
            <span data-testid="insight-period">
              {selectedCompany.name} · {applied.from} — {applied.to} ·{" "}
              {whNames.get(companyScope.warehouse) || tr("كل المخازن", "All warehouses")}
            </span>
            {invalidPeriod ? (
              <span className="text-rose-400">
                {tr("اختر فترة صحيحة حتى اليوم.", "Choose valid dates up to today.")}
              </span>
            ) : changed ? (
              <span className="text-amber-300">
                {tr("اضغط تطبيق لتحديث التقرير", "Apply to update the report")}
              </span>
            ) : null}
          </div>
        </section>

        {queryError ? (
          <section role="alert" className={panel + " text-rose-300"}>
            <CircleAlert className="inline me-2" />
            {tr(
              "تعذر تحميل أحد مصادر البيانات. تم إخفاء الحسابات لتجنب أرقام غير مكتملة.",
              "Unable to load a data source. Totals are hidden to avoid incomplete figures.",
            )}
            <Button
              className="ms-2"
              onClick={() => {
                void Promise.all([
                  inv.refetch(),
                  sales.refetch(),
                  returns.refetch(),
                  warehouses.refetch(),
                ]);
              }}
            >
              {tr("إعادة المحاولة", "Retry")}
            </Button>
          </section>
        ) : loading || !scoped ? (
          <p role="status" className={panel}>
            {tr("جاري تحديث بيانات التقرير…", "Loading report…")}
          </p>
        ) : (
          <>
            <section
              aria-label={tr("مؤشرات الأداء", "Performance metrics")}
              className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3"
            >
              {kpi(
                tr("صافي المبيعات", "Net sales"),
                money(summary.netRevenue),
                "insight-net",
                pctChange === null
                  ? tr("الفترة السابقة: ", "Previous: ") + money(summary.previousNetRevenue)
                  : (pctChange >= 0 ? "+" : "") +
                      fmt(pctChange, 1) +
                      "% " +
                      tr("مقارنة بالفترة السابقة", "vs previous period"),
              )}
              {kpi(
                tr("صافي القطع", "Net units"),
                fmt(summary.netUnits),
                "insight-units",
                tr("مباع ", "Sold ") +
                  fmt(summary.sold) +
                  " · " +
                  tr("مرتجع ", "Returned ") +
                  fmt(summary.returned),
              )}
              {kpi(
                tr("تكلفة البضاعة الصافية", "Net COGS"),
                money(summary.cogs),
                "insight-cost",
                tr("بالتكلفة الحالية", "Current cost basis"),
              )}
              {kpi(
                tr("مجمل الربح", "Gross profit"),
                money(summary.profit),
                "insight-gross",
                tr("قبل الرسوم والمصروفات", "Before fees and expenses"),
                sign(summary.profit),
              )}
              {kpi(
                tr("قيمة المخزون الحالي", "Current stock value"),
                money(summary.stockValue),
                "insight-stock-value",
              )}
              {kpi(
                tr("قيمة بضاعة بلا مبيعات", "Stock with no sales"),
                money(summary.noSalesValue),
                "insight-no-sales",
                tr("خلال الفترة المختارة", "In selected period"),
                "text-amber-300",
              )}
              {kpi(
                tr("منتجات تحتاج إعادة طلب محتملة", "Potential replenishment"),
                fmt(summary.low + summary.out),
                "insight-reorder",
                tr("قرب النفاد ", "Low ") +
                  summary.low +
                  " · " +
                  tr("نفدت وهي تُباع ", "Sold & out ") +
                  summary.out,
                "text-amber-300",
              )}
              {kpi(
                tr("ربح تقديري بعد الرسوم", "Simulated profit after fees"),
                scenario ? money(summary.estimatedProfit) : tr("لم تُدخل الرسوم", "No fee inputs"),
                "insight-simulated",
                tr("قبل المصروفات التشغيلية", "Before operating expenses"),
                scenario ? sign(summary.estimatedProfit) : "",
              )}
            </section>
            <div className="text-xs text-zinc-400 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                {tr("المقارنة مع فترة مساوية:", "Equal previous period:")} {previous.from} —{" "}
                {previous.to}
              </span>
              <span>
                {tr(
                  "المخزون والأسعار: الحالة الحالية، وليست لقطة تاريخية.",
                  "Stock and prices are current, not historical snapshots.",
                )}
              </span>
            </div>
            {(scoped.unassignedSales + scoped.unassignedReturns + scoped.unassignedInventory > 0 ||
              summary.incomplete > 0) && (
              <div
                role="status"
                className="rounded-xl border border-amber-700/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-200"
              >
                {scoped.unassignedSales + scoped.unassignedReturns + scoped.unassignedInventory >
                  0 && (
                  <p>
                    {tr(
                      "تم استبعاد سجلات بلا شركة معروفة عبر المخزن:",
                      "Excluded records with unknown warehouse ownership:",
                    )}{" "}
                    {scoped.unassignedSales} {tr("بيع", "sales")}، {scoped.unassignedReturns}{" "}
                    {tr("مرتجع", "returns")}، {scoped.unassignedInventory} {tr("مخزون", "stock")}.
                  </p>
                )}
                {summary.incomplete > 0 && (
                  <p>
                    {summary.incomplete}{" "}
                    {tr(
                      "صفوف بها بيانات ناقصة. الإجماليات المتأثرة غير متاحة بدل اعتبارها صفرًا.",
                      "rows have missing data. Affected totals are unavailable, not zero.",
                    )}
                  </p>
                )}
              </div>
            )}

            <section className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Calculator className="text-[#C084CC]" size={19} />
                  {tr("محاكاة الرسوم والتسعير", "Fee & pricing scenario")}
                </h2>
                <Button
                  size="sm"
                  variant="outline"
                  className={outline}
                  onClick={() => setScope({ ...companyScope, fees: initialFees })}
                >
                  {tr("مسح الافتراضات", "Clear assumptions")}
                </Button>
              </div>
              <p className="mt-1 text-sm text-zinc-400">
                {tr(
                  "أدخل الرسوم بنفسك (اكتب صفرًا عند عدم وجود بند). لا تُحفظ ولا تُخصم من المعاملات. العمولة والإعلان من صافي المبيعات، والشحن والتغليف من القطع المباعة قبل المرتجعات.",
                  "Enter fees (use zero when not applicable). Nothing is saved or deducted from transactions. Rates apply to net sales; per-unit costs to gross units.",
                )}
              </p>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                {scenarioFields.map(([key, label, hint]) => (
                  <label key={key} className="text-xs min-w-0 font-medium">
                    {label}
                    <Input
                      className="mt-1 w-full"
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder={tr("مثلاً ", "e.g. ") + hint}
                      value={companyScope.fees[key]}
                      onChange={(e) =>
                        setScope({
                          ...companyScope,
                          fees: { ...companyScope.fees, [key]: e.target.value },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <p className="mt-3 text-xs text-zinc-400">
                {scenario
                  ? tr(
                      "المحاكاة نشطة. ليست رسوم أمازون الفعلية ولا تشمل رسوم المرتجع الخاصة أو المرتبات.",
                      "Scenario active. Not actual Amazon fees; excludes specific return fees and salaries.",
                    )
                  : tr(
                      "أدخل جميع البنود بحيث يكون مجموع النسب والهامش أقل من 100%.",
                      "Fill all fields; rates plus target must be below 100%.",
                    )}
              </p>
            </section>

            <section className={panel}>
              <div
                role="tablist"
                aria-label={tr("أقسام التحليل", "Analytics sections")}
                className="flex flex-wrap gap-2 border-b border-zinc-800 pb-4"
              >
                {(
                  [
                    ["profit", tr("ربحية المنتجات", "Product profit"), TrendingUp],
                    ["stock", tr("حركة المخزون", "Stock movement"), Boxes],
                    ["pricing", tr("التسعير", "Pricing"), Calculator],
                    ["warehouses", tr("المخازن", "Warehouses"), BarChart3],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    type="button"
                    key={key}
                    role="tab"
                    aria-selected={view === key}
                    onClick={() => switchView(key)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ${view === key ? "bg-[#392141] text-white" : "text-zinc-400 hover:bg-zinc-800"}`}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
              {view !== "warehouses" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 my-4">
                  <div className="relative">
                    <Search className="absolute start-3 top-3 text-zinc-500" size={16} />
                    <Input
                      aria-label={tr("بحث المنتجات", "Search products")}
                      className="ps-9"
                      placeholder={tr("اسم المنتج أو الباركود", "Product name or barcode")}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                    />
                  </div>
                  <select
                    aria-label={tr("فلتر الحالة", "Status filter")}
                    className={control}
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">{tr("كل الحالات", "All statuses")}</option>
                    {view === "profit" && (
                      <>
                        <option value="loss">{tr("خسارة قبل الرسوم", "Gross loss")}</option>
                        <option value="thin">{tr("هامش أقل من 15%", "Margin below 15%")}</option>
                        <option value="returns">{tr("بها مرتجعات", "Has returns")}</option>
                      </>
                    )}
                    {view === "stock" && (
                      <>
                        <option value="out">{tr("نفد", "Out of stock")}</option>
                        <option value="low">{tr("قرب النفاد", "Low coverage")}</option>
                        <option value="no-sales">{tr("بلا مبيعات", "No sales")}</option>
                      </>
                    )}
                    {view === "pricing" && (
                      <option value="below-target" disabled={!scenario}>
                        {tr("أقل من السعر المستهدف", "Below target price")}
                      </option>
                    )}
                    <option value="missing">{tr("بيانات ناقصة", "Missing data")}</option>
                  </select>
                  <select
                    aria-label={tr("الترتيب", "Sort")}
                    className={control}
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="revenue">{tr("أعلى صافي مبيعات", "Highest net sales")}</option>
                    <option value="profit">{tr("أعلى مجمل ربح", "Highest gross profit")}</option>
                    <option value="margin">{tr("أقل هامش ربح", "Lowest margin")}</option>
                    <option value="sold">{tr("الأكثر مبيعاً", "Most sold")}</option>
                    <option value="returns">{tr("الأكثر ارتجاعاً", "Most returned")}</option>
                    <option value="stockValue">
                      {tr("أعلى قيمة مخزون", "Highest stock value")}
                    </option>
                    <option value="coverDays">
                      {tr("أقل أيام تغطية", "Lowest days of cover")}
                    </option>
                  </select>
                  {view === "stock" && (
                    <label className="text-xs flex items-center gap-2">
                      {tr("تنبيه تغطية ≤", "Low cover ≤")}
                      <select
                        className={control}
                        value={lowDays}
                        onChange={(e) => {
                          setLowDays(Number(e.target.value));
                          setPage(1);
                        }}
                      >
                        {[7, 14, 30].map((n) => (
                          <option key={n} value={n}>
                            {n} {tr("يوم", "days")}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap my-3">
                <span className="text-sm text-zinc-400">
                  {view === "warehouses" ? groups.length : filtered.length} {tr("نتيجة", "results")}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className={outline}
                  disabled={view === "warehouses" ? rows.length === 0 : filtered.length === 0}
                  onClick={download}
                >
                  <ArrowDownToLine size={15} />
                  {tr("تصدير التفاصيل CSV", "Export details CSV")}
                </Button>
              </div>
              {view === "stock" && (
                <p className="text-xs text-zinc-400 mb-3">
                  {tr(
                    "أيام التغطية = المخزون الحالي ÷ متوسط المبيعات اليومية الإجمالية خلال الفترة. ليست توقعاً مؤكداً أو عمر المخزون.",
                    "Days of cover = current stock ÷ average gross daily sales. Not a forecast or stock age.",
                  )}
                </p>
              )}
              {view === "profit" && (
                <p className="text-xs text-zinc-400 mb-3">
                  {tr(
                    "المرتجعات العادية حسب تاريخ تسجيلها، وقد تخص بيع فترة أخرى. نسبة المرتجع ليست نسبة طلبات نفس المجموعة. التالف منفصل في تقرير المبيعات.",
                    "Returns are grouped by recorded date and may relate to earlier sales. Return rate is not a cohort rate. Damages are separate in sales report.",
                  )}
                </p>
              )}
              {view === "pricing" && !scenario && (
                <p className="rounded-lg border border-amber-700/40 p-3 mb-3 text-amber-200 text-sm">
                  {tr(
                    "أدخل افتراضات الرسوم بالأعلى لحساب سعر التعادل والسعر المستهدف لكل منتج.",
                    "Fill the fee scenario above to calculate break-even and target prices.",
                  )}
                </p>
              )}
              <div
                className="overflow-x-auto max-w-full rounded-xl border border-zinc-800"
                tabIndex={0}
                aria-label={tr("جدول قابل للتمرير", "Scrollable table")}
              >
                <table
                  aria-label={tr("تفاصيل تحليل الأعمال", "Business insights details")}
                  className="w-full text-sm border-collapse"
                >
                  <thead className="bg-zinc-900 text-xs text-zinc-300">
                    <tr>
                      {(view === "profit"
                        ? [
                            tr("المنتج والمخزن", "Item & warehouse"),
                            tr("مباع", "Sold"),
                            tr("مرتجع", "Returned"),
                            tr("صافي القطع", "Net units"),
                            tr("صافي المبيعات", "Net sales"),
                            tr("الفترة السابقة", "Previous period"),
                            tr("متوسط البيع", "Avg. price"),
                            tr("تكلفة مباع", "Net COGS"),
                            tr("مجمل الربح", "Gross profit"),
                            tr("الهامش %", "Margin %"),
                            tr("المرتجع %", "Returns %"),
                            tr("بعد رسوم مفترضة", "Sim. profit"),
                          ]
                        : view === "stock"
                          ? [
                              tr("المنتج والمخزن", "Item & warehouse"),
                              tr("المخزون الحالي", "Current stock"),
                              tr("مباع بالفترة", "Sold"),
                              tr("قيمة المخزون", "Stock value"),
                              tr("أيام تغطية", "Days cover"),
                              tr("الحالة", "Status"),
                            ]
                          : view === "pricing"
                            ? [
                                tr("المنتج والمخزن", "Item & warehouse"),
                                tr("التكلفة الحالية", "Current cost"),
                                tr("سعر البيع الحالي", "Listed price"),
                                tr("متوسط البيع الفعلي", "Avg. actual price"),
                                tr("ربح الوحدة المفترض", "Sim. unit profit"),
                                tr("سعر التعادل", "Break-even"),
                                tr("سعر الهدف", "Target price"),
                                tr("فرق السعر", "Price gap"),
                              ]
                            : [
                                tr("المخزن", "Warehouse"),
                                tr("صافي القطع", "Net units"),
                                tr("صافي المبيعات", "Net sales"),
                                tr("الفترة السابقة", "Previous period"),
                                tr("تكلفة المباع", "Net COGS"),
                                tr("مجمل الربح", "Gross profit"),
                                tr("المخزون الحالي", "Stock value"),
                                tr("بلا مبيعات", "No-sales stock"),
                                tr("بعد رسوم مفترضة", "Sim. profit"),
                              ]
                      ).map((h) => (
                        <th key={h} className={cell}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800">
                    {view === "warehouses"
                      ? groups.map((g) => (
                          <tr key={g.id}>
                            <td className={cell + " font-medium"}>{g.name}</td>
                            {[
                              g.netUnits,
                              g.netRevenue,
                              g.previousNetRevenue,
                              g.cogs,
                              g.profit,
                              g.stockValue,
                              g.noSalesValue,
                              g.estimatedProfit,
                            ].map((v, i) => (
                              <td
                                key={i}
                                className={
                                  cell + " tabular-nums " + (i === 4 || i === 7 ? sign(v) : "")
                                }
                              >
                                {fmt(v)}
                              </td>
                            ))}
                          </tr>
                        ))
                      : displayed.map((r) => {
                          const p = priceScenario(r, scenario);
                          const current = r.inventory?.sellingPrice ?? null;
                          const gap =
                            p.targetPrice === null || current === null
                              ? null
                              : p.targetPrice - current;
                          return (
                            <tr
                              key={r.key}
                              className="hover:bg-zinc-900/60"
                              data-product-id={r.productId}
                            >
                              {rowName(r)}
                              {view === "profit" ? (
                                [
                                  r.sold,
                                  r.returned,
                                  r.netUnits,
                                  r.netRevenue,
                                  r.previousNetRevenue,
                                  r.averagePrice,
                                  r.cogs,
                                  r.profit,
                                  r.margin,
                                  r.returnRate,
                                  p.periodProfit,
                                ].map((v, i) => (
                                  <td
                                    key={i}
                                    className={
                                      cell +
                                      " tabular-nums " +
                                      (i === 7 || i === 8 || i === 10 ? sign(v) : "")
                                    }
                                  >
                                    {fmt(v)}
                                    {v !== null && (i === 8 || i === 9) ? "%" : ""}
                                  </td>
                                ))
                              ) : view === "stock" ? (
                                <>
                                  <td className={cell}>{fmt(r.inventory?.stock ?? null)}</td>
                                  <td className={cell}>{fmt(r.sold)}</td>
                                  <td className={cell}>{fmt(r.stockValue)}</td>
                                  <td className={cell}>{fmt(r.coverDays, 1)}</td>
                                  <td className={cell}>
                                    <span
                                      className={
                                        r.stockState === "out"
                                          ? "text-rose-400"
                                          : r.stockState === "low" || r.stockState === "no-sales"
                                            ? "text-amber-300"
                                            : "text-zinc-300"
                                      }
                                    >
                                      {stockLabel(r.stockState)}
                                    </span>
                                  </td>
                                </>
                              ) : (
                                [
                                  r.unitCost,
                                  current,
                                  r.averagePrice,
                                  p.unitProfit,
                                  p.breakEven,
                                  p.targetPrice,
                                  gap,
                                ].map((v, i) => (
                                  <td
                                    key={i}
                                    className={
                                      cell +
                                      " tabular-nums " +
                                      (i === 3
                                        ? sign(v)
                                        : i === 6 && v !== null && v > 0
                                          ? "text-amber-300"
                                          : "")
                                    }
                                  >
                                    {fmt(v)}
                                  </td>
                                ))
                              )}
                            </tr>
                          );
                        })}
                    {((view === "warehouses" && groups.length === 0) ||
                      (view !== "warehouses" && displayed.length === 0)) && (
                      <tr>
                        <td colSpan={12} className="p-6 text-center text-zinc-400">
                          {tr("لا توجد نتائج", "No results")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {view !== "warehouses" && pages > 1 && (
                <div className="mt-4 flex items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className={outline}
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    {tr("السابق", "Previous")}
                  </Button>
                  <span className="text-sm tabular-nums">
                    {currentPage} / {pages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className={outline}
                    disabled={currentPage === pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    {tr("التالي", "Next")}
                  </Button>
                </div>
              )}
            </section>
            <p className="text-xs text-zinc-500">
              {tr(
                "هذا التحليل للقراءة فقط. الرسوم الفعلية وتسويات أمازون غير مربوطة بعد. المرتبات والمصاريف والتالف تُراجع من تقرير المبيعات الحالي.",
                "Read-only analysis. Actual Amazon settlements and fees are not connected yet. Salaries, expenses and damage are reviewed in the existing sales report.",
              )}
            </p>
          </>
        )}
      </div>
    </AppShell>
  );
}
