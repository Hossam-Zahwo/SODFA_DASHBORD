# Sales report — local-only update, 2027-01-01

- Base: local commit `8b16693` (the prior unpublished damaged-image / expense-classification work).
- No deployment, GitHub push, database migration, or production data mutation.
- Custom period now uses explicit from/to dates near the top of the page, starts with this month's dates, validates both inputs, includes both days, updates automatically, displays the active period and number of sale records. Egyptian calendar days are used for timestamp fallbacks.
- Report and history use the same filtered sales and existing warehouse selector. Read all sales pages in stable order, rather than relying on the default REST page. Report includes every sold product, not just the previous top 12; imports and legacy sales remain included.
- Report shows per-product quantity, current purchase price, quantity-weighted recorded selling price, estimated total cost and recorded sale total. Individual history lines show the actual sale unit price and total alongside estimated cost. Grand totals follow the same filtered set. Desktop table and mobile cards use the same calculations.
- Read-only inspection of the existing Neon schema confirmed that sales store sale prices and sale totals but have no purchase-price-at-sale field. Costs are from the current inventory by exact product ID (no name guesses); absent cost is unavailable, not zero, and incomplete totals are marked partial. No historical cost is invented. A future historical cost snapshot would need its own migration; it is not part of this update.
- Unit tests: `./node_modules/.bin/esbuild tests/sodfa-sales-report.test.ts --bundle --platform=node --format=esm --outfile=/tmp/sodfa-sales-report-tests.mjs && node --test /tmp/sodfa-sales-report-tests.mjs`.
- UI test: `CHROMIUM_PATH=/path/to/chromium python tests/sodfa-sales-report-ui.py`, with the local dev server using the fake mock auth/rest variables described in the previous QA document. It blocks external traffic and rejects writes. Fixture includes over 500 sale records to verify pagination, different recorded prices, 16 products, a missing cost, invalid dates and warehouse selection, mobile cards, and a simulated failed cost query.
- Existing project-wide TypeScript diagnostics are unrelated to this update; production build is the applicable local smoke check.

- Production release preparation: this sales patch is reapplied to the published `db2b1f0` auth baseline; the independent damaged-return/expense patch is excluded pending its separate live-storage test.

### Follow-up: explicit Apply and inventory cost mapping

- Draft dates, preset and warehouse remain separate from the applied report until the user clicks Apply. Invalid dates cannot be applied and preserve the previous report.
- The three primary totals immediately follow the filter: quantity, cost and recorded sale revenue. Apply refreshes sales and inventory cost reads.
- The prior cost mapping was incorrect: the inventory form saves its cost field (Product.price) in inventory.sale_price, not purchase_price. The report now reads sale_price as unit_cost. It still uses the actual recorded sales totals, not the current suggested selling price.
- Historical cost snapshots are not available in sales; cost totals use the currently stored inventory cost. Missing costs are shown as unavailable/partial. No schema changes or writes are made by this report.

### Follow-up: company isolation

- The sales page now scopes every report total, product detail, analytics and sales-history row by the global company selection. Ownership matches the sale's saved warehouse ID to that warehouse's current business_id; the product's current warehouse is not used to infer ownership.
- Inactive warehouses are included in historical reporting. Records with missing/unassigned warehouse IDs are excluded from all company totals and flagged when present in the applied period.
- Switching companies keeps the applied date range and resets the warehouse filter to all warehouses belonging to the newly selected company. Warehouse choices are scoped to that company. Date/warehouse drafts still require Apply.
- If warehouse ownership cannot be fetched, no company totals are shown. Other screens and sale/inventory write operations remain unchanged.

### Follow-up: net sales and opt-in deductions

- Normal returns are read independently and scoped to the same date range, recorded warehouse and company. Net revenue is recorded sale revenue minus return value; net COGS is current inventory cost of sold units minus current inventory cost of normal returned units. Missing cost/value stays unavailable, not zero.
- The report reads completed EGP expenses from transactions for the selected company and period. All expenses start unselected; the user can select each individual expense (including named payments and supplier installments), search by description, and exclude/clear selections. Choices are calculation-only, reset on Apply or company change, and never modify transaction data. Supplier selections show a double-cost warning. Transfers and shortages are not counted. Expenses are company-wide; when filtering one warehouse, the user is warned that selected expenses are not linked to that warehouse.
- There is no dedicated payroll table or historical cost-at-sale field. Named person payments are labeled for review rather than assumed to be salary. Damaged returns and recorded finalized compensation are shown separately because their rows do not identify the actual refunded sale or link to a normal return. They are not automatically subtracted.
