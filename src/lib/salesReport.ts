import type { Sale, Warehouse } from "./api";
import type { RangeKey } from "./dates";

// Date-only database fields already represent calendar dates; don't shift them
// through UTC. For historical created_at fallbacks, use Egypt's business day.
const cairoDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function salesDay(value: string | Date): string | null {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return validDay(value) ? value : null;
  }
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = cairoDate.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export type SalesPeriod = { from: string; to: string; error: "missing" | "order" | null };

export function resolveSalesPeriod(
  range: RangeKey,
  from = "",
  to = "",
  now = new Date(),
): SalesPeriod {
  const today = salesDay(now)!;
  if (range === "custom") {
    return {
      from,
      to,
      error: !validDay(from) || !validDay(to) ? "missing" : from > to ? "order" : null,
    };
  }
  if (range === "all") return { from: "", to: "", error: null };
  let start = today;
  if (range === "month") start = today.slice(0, 7) + "-01";
  if (range === "year") start = today.slice(0, 4) + "-01-01";
  if (range === "week") {
    const date = new Date(today + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() - 6);
    start = date.toISOString().slice(0, 10);
  }
  return { from: start, to: today, error: null };
}

export function filterReportSales(sales: Sale[], period: SalesPeriod, warehouse: string, allWarehouses: string) {
  if (period.error) return [];
  return sales.filter((sale) => {
    if (warehouse !== allWarehouses && sale.warehouse !== warehouse) return false;
    if (!period.from && !period.to) return true;
    const day = salesDay(sale.sale_date);
    return day !== null && day >= period.from && day <= period.to;
  });
}

// A sale belongs to the company of its recorded warehouse, not the product's
// current warehouse. Never infer ownership from a name or an unknown ID.
export function scopeSalesByCompany(sales: Sale[], warehouses: Warehouse[], companyId: string) {
  const byWarehouse = new Map(warehouses.map(w => [w.warehouse_id, w.business_id]));
  const companySales: Sale[] = [];
  const unassignedSales: Sale[] = [];
  for (const sale of sales) {
    const owner = byWarehouse.get(sale.warehouse);
    if (!owner) unassignedSales.push(sale);
    else if (owner === companyId) companySales.push(sale);
  }
  return { companySales, unassignedSales };
}

export type SalesCostBasis = { product_id: string; unit_cost: number | null };
export type SalesCostMap = ReadonlyMap<string, number>;

export function makeSalesCostMap(rows: SalesCostBasis[]): SalesCostMap {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.product_id && row.unit_cost !== null && Number.isFinite(row.unit_cost) && row.unit_cost >= 0) {
      map.set(row.product_id, row.unit_cost);
    }
  }
  return map;
}

export function saleUnitCost(sale: Pick<Sale, "product_id">, costs: SalesCostMap): number | null {
  return costs.get(sale.product_id.trim()) ?? null;
}

export type SalesReportProduct = {
  key: string;
  productId: string;
  productName: string;
  qty: number;
  totalSales: number;
  unitCost: number | null;
  totalCost: number | null;
  averageSalePrice: number | null;
};

export function summarizeSalesReport(sales: Sale[], costs: SalesCostMap) {
  let totalQty = 0;
  let totalSales = 0;
  let knownCost = 0;
  let missingCostQty = 0;
  let missingCostRows = 0;
  const products = new Map<string, SalesReportProduct>();

  for (const sale of sales) {
    const qty = sale.qty;
    const unitCost = saleUnitCost(sale, costs);
    const cost = unitCost === null ? null : unitCost * qty;
    totalQty += qty;
    totalSales += sale.total;
    if (cost === null) {
      missingCostQty += qty;
      missingCostRows++;
    } else {
      knownCost += cost;
    }

    const productId = sale.product_id.trim();
    // Never guess a historical product's identity or cost from its name.
    const key = productId ? `product:${productId}` : `legacy:${sale.sale_id}`;
    let product = products.get(key);
    if (!product) {
      product = {
        key,
        productId,
        productName: sale.product_name || "منتج غير معروف",
        qty: 0,
        totalSales: 0,
        unitCost,
        totalCost: unitCost === null ? null : 0,
        averageSalePrice: null,
      };
      products.set(key, product);
    }
    product.qty += qty;
    product.totalSales += sale.total;
    if (product.totalCost !== null && cost !== null) product.totalCost += cost;
  }

  const soldProducts = Array.from(products.values()).map((product) => ({
    ...product,
    // Weighted by quantities, not the first sale or today's selling price.
    averageSalePrice: product.qty > 0 ? product.totalSales / product.qty : null,
  })).sort((a, b) => b.qty - a.qty || a.productName.localeCompare(b.productName));

  return {
    totalQty,
    totalSales,
    knownCost,
    missingCostQty,
    missingCostRows,
    totalCost: missingCostRows === 0 ? knownCost : null,
    transactions: sales.length,
    averageSale: sales.length ? totalSales / sales.length : 0,
    soldProducts,
  };
}

export type SalesReportStats = ReturnType<typeof summarizeSalesReport>;
