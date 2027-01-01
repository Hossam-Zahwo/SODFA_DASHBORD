import type { Warehouse } from "./api";
import { salesDay, saleUnitCost, type SalesCostMap, type SalesPeriod, type SalesReportStats } from "./salesReport";

// These reads deliberately omit images and unrelated ledger fields.
export type ReportReturn = {
  id: string;
  product_id: string;
  product_name: string;
  warehouse: string;
  date: string;
  qty: number | null;
  value: number | null;
};

export type ReportDamage = {
  id: string;
  warehouse: string;
  date: string;
  qty: number | null;
  value: number | null;
  compensationStatus: string;
  compensation: number | null;
};

export type ReportExpense = {
  id: string;
  companyId: string;
  date: string;
  amount: number | null;
  description: string;
  owner: string;
  status: string;
  currency: string;
};

export function reportAmount(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function inReportPeriod(date: string, period: SalesPeriod): boolean {
  if (period.error) return false;
  const day = salesDay(date);
  return day !== null && (!period.from || day >= period.from) && (!period.to || day <= period.to);
}

// Ownership comes from the warehouse on the return itself, never its product's
// current warehouse. Inactive warehouses still belong to the company.
export function scopeReturnRows<T extends { warehouse: string; date: string }>(
  rows: T[], warehouses: Warehouse[], companyId: string, period: SalesPeriod,
  warehouse: string, allWarehouses: string,
) {
  const owners = new Map(warehouses.map(w => [w.warehouse_id, w.business_id]));
  const scoped: T[] = [];
  let unassigned = 0;
  for (const row of rows) {
    if (!inReportPeriod(row.date, period)) continue;
    const owner = owners.get(row.warehouse);
    if (!owner) unassigned++;
    if (owner === companyId && (warehouse === allWarehouses || row.warehouse === warehouse)) scoped.push(row);
  }
  return { rows: scoped, unassigned };
}

export function summarizeNormalReturns(rows: ReportReturn[], costs: SalesCostMap) {
  let knownQty = 0, knownValue = 0, knownCost = 0;
  let missingQty = 0, missingValue = 0, missingCost = 0;
  for (const row of rows) {
    if (row.qty === null) missingQty++;
    else knownQty += row.qty;
    if (row.value === null) missingValue++;
    else knownValue += row.value;
    const unitCost = saleUnitCost(row, costs);
    if (row.qty === null || unitCost === null) missingCost++;
    else knownCost += row.qty * unitCost;
  }
  return {
    count: rows.length,
    quantity: missingQty ? null : knownQty,
    value: missingValue ? null : knownValue,
    cost: missingCost ? null : knownCost,
    missingCost, missingQty, missingValue,
  };
}

export function summarizeDamage(rows: ReportDamage[]) {
  let qty = 0, value = 0, compensation = 0, pending = 0;
  let incompleteQty = false, incompleteValue = false, incompleteCompensation = false;
  for (const row of rows) {
    if (row.qty === null) incompleteQty = true; else qty += row.qty;
    if (row.value === null) incompleteValue = true; else value += row.value;
    if (row.compensationStatus === "full" || row.compensationStatus === "partial") {
      if (row.compensation === null) incompleteCompensation = true;
      else compensation += row.compensation;
    } else if (!["none", "rejected"].includes(row.compensationStatus)) pending++;
  }
  return { count: rows.length, qty: incompleteQty ? null : qty,
    value: incompleteValue ? null : value, compensation: incompleteCompensation ? null : compensation, pending };
}

export type ExpenseKind = "salary" | "person" | "operating" | "supplier" | "review";
export type ExpenseLine = ReportExpense & { kind: ExpenseKind; amount: number };
function normalizedDescription(text: string) {
  return text.trim().toLowerCase().replace(/[أإآ]/g, "ا").replace(/[\u064b-\u065f\u0670]/g, "").replace(/\s+/g, " ");
}

export function classifyReportExpense(row: Pick<ReportExpense, "description" | "owner">): ExpenseKind {
  const desc = normalizedDescription(row.description);
  // Owner tags are used by the existing inventory page for supplier payments,
  // not for payroll. Do not deduct them as COGS a second time by default.
  if (["meme", "meme stor", "meme store"].includes(normalizedDescription(row.owner))) return "supplier";
  if (/راتب|رواتب|مرتب|مرتبات|salary|payroll|اجور/.test(desc)) return "salary";
  if (/^(?:حسام|كريم|محمد)(?:\s*(?:&|و|،|,|\+)\s*(?:حسام|كريم|محمد))*$/.test(desc)) return "person";
  if (/ايجار|تغليف|بابيلز|مواصلات|موصلات|نقل|بنزين|بنزبن|شحن|تسويق|اعلان|كهرباء|مياه|انترنت|^اكل$|^شاي$|^بن$/.test(desc)) return "operating";
  if (/دفعة|بضاعة|مشتريات|مورد/.test(desc)) return "supplier";
  return "review";
}

// Every expense can be selected individually; none are deducted implicitly.
export function reportExpenseLines(rows: ReportExpense[], companyId: string, period: SalesPeriod) {
  const lines: ExpenseLine[] = [];
  let pending = 0, invalid = 0;
  for (const row of rows) {
    if (row.companyId !== companyId || !inReportPeriod(row.date, period)) continue;
    if (row.status.toLowerCase() !== "completed") { pending++; continue; }
    if (row.currency.toUpperCase() !== "EGP" || row.amount === null) { invalid++; continue; }
    lines.push({ ...row, amount: row.amount, kind: classifyReportExpense(row) });
  }
  return { lines: lines.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)), pending, invalid };
}

export function summarizeExpenseSelection(lines: ExpenseLine[], chosen: ReadonlySet<string>) {
  let amount = 0, total = 0, salaryAndPeople = 0, supplier = 0, count = 0, supplierCount = 0;
  for (const row of lines) {
    total += row.amount;
    if (!chosen.has(row.id)) continue;
    count++;
    amount += row.amount;
    if (row.kind === "salary" || row.kind === "person") salaryAndPeople += row.amount;
    if (row.kind === "supplier") { supplier += row.amount; supplierCount++; }
  }
  return { amount, total, salaryAndPeople, supplier, count, supplierCount };
}

export function calculateNetReport(sales: SalesReportStats, returns: ReturnType<typeof summarizeNormalReturns>, costsReady: boolean) {
  const netQuantity = returns.quantity === null ? null : sales.totalQty - returns.quantity;
  const netRevenue = returns.value === null ? null : sales.totalSales - returns.value;
  const netCost = !costsReady || sales.totalCost === null || returns.cost === null ? null : sales.totalCost - returns.cost;
  const grossProfit = netRevenue === null || netCost === null ? null : netRevenue - netCost;
  return { netQuantity, netRevenue, netCost, grossProfit };
}
