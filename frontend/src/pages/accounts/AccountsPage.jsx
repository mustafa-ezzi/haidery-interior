import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import accountService from "../../api/services/accountService";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import SearchableSelect from "../../components/ui/SearchableSelect";
import StateView from "../../components/StateView";
import ConfirmModal from "../../components/ui/ConfirmModal";
import IconButton from "../../components/ui/IconButton";
import { useToast } from "../../context/ToastContext";
import { flattenAccountTree } from "../../utils/accounts";
import OpeningAccountsTab from "./OpeningAccountsTab";

const ACCOUNT_GROUP_OPTIONS = [
  { value: "ASSET", label: "Asset" },
  { value: "LIABILITY", label: "Liability" },
  { value: "EQUITY", label: "Equity" },
  { value: "REVENUE", label: "Revenue" },
  { value: "COGS", label: "COGS" },
  { value: "EXPENSE", label: "Expense" },
  { value: "TAX", label: "Tax" },
  { value: "PURCHASE", label: "Purchase" },
];

const ACCOUNT_TYPE_OPTIONS = [
  { value: "GENERAL", label: "General" },
  { value: "BANK", label: "Bank" },
  { value: "CASH", label: "Cash" },
  { value: "RECEIVABLE", label: "Receivable" },
  { value: "PAYABLE", label: "Payable" },
  { value: "INVENTORY", label: "Inventory" },
  { value: "REVENUE", label: "Revenue" },
  { value: "COGS", label: "COGS" },
];

const AccountsPage = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("coa");
  const [accountTree, setAccountTree] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const toast = useToast();

  const flatAccounts = useMemo(
    () => flattenAccountTree(accountTree),
    [accountTree],
  );

  const visibleAccounts = useMemo(() => {
    return flatAccounts.filter((account) => {
      const matchesSearch = [account.code, account.name]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase());
      const matchesGroup = groupFilter
        ? account.account_group === groupFilter
        : true;
      const matchesType = typeFilter
        ? account.account_type === typeFilter
        : true;
      return matchesSearch && matchesGroup && matchesType;
    });
  }, [flatAccounts, groupFilter, search, typeFilter]);

  const loadAccounts = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await accountService.list();
      setAccountTree(Array.isArray(response) ? response : response.data);
    } catch (err) {
      setError(
        err?.response?.data?.message || "Failed to load chart of accounts",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const handleDelete = async (id) => {
    try {
      await accountService.remove(id);
      toast.success("Account deleted");
      await loadAccounts();
    } catch (deleteError) {
      const msg =
        deleteError?.response?.data?.detail ||
        deleteError?.response?.data?.message ||
        "Delete failed";
      setError(msg);
      toast.error(msg);
    }
  };

  return (
    <section className="space-y-6">
      <Card className="bg-[linear-gradient(135deg,rgba(255,255,255,0.92),rgba(237,247,255,0.98))] dark:bg-[linear-gradient(135deg,rgba(30,41,59,0.95),rgba(15,23,42,0.98))]">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("coa")}
            className={`rounded-2xl px-5 py-3 text-sm font-semibold transition ${
              activeTab === "coa"
                ? "bg-slate-900 text-white shadow-lg shadow-slate-900/10"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            }`}
          >
            Chart Of Accounts
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("opening")}
            className={`rounded-2xl px-5 py-3 text-sm font-semibold transition ${
              activeTab === "opening"
                ? "bg-slate-900 text-white shadow-lg shadow-slate-900/10"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
            }`}
          >
            Opening Accounts
          </button>
        </div>
      </Card>

      {activeTab === "opening" ? <OpeningAccountsTab /> : null}

      {activeTab === "coa" ? (
        <>
          <ConfirmModal
            open={Boolean(deleteId)}
            title="Delete Account"
            description="This will soft delete the account if it has no active references. Continue?"
            onCancel={() => setDeleteId("")}
            onConfirm={async () => {
              const selected = deleteId;
              setDeleteId("");
              await handleDelete(selected);
            }}
          />

          <Card className="bg-[linear-gradient(135deg,rgba(255,255,255,0.92),rgba(237,247,255,0.98))] dark:bg-[linear-gradient(135deg,rgba(30,41,59,0.95),rgba(15,23,42,0.98))]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
                  Chart of Accounts
                </h2>
                <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
                  One shared chart for all dimensions. Accounts you add here are
                  created once and appear in AM, Sams, and every dimension. Only
                  opening bank accounts under 1110 stay dimension-specific for
                  payments.
                </p>
              </div>
              <div className="grid w-full gap-2 sm:grid-cols-2 lg:w-auto">
                <input
                  className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-blue-900/40"
                  placeholder="Search code or name"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <SearchableSelect
                  label="Group"
                  value={groupFilter}
                  onChange={setGroupFilter}
                  options={ACCOUNT_GROUP_OPTIONS}
                  placeholder="All groups"
                />
                <SearchableSelect
                  label="Type"
                  value={typeFilter}
                  onChange={setTypeFilter}
                  options={ACCOUNT_TYPE_OPTIONS}
                  placeholder="All types"
                />
                <Button onClick={() => navigate("/accounts/create")}>
                  Create Account
                </Button>
              </div>
            </div>
          </Card>

          <StateView
            loading={loading}
            error={error}
            isEmpty={!loading && !error && visibleAccounts.length === 0}
            emptyMessage="No accounts found"
          >
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-sm">
                  <thead className="bg-[linear-gradient(180deg,#edf4ff,#e1ebff)] text-left dark:bg-[linear-gradient(180deg,#1e293b,#0f172a)]">
                    <tr>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Code
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Name
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Parent
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Group
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Type
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Nature
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Level
                      </th>
                      <th className="px-5 py-4 font-bold text-slate-700 dark:text-slate-200">
                        Postable
                      </th>
                      <th className="px-5 py-4 text-right font-bold text-slate-700 dark:text-slate-200">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAccounts.map((account) => (
                      <tr
                        key={account.id}
                        className="border-t border-slate-100 bg-white/80 transition hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-blue-950/30"
                      >
                        <td className="px-5 py-4 font-semibold text-slate-800 dark:text-slate-100">
                          {account.code}
                        </td>
                        <td className="px-5 py-4 text-slate-700 dark:text-slate-200">
                          <span
                            style={{
                              paddingLeft: `${(account.depth || 0) * 16}px`,
                            }}
                          >
                            {account.name}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.parent
                            ? flatAccounts.find(
                                (item) => item.id === account.parent,
                              )?.code || "-"
                            : "-"}
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.account_group}
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.account_type}
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.account_nature}
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.level}
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-300">
                          {account.is_postable ? "Yes" : "No"}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <span className="inline-flex gap-2">
                            <IconButton
                              icon="edit"
                              label="Edit account"
                              onClick={() =>
                                navigate(`/accounts/${account.id}/edit`)
                              }
                            />
                            <IconButton
                              icon="delete"
                              label="Delete account"
                              onClick={() => setDeleteId(account.id)}
                            />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </StateView>
        </>
      ) : null}
    </section>
  );
};

export default AccountsPage;
