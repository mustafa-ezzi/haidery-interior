# Phase 4 — Invoice-Embedded Payments

**Status:** PASS (2026-07-20)  
**Pytest:** 72 passed — see `phase4_pytest_gate.txt`

## Decisions delivered
| Item | Result |
|------|--------|
| Approach | Reuse `SalesBankReceipt` / `PurchaseBankPayment` (no new payment model) |
| SI API | `POST /api/sales/sales-invoices/{id}/record-payment/` |
| PI API | `POST /api/purchase/purchase-invoices/{id}/record-payment/` |
| History | `GET …/{id}/payments/` on SI and PI |
| Journal | Existing `sync_sales_bank_receipt_journal` / `sync_purchase_bank_payment_journal` |
| Bank accounts | BANK **or** CASH allowed on SBR/PBP serializers |
| Overpay | Rejected via existing outstanding validation |
| Standalone SBR/PBP create | Still **410** (Phase 3) |
| FE | Record Payment/Receipt button on SI & PI lists when balance > 0 |

## Payload
```json
{
  "date": "2026-04-05",
  "bank_account_id": "<uuid>",
  "amount": "100.00",
  "remarks": "optional"
}
```

## Key tests
`sales/test_phase4_payments.py` — T4.1–T4.9

## Gate command
```powershell
$env:USE_SQLITE = "true"
$env:DJANGO_SETTINGS_MODULE = "samspython.settings"
py -3 -m pytest accounts/tests.py inventory/tests.py inventory/test_phase2_slim.py sales/tests.py sales/test_phase3_slim.py sales/test_phase4_payments.py purchase/tests.py -q --tb=line
```

## Next
Phase 5 — COA seed L1+L2 only (check workflow; Phase 6 is dashboard in some doc order).
