# Phase 2 — Slim inventory gate notes

**Status:** PASS (2026-07-20)  
**Pytest:** 59 passed — see `phase2_pytest_gate.txt`

## Decisions delivered
| Item | Result |
|------|--------|
| Product type | Always stored as `READY_MADE` (`SLIM_PRODUCT_TYPE`) |
| Category / size / unit / brand masters | Writes return **410**; product form drops category/unit/BOM |
| Raw materials / production | Create/update/destroy/preview → **410** |
| Opening stock | `product` FK; syncs `ProductStock` |
| Purchase lines | Product-only (`item_type` forced to `FINISHED_GOOD`) |
| Dimensions | Invalid/missing `x-tenant-id` falls back to allowed tenant; **no COA seed** on dimension create |

## Key tests
`inventory/test_phase2_slim.py` — T2.1–T2.6 + no COA seed assertion.
