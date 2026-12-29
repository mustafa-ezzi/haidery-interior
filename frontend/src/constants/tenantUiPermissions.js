/**
 * Module keys for tenant child users (must match backend accounts.tenant_ui_permissions).
 * Slim client (Phase 1): removed sales orders, standalone bank pay/receipt, commission,
 * categories, raw materials, production. Brands and UOM kept. Dimensions & support stay unassignable.
 */
export const TENANT_UI_PERMISSION_GROUPS = [
  {
    label: "Core",
    keys: [{ id: "dashboard", label: "Dashboard" }],
  },
  {
    label: "Purchase",
    keys: [
      { id: "purchase_invoices", label: "Purchase invoices" },
      { id: "purchase_returns", label: "Purchase returns" },
      { id: "opening_stock", label: "Opening stock" },
      { id: "suppliers", label: "Suppliers" },
    ],
  },
  {
    label: "Sales",
    keys: [
      { id: "quotations", label: "Quotations" },
      { id: "sales_invoices", label: "Sales invoices" },
      { id: "sales_returns", label: "Sales returns" },
      { id: "customers", label: "Customers" },
      { id: "salesmen", label: "Salesmen" },
    ],
  },
  {
    label: "Bank & expenses",
    keys: [
      { id: "expenses", label: "Expenses" },
      { id: "bank_transfers", label: "Bank transfers" },
    ],
  },
  {
    label: "Reports",
    keys: [
      { id: "reports_balance_sheet", label: "Balance sheet" },
      { id: "reports_profit_loss", label: "Profit & loss" },
      { id: "reports_trial_balance", label: "Trial balance" },
      { id: "reports_general_ledger", label: "General ledger" },
      { id: "reports_day_book", label: "Day book" },
      { id: "reports_cash_flow", label: "Cash flow summary" },
      { id: "reports_account_statement", label: "Account statement" },
      { id: "reports_comparative_profit_loss", label: "Comparative P&L" },
      { id: "reports_expense_analysis", label: "Expense analysis" },
      { id: "reports_ledger", label: "Ledger reports" },
      { id: "reports_party_ledger", label: "Party ledger" },
      { id: "reports_coa_completeness", label: "COA completeness" },
      { id: "reports_aging", label: "Aging (AR / AP)" },
      { id: "reports_sales", label: "Sales report" },
      { id: "reports_salesman", label: "Salesman performance" },
      { id: "reports_inventory", label: "Inventory report" },
    ],
  },
  {
    label: "Admin / masters",
    keys: [
      { id: "warehouses", label: "Warehouses" },
      { id: "masters_brands", label: "Brands" },
      { id: "masters_units", label: "UOM" },
      { id: "products", label: "Products" },
      { id: "accounts", label: "Chart of accounts" },
    ],
  },
];

export const ALL_TENANT_UI_KEYS = TENANT_UI_PERMISSION_GROUPS.flatMap((g) =>
  g.keys.map((k) => k.id)
);
