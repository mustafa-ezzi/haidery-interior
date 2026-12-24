# Phase 3 — Drop Sales Orders & Standalone Bank Pay/Receipt

**Status:** PASS (2026-07-20)  
**Pytest:** 63 passed — see `phase3_pytest_gate.txt`

## Decisions delivered
| Item | Result |
|------|--------|
| Sales orders | Create/update/destroy → **410** (`SlimWriteDisabledMixin` on `SalesOrderViewSet`) |
| Sales invoice ↔ order | `validate_sales_order_id` always returns `None`; SI create works with no order |
| Standalone bank receipt | Create/update/destroy → **410** |
| Standalone bank payment | Create/update/destroy → **410** |
| Commission payments | Create/update/destroy → **410** |
| Global search | `SLIM_DISABLED_SEARCH_KEYS` hides SO / SBR / PBP / commission (+ P2 modules) |
| FE sales invoice | Sales Order picker + Order Ref column removed |
| Deep links | Already blocked in P1 via `isSlimBlockedPath` |

## Key tests
`sales/test_phase3_slim.py` — T3.1–T3.4

## Gate command
```powershell
$env:USE_SQLITE = "true"
$env:DJANGO_SETTINGS_MODULE = "samspython.settings"
py -3 -m pytest accounts/tests.py inventory/tests.py inventory/test_phase2_slim.py sales/tests.py sales/test_phase3_slim.py purchase/tests.py -q --tb=line
```

## Next
Phase 4 — Record Payment on SI/PI (reuse SBR/PBP posting internally).
