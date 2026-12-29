"""UI module keys assignable to tenant child users. Dimensions & support are intentionally excluded.

Slim client (Phase 1/2): sales orders, standalone bank pay/receipt, commission,
categories, raw materials, and production are not assignable. Brands and UOM remain available.
"""

TENANT_UI_PERMISSION_KEYS = frozenset(
    {
        "dashboard",
        "purchase_invoices",
        "purchase_returns",
        "opening_stock",
        "suppliers",
        "sales_invoices",
        "quotations",
        "sales_returns",
        "customers",
        "salesmen",
        "expenses",
        "bank_transfers",
        "reports_balance_sheet",
        "reports_profit_loss",
        "reports_trial_balance",
        "reports_general_ledger",
        "reports_day_book",
        "reports_cash_flow",
        "reports_account_statement",
        "reports_comparative_profit_loss",
        "reports_expense_analysis",
        "reports_ledger",
        "reports_party_ledger",
        "reports_coa_completeness",
        "reports_aging",
        "reports_sales",
        "reports_salesman",
        "reports_inventory",
        "warehouses",
        "masters_brands",
        "masters_units",
        "products",
        "accounts",
    }
)


def normalize_ui_permissions(raw):
    if not raw:
        return []
    if not isinstance(raw, (list, tuple)):
        return []
    return [str(x).strip() for x in raw if str(x).strip() in TENANT_UI_PERMISSION_KEYS]
