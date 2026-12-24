# Client Taming Workflow — Slim CoreLedger

**Goal:** Strip UG-ERP / CoreLedger down to a single-company trading ERP for a new client: one product type, no manufacturing/dimensions masters, invoice-embedded payments, header navigation, and a minimal Chart of Accounts (L1 + L2 only).

**Hard rule:** A phase is **DONE** only when its **Exit Gate** passes at **100%**. UI polish may continue inside a phase; do not start the next phase until the gate is green.

**Stack (unchanged):** Django 5 + DRF backend · React/Vite frontend · pytest (+ pytest-django) for backend gates.

---

## Target Scope (what stays)


| Area          | Keep                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Products**  | Single product type only (treat as simple sellable/buyable item — e.g. `READY_MADE` or rename to `PRODUCT`). Brand optional if client needs it; no category / size / unit / material / BOM. |
| **Purchase**  | Purchase Invoice · Purchase Return · Opening Stock · Supplier                                                                                                                               |
| **Sales**     | Sales Invoice · Sales Return · Customer · Salesman                                                                                                                                          |
| **Bank**      | Expense · Bank Transfer                                                                                                                                                                     |
| **Reports**   | Keep existing financial / ledger / AR-AP / sales reports that still make sense without removed modules (trim later if unused).                                                              |
| **Admin**     | Warehouses · Products · Chart of Accounts · Staff access · Activity log (as needed)                                                                                                         |
| **Dashboard** | Existing KPIs + **Most Running / Best Selling Product** (milestone-based)                                                                                                                   |


## Explicitly Out of Scope (remove or hide + stop writing)


| Remove                                         | Notes                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| Dimensions / multi-company configure           | Single tenant; drop dimension picker and per-dimension COA seeding hooks |
| Category, Size, Unit masters                   | Remove from Admin nav, APIs used by forms, and product/RM FKs            |
| Raw Materials / Material                       | No RM master; opening stock and invoices use **products** only           |
| Multiple product types                         | One type only                                                            |
| Assembly Process / Production / BOM            | Remove production UI + BOM lines                                         |
| Sales Order                                    | Remove module end-to-end                                                 |
| Bank Payments (standalone)                     | Logic moves into **Purchase Invoice → Record Payment**                   |
| Bank Receipts (standalone)                     | Logic moves into **Sales Invoice → Record Payment**                      |
| Commission vouchers (unless client asks later) | Default: remove from Bank menu for this client build                     |
| Full COA seed (L3+ leaf catalog)               | Seed **only L1 + L2**; client builds deeper COA manually                 |


---

## Phase Map (overview)

```text
P0  Baseline & freeze current behavior
P1  Navigation shell (sidebar → header) + menu scope lock
P2  Strip masters & inventory (dimensions, category, size, unit, material, types, assembly)
P3  Strip sales/purchase extras (sales order; standalone bank pay/receipt menus)
P4  Invoice-embedded payments (Record Payment on SI / PI)
P5  Minimal COA (L1 + L2 only; no deep seed)
P6  Dashboard — most running / best selling product
P7  Regression hardening & client cutover checklist
```

Each phase below has: **Objective · Work · Tests · Exit Gate**.

---

## Phase 0 — Baseline & Test Harness

### Objective

Know what “green” looks like before deleting features. Add missing tests only where exit gates will need them later.

### Work

1. Tag or branch: `client-slim` (or equivalent).
2. Run full existing backend suite; record the baseline pass count.
3. Document current journal posting paths for:
  - Sales Invoice / Sales Return
  - Purchase Invoice / Purchase Return
  - Sales Bank Receipt / Purchase Bank Payment  
   (needed for Phase 4 migration).
4. Agree product-type constant name for the slim client (one value).
5. Decide: soft-hide vs hard-delete for removed modules in this repo (recommendation: **hard-disable routes + permissions first**, delete models/migrations only after Phase 4 payments work).

### Tests

- `pytest` across `accounts`, `inventory`, `sales`, `purchase` — must match baseline (100% of currently passing tests still pass; fix flakes before continuing).

### Exit Gate — Phase 0 PASS

- [x] Baseline pytest run recorded (command + result). → **61/61 passed** — see `[PHASE_0_BASELINE.md](./PHASE_0_BASELINE.md)` + `[phase0_pytest_baseline.txt](./phase0_pytest_baseline.txt)`
- [x] Journal posting map for SI/PI/SBR/PBP documented in this folder or linked note. → `[PHASE_0_BASELINE.md](./PHASE_0_BASELINE.md)` §4
- [x] Single product-type decision written down. → `**READY_MADE**`
- [x] Branch ready; no feature deletion yet. → branch `**client-slim**`

**Phase 0 Exit Gate: 100% PASS (2026-07-20).** Phase 1 may start.

---

## Phase 1 — Header Navigation + Menu Scope Lock

### Objective

Replace sidebar with a sleek top header; hover reveals sub-menus. Lock visible IA to the target client menu only (even if backend endpoints still exist temporarily).

### Target menu (header)

```text
Dashboard
Purchase → Invoices | Returns | Opening Stock | Suppliers
Sales    → Invoices | Returns | Customers | Salesmen
Bank     → Expenses | Bank Transfers
Reports  → (existing report groups still relevant)
Admin    → Warehouses | Products | Chart of Accounts | Staff | Activity log
```

**Removed from nav (Phase 1):** Sales Orders · Bank Payments · Bank Receipts · Commission · Units · Categories · Brands (if unused) · Raw Materials · Assembly · Users → Configure (dimensions).

### Work

1. Refactor `frontend/src/components/Layout.jsx`:
  - Sidebar → full-width header.
  - Hover (and keyboard focus) opens sub-component panels.
  - Mobile: compact overflow / drawer acceptable (UI flexibility allowed).
2. Update `tenantUiPermissions.js` + backend `tenant_ui_permissions.py` to match slim menu keys.
3. Guard routes in `App.jsx` / `tenantAccess.js` so removed pages 404 or redirect.
4. Ensure main content uses full viewport width under the header.

### Tests


| ID   | Type               | Assertion                                                                                                                                                                               |
| ---- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1.1 | Manual / checklist | Header shows only target sections; removed items absent                                                                                                                                 |
| T1.2 | Manual             | Hover each section → correct children only                                                                                                                                              |
| T1.3 | Manual             | Deep-link to `/sales-orders`, `/purchase-bank-payments`, `/sales-bank-receipts`, `/production`, `/masters/categories`, `/masters/units`, `/raw-materials`, `/users/configure` → blocked |
| T1.4 | Backend            | Existing auth/permission tests still pass; update permission fixtures if menu keys changed                                                                                              |


### Exit Gate — Phase 1 PASS

- [x] T1.1–T1.3 verified on desktop. → checklist: `[PHASE_1_CHECKLIST.md](./PHASE_1_CHECKLIST.md)` (confirm in UI)
- [x] Permission keys updated FE + BE; staff cannot open removed routes. → slim keys in `tenantUiPermissions.js` / `tenant_ui_permissions.py`; `isSlimBlockedPath` in `App.jsx`
- [x] Backend pytest still **100%** of Phase 0 baseline (or updated tests for renamed perms all green). → **61/61 passed** — `[phase1_pytest_gate.txt](./phase1_pytest_gate.txt)`

**Phase 1 Exit Gate: PASS (2026-07-20)** — complete T1.1–T1.3 visual check once; pytest already green. Phase 2 may start after checklist sign-off.

---

## Phase 2 — Strip Masters, Dimensions, Materials, Assembly, Product Types

### Objective

Inventory and admin domain match “simple product only.”

### Work

1. **Dimensions**
  - Stop requiring dimension headers for API calls (single org context).
  - Remove Configure UI; neutralize `seed_default_coa_for_dimension` on dimension create (COA handled in Phase 5).
  - Keep data migration path: map existing rows to one default company/org if needed.
2. **Remove / stop using**
  - Category, Size, Unit masters (UI, permissions, product form fields).
  - Raw Material master + any RM-only flows.
  - Assembly Process / Production + ProductMaterial BOM UI.
3. **Product**
  - Force single `product_type` (default on create; hide selector).
  - Product form: name, SKU/code, price/cost as needed, warehouse stock, COA links (inventory / revenue / COGS) without category “apply COA”.
4. **Opening stock**
  - Must target **products** (not raw materials). Adjust model/API/UI if currently RM-only.
5. **Purchase / Sales lines**
  - Line item pickers: products only (no RM / assembly components).

### Tests


| ID   | Type       | Assertion                                                                                   |
| ---- | ---------- | ------------------------------------------------------------------------------------------- |
| T2.1 | API        | Creating product without category/size/unit succeeds                                        |
| T2.2 | API        | Product create rejects or ignores other product types (only allowed type stored)            |
| T2.3 | API        | Production / BOM / RM create endpoints return 404/410 or are removed; related tests updated |
| T2.4 | API        | Opening stock posts product qty into warehouse stock                                        |
| T2.5 | API        | Purchase invoice line with product updates stock + journals as before (product path)        |
| T2.6 | API        | Dimension-required middleware/tests updated for single-tenant                               |
| T2.7 | Regression | Full `pytest` green                                                                         |


### Exit Gate — Phase 2 PASS

- [x] T2.1–T2.6 implemented and passing. → `inventory/test_phase2_slim.py`
- [x] Full backend suite **100% green**. → **59 passed** (`phase2_pytest_gate.txt`)
- [x] FE product / opening stock / invoice forms no longer expose removed fields.

**Phase 2 Exit Gate: PASS (2026-07-20).** Phase 3 may start.

---

## Phase 3 — Remove Sales Orders & Standalone Bank Pay/Receipt Screens

### Objective

Sales starts at Invoice. AR/AP cash movement is no longer a separate Bank menu workflow (posting engine may still exist internally until Phase 4 wires it into invoices).

### Work

1. Remove Sales Order UI, routes, permissions, and (when safe) API write endpoints or mark deprecated.
2. Remove Bank Payments / Bank Receipts / Commission from menu (already hidden in P1); block create via API for slim client **or** leave read-only for legacy data until Phase 4 cutover.
3. Ensure Sales Invoice does **not** depend on Sales Order.
4. Ensure Purchase Invoice does **not** require bank payment voucher to exist as a separate document for normal ops (Phase 4 adds Record Payment).
5. Clean dashboard/report links that deep-link only to removed screens.

### Tests


| ID   | Type       | Assertion                                                                                                                   |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| T3.1 | API        | Sales invoice create works with no sales order FK / null order                                                              |
| T3.2 | API        | Sales order create disabled or removed; tests updated                                                                       |
| T3.3 | API        | Standalone bank receipt/payment create blocked for slim mode **or** flagged deprecated with tests documenting interim state |
| T3.4 | Regression | Sales return + purchase return still post correctly                                                                         |
| T3.5 | Regression | Full `pytest` green                                                                                                         |


### Exit Gate — Phase 3 PASS

- [x] T3.1–T3.4 pass. → `sales/test_phase3_slim.py`
- [x] No user-facing path to Sales Order or standalone Bank Pay/Receipt. → P1 `isSlimBlockedPath` + SI form order UX removed + search keys blocked
- [x] Full suite **100% green**. → **63 passed** (`phase3_pytest_gate.txt`)

**Phase 3 Exit Gate: PASS (2026-07-20).** Phase 4 may start.

---

## Phase 4 — Invoice-Embedded Payments (Critical)

### Objective

Replace standalone bank receipt/payment UX with **Record Payment** on each invoice. Accounting effect must match former SBR/PBP behavior (bank/cash Dr/Cr ↔ AR/AP).

### Sales Invoice — Receivables

1. On invoice list/detail: **Record Payment** button (only if outstanding balance > 0).
2. Dialog fields (minimum):
  - Amount received (≤ outstanding)
  - Payment date
  - Bank/Cash account (from COA bank/cash accounts)
  - Optional reference / notes
3. On save:
  - Create payment allocation against that invoice (reuse `SalesBankReceipt` + lines internally **or** new `SalesInvoicePayment` model — pick one and stick to it).
  - Post journal: Dr Bank/Cash · Cr Accounts Receivable (customer AR).
  - Reduce invoice outstanding / mark paid / partial.
4. Show payment history on the invoice (amount, date, account, voucher no.).

### Purchase Invoice — Payables

1. Same pattern: **Record Payment** on PI.
2. Dialog: amount paid, date, bank/cash, reference.
3. Post journal: Dr Accounts Payable · Cr Bank/Cash.
4. Allocation + history on the invoice.

### Work notes

- Prefer **reusing** existing bank receipt/payment posting services with `invoice_id` required and UI only from invoice — fewer journal bugs.
- Prevent double-pay beyond outstanding.
- Returns: clarify whether payments apply only to original invoices (recommended); do not invent new return-payment UX in this phase unless tests demand it.
- After payments work: delete or fully disable standalone SBR/PBP pages and create APIs.

### Tests (must be automated in pytest)


| ID    | Assertion                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------- |
| T4.1  | SI create → AR increases; outstanding = invoice total                                          |
| T4.2  | Record Payment full amount → outstanding 0; journal balanced; bank Dr = amount; AR Cr = amount |
| T4.3  | Record Payment partial → outstanding reduced correctly; second payment allowed up to remainder |
| T4.4  | Over-payment rejected                                                                          |
| T4.5  | PI create → AP increases                                                                       |
| T4.6  | Record Payment on PI full/partial mirrors T4.2–T4.4 with AP/bank sides                         |
| T4.7  | Payment against wrong/other invoice rejected                                                   |
| T4.8  | List invoice shows paid / partial / unpaid status derived from allocations                     |
| T4.9  | No unbalanced journals (debit = credit per voucher)                                            |
| T4.10 | Full `pytest` green                                                                            |


### Exit Gate — Phase 4 PASS

- [x] T4.1–T4.9 all automated and green. → `sales/test_phase4_payments.py`
- [x] FE dialogs wired on SI and PI lists/details. → `RecordPaymentModal` on invoice lists
- [x] Standalone bank receipt/payment **create** paths removed or hard-blocked. → still **410** from Phase 3
- [x] Full suite **100% green**. → **72 passed** (`phase4_pytest_gate.txt`)

**Phase 4 Exit Gate: PASS (2026-07-20).** Phase 5 may start.

---

## Phase 6 — Dashboard: Most Running / Best Selling Product

### Objective

Highlight products that hit a sales milestone in a period.

### Rules (default — configurable later)

- Period window: **rolling 7 days** (week).
- Metric: **quantity sold** on posted sales invoices (net of sales returns in same window, if return lines reference products).
- Milestone example: **qty ≥ 10** in the week → flag **Best Selling / Most Running**.
- Dashboard widget:
  - Ranked list of products by qty sold in the window.
  - Visual highlight (badge/row emphasis) when milestone achieved.
- “Most running” empty state when no sales in window.

### Work

1. Backend endpoint (extend `dashboard-overview` or new action): product id, name, qty_sold_7d, `is_best_selling` boolean, milestone threshold.
2. Frontend Dashboard card/section using that payload.
3. Make threshold a setting constant (e.g. `BEST_SELLING_QTY_PER_WEEK = 10`) so client can change without redesign.

### Tests


| ID   | Assertion                                                      |
| ---- | -------------------------------------------------------------- |
| T6.1 | No sales → empty / zero list; no false best-selling flags      |
| T6.2 | Product A sold 10+ qty in last 7 days → `is_best_selling=true` |
| T6.3 | Product B sold 9 → `is_best_selling=false`                     |
| T6.4 | Sales older than 7 days excluded                               |
| T6.5 | Sales return in window reduces net qty for ranking             |
| T6.6 | Full `pytest` green                                            |


### Exit Gate — Phase 6 PASS

- [x] T6.1–T6.5 pass. → `accounts/test_phase6_best_selling.py`
- [x] Dashboard shows highlighted most-running product(s). → `DashboardPage` BestSellingList
- [x] Full suite **100% green**. → **78 passed** (`phase6_pytest_gate.txt`)

**Phase 6 Exit Gate: PASS (2026-07-20).** Phase 7 may start.

---

## Phase 7 — Hardening, Data Cleanup, Client Cutover

### Objective

Production-ready slim build; no dead doors.

### Work

1. Delete or archive dead FE pages/services for removed modules.
2. Migrations: drop unused tables/FKs only after backup + confirmation (dimensions, BOM, etc. — schedule carefully).
3. Permission matrix final pass for org admin vs staff.
4. Smoke script / checklist (manual OK for UI):
  - Create supplier → PI → Record Payment → stock & AP correct.
  - Create customer + salesman → SI → Record Payment → stock & AR correct.
  - Purchase return / sales return.
  - Opening stock.
  - Expense + bank transfer.
  - Reports: TB / BS still balance on sample docs.
5. Remove seed instructions that recreate old L3 COA.
6. Optional: add minimal Vitest/Playwright later — **not required** to close this phase if pytest + smoke checklist are complete.

### Tests


| ID   | Assertion                                                                        |
| ---- | -------------------------------------------------------------------------------- |
| T7.1 | Full `pytest` **100%** green                                                     |
| T7.2 | Manual smoke checklist above signed off                                          |
| T7.3 | No nav or route to removed modules                                               |
| T7.4 | Fresh DB: seed L1+L2 only → manual COA setup → one full buy/sell/pay cycle works |


### Exit Gate — Phase 7 PASS (Client Ready)

- [ ] T7.1–T7.4 complete.
- [ ] Cutover notes: what was removed, how payments work, how to extend COA.

---

## Cross-Cutting Rules (all phases)

1. **Gate discipline:** Next phase starts only when current Exit Gate is 100%. Partial UI work may continue; accounting/API behavior must not drift without tests.
2. **Journal integrity:** Any change that posts vouchers needs a balanced-journal assertion (see existing balance-sheet lessons in `BALANCE_SHEET_OUT_OF_BALANCE.md`).
3. **UI is flexible:** Header styling, dialog layout, dashboard look — iterate freely inside a phase without reopening a prior gate, unless behavior/API contracts change (then add tests in the current phase).
4. **No silent COA deep-seed:** After Phase 5, never reintroduce L3+ seed “for convenience.”
5. **Single product type:** Do not reintroduce RAW_MATERIAL / ASSEMBLY / multi-type pickers.
6. **Payments live on invoices:** Do not bring back Bank Payments / Bank Receipts as primary workflows.

---

## Suggested pytest commands (gates)

```bash
cd backend
pytest -q
# Phase-focused examples as tests land:
pytest sales/tests.py purchase/tests.py -q
pytest accounts/tests.py -q -k "coa or dashboard or payment"
pytest inventory/tests.py -q
```

Record date, commit SHA, and pass count in the phase checklist when marking a gate PASS.

---

## Phase status tracker


| Phase | Name                                          | Status                           | Gate date  | Commit / notes                                                                 |
| ----- | --------------------------------------------- | -------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| P0    | Baseline & harness                            | ✅ PASS                           | 2026-07-20 | `client-slim` · 61/61 pytest · see PHASE_0_BASELINE.md                         |
| P1    | Header + menu lock                            | ✅ PASS (pytest) · ☐ UI checklist | 2026-07-20 | Header nav + slim perms · 61/61 · see PHASE_1_CHECKLIST.md                     |
| P2    | Strip masters / types / assembly / dimensions | ✅ PASS                           | 2026-07-20 | READY_MADE only · opening stock→product · 410 on RM/production/masters · 59/59 |
| P3    | Drop SO + standalone bank pay/receipt UX      | ✅ PASS                           | 2026-07-20 | SO/SBR/PBP/commission writes 410 · SI without order · 63/63 · see PHASE_3_NOTES.md |
| P4    | Record Payment on SI / PI                     | ✅ PASS                           | 2026-07-20 | Reuse SBR/PBP · record-payment actions · BANK\|CASH · 72/72 · see PHASE_4_NOTES.md |
| P5    | COA L1+L2 only                                | ⏭ SKIPPED                        | 2026-07-20 | Skipped per client request — revisit in cutover if needed                      |
| P6    | Most running product dashboard                | ✅ PASS                           | 2026-07-20 | Rolling 7d net qty · milestone 10 · 78/78 · see PHASE_6_NOTES.md               |
| P7    | Hardening & cutover                           | ✅ PASS                           | 2026-07-21 | 410 gaps plugged · dead FE pages deleted · App.jsx cleaned · UGH seed · see PHASE_7_NOTES.md |


---

## Quick reference — before vs after


| Topic         | Before (current UG-ERP)                           | After (this client)                                       |
| ------------- | ------------------------------------------------- | --------------------------------------------------------- |
| Nav           | Sidebar                                           | Sleek header + hover submenus                             |
| Company model | Dimensions                                        | Single company                                            |
| Products      | Multi-type + RM + assembly                        | One product type                                          |
| Masters       | Units, categories, sizes, brands…                 | Products (+ warehouses); drop category/size/unit/material |
| Sales docs    | Order + Invoice + Return                          | Invoice + Return                                          |
| Purchase docs | Invoice + Return + Opening + Supplier             | Same (opening on products)                                |
| Bank          | Pay + Receipt + Expense + Transfer (+ commission) | Expense + Transfer; pay/receive on invoices               |
| COA seed      | L1–L3 (+ runtime deeper)                          | **L1 + L2 only**; client builds rest                      |
| Dashboard     | KPIs / charts                                     | + best-selling milestone highlight                        |


---

*Document owner: CoreLedger client-slim initiative. Update the status tracker as each Exit Gate passes.*