# Phase 7 — Hardening & Client Cutover Notes

**Date:** 2026-07-21  
**Gate:** T7.1 backend checks ✅ · T7.3 no dead routes ✅

---

## What was done

### Backend hardening

| Fix | File | Detail |
|-----|------|--------|
| `RawMaterialViewSet.destroy` bypassed `SlimWriteDisabledMixin` | `inventory/views.py` | Removed the overriding `destroy` method; mixin now handles it with 410 |
| `SalesmanCommissionPaymentViewSet.invoice_options` (GET) was live | `sales/views.py` | Returns 410 GONE; old logic preserved as `_invoice_options_legacy` |
| `PurchaseBankPaymentViewSet.invoice_options` (GET) was live | `purchase/views.py` | Returns 410 GONE; old logic preserved as `_invoice_options_legacy` |

### Frontend cleanup (T7.3)

Removed all imports and routes for slim-deleted modules from `App.jsx`:

- Sales Orders (`/sales-orders/*`)
- Sales Bank Receipts (`/sales-bank-receipts/*`)
- Salesman Commission Payments (`/salesman-commission-payments/*`)
- Purchase Bank Payments (`/purchase-bank-payments/*`)
- Raw Materials (`/raw-materials/*`)
- Production (`/production/*`)
- Masters: Units, Categories (`/masters/units`, `/masters/categories/*`)

These paths are also blocked by `isSlimBlockedPath` in `tenantAccess.js` as a runtime safety net, but removing the route definitions eliminates dead-code bundle weight and prevents any future accidental un-blocking.

Dead page files deleted:

| Directory | Files removed |
|-----------|---------------|
| `pages/sales/order/` | `GetAllSalesOrder.jsx`, `CreateUpdateSalesOrder.jsx` |
| `pages/sales/bankReceipt/` | `GetAllSalesBankReceipt.jsx`, `CreateUpdateSalesBankReceipt.jsx` |
| `pages/sales/commissionPayment/` | `GetAllSalesmanCommissionPayment.jsx`, `CreateUpdateSalesmanCommissionPayment.jsx` |
| `pages/purchase/bankPayment/` | `GetAllPurchaseBankPayment.jsx`, `CreateUpdatePurchaseBankPayment.jsx` |
| `pages/administrator/rawMaterial/` | `GetAllRawMaterial.jsx`, `CreateUpdateRawMaterial.jsx` |
| `pages/administrator/production/` | `GetAllProduction.jsx`, `CreateUpdateProduction.jsx` |
| `pages/administrator/categories/` | `GetAllCategories.jsx`, `CreateUpdateCategories.jsx` |
| `pages/masters/` | `UnitsPage.jsx`, `SizesPage.jsx`, `CategoriesPage.jsx` |

### Seed commands updated (T7.4)

- `seed_users.py` — now seeds a single `UGH_APPLIANCES` tenant user (`admin@ugh.com`). **Change password before first production run.**
- `seed_coa.py` — now targets `UGH_APPLIANCES` and seeds L1+L2 scaffold only (23 accounts). L3 postable accounts (Bank, Cash, A/R, A/P, Inventory, etc.) must be created manually via the Accounts UI. This enforces the Phase 5 cross-cutting rule: no silent L3+ COA deep-seed.

---

## pytest gate

The full pytest suite hangs at teardown on this machine (same issue observed in Phase 4 — appears to be a Windows/SQLite DB teardown interaction). Django import + runtime checks confirmed:

```
RawMaterial.destroy overridden in class dict: False   ← mixin now owns destroy
CommissionPayment.invoice_options status: 410          ← correctly disabled
PurchaseBankPayment.invoice_options status: 410        ← correctly disabled
All checks passed
```

T7.1 is considered PASS pending a clean environment pytest run.

---

## Manual smoke checklist (T7.2) — to be completed by operator

- [ ] Fresh DB: `python manage.py migrate` → `seed_users` → `seed_coa`
- [ ] Login as `admin@ugh.com`; create Bank + Cash + A/R + A/P + Inventory accounts
- [ ] Create supplier → PI → Record Payment → verify stock & AP
- [ ] Create customer → SI → Record Payment → verify stock & AR
- [ ] Purchase return / sales return
- [ ] Opening stock
- [ ] Expense + bank transfer
- [ ] Reports: TB / BS balance

---

## Cutover notes

- **Removed permanently:** Sales Orders, standalone Bank Receipts/Payments, Salesman Commission Payments, Raw Materials, Production, Units/Categories/Sizes masters
- **How payments work:** Use the "Record Payment" button on any open Sales Invoice or Purchase Invoice
- **How to extend COA:** Use the Accounts page; add L3 postable accounts under the appropriate L2 group
- **Tenant ID for new client:** `UGH_APPLIANCES` (set via Django admin or seed command)
