# Phase 6 — Most Running / Best Selling Products

**Status:** PASS (2026-07-20)  
**Pytest:** 78 passed — see `phase6_pytest_gate.txt`

## Decisions delivered
| Item | Result |
|------|--------|
| Window | Rolling **7** calendar days inclusive (`BEST_SELLING_WINDOW_DAYS`) |
| Metric | SI line qty − SR line qty in window |
| Milestone | `BEST_SELLING_QTY_PER_WEEK = 10` → `is_best_selling` |
| API | `dashboard-overview` payload key `best_selling` |
| Helper | `sales.services.get_best_selling_products` |
| FE | Dashboard card “Most running products” with amber badge |

## Constants
`accounts/constants.py`:
- `BEST_SELLING_QTY_PER_WEEK = 10`
- `BEST_SELLING_WINDOW_DAYS = 7`
- `BEST_SELLING_LIST_LIMIT = 10`

## Tests
`accounts/test_phase6_best_selling.py` — T6.1–T6.5 (+ overview wiring)

## Gate command
```powershell
$env:USE_SQLITE = "true"
$env:DJANGO_SETTINGS_MODULE = "samspython.settings"
py -3 -m pytest accounts/tests.py accounts/test_phase6_best_selling.py inventory/tests.py inventory/test_phase2_slim.py sales/tests.py sales/test_phase3_slim.py sales/test_phase4_payments.py purchase/tests.py -q --tb=line
```

## Note
Phase 5 (COA L1+L2 only) was **skipped** per client request.
