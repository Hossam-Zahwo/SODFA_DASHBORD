import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fmtMoney } from "@/lib/dates";
import { salesDay, type SalesCostMap, type SalesReportStats } from "@/lib/salesReport";
import {
  calculateNetReport, summarizeNormalReturns, summarizeDamage, summarizeExpenseSelection,
  type ReportReturn, type ReportDamage, type ExpenseLine, type ExpenseKind,
} from "@/lib/profitReport";
import type { Warehouse } from "@/lib/api";
import { warehouseName } from "@/lib/warehouse";

type Props = {
  companyLabel: string;
  specificWarehouse: boolean;
  sales: SalesReportStats;
  returns: ReportReturn[];
  returnsReady: boolean;
  returnsError: boolean;
  retryReturns: () => void;
  unassignedReturns: number;
  unassignedSales: number;
  costs: SalesCostMap;
  costsReady: boolean;
  expenses: ExpenseLine[];
  expensesReady: boolean;
  expensesError: boolean;
  retryExpenses: () => void;
  pendingExpenses: number;
  invalidExpenses: number;
  damaged: ReportDamage[];
  damagedReady: boolean;
  damagedError: boolean;
  retryDamaged: () => void;
  unassignedDamage: number;
  warehouses: Warehouse[];
  lang: string;
};

const labels: Record<ExpenseKind, string> = {
  salary: "مرتبات",
  person: "مدفوعات أفراد",
  operating: "مصروفات تشغيلية",
  supplier: "دفعات موردين / بضاعة",
  review: "بند آخر",
};

function Metric({ label, value, id, primary = false }: { label: string; value: string; id: string; primary?: boolean }) {
  return (
    <div data-testid={id} className={`min-w-0 rounded-xl border p-4 ${primary ? "border-[#9B4BA8]/40 bg-[#9B4BA8]/10 dark:bg-[#9B4BA8]/20" : "border-border bg-background"}`}>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-xl font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export function SalesProfitReport(p: Props) {
  // Deduction selections are report-local only, never stored as a transaction
  // or applied to any other company. Each recorded expense is chosen once.
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [kind, setKind] = useState<ExpenseKind | "all">("all");
  const [search, setSearch] = useState("");
  const returned = useMemo(() => summarizeNormalReturns(p.returns, p.costs), [p.returns, p.costs]);
  const damage = useMemo(() => summarizeDamage(p.damaged), [p.damaged]);
  const net = useMemo(() => calculateNetReport(p.sales, returned, p.costsReady), [p.sales, returned, p.costsReady]);
  const selected = useMemo(() => summarizeExpenseSelection(p.expenses, chosen), [p.expenses, chosen]);
  const visibleExpenses = useMemo(() => p.expenses.filter(row => {
    const text = `${row.description} ${row.owner} ${labels[row.kind]}`.toLowerCase();
    return (kind === "all" || row.kind === kind) && (!search.trim() || text.includes(search.trim().toLowerCase()));
  }), [p.expenses, kind, search]);
  const selectExpense = (id: string, checked: boolean) => setChosen(current => {
    const next = new Set(current);
    if (checked) next.add(id); else next.delete(id);
    return next;
  });
  const selectVisible = (checked: boolean) => setChosen(current => {
    const next = new Set(current);
    for (const row of visibleExpenses) { if (checked) next.add(row.id); else next.delete(row.id); }
    return next;
  });
  const selectedIds = new Set(p.expenses.map(row => row.id));
  const clearPeriod = () => setChosen(current => new Set([...current].filter(id => !selectedIds.has(id))));
  const money = (value: number | null) => value === null ? "غير متاح" : fmtMoney(Math.round((value + Number.EPSILON) * 100) / 100, p.lang);
  const quantity = (value: number | null) => value === null ? "غير متاح" : value.toLocaleString("en-US");
  const profit = p.returnsReady && p.expensesReady && !p.invalidExpenses && net.grossProfit !== null
    ? net.grossProfit - selected.amount : null;

  return (
    <section aria-label="صافي المبيعات والربح" className="space-y-4">
      <Card className="space-y-4 border-[#9B4BA8]/25 p-4 sm:p-5">
        <div>
          <h2 className="text-xl font-bold">صافي المبيعات والربح — {p.companyLabel}</h2>
          <p className="mt-1 text-sm text-muted-foreground">النتائج مرتبطة بنفس الشركة والفترة والمخزن المطبقين. حدد بنفسك المصروفات التي تريد خصمها.</p>
        </div>
        {!p.returnsReady ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role={p.returnsError ? "alert" : "status"}>
            {p.returnsError ? "تعذر تحميل المرتجعات؛ لا يمكن حساب صافي المبيعات والربح." : "جاري تحميل المرتجعات..."}
            {p.returnsError && <Button variant="outline" size="sm" onClick={p.retryReturns}>إعادة محاولة المرتجعات</Button>}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Metric id="returned-quantity" label="عدد القطع المرتجعة (عادية)" value={quantity(returned.quantity)} />
              <Metric id="returned-value" label="إجمالي قيمة المرتجعات" value={money(returned.value)} />
              <Metric id="returned-cost" label="تكلفة القطع التي عادت للمخزون" value={p.costsReady ? money(returned.cost) : "غير متاح"} />
              <Metric id="net-quantity" label="صافي عدد القطع" value={quantity(net.netQuantity)} />
              <Metric id="net-revenue" label="صافي المبيعات بعد المرتجعات" value={money(net.netRevenue)} />
              <Metric id="net-cost" label="صافي تكلفة البضاعة" value={money(net.netCost)} />
              <Metric id="gross-profit" label="مجمل الربح بعد المرتجعات" value={money(net.grossProfit)} primary />
            </div>
            <p className="text-xs leading-6 text-muted-foreground">صافي المبيعات = البيع − قيمة المرتجعات. صافي تكلفة البضاعة = تكلفة المبيعات − تكلفة المرتجعات التي عادت للمخزون. مجمل الربح = صافي المبيعات − صافي التكلفة. التكلفة تقديرية بالسعر الحالي المسجل في المخزون.</p>
            {(returned.missingCost > 0 || returned.missingValue > 0 || returned.missingQty > 0) && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">بعض المرتجعات لا تتوفر لها قيمة أو تكلفة كاملة؛ لا يتم افتراض صفر.</p>}
            {(p.unassignedReturns > 0 || p.unassignedSales > 0) && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">توجد سجلات بيع أو مرتجعات غير مرتبطة بشركة معروفة في الفترة؛ الإجماليات تستبعدها.</p>}
            <details className="rounded-xl border border-border p-3">
              <summary className="cursor-pointer text-sm font-semibold">تفاصيل المرتجعات العادية ({returned.count.toLocaleString("en-US")} عملية)</summary>
              {!p.returns.length ? <p className="mt-3 text-sm text-muted-foreground">لا توجد مرتجعات للفترة والمخزن المختارين.</p> : (
                <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                  {p.returns.slice().sort((a, b) => b.date.localeCompare(a.date)).map(row => (
                    <div key={row.id} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{row.product_name || row.product_id || "منتج غير معروف"}</p>
                        <p className="text-xs text-muted-foreground">{salesDay(row.date)} · {warehouseName(p.warehouses, row.warehouse)}</p>
                      </div>
                      <div className="text-sm"><span className="text-muted-foreground">العدد: </span>{quantity(row.qty)}</div>
                      <div className="text-sm"><span className="text-muted-foreground">قيمة المرتجع: </span>{money(row.value)}</div>
                    </div>
                  ))}
                </div>
              )}
            </details>
          </>
        )}
      </Card>

      <Card className="space-y-4 border-[#9B4BA8]/25 p-4 sm:p-5">
        <div>
          <h3 className="text-lg font-bold">المرتبات والمصروفات المطلوب خصمها</h3>
          <p className="mt-1 text-sm text-muted-foreground">اختر كل حركة من المعاملات المسجلة في الفترة المطبقة. لا يتم خصم أي حركة تلقائيًا، والاختيارات للحساب فقط ولا تعدل المعاملات.</p>
          {p.specificWarehouse && <p className="mt-2 text-sm font-medium text-amber-700 dark:text-amber-300">المصروفات تخص الشركة كلها وليست مرتبطة بمخزن. عند اختيار مخزن محدد، اختر فقط البنود التي تريد تحميلها على هذا المخزن.</p>}
        </div>
        {!p.expensesReady ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role={p.expensesError ? "alert" : "status"}>
            {p.expensesError ? "تعذر تحميل مصروفات الشركة؛ لا يتم افتراض أنها صفر." : "جاري تحميل مصروفات الشركة..."}
            {p.expensesError && <Button variant="outline" size="sm" onClick={p.retryExpenses}>إعادة محاولة المصروفات</Button>}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Metric id="expense-all" label="كل المصروفات المسجلة للفترة" value={money(selected.total)} />
              <Metric id="expense-people" label="المرتبات ومدفوعات الأفراد المختارة" value={money(selected.salaryAndPeople)} />
              <Metric id="expense-selected" label={`إجمالي الخصومات المختارة (${selected.count})`} value={money(selected.amount)} primary />
              <Metric id="expense-supplier" label="دفعات الموردين المختارة (ضمن الخصومات)" value={money(selected.supplier)} />
              <Metric id="expense-unselected" label="المصروفات غير المختارة" value={money(selected.total - selected.amount)} />
              <Metric id="net-profit" label="صافي الربح التقديري بعد الخصومات المختارة" value={money(profit)} primary />
            </div>
            <p className="text-xs leading-6 text-muted-foreground">مجمل الربح بعد المرتجعات − إجمالي البنود التي اخترتها = صافي الربح التقديري. مدفوعات الأفراد ليست مرتبات مؤكدة؛ أنت تختار ما يخص النشاط. التحويلات والعجز لا تُحسب كمصاريف.</p>
            {selected.supplierCount > 0 && <p role="alert" className="rounded-lg bg-amber-500/10 p-3 text-sm font-medium text-amber-800 dark:text-amber-300">اخترت دفعات موردين أو بضاعة؛ لو كانت سداد تكلفة بضاعة محتسبة بالفعل فقد يؤدي خصمها إلى تكرار التكلفة.</p>}
            {(p.pendingExpenses > 0 || p.invalidExpenses > 0) && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">تم استبعاد {p.pendingExpenses} حركة غير مكتملة و{p.invalidExpenses} حركة بقيمة أو عملة غير صالحة؛ راجع المعاملات.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-sm font-medium">بحث في المصروفات
                <input value={search} onChange={e => setSearch(e.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3" placeholder="مثلاً محمد أو مواد تغليف" />
              </label>
              <label className="text-sm font-medium">نوع البند
                <select value={kind} onChange={e => setKind(e.target.value as ExpenseKind | "all")} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3">
                  <option value="all">كل البنود</option>
                  {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!visibleExpenses.length} onClick={() => selectVisible(true)}>اختيار البنود الظاهرة</Button>
              <Button variant="outline" size="sm" disabled={!visibleExpenses.length} onClick={() => selectVisible(false)}>إلغاء اختيار الظاهرة</Button>
              <Button variant="outline" size="sm" disabled={!selected.count} onClick={clearPeriod}>إلغاء كل الخصومات</Button>
            </div>
            <div aria-label="بنود المصروفات القابلة للخصم" className="max-h-[420px] space-y-2 overflow-y-auto">
              {!visibleExpenses.length ? <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">لا توجد بنود مطابقة في الفترة.</p> : visibleExpenses.map(row => (
                <label key={row.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${chosen.has(row.id) ? "border-[#9B4BA8]/50 bg-[#9B4BA8]/5" : "border-border"}`}>
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#9B4BA8]" checked={chosen.has(row.id)} onChange={e => selectExpense(row.id, e.target.checked)} aria-label={`خصم ${row.description || "بدون وصف"} ${row.owner} ${salesDay(row.date)} ${row.amount}`} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{row.description || "بدون وصف"} {row.owner && <span className="text-muted-foreground">— {row.owner}</span>}</p>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground"><span>{salesDay(row.date)}</span><Badge variant="outline">{labels[row.kind]}</Badge></div>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums">{money(row.amount)}</span>
                </label>
              ))}
            </div>
          </>
        )}
      </Card>

      <Card className="space-y-3 border-border p-4 sm:p-5">
        <h3 className="text-lg font-bold">المرتجعات التالفة والتعويضات</h3>
        {!p.damagedReady ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role={p.damagedError ? "alert" : "status"}>
            {p.damagedError ? "تعذر تحميل المرتجعات التالفة." : "جاري تحميل التالف..."}
            {p.damagedError && <Button variant="outline" size="sm" onClick={p.retryDamaged}>إعادة محاولة التالف</Button>}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Metric id="damaged-quantity" label="عدد القطع التالفة" value={quantity(damage.qty)} />
              <Metric id="damaged-value" label="قيمة التالف المسجلة" value={money(damage.value)} />
              <Metric id="damage-compensation" label="التعويضات المسجلة الكاملة والجزئية" value={money(damage.compensation)} />
            </div>
            <p className="text-xs leading-6 text-muted-foreground">التالف معروض منفصلًا بتاريخ تسجيل المرتجع: {damage.pending} حالة غير محسومة. لا يخصم تلقائيًا من صافي الربح لأن سجل التالف لا يحدد مبلغ رد العميل أو يربطه بمرتجع عادي، منعًا لتكرار الخصم.{p.unassignedDamage > 0 ? ` توجد ${p.unassignedDamage} سجلات تالفة غير مرتبطة بشركة.` : ""}</p>
          </>
        )}
      </Card>
    </section>
  );
}
