# Business insights (2027-01-01)

## Goal and research
Build a distinct SODFA-native reporting workflow, not a clone of another UI.
- Amazon Profit Analytics: SKU-level revenues, charges and seller-provided costs; actual report fields depend on exports and provider.
- sellerboard: drilling down to product economics and relating PPC/ACOS to product profit.
- Zoho Inventory: sales by item, warehouse inventory, reorder levels and movement reports.

References:
- https://sellercentral.amazon.com/help/hub/reference/external/G8CXLSH94WNPB9R4
- https://sellerboard.com/help/2-2-1-ppc-dashboard
- https://www.zoho.com/us/inventory/help/reports/sales-reports.html
- https://www.zoho.com/us/inventory/help/reports/inventory-reports.html

## Implemented
New read-only route /insights ("تحليل الأعمال"). Uses the existing auth/AppShell, company selector and warehouse membership. Date draft and explicit Apply, default trailing 30 Cairo calendar days, equal preceding-period comparison. Company switch retains applied dates but resets warehouse and fee assumptions. No writes, no migrations, no deployment.

- Product/warehouse-grain sales, recorded normal returns, net units/revenue and current-cost COGS, gross profit, margin, weighted sale price, return-to-sales-period ratio and previous net revenue.
- Current stock units/value, stock with no sales during selected period, stockout with recent sales, estimated cover assuming historical gross daily sales velocity and adjustable 7/14/30-day threshold.
- Independent non-persistent fee and pricing scenario. Enter all five inputs: commission % of net revenue, ads % of net revenue (not ACOS), shipping and packaging per gross sold unit, target contribution margin. period simulated contribution = gross profit - percentage charges on net revenue - per-unit charges on gross units. Per-unit break-even = (current cost + fixed charges)/(1 - rates); target = (current cost + fixed charges)/(1 - rates - target margin). Round required price upward to the nearest cent.
- Actual listed price, weighted actual sale price, modeled contribution, break-even, target price and gap. No price changes.
- Company/warehouse summaries, search, status filters, sorting/paging, UTF-8 CSV export of filtered detail with dates, assumptions, and formula-injection protection.
- All lightweight paginated reads exclude image payloads for inventory and returns. Historical records scoped by their recorded warehouse, current inventory by its current warehouse. Cost obtained only from current data in same company; missing/ambiguous costs not treated as zero. Unknown ownership excluded with notice. API failure hides calculations. Existing sales/transactions/report untouched except new nav link.

## Interpretation limits
Current cost is not historical snapshot cost. Current stock is not stock at the end of a historical period. Days of cover is a heuristic, not stock age, forecast, or a purchase instruction. Returns in period can relate to older sales; damage and expenses remain separate in existing sales report. Amazon settlements, ad-campaign files, actual per-SKU fees, shipping and order IDs have not been imported. The scenario is not real net profit and must not be deducted from recorded expenses again. No automatic prices/ads/order changes.

## Follow-on roadmap (requires actual files and approval before any schema change)
1. Amazon reconciliation: obtain full financial CSV and SKU/ASIN mapping, validate account/channel and date basis, deduplicate imports and preview unmatched rows, reconcile actual gross sales/returns/charges with order IDs and existing stock records, do not double deduct recorded transactions.
2. Historical cost snapshots and product movement ledger: backup/branch, add immutable sale-time cost and stock movement events on new transactions, leave older unknown history clearly marked. No synthetic backfill.
3. Actual per SKU profitability, minimum viable order price, product-level PPC metrics; import attributed sales and spend from actual campaign/search-term exports; separate ACOS, TACOS, and cost per order.
4. Financial budgeting/cash flow and scheduled month closing: classify business vs withdrawal, payroll/payables, prevent supplier double-counting, validate reports with owner. Stock reorder rules by supplier lead time and safety stock; stock audit adjustments with explicit confirmation.

## Test instructions
Use the same mocked browser harness and fake auth/data endpoint as the existing sales tests. Run bundled node tests for tests/sodfa-business-insights.test.ts and tests/sodfa-sales-report.test.ts, then tests/sodfa-sales-report-ui.py against local dev server only; npm run build. No real mutations. Existing whole-project TypeScript diagnostics predate this change; compare baseline before interpreting them.
