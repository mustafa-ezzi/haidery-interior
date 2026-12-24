# Phase 1 — Manual / route gate checklist

Use after UI deploy / local `npm run dev`.

## T1.1 — Header menu scope
- [ ] Top **header** (no left sidebar on desktop)
- [ ] Sections present: Dashboard · Purchase · Sales · Bank · Reports · Admin
- [ ] **Absent** from menu: Sales Orders · Bank Payments · Bank Receipts · Commission · Units · Categories · Brands · Raw Materials · Assembly · Users/Configure · Support

## T1.2 — Hover submenus
- [ ] Hover **Purchase** → Invoices, Returns, Opening Stock, Suppliers
- [ ] Hover **Sales** → Invoices, Returns, Customers, Salesmen
- [ ] Hover **Bank** → Expenses, Bank Transfers only
- [ ] Hover **Reports** → report groups (financial / registers / ledgers / etc.)
- [ ] Hover **Admin** → Warehouses, Products, Chart of Accounts (+ Staff / Activity for org admin)

## T1.3 — Deep-link block (should redirect to home / child home)
Open each URL while logged in:
- [ ] `/sales-orders`
- [ ] `/purchase-bank-payments`
- [ ] `/sales-bank-receipts`
- [ ] `/production`
- [ ] `/masters/categories`
- [ ] `/masters/units`
- [ ] `/raw-materials`
- [ ] `/users/configure` (blocked unless first-time company onboarding with zero dimensions)

## T1.4 — Backend
- [x] pytest **61/61 passed** (`phase1_pytest_gate.txt`, ~11m 45s, USE_SQLITE)
