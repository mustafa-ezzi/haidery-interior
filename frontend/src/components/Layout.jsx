import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import GlobalSearch from "./GlobalSearch";
import dimensionService from "../api/services/dimensionService";

/* ─────────────────────────────────────────────────────────────────
   SVG ICON PRIMITIVE
───────────────────────────────────────────────────────────────── */
const Icon = ({ children, className = "" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    {children}
  </svg>
);

const icons = {
  dashboard: (
    <Icon className="h-4 w-4">
      <path d="M3 13.5 12 4l9 9.5" />
      <path d="M5 11.5V20h14v-8.5" />
    </Icon>
  ),
  products: (
    <Icon className="h-4 w-4">
      <path d="M4 7.5 12 3l8 4.5-8 4.5L4 7.5Z" />
      <path d="M4 7.5V16.5L12 21l8-4.5V7.5" />
      <path d="M12 12v9" />
    </Icon>
  ),
  warehouse: (
    <Icon className="h-4 w-4">
      <path d="M3 21h18" />
      <path d="M5 21V8l7-4 7 4v13" />
      <path d="M9 21v-6h6v6" />
    </Icon>
  ),
  stock: (
    <Icon className="h-4 w-4">
      <path d="M12 3v18" />
      <path d="m7 8 5-5 5 5" />
      <path d="M5 21h14" />
    </Icon>
  ),
  parties: (
    <Icon className="h-4 w-4">
      <path d="M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="10" cy="7" r="4" />
      <path d="M20 8v6" />
      <path d="M17 11h6" />
    </Icon>
  ),
  accounts: (
    <Icon className="h-4 w-4">
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
      <circle cx="7" cy="6" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="17" cy="18" r="1.2" />
    </Icon>
  ),
  reports: (
    <Icon className="h-4 w-4">
      <path d="M5 19V5" />
      <path d="M10 19V9" />
      <path d="M15 19v-6" />
      <path d="M20 19V7" />
    </Icon>
  ),
  users: (
    <Icon className="h-4 w-4">
      <path d="M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="10" cy="7" r="4" />
      <path d="M20 8v6" />
      <path d="M17 11h6" />
    </Icon>
  ),
  purchase: (
    <Icon className="h-4 w-4">
      <path d="M6 7h15l-1.5 9h-12z" />
      <path d="M6 7 5 4H2" />
      <circle cx="9" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
    </Icon>
  ),
  sales: (
    <Icon className="h-4 w-4">
      <path d="M4 19V5" />
      <path d="M4 19h16" />
      <path d="m8 14 3-4 3 2 5-6" />
    </Icon>
  ),
  bank: (
    <Icon className="h-4 w-4">
      <path d="M3 10h18" />
      <path d="M5 10v8" />
      <path d="M9 10v8" />
      <path d="M15 10v8" />
      <path d="M19 10v8" />
      <path d="M3 18h18" />
      <path d="M12 4 3 10h18L12 4Z" />
    </Icon>
  ),
  admin: (
    <Icon className="h-4 w-4">
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5 19.2c1.4-3 4-4.5 7-4.5s5.6 1.5 7 4.5" />
    </Icon>
  ),
  chevron: (
    <Icon className="h-3 w-3">
      <path d="m6 9 6 6 6-6" />
    </Icon>
  ),
  menu: (
    <Icon className="h-4 w-4">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  ),
  close: (
    <Icon className="h-4 w-4">
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  ),
  sun: (
    <Icon className="h-4 w-4">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </Icon>
  ),
  moon: (
    <Icon className="h-4 w-4">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </Icon>
  ),
};

const sectionIcons = {
  purchase: icons.purchase,
  sales: icons.sales,
  bank: icons.bank,
  reports: icons.reports,
  administrator: icons.admin,
};

/* Slim client navigation — Phase 1 scope lock */
const navigation = [
  {
    title: "Purchase",
    id: "purchase",
    items: [
      { to: "/purchase-invoices", label: "Invoices", icon: icons.stock, perm: "purchase_invoices" },
      { to: "/purchase-returns", label: "Returns", icon: icons.stock, perm: "purchase_returns" },
      { to: "/opening-stock", label: "Opening Stock", icon: icons.stock, perm: "opening_stock" },
      { to: "/suppliers", label: "Suppliers", icon: icons.parties, perm: "suppliers" },
    ],
  },
  {
    title: "Sales",
    id: "sales",
    items: [
      { to: "/quotations", label: "Quotations", icon: icons.stock, perm: "quotations" },
      { to: "/sales-invoices", label: "Invoices", icon: icons.stock, perm: "sales_invoices" },
      { to: "/sales-returns", label: "Returns", icon: icons.stock, perm: "sales_returns" },
      { to: "/customers", label: "Customers", icon: icons.parties, perm: "customers" },
      { to: "/salesmen", label: "Salesmen", icon: icons.parties, perm: "salesmen" },
    ],
  },
  {
    title: "Bank",
    id: "bank",
    items: [
      { to: "/expenses", label: "Expenses", icon: icons.accounts, perm: "expenses" },
      { to: "/bank-transfers", label: "Bank Transfers", icon: icons.accounts, perm: "bank_transfers" },
    ],
  },
  {
    title: "Reports",
    id: "reports",
    groups: [
      {
        id: "financial-statements",
        label: "Financial Statements",
        items: [
          { to: "/reports/balance-sheet", label: "Balance Sheet", icon: icons.reports, perm: "reports_balance_sheet" },
          { to: "/reports/profit-loss", label: "Profit & Loss", icon: icons.reports, perm: "reports_profit_loss" },
          { to: "/reports/comparative-profit-loss", label: "Comparative P&L", icon: icons.reports, perm: "reports_comparative_profit_loss" },
        ],
      },
      {
        id: "accounting-registers",
        label: "Accounting Registers",
        items: [
          { to: "/reports/trial-balance", label: "Trial Balance", icon: icons.reports, perm: "reports_trial_balance" },
          { to: "/reports/general-ledger", label: "General Ledger", icon: icons.reports, perm: "reports_general_ledger" },
          { to: "/reports/day-book", label: "Day Book", icon: icons.reports, perm: "reports_day_book" },
          { to: "/reports/cash-flow", label: "Cash Flow", icon: icons.reports, perm: "reports_cash_flow" },
          { to: "/reports/expense-analysis", label: "Expense Analysis", icon: icons.reports, perm: "reports_expense_analysis" },
        ],
      },
      {
        id: "ledger-reports",
        label: "Ledger Reports",
        items: [
          { to: "/reports/ledger", label: "COA Ledger", icon: icons.reports, perm: "reports_ledger" },
          { to: "/reports/account-statement", label: "Account Statement", icon: icons.reports, perm: "reports_account_statement" },
          { to: "/reports/party-ledger", label: "Party Ledger", icon: icons.reports, perm: "reports_party_ledger" },
        ],
      },
      {
        id: "receivables-payables",
        label: "Receivables & Payables",
        items: [
          { to: "/reports/aging", label: "Aging (AR / AP)", icon: icons.reports, perm: "reports_aging" },
        ],
      },
      {
        id: "sales-reports",
        label: "Sales Reports",
        items: [
          { to: "/reports/sales", label: "Sales Report", icon: icons.reports, perm: "reports_sales" },
          { to: "/reports/salesman", label: "Salesman Performance", icon: icons.reports, perm: "reports_salesman" },
        ],
      },
      {
        id: "report-setup",
        label: "Setup",
        items: [
          { to: "/reports/coa-completeness", label: "COA Completeness", icon: icons.reports, perm: "reports_coa_completeness" },
        ],
      },
    ],
  },
  {
    title: "Admin",
    id: "administrator",
    items: [
      { to: "/warehouses", label: "Warehouses", icon: icons.warehouse, perm: "warehouses" },
      { to: "/masters/brands", label: "Brands", icon: icons.products, perm: "masters_brands" },
      { to: "/masters/units", label: "UOM", icon: icons.products, perm: "masters_units" },
      { to: "/products", label: "Products", icon: icons.products, perm: "products" },
      { to: "/accounts", label: "Chart Of Accounts", icon: icons.accounts, perm: "accounts" },
      { to: "/settings/staff", label: "Staff access", icon: icons.users, orgAdminOnly: true },
      { to: "/settings/activity-log", label: "Activity log", icon: icons.reports, orgAdminOnly: true },
    ],
  },
];

const pageTitles = {
  "/": { title: "Dashboard", eyebrow: "Overview" },
  "/products": { title: "Products", eyebrow: "Inventory" },
  "/products/create": { title: "Create Product", eyebrow: "Inventory" },
  "/accounts": { title: "Chart of Accounts", eyebrow: "Accounting" },
  "/accounts/create": { title: "Create Account", eyebrow: "Accounting" },
  "/reports/balance-sheet": { title: "Balance Sheet", eyebrow: "Reports" },
  "/reports/profit-loss": { title: "Profit & Loss", eyebrow: "Reports" },
  "/reports/trial-balance": { title: "Trial Balance", eyebrow: "Reports" },
  "/reports/general-ledger": { title: "General Ledger", eyebrow: "Reports" },
  "/reports/day-book": { title: "Day Book", eyebrow: "Reports" },
  "/reports/cash-flow": { title: "Cash Flow Summary", eyebrow: "Reports" },
  "/reports/account-statement": { title: "Account Statement", eyebrow: "Reports" },
  "/reports/comparative-profit-loss": { title: "Comparative P&L", eyebrow: "Reports" },
  "/reports/expense-analysis": { title: "Expense Analysis", eyebrow: "Reports" },
  "/reports/ledger": { title: "Ledger Reports", eyebrow: "Reports" },
  "/reports/party-ledger": { title: "Party Ledger", eyebrow: "Reports" },
  "/reports/aging": { title: "Aging Reports", eyebrow: "Reports" },
  "/reports/sales": { title: "Sales Report", eyebrow: "Reports" },
  "/reports/salesman": { title: "Salesman Performance", eyebrow: "Reports" },
  "/reports/coa-completeness": { title: "COA Completeness", eyebrow: "Reports" },
  "/warehouses": { title: "Warehouses", eyebrow: "Inventory" },
  "/masters/brands": { title: "Brands", eyebrow: "Admin" },
  "/masters/units": { title: "UOM", eyebrow: "Admin" },
  "/opening-stock": { title: "Opening Stock", eyebrow: "Inventory" },
  "/purchase-invoices": { title: "Purchase Invoices", eyebrow: "Purchase" },
  "/purchase-invoices/create": { title: "Create Purchase Invoice", eyebrow: "Purchase" },
  "/purchase-returns": { title: "Purchase Returns", eyebrow: "Purchase" },
  "/purchase-returns/create": { title: "Create Purchase Return", eyebrow: "Purchase" },
  "/expenses": { title: "Expenses", eyebrow: "Accounting" },
  "/expenses/create": { title: "Create Expense", eyebrow: "Accounting" },
  "/bank-transfers": { title: "Bank Transfers", eyebrow: "Bank" },
  "/bank-transfers/create": { title: "Create Bank Transfer", eyebrow: "Bank" },
  "/quotations": { title: "Quotations", eyebrow: "Sales" },
  "/quotations/create": { title: "Create Quotation", eyebrow: "Sales" },
  "/sales-invoices": { title: "Sales Invoices", eyebrow: "Sales" },
  "/sales-invoices/create": { title: "Create Sales Invoice", eyebrow: "Sales" },
  "/sales-returns": { title: "Sales Returns", eyebrow: "Sales" },
  "/sales-returns/create": { title: "Create Sales Return", eyebrow: "Sales" },
  "/customers": { title: "Customers", eyebrow: "Sales" },
  "/customers/create": { title: "Create Customer", eyebrow: "Sales" },
  "/salesmen": { title: "Salesmen", eyebrow: "Sales" },
  "/salesmen/create": { title: "Create Salesman", eyebrow: "Sales" },
  "/suppliers": { title: "Suppliers", eyebrow: "Purchase" },
  "/suppliers/create": { title: "Create Supplier", eyebrow: "Purchase" },
  "/settings/staff": { title: "Staff access", eyebrow: "Admin" },
  "/settings/activity-log": { title: "Activity log", eyebrow: "Admin" },
  "/users/configure": { title: "Company Configure", eyebrow: "Setup" },
  "/users/configure/create": { title: "Create Company", eyebrow: "Setup" },
};

const getSectionItems = (section) =>
  section.groups
    ? section.groups.flatMap((group) => group.items)
    : section.items || [];

const pathMatches = (pathname, to) =>
  pathname === to || pathname.startsWith(`${to}/`);

const filterNavItems = (items = [], { isTenantChild, perms }) =>
  items.filter((item) => {
    if (item.orgAdminOnly) return !isTenantChild;
    if (!isTenantChild) return true;
    return Boolean(item.perm && perms.includes(item.perm));
  });

const SidebarLink = ({ item, onNavigate }) => (
  <NavLink
    to={item.to}
    end
    onClick={onNavigate}
    className={({ isActive }) =>
      `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
        isActive
          ? "bg-[#d4b56e]/16 font-semibold text-[#f7e9c6]"
          : "font-medium text-[#c9c1b4] hover:bg-white/5 hover:text-[#f3efe8]"
      }`
    }
  >
    <span className="shrink-0 text-[#9a9184]">{item.icon}</span>
    <span className="truncate">{item.label}</span>
  </NavLink>
);

const SidebarSection = ({ section, pathname, onNavigate }) => {
  const sectionItems = getSectionItems(section);
  const isActive = sectionItems.some((item) => pathMatches(pathname, item.to));
  const [open, setOpen] = useState(isActive);

  useEffect(() => {
    if (isActive) setOpen(true);
  }, [isActive]);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors ${
          isActive
            ? "text-[#f7e9c6]"
            : "text-[#d8d0c4] hover:bg-white/5 hover:text-[#f3efe8]"
        }`}
      >
        <span className={isActive ? "text-[#d4b56e]" : "text-[#9a9184]"}>
          {sectionIcons[section.id] || icons.dashboard}
        </span>
        <span className="flex-1 truncate">{section.title}</span>
        <span className={`text-[#9a9184] transition-transform ${open ? "rotate-180" : ""}`}>
          {icons.chevron}
        </span>
      </button>
      {open && (
        <div className="mt-0.5 space-y-2 pb-1 pl-2">
          {section.groups
            ? section.groups.map((group) => (
                <div key={group.id}>
                  <p className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#8a8174]">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {(group.items || []).map((item) => (
                      <SidebarLink
                        key={item.to}
                        item={item}
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                </div>
              ))
            : (section.items || []).map((item) => (
                <SidebarLink
                  key={item.to}
                  item={item}
                  onNavigate={onNavigate}
                />
              ))}
        </div>
      )}
    </div>
  );
};

const SidebarContent = ({
  isOnboardingOnly,
  showDashboardNav,
  filteredNavigation,
  pathname,
  companyLabel,
  homeTo,
  roleLabel,
  initials,
  onNavigate,
  onLogout,
}) => (
  <>
    <div className="border-b border-white/8 px-4 py-4">
      <NavLink
        to={homeTo}
        onClick={onNavigate}
        className="flex items-center gap-3"
      >
        <img
          src="/logo-side.png"
          alt="CoreLedger"
          className="h-9 w-9 rounded-lg bg-[#f6f3ee] object-contain p-1 ring-1 ring-[#d4b56e]/30"
        />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight text-[#f3efe8]">
            CoreLedger
          </p>
          <p className="truncate text-[11px] font-medium tracking-wide text-[#d4b56e]">
            {companyLabel}
          </p>
        </div>
      </NavLink>
    </div>

    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
      {isOnboardingOnly ? (
        <NavLink
          to="/users/configure/create"
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${
              isActive
                ? "bg-[#d4b56e]/16 text-[#f7e9c6]"
                : "text-[#d8d0c4] hover:bg-white/5"
            }`
          }
        >
          Create Company
        </NavLink>
      ) : (
        <>
          {showDashboardNav && (
            <NavLink
              to="/"
              end
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors ${
                  isActive
                    ? "bg-[#d4b56e]/16 text-[#f7e9c6]"
                    : "text-[#d8d0c4] hover:bg-white/5 hover:text-[#f3efe8]"
                }`
              }
            >
              <span className="text-[#9a9184]">{icons.dashboard}</span>
              Dashboard
            </NavLink>
          )}
          {filteredNavigation.map((section) => (
            <SidebarSection
              key={section.id}
              section={section}
              pathname={pathname}
              onNavigate={onNavigate}
            />
          ))}
        </>
      )}
    </nav>

    <div className="border-t border-white/8 px-4 py-3">
      <div className="mb-3 flex items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#d4b56e]/18 text-[11px] font-bold text-[#f7e9c6]">
          {initials}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[12px] font-semibold text-[#f3efe8]">
            {companyLabel}
          </p>
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-[#9a9184]">
            {roleLabel}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onLogout}
        className="w-full rounded-lg border border-white/10 px-3 py-2 text-[12px] font-semibold text-[#d8d0c4] transition hover:border-[#d4b56e]/40 hover:bg-white/5 hover:text-[#f3efe8]"
      >
        Sign out
      </button>
    </div>
  </>
);

const Layout = () => {
  const { pathname } = useLocation();
  const {
    tenantId,
    logout,
    allowedDimensions,
    isTenantChild,
    uiPermissions,
    tenantRole,
    setAllowedDimensions,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dimensions, setDimensions] = useState([]);
  const isOnboardingOnly = !isTenantChild && !allowedDimensions?.length;
  const perms = Array.isArray(uiPermissions) ? uiPermissions : [];

  const filteredNavigation = useMemo(() => {
    return navigation
      .map((section) => {
        if (section.groups) {
          const groups = section.groups
            .map((group) => {
              const items = filterNavItems(group.items || [], { isTenantChild, perms });
              if (!items.length) return null;
              return { ...group, items };
            })
            .filter(Boolean);
          if (!groups.length) return null;
          return { ...section, groups };
        }
        const items = filterNavItems(section.items || [], { isTenantChild, perms });
        if (!items.length) return null;
        return { ...section, items };
      })
      .filter(Boolean);
  }, [isTenantChild, perms]);

  const showDashboardNav = !isTenantChild || perms.includes("dashboard");

  const pageMeta = useMemo(() => {
    if (pathname.startsWith("/products/") && pathname.endsWith("/edit")) {
      return { title: "Edit Product", eyebrow: "Inventory" };
    }
    if (pathname.startsWith("/accounts/") && pathname.endsWith("/edit")) {
      return { title: "Edit Account", eyebrow: "Accounting" };
    }
    if (pathname.startsWith("/purchase-invoices/") && pathname.endsWith("/edit")) {
      return { title: "Edit Purchase Invoice", eyebrow: "Purchase" };
    }
    if (pathname.startsWith("/purchase-returns/") && pathname.endsWith("/edit")) {
      return { title: "Edit Purchase Return", eyebrow: "Purchase" };
    }
    if (pathname.startsWith("/quotations/") && pathname.endsWith("/edit")) {
      return { title: "Edit Quotation", eyebrow: "Sales" };
    }
    if (pathname.startsWith("/sales-invoices/") && pathname.endsWith("/edit")) {
      return { title: "Edit Sales Invoice", eyebrow: "Sales" };
    }
    if (pathname.startsWith("/sales-returns/") && pathname.endsWith("/edit")) {
      return { title: "Edit Sales Return", eyebrow: "Sales" };
    }
    if (pathname.startsWith("/expenses/") && pathname.endsWith("/edit")) {
      return { title: "Edit Expense", eyebrow: "Accounting" };
    }
    if (pathname.startsWith("/bank-transfers/") && pathname.endsWith("/edit")) {
      return { title: "Edit Bank Transfer", eyebrow: "Bank" };
    }
    if (pathname.startsWith("/customers/") && pathname.endsWith("/edit")) {
      return { title: "Edit Customer", eyebrow: "Sales" };
    }
    if (pathname.startsWith("/salesmen/") && pathname.endsWith("/edit")) {
      return { title: "Edit Salesman", eyebrow: "Sales" };
    }
    if (pathname.startsWith("/suppliers/") && pathname.endsWith("/edit")) {
      return { title: "Edit Supplier", eyebrow: "Purchase" };
    }
    return pageTitles[pathname] || { title: "Workspace", eyebrow: "ERP" };
  }, [pathname]);

  useEffect(() => {
    if (isOnboardingOnly) {
      setDimensions([]);
      return;
    }
    if (!localStorage.getItem("token")) return;
    dimensionService
      .list()
      .then((items) => {
        const next = items || [];
        setDimensions(next);
        if (next.length) setAllowedDimensions(next);
      })
      .catch(() => setDimensions([]));
  }, [isOnboardingOnly, setAllowedDimensions]);

  const activeDimension = dimensions.find((i) => i.code === tenantId);
  const companyLabel =
    activeDimension?.name ||
    (allowedDimensions || []).find((i) => i.code === tenantId)?.name ||
    tenantId;
  const outletKey = tenantId || "single";

  const initials = (companyLabel || tenantId || "?")
    .slice(0, 1)
    .toUpperCase();

  const closeMobile = () => setMobileOpen(false);
  const homeTo = isOnboardingOnly ? "/users/configure/create" : "/";
  const roleLabel = !isTenantChild ? "Admin" : tenantRole || "Staff";

  const sidebarProps = {
    isOnboardingOnly,
    showDashboardNav,
    filteredNavigation,
    pathname,
    companyLabel,
    homeTo,
    roleLabel,
    initials,
    onLogout: logout,
  };

  return (
    <div className="min-h-screen bg-[#f6f3ee] dark:bg-[#0e0c0a]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[16.5rem] flex-col border-r border-[#d4b56e]/12 bg-[#171410] lg:flex">
        <SidebarContent {...sidebarProps} onNavigate={undefined} />
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-[16.5rem]">
        <header className="sticky top-0 z-20 border-b border-[#e6dfd3] bg-[#fffdf9]/90 backdrop-blur-xl dark:border-slate-700/60 dark:bg-[#1c1916]/92">
          <div className="flex items-center gap-3 px-3 py-2.5 sm:px-5 lg:px-6">
            <button
              type="button"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-sm lg:hidden dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              {icons.menu}
            </button>

            <div className="min-w-0 lg:hidden">
              <p className="truncate text-[14px] font-bold leading-tight text-slate-900 dark:text-white">
                CoreLedger
              </p>
            </div>

            <div className="hidden min-w-0 lg:block">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#b08c4c]">
                {pageMeta.eyebrow}
              </p>
              <h1 className="truncate text-[15px] font-bold text-slate-800 dark:text-slate-100">
                {pageMeta.title}
              </h1>
            </div>

            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 lg:max-w-md">
              {!isOnboardingOnly && <GlobalSearch />}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {isDark ? icons.sun : icons.moon}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-1.5 dark:border-slate-800 lg:hidden sm:px-5">
            <span className="hidden text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 sm:inline">
              {pageMeta.eyebrow}
            </span>
            <span className="hidden text-slate-300 sm:inline">·</span>
            <h1 className="truncate text-[13px] font-bold text-slate-800 dark:text-slate-100">
              {pageMeta.title}
            </h1>
          </div>
        </header>

        {mobileOpen && (
          <>
            <button
              type="button"
              aria-label="Close menu"
              className="fixed inset-0 z-40 bg-black/45 backdrop-blur-sm lg:hidden"
              onClick={closeMobile}
            />
            <div className="fixed inset-y-0 left-0 z-50 flex w-[min(100%,18rem)] flex-col bg-[#171410] shadow-2xl lg:hidden">
              <div className="flex items-center justify-end px-3 pt-3">
                <button
                  type="button"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#c9c1b4]"
                  onClick={closeMobile}
                  aria-label="Close menu"
                >
                  {icons.close}
                </button>
              </div>
              <SidebarContent {...sidebarProps} onNavigate={closeMobile} />
            </div>
          </>
        )}

        <main className="flex-1 px-3 py-5 sm:px-5 lg:px-7 lg:py-6">
          <div className="mx-auto max-w-[1600px]">
            <Outlet key={outletKey} />
          </div>
        </main>

        <footer className="border-t border-[#e6dfd3] px-4 py-4 dark:border-slate-700/60 lg:px-6">
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            © {new Date().getFullYear()} CoreLedger; specially designed for Haidery Interior
          </p>
        </footer>
      </div>
    </div>
  );
};

export default Layout;
