import assert from "node:assert/strict";
import test from "node:test";
import { filterReportSales, makeSalesCostMap, resolveSalesPeriod, salesDay, scopeSalesByCompany, summarizeSalesReport } from "../src/lib/salesReport";
import type { Sale } from "../src/lib/api";

const sale = (id: string, product: string, date: string, qty: number, price: number, warehouse = "W1"): Sale => ({
  sale_id: id, product_id: product, product_name: product || "legacy", sale_date: date,
  qty, price, total: qty * price, warehouse, barcode: "", sale_time: "",
});

test("custom calendar range includes start and end, single day, and rejects unknown dates", () => {
  const sales = [
    sale("before", "P", "2026-12-09", 1, 10),
    sale("start", "P", "2026-12-10", 1, 10),
    sale("end", "P", "2026-12-11", 1, 10),
    sale("next", "P", "2026-12-12", 1, 10),
    sale("egypt-end", "P", "2026-12-11T21:59:59.999Z", 1, 10),
    sale("egypt-next", "P", "2026-12-11T22:00:00Z", 1, 10),
    sale("unknown", "P", "", 1, 10),
  ];
  assert.deepEqual(filterReportSales(sales, resolveSalesPeriod("custom", "2026-12-10", "2026-12-11"), "all", "all").map(s => s.sale_id), ["start", "end", "egypt-end"]);
  assert.deepEqual(filterReportSales(sales, resolveSalesPeriod("custom", "2026-12-10", "2026-12-10"), "all", "all").map(s => s.sale_id), ["start"]);
  assert.equal(filterReportSales(sales, resolveSalesPeriod("all"), "all", "all").length, 7);
  assert.equal(resolveSalesPeriod("custom", "2026-12-12", "2026-12-10").error, "order");
  assert.equal(resolveSalesPeriod("custom", "", "2026-12-10").error, "missing");
  assert.equal(resolveSalesPeriod("custom", "2026-02-30", "2026-03-01").error, "missing");
  assert.equal(filterReportSales(sales, resolveSalesPeriod("custom", "", "2026-12-10"), "all", "all").length, 0);
});

test("Cairo date presets work on midnight, month/year changes and week spanning year", () => {
  const now = new Date("2026-12-31T22:10:00Z");
  assert.equal(salesDay(now), "2027-01-01");
  assert.deepEqual(resolveSalesPeriod("today", "", "", now), { from: "2027-01-01", to: "2027-01-01", error: null });
  assert.deepEqual(resolveSalesPeriod("week", "", "", now), { from: "2026-12-26", to: "2027-01-01", error: null });
  assert.deepEqual(resolveSalesPeriod("month", "", "", now), { from: "2027-01-01", to: "2027-01-01", error: null });
  assert.deepEqual(resolveSalesPeriod("year", "", "", now), { from: "2027-01-01", to: "2027-01-01", error: null });
});

test("quantity-weighted sales, actual recorded totals, zero cost, missing cost and warehouse filters", () => {
  const sales = [
    sale("a", "P1", "2026-12-10", 2, 100),
    sale("b", "P1", "2026-12-11", 3, 120),
    sale("c", "P2", "2026-12-11", 4, 50),
    sale("d", "P3", "2026-12-11", 1, 20),
    sale("w2", "P1", "2026-12-11", 10, 500, "W2"),
  ];
  const costs = makeSalesCostMap([{ product_id: "P1", unit_cost: 40 }, { product_id: "P2", unit_cost: 0 }, { product_id: "P3", unit_cost: null }]);
  const scoped = filterReportSales(sales, resolveSalesPeriod("custom", "2026-12-10", "2026-12-11"), "W1", "all");
  const stats = summarizeSalesReport(scoped, costs);
  assert.equal(stats.totalQty, 10);
  assert.equal(stats.totalSales, 780);
  assert.equal(stats.knownCost, 200);
  assert.equal(stats.totalCost, null);
  assert.equal(stats.missingCostQty, 1);
  assert.equal(stats.soldProducts[0].averageSalePrice, 112);
  assert.equal(stats.soldProducts[0].totalCost, 200);
  assert.equal(stats.soldProducts[1].totalCost, 0);
  assert.equal(stats.soldProducts[2].totalCost, null);
  assert.equal(summarizeSalesReport(scoped.slice(0, 3), costs).totalCost, 200);
});

test("all products without a 12-row cap; unlinked or same-name products never acquire guessed cost", () => {
  const sales = Array.from({ length: 15 }, (_, i) => ({ ...sale(String(i), "P" + i, "2026-12-10", 1, 12), product_name: "Same name" }));
  sales.push({ ...sale("legacy", "", "2026-12-10", 1, 10), product_name: "Same name" });
  const report = summarizeSalesReport(sales, makeSalesCostMap([{ product_id: "P1", unit_cost: 5 }]));
  assert.equal(report.soldProducts.length, 16);
  assert.equal(report.missingCostQty, 15);
  assert.equal(report.knownCost, 5);
});

test("company ownership follows the recorded sale warehouse, including inactive warehouses; unknown ownership is not guessed", () => {
  const rows = [
    sale("sodfa", "P1", "2026-12-10", 2, 100, "W1"),
    sale("mimi", "P1", "2026-12-10", 3, 50, "W2"),
    sale("inactive", "P3", "2026-12-10", 4, 20, "W3"),
    sale("orphan", "P1", "2026-12-10", 20, 10, "removed"),
    sale("unassigned", "P1", "2026-12-10", 20, 10, "W4"),
  ];
  const warehouses = [
    { warehouse_id: "W1", warehouse_name: "Same name", business_id: "SODFA", active: true },
    { warehouse_id: "W2", warehouse_name: "Same name", business_id: "MEME", active: true },
    { warehouse_id: "W3", warehouse_name: "Old Mimi", business_id: "MEME", active: false },
    { warehouse_id: "W4", warehouse_name: "Unassigned", business_id: null },
  ];
  const sodfa = scopeSalesByCompany(rows, warehouses, "SODFA");
  const mimi = scopeSalesByCompany(rows, warehouses, "MEME");
  assert.deepEqual(sodfa.companySales.map(s => s.sale_id), ["sodfa"]);
  assert.deepEqual(mimi.companySales.map(s => s.sale_id), ["mimi", "inactive"]);
  assert.deepEqual(sodfa.unassignedSales.map(s => s.sale_id), ["orphan", "unassigned"]);
  assert.equal(scopeSalesByCompany(rows, warehouses, "missing-company").companySales.length, 0);
  const period = resolveSalesPeriod("custom", "2026-12-10", "2026-12-10");
  assert.equal(filterReportSales(sodfa.companySales, period, "W2", "all").length, 0);
  const costs = makeSalesCostMap([{ product_id: "P1", unit_cost: 40 }, { product_id: "P3", unit_cost: 5 }]);
  const stats = summarizeSalesReport(filterReportSales(mimi.companySales, period, "all", "all"), costs);
  assert.deepEqual([stats.totalQty, stats.totalCost, stats.totalSales], [7, 140, 230]);
});

import { calculateNetReport, classifyReportExpense, reportExpenseLines, scopeReturnRows, summarizeDamage, summarizeExpenseSelection, summarizeNormalReturns, type ReportReturn, type ReportExpense } from "../src/lib/profitReport";

test("net report reverses normal return revenue and current inventory cost, with company, date and warehouse filters", () => {
  const period = resolveSalesPeriod("custom", "2026-12-10", "2026-12-11");
  const warehouses = [
    { warehouse_id: "W1", warehouse_name: "SODFA", business_id: "SODFA" },
    { warehouse_id: "W2", warehouse_name: "MEME", business_id: "MEME", active: false },
  ];
  const returns: ReportReturn[] = [
    { id: "r1", product_id: "P", product_name: "P", warehouse: "W1", date: "2026-12-11", qty: 2, value: 150 },
    { id: "r2", product_id: "P", product_name: "P", warehouse: "W2", date: "2026-12-11", qty: 8, value: 800 },
    { id: "r3", product_id: "P", product_name: "P", warehouse: "W1", date: "2026-12-12", qty: 3, value: 100 },
    { id: "r4", product_id: "P", product_name: "P", warehouse: "unknown", date: "2026-12-11", qty: 3, value: 100 },
  ];
  const scoped = scopeReturnRows(returns, warehouses, "SODFA", period, "all", "all");
  assert.deepEqual(scoped.rows.map(r => r.id), ["r1"]);
  assert.equal(scoped.unassigned, 1);
  assert.equal(scopeReturnRows(returns, warehouses, "SODFA", period, "W2", "all").rows.length, 0);
  assert.equal(scopeReturnRows(returns, warehouses, "MEME", period, "all", "all").rows.length, 1);
  const costs = makeSalesCostMap([{ product_id: "P", unit_cost: 40 }]);
  const sales = summarizeSalesReport([sale("s1", "P", "2026-12-10", 5, 100)], costs);
  const stats = summarizeNormalReturns(scoped.rows, costs);
  assert.deepEqual(calculateNetReport(sales, stats, true), { netQuantity: 3, netRevenue: 350, netCost: 120, grossProfit: 230 });
  assert.equal(calculateNetReport(sales, stats, false).grossProfit, null);
  assert.equal(calculateNetReport(sales, summarizeNormalReturns([{ ...returns[0], product_id: "missing" }], costs), true).grossProfit, null);
  assert.equal(calculateNetReport(sales, summarizeNormalReturns([{ ...returns[0], value: null }], costs), true).netRevenue, null);
});

test("completed EGP company expenses are individually opt-in; supplier payments and person payments never automatically deducted", () => {
  const row = (id: string, description: string, amount: number, companyId = "SODFA", owner = "", status = "completed", date = "2026-12-11T20:00:00Z", currency = "EGP"): ReportExpense =>
    ({ id, companyId, date, amount, description, owner, status, currency });
  const rows = [
    row("m", "محمد", 30), row("h", "حسام & كريم", 20),
    row("v", "دفعة", 40, "SODFA", "MEME"), row("p", "مواد تغليف", 10),
    row("salary", "راتب", 22), row("other-company", "محمد", 999, "MEME"),
    row("pending", "راتب", 30, "SODFA", "", "pending"),
    row("tomorrow", "راتب", 30, "SODFA", "", "completed", "2026-12-11T22:00:00Z"),
    row("usd", "راتب", 10, "SODFA", "", "completed", "2026-12-11T21:00:00Z", "USD"),
  ];
  const scope = reportExpenseLines(rows, "SODFA", resolveSalesPeriod("custom", "2026-12-10", "2026-12-11"));
  assert.equal(scope.lines.length, 5);
  assert.equal(scope.pending, 1);
  assert.equal(scope.invalid, 1);
  assert.equal(classifyReportExpense(rows[1]), "person");
  assert.equal(classifyReportExpense(rows[2]), "supplier");
  assert.equal(classifyReportExpense(rows[4]), "salary");
  assert.equal(summarizeExpenseSelection(scope.lines, new Set()).amount, 0);
  assert.deepEqual(summarizeExpenseSelection(scope.lines, new Set(["m", "v", "other-company", "pending"])),
    { amount: 70, total: 122, salaryAndPeople: 30, supplier: 40, count: 2, supplierCount: 1 });
});

test("damaged return and finalized compensation are reported separately, without treating pending compensation as realized", () => {
  assert.deepEqual(summarizeDamage([
    { id: "d1", warehouse: "W1", date: "2026-12-11", qty: 2, value: 100, compensationStatus: "partial", compensation: 35 },
    { id: "d2", warehouse: "W1", date: "2026-12-11", qty: 3, value: 100, compensationStatus: "pending", compensation: 60 },
  ]), { count: 2, qty: 5, value: 200, compensation: 35, pending: 1 });
});
