# Phase 0 Baseline — Client Slim

**Branch:** `client-slim` (created; repo had no commits yet — first commit still pending)  
**Date:** 2026-07-20  
**Source of journal truth:** `backend/accounts/journal.py`  
**Call sites:** `sales/views.py`, `purchase/views.py` (create/update → `sync_*_journal`)

---

## 1. Baseline pytest run

| Field | Value |
|-------|-------|
| Date | 2026-07-20 |
| Branch | `client-slim` (no commits yet in repo) |
| Env | `USE_SQLITE=true` · `DJANGO_SETTINGS_MODULE=samspython.settings` |
| Interpreter | Python 3.14.0 (`py -3`) |
| Django (runtime) | 6.0.7 (global site-packages; requirements.txt pins 5.1.11) |
| Result | **61 passed, 0 failed, 0 skipped** in 311.56s |
| Log file | `docs/phase0_pytest_baseline.txt` |
| Gate | **PASS — 100%** |

### Command used (reproduce)

```powershell
cd backend
$env:USE_SQLITE = "true"
$env:DJANGO_SETTINGS_MODULE = "samspython.settings"
py -3 -m pytest accounts/tests.py inventory/tests.py sales/tests.py purchase/tests.py -v --tb=short
```

**Note:** Pass file paths (`*/tests.py`). App-directory-only args collect zero tests (pytest exit code 5).

---

## 2. Product-type decision (slim client)

| Decision | Value |
|----------|-------|
| **Canonical type** | `READY_MADE` |
| Rationale | Already in `PRODUCT_TYPE_CHOICES`; means a simple buy/sell item with no assembly/BOM. Avoids inventing a new DB value before migrations. |
| Later (optional) | Rename display label to “Product” in UI; keep DB value `READY_MADE` until a dedicated rename migration is worth it. |
| Not used | `RAW_MATERIAL`, `ASSEMBLY_PRODUCT`, `FINISHED_GOOD`, `MANUFACTURED` |

Constant today: `inventory.models.PRODUCT_TYPE_CHOICES` / `Product.product_type`.

---

## 3. Removal strategy decision

| Decision | **Soft-disable first** (hard-disable routes + permissions), then hard-delete models after Phase 4 |
|----------|-----------------------------------------------------------------------------------------------------|
| Phase 1–3 | Hide nav; block FE routes; keep backend models/APIs for journal reuse and legacy data |
| Phase 4 | Reuse `SalesBankReceipt` / `PurchaseBankPayment` posting services from invoice **Record Payment** (preferred) |
| After Phase 4 gate | Remove standalone create UX/APIs; drop unused tables only in Phase 7 with backup |

Do **not** delete journal builders for SBR/PBP until invoice-embedded payments call the same paths (or an extracted shared helper).

---

## 4. Journal posting map

All posts go through `_upsert_journal_entry(...)` which:
- Requires **debit total = credit total** or raises `ValidationError`
- Keys uniqueness by `(tenant_id, source_type, source_id)`
- Soft-deletes prior lines on re-sync

Party AR/AP accounts resolve via `_party_control_account_for_dimension(party, …)` (customer/supplier control account for the line’s dimension/tenant). Product accounts resolve via `_resolve_product_account` (product FK, else category fallback today).

### 4.1 Sales Invoice — `SALES_INVOICE`

| | |
|--|--|
| **Sync** | `sync_sales_invoice_journal(invoice)` |
| **Builder** | `_build_sales_invoice_lines` |
| **Trigger** | `SalesInvoice` create/update in `sales/views.py` |
| **Reference** | `invoice.invoice_number` |

| Side | Account | Amount basis |
|------|---------|--------------|
| **Dr** | Customer AR (control per product tenant) | Allocated share of `invoice.net_amount` by line revenue weights |
| **Cr** | Product **revenue** account | Same allocated net |
| **Dr** | Product **COGS** account | `qty × product.net_amount` (unit cost) |
| **Cr** | Product **inventory** account | Same cost amount |

Phase 4 note: invoice creates **receivable**; cash collection is **not** on this voucher.

### 4.2 Sales Return — `SALES_RETURN`

| | |
|--|--|
| **Sync** | `sync_sales_return_journal` |
| **Builder** | `_build_sales_return_lines` |

| Side | Account | Meaning |
|------|---------|---------|
| **Cr** | Customer AR | Receivable reversal |
| **Dr** | Revenue | Revenue reversal |
| **Dr** | Inventory | Stock back |
| **Cr** | COGS | COGS reversal |

Cost again uses `qty × product.net_amount`.

### 4.3 Sales Bank Receipt — `SALES_BANK_RECEIPT` (Phase 4 reuse target)

| | |
|--|--|
| **Sync** | `sync_sales_bank_receipt_journal(receipt)` |
| **Builder** | `_build_sales_bank_receipt_lines` |
| **Trigger** | `SalesBankReceipt` create/update in `sales/views.py` |
| **Model** | Header `SalesBankReceipt` + lines `SalesBankReceiptLine` |
| **Allocation** | Line `receipt_against`: `INVOICE` → `sales_invoice` FK, or `OPENING_BALANCE` → `party_opening_balance` |
| **Bank** | Per **line** `bank_account` (not header) |

| Against | Dr | Cr |
|---------|----|----|
| **Invoice** | Bank/Cash (`bank_account`) | Customer AR (`Customer Receipt`) |
| **Opening balance** | Bank/Cash | Customer AR (`Customer Opening Receipt`) |

**Phase 4 plan:** Invoice **Record Payment** should create the same shape (receipt + line against that invoice + chosen bank + amount) and call this sync — do not invent a second journal path.

Cross-dimension risk (see `BALANCE_SHEET_OUT_OF_BALANCE.md`): bank account tenant must match the AR dimension; otherwise vouchers can appear unbalanced per dimension.

### 4.4 Purchase Invoice — `PURCHASE_INVOICE`

| | |
|--|--|
| **Sync** | `sync_purchase_invoice_journal(invoice)` |
| **Builder** | `_build_purchase_invoice_lines` |
| **Trigger** | `PurchaseInvoice` create/update in `purchase/views.py` |

| Side | Account | Amount basis |
|------|---------|--------------|
| **Dr** | Inventory (product or raw material account) | Allocated `invoice.net_amount` by line `total_amount` weights |
| **Cr** | Supplier AP (control per item tenant) | Matching inventory debit per tenant bucket |

Supports line `item_type` `RAW_MATERIAL` or finished/product path today (slim client will drop RM later).

### 4.5 Purchase Return — `PURCHASE_RETURN`

| | |
|--|--|
| **Sync** | `sync_purchase_return_journal` |
| **Builder** | `_build_purchase_return_lines` |

| Side | Account | Meaning |
|------|---------|---------|
| **Dr** | Supplier AP | Payable reversal |
| **Cr** | Inventory | Inventory out |

### 4.6 Purchase Bank Payment — `PURCHASE_BANK_PAYMENT` (Phase 4 reuse target)

| | |
|--|--|
| **Sync** | `sync_purchase_bank_payment_journal(payment)` |
| **Builder** | `_build_purchase_bank_payment_lines` |
| **Trigger** | `PurchaseBankPayment` create/update in `purchase/views.py` |
| **Model** | Header holds `bank_account`; lines hold supplier + against invoice/opening |
| **Allocation** | Line `payment_against`: `INVOICE` → `purchase_invoice`, or `OPENING_BALANCE` |

| Against | Dr | Cr |
|---------|----|----|
| **Invoice** | Supplier AP (`Supplier Payment`) | Bank (`Bank Payment`) — AP split by purchase invoice tenant weights |
| **Opening balance** | Supplier AP | Bank |

**Phase 4 plan:** Purchase Invoice **Record Payment** → create payment + line against that PI + amount + bank, then this sync.

---

## 5. Related stock side effects (non-journal)

| Document | Stock / cost |
|----------|----------------|
| Purchase Invoice | Inventory qty up; cost history (`inventory/services.py`) |
| Sales Invoice | Inventory qty down; cost history |
| Returns | Reverse stock movement |
| Bank receipt/payment | **No stock** — AR/AP + bank only |

---

## 6. Phase 0 Exit Gate checklist

- [x] Branch `client-slim` ready; no feature deletion in Phase 0
- [x] Journal posting map documented (this file)
- [x] Product-type decision: `READY_MADE`
- [x] Removal strategy: soft-disable first → hard-delete after Phase 4
- [x] Baseline pytest recorded at **100%** — **61/61 passed**

**Phase 0 = PASS.** Proceed to Phase 1 (header nav + menu scope lock).
