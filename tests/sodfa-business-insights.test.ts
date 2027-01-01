import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildBusinessInsights,
  csvCell,
  parseScenario,
  priceScenario,
  priorPeriod,
  rollingPeriod,
  summarizeInsights,
  type InsightInventory,
} from "../src/lib/businessInsights";
import type { Sale, Warehouse } from "../src/lib/api";
import type { ReportReturn } from "../src/lib/profitReport";

const warehouses: Warehouse[] = [
  { warehouse_id: "S", warehouse_name: "SODFA", business_id: "s" },
  { warehouse_id: "OLD", warehouse_name: "Old", business_id: "s", active: false },
  { warehouse_id: "M", warehouse_name: "MIMI", business_id: "m" },
];
const product = (
  productId: string,
  warehouse: string,
  cost: number | null,
  stock: number | null,
  sellingPrice: number | null = 100,
): InsightInventory => ({
  productId,
  warehouse,
  cost,
  stock,
  sellingPrice,
  name: productId,
  barcode: productId,
});
const sale = (
  id: string,
  product_id: string,
  warehouse: string,
  sale_date: string,
  qty: number,
  price: number,
): Sale => ({
  sale_id: id,
  product_id,
  warehouse,
  sale_date,
  qty,
  price,
  total: qty * price,
  barcode: product_id,
  product_name: product_id,
  sale_time: "12:00",
});
const ret = (
  id: string,
  product_id: string,
  warehouse: string,
  date: string,
  qty: number | null,
  value: number | null,
): ReportReturn => ({ id, product_id, product_name: product_id, warehouse, date, qty, value });
const period = { from: "2026-12-02", to: "2026-12-31", error: null } as const;

test("inclusive Cairo period and equal previous period", () => {
  assert.deepEqual(rollingPeriod(30, new Date("2026-12-31T21:30:00Z")), period);
  assert.deepEqual(priorPeriod(period), { from: "2026-11-02", to: "2026-12-01", error: null });
});

test("company scoping, current inventory, previous sales and independent returns", () => {
  const model = buildBusinessInsights({
    companyId: "s",
    warehouses,
    period,
    inventory: [
      product("a", "S", 40, 6),
      product("b", "OLD", 10, 20),
      product("m", "M", 1, 9),
      product("unowned", "?", 1, 99),
    ],
    sales: [
      sale("1", "a", "S", "2026-12-02", 2, 100),
      sale("2", "a", "S", "2026-12-31", 3, 120),
      sale("old", "a", "S", "2026-12-01", 1, 80),
      sale("other", "m", "M", "2026-12-03", 100, 999),
      sale("unassigned", "x", "?", "2026-12-03", 100, 999),
      sale("past-warehouse", "b", "OLD", "2026-12-03", 1, 30),
    ],
    returns: [
      ret("r", "a", "S", "2026-12-03", 1, 100),
      ret("prior", "a", "S", "2026-11-03", 1, 10),
      ret("unowned", "a", "?", "2026-12-03", 10, 10),
    ],
  });
  const a = model.rows.find((r) => r.productId === "a")!;
  assert.equal(a.netRevenue, 460);
  assert.equal(a.netUnits, 4);
  assert.equal(a.cogs, 160);
  assert.equal(a.profit, 300);
  assert.equal(a.averagePrice, 112);
  assert.equal(a.previousNetRevenue, 70);
  assert.equal(a.returnRate, 20);
  assert.equal(a.coverDays, 36);
  assert.equal(a.stockState, "healthy");
  assert.deepEqual(model.rows.map((r) => r.productId).sort(), ["a", "b"]);
  assert.equal(model.unassignedSales, 1);
  assert.equal(model.unassignedReturns, 1);
  assert.equal(model.unassignedInventory, 1);
  assert.equal(summarizeInsights(model.rows, null).netRevenue, 490);
});

test("unknown costs, returns and stock do not become zero; no cross-company cost lookup", () => {
  const model = buildBusinessInsights({
    companyId: "s",
    warehouses,
    period,
    inventory: [
      product("moved", "M", 15, 9),
      product("missing", "S", null, null),
      product("free", "S", 0, 5),
    ],
    sales: [
      sale("m", "moved", "S", "2026-12-03", 1, 100),
      sale("f", "free", "S", "2026-12-03", 1, 20),
    ],
    returns: [ret("r", "missing", "S", "2026-12-03", null, null)],
  });
  const row = model.rows.find((r) => r.productId === "moved")!;
  assert.equal(row.unitCost, null);
  assert.equal(row.profit, null);
  assert.equal(row.inventory, null);
  const summary = summarizeInsights(model.rows, null);
  assert.equal(summary.netRevenue, null);
  assert.equal(summary.cogs, null);
  assert.equal(summary.stockValue, null);
  assert.equal(model.rows.find((r) => r.productId === "free")!.profit, 20);
});

test("warehouse selection keeps historical membership and moved stock separate", () => {
  const model = buildBusinessInsights({
    companyId: "s",
    warehouses,
    period,
    selectedWarehouse: "OLD",
    inventory: [product("a", "S", 10, 2)],
    sales: [sale("1", "a", "OLD", "2026-12-03", 3, 30), sale("2", "a", "S", "2026-12-03", 3, 50)],
    returns: [],
  });
  assert.equal(model.rows.length, 1);
  assert.equal(model.rows[0]!.stockState, "historical");
  assert.equal(model.rows[0]!.profit, 60);
  assert.equal(model.rows[0]!.stockValue, null);
});

test("stock alerts use gross velocity; no-sales inventory value is not stock age", () => {
  const model = buildBusinessInsights({
    companyId: "s",
    warehouses,
    period,
    inventory: [
      product("low", "S", 10, 1),
      product("out", "S", 20, 0),
      product("idle", "S", 15, 3),
    ],
    sales: [sale("l", "low", "S", "2026-12-03", 6, 30), sale("o", "out", "S", "2026-12-03", 2, 50)],
    returns: [],
  });
  const summary = summarizeInsights(model.rows, null);
  assert.equal(summary.low, 1);
  assert.equal(summary.out, 1);
  assert.equal(summary.noSales, 1);
  assert.equal(summary.noSalesValue, 45);
  assert.equal(summary.stockValue, 55);
});

test("fee simulation requires explicit valid inputs and uses gross shipping units", () => {
  const model = buildBusinessInsights({
    companyId: "s",
    warehouses,
    period,
    inventory: [product("a", "S", 40, 20, 123)],
    sales: [sale("1", "a", "S", "2026-12-03", 2, 100)],
    returns: [ret("r", "a", "S", "2026-12-03", 1, 100)],
  });
  const row = model.rows[0]!;
  assert.equal(priceScenario(row, null).targetPrice, null);
  assert.equal(
    parseScenario({ commission: "", ads: "0", shipping: "0", packaging: "0", target: "15" }),
    null,
  );
  assert.equal(
    parseScenario({ commission: "80", ads: "10", shipping: "0", packaging: "0", target: "10" }),
    null,
  );
  const scenario = parseScenario({
    commission: "16",
    ads: "14",
    shipping: "20",
    packaging: "5",
    target: "15",
  })!;
  const calc = priceScenario(row, scenario);
  assert.equal(calc.periodProfit, -20);
  assert.equal(calc.breakEven, 92.86);
  assert.equal(calc.targetPrice, 118.19);
  assert.ok(Math.abs(calc.unitProfit! - 21.1) < 0.0001);
  assert.equal(row.profit, 60);
  assert.equal(csvCell("=SUM(A1:A2)"), '"\'=SUM(A1:A2)"');
  assert.equal(csvCell(-20), "-20");
  assert.equal(csvCell(null), "");
});
