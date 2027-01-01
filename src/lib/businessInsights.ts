import type { Sale, Warehouse } from "./api";
import { inReportPeriod, reportAmount, type ReportReturn } from "./profitReport";
import { salesDay, type SalesPeriod } from "./salesReport";

export type InsightInventory = {
  productId: string;
  name: string;
  barcode: string;
  warehouse: string;
  stock: number | null;
  cost: number | null;
  sellingPrice: number | null;
};

export type InsightRow = {
  key: string;
  productId: string;
  name: string;
  barcode: string;
  warehouse: string;
  inventory: InsightInventory | null;
  unitCost: number | null;
  sold: number;
  sales: number;
  returned: number | null;
  refunds: number | null;
  previousSold: number;
  previousSales: number;
  previousRefunds: number | null;
  netUnits: number | null;
  netRevenue: number | null;
  previousNetRevenue: number | null;
  cogs: number | null;
  profit: number | null;
  margin: number | null;
  averagePrice: number | null;
  returnRate: number | null;
  stockValue: number | null;
  coverDays: number | null;
  stockState: "out" | "low" | "no-sales" | "healthy" | "unknown" | "historical";
};

const DAY = 86400000;
export function periodLength(period: SalesPeriod) {
  if (period.error || !period.from || !period.to) return 0;
  return Math.max(0, Math.round((Date.parse(period.to) - Date.parse(period.from)) / DAY) + 1);
}

export function priorPeriod(period: SalesPeriod): SalesPeriod {
  const days = periodLength(period);
  if (!days) return { from: "", to: "", error: "missing" };
  const start = Date.parse(period.from);
  return {
    from: new Date(start - days * DAY).toISOString().slice(0, 10),
    to: new Date(start - DAY).toISOString().slice(0, 10),
    error: null,
  };
}

export function rollingPeriod(days: number, now = new Date()): SalesPeriod {
  const to = salesDay(now)!;
  return {
    from: new Date(Date.parse(to) - (days - 1) * DAY).toISOString().slice(0, 10),
    to,
    error: null,
  };
}

function addKnown(a: number | null, b: number | null) {
  return a === null || b === null ? null : a + b;
}

export function sumKnown<T>(rows: T[], get: (row: T) => number | null): number | null {
  return rows.reduce<number | null>((sum, row) => addKnown(sum, get(row)), 0);
}

// The selected company's warehouse membership is the only source of ownership.
// Inventory follows its current warehouse; sales and returns keep the historical warehouse.
// Historical cost is estimated with the current cost from the SAME company, never the other company.
export function buildBusinessInsights({
  inventory,
  sales,
  returns,
  warehouses,
  companyId,
  period,
  selectedWarehouse = "",
  lowDays = 14,
}: {
  inventory: InsightInventory[];
  sales: Sale[];
  returns: ReportReturn[];
  warehouses: Warehouse[];
  companyId: string;
  period: SalesPeriod;
  selectedWarehouse?: string;
  lowDays?: number;
}) {
  const owners = new Map(warehouses.map((w) => [w.warehouse_id, w.business_id]));
  const allowed = (warehouse: string) =>
    owners.get(warehouse) === companyId && (!selectedWarehouse || warehouse === selectedWarehouse);
  const costs = new Map<string, number | null>();
  for (const p of inventory) {
    if (p.productId && owners.get(p.warehouse) === companyId) {
      if (!costs.has(p.productId)) costs.set(p.productId, p.cost);
      else if (costs.get(p.productId) !== p.cost) costs.set(p.productId, null);
    }
  }
  const rows = new Map<string, InsightRow>();
  function get(productId: string, name: string, warehouse: string, legacy: string) {
    const id = productId.trim();
    const key = JSON.stringify([warehouse, id || legacy]);
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        productId: id,
        name: name || id || "منتج غير معروف",
        barcode: "",
        warehouse,
        inventory: null,
        unitCost: costs.get(id) ?? null,
        sold: 0,
        sales: 0,
        returned: 0,
        refunds: 0,
        previousSold: 0,
        previousSales: 0,
        previousRefunds: 0,
        netUnits: 0,
        netRevenue: 0,
        previousNetRevenue: 0,
        cogs: 0,
        profit: 0,
        margin: null,
        averagePrice: null,
        returnRate: null,
        stockValue: null,
        coverDays: null,
        stockState: "historical",
      };
      rows.set(key, row);
    }
    return row;
  }
  let unassignedSales = 0,
    unassignedReturns = 0,
    unassignedInventory = 0;
  if (period.error || !periodLength(period))
    return { rows: [], unassignedSales, unassignedReturns, unassignedInventory };
  const previous = priorPeriod(period);
  for (const p of inventory) {
    if (!owners.get(p.warehouse)) unassignedInventory++;
    if (!allowed(p.warehouse)) continue;
    const row = get(p.productId, p.name, p.warehouse, "inventory");
    row.inventory = p;
    row.name = p.name || row.name;
    row.barcode = p.barcode;
  }
  for (const s of sales) {
    const current = inReportPeriod(s.sale_date, period);
    const prev = inReportPeriod(s.sale_date, previous);
    if (!current && !prev) continue;
    if (!owners.get(s.warehouse) && current) unassignedSales++;
    if (!allowed(s.warehouse)) continue;
    const row = get(s.product_id, s.product_name, s.warehouse, "sale:" + s.sale_id);
    if (current) {
      row.sold += s.qty;
      row.sales += s.total;
    } else {
      row.previousSold += s.qty;
      row.previousSales += s.total;
    }
  }
  for (const r of returns) {
    const current = inReportPeriod(r.date, period);
    const prev = inReportPeriod(r.date, previous);
    if (!current && !prev) continue;
    if (!owners.get(r.warehouse) && current) unassignedReturns++;
    if (!allowed(r.warehouse)) continue;
    const row = get(r.product_id, r.product_name, r.warehouse, "return:" + r.id);
    if (current) {
      row.returned = addKnown(row.returned, r.qty);
      row.refunds = addKnown(row.refunds, r.value);
    } else row.previousRefunds = addKnown(row.previousRefunds, r.value);
  }
  const days = periodLength(period);
  for (const r of rows.values()) {
    r.netUnits = r.returned === null ? null : r.sold - r.returned;
    r.netRevenue = r.refunds === null ? null : r.sales - r.refunds;
    r.previousNetRevenue = r.previousRefunds === null ? null : r.previousSales - r.previousRefunds;
    r.cogs =
      r.netUnits === 0
        ? 0
        : r.unitCost === null || r.netUnits === null
          ? null
          : r.unitCost * r.netUnits;
    r.profit = r.netRevenue === null || r.cogs === null ? null : r.netRevenue - r.cogs;
    r.margin =
      r.profit === null || r.netRevenue === null || r.netRevenue <= 0
        ? null
        : (r.profit / r.netRevenue) * 100;
    r.averagePrice = r.sold > 0 ? r.sales / r.sold : null;
    r.returnRate = r.sold > 0 && r.returned !== null ? (100 * r.returned) / r.sold : null;
    if (!r.inventory) continue;
    const stock = r.inventory.stock;
    r.stockValue =
      stock === 0 ? 0 : stock === null || r.unitCost === null ? null : stock * r.unitCost;
    r.coverDays = stock !== null && r.sold > 0 ? (stock * days) / r.sold : null;
    r.stockState =
      stock === null
        ? "unknown"
        : stock === 0
          ? "out"
          : r.sold === 0
            ? "no-sales"
            : r.coverDays !== null && r.coverDays <= lowDays
              ? "low"
              : "healthy";
  }
  return { rows: [...rows.values()], unassignedSales, unassignedReturns, unassignedInventory };
}

export type PriceScenario = {
  commission: number;
  ads: number;
  shipping: number;
  packaging: number;
  target: number;
};
export function parseScenario(values: Record<keyof PriceScenario, string>): PriceScenario | null {
  const commission = reportAmount(values.commission),
    ads = reportAmount(values.ads),
    shipping = reportAmount(values.shipping),
    packaging = reportAmount(values.packaging),
    target = reportAmount(values.target);
  if (
    commission === null ||
    ads === null ||
    shipping === null ||
    packaging === null ||
    target === null ||
    commission + ads + target >= 100
  )
    return null;
  return { commission, ads, shipping, packaging, target };
}

export function priceScenario(row: InsightRow, scenario: PriceScenario | null) {
  const empty = { periodProfit: null, unitProfit: null, breakEven: null, targetPrice: null };
  if (!scenario) return empty;
  const rate = (scenario.commission + scenario.ads) / 100;
  const fixed = scenario.shipping + scenario.packaging;
  const denom = 1 - rate - scenario.target / 100;
  if (denom <= 0 || rate < 0 || fixed < 0) return empty;
  const currentPrice = row.inventory?.sellingPrice ?? null;
  const unitCost = row.unitCost;
  const ceilMoney = (v: number) => Math.ceil((v - 1e-9) * 100) / 100;
  return {
    // Shipping and packaging charged on gross units, not net units.
    // This is a simulation, not a settlement. Return-specific fees aren't known.
    periodProfit:
      row.profit === null || row.netRevenue === null || row.netRevenue < 0
        ? null
        : row.profit - row.netRevenue * rate - row.sold * fixed,
    unitProfit:
      currentPrice === null || unitCost === null
        ? null
        : currentPrice * (1 - rate) - unitCost - fixed,
    breakEven: unitCost === null ? null : ceilMoney((unitCost + fixed) / (1 - rate)),
    targetPrice: unitCost === null ? null : ceilMoney((unitCost + fixed) / denom),
  };
}

export function summarizeInsights(rows: InsightRow[], scenario: PriceScenario | null) {
  const stockRows = rows.filter((r) => r.inventory);
  return {
    sold: rows.reduce((sum, r) => sum + r.sold, 0),
    returned: sumKnown(rows, (r) => r.returned),
    netUnits: sumKnown(rows, (r) => r.netUnits),
    netRevenue: sumKnown(rows, (r) => r.netRevenue),
    previousNetRevenue: sumKnown(rows, (r) => r.previousNetRevenue),
    cogs: sumKnown(rows, (r) => r.cogs),
    profit: sumKnown(rows, (r) => r.profit),
    estimatedProfit: scenario
      ? sumKnown(rows, (r) => priceScenario(r, scenario).periodProfit)
      : null,
    stockValue: sumKnown(stockRows, (r) => r.stockValue),
    noSalesValue: sumKnown(
      stockRows.filter((r) => r.stockState === "no-sales"),
      (r) => r.stockValue,
    ),
    low: stockRows.filter((r) => r.stockState === "low").length,
    out: stockRows.filter((r) => r.stockState === "out" && r.sold > 0).length,
    noSales: stockRows.filter((r) => r.stockState === "no-sales").length,
    incomplete: rows.filter(
      (r) =>
        r.profit === null || (r.inventory && (r.stockValue === null || r.stockState === "unknown")),
    ).length,
  };
}

// Export text safely even if a product name begins with a spreadsheet formula.
export function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number")
    return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "";
  const safe = /^\s*[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}
