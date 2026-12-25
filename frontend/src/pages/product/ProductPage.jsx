import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";
import productService from "../../api/services/productService";
import accountService from "../../api/services/accountService";
import StateView from "../../components/StateView";
import { formatDecimal } from "../../utils/format";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import ConfirmModal from "../../components/ui/ConfirmModal";
import IconButton from "../../components/ui/IconButton";
import PageSizeSelect from "../../components/ui/PageSizeSelect";
import SortableHeader from "../../components/ui/SortableHeader";
import { useToast } from "../../context/ToastContext";
import {
  flattenAccountTree,
  getPostableInventoryAccounts,
  getSelectablePostingAccounts,
} from "../../utils/accounts";

const EXPORT_PAGE_SIZE = 100;

const accountCodeById = (accounts, id) =>
  accounts.find((account) => account.id === id)?.code || "";

const fetchAllProducts = async (search = "", ordering = "sku") => {
  const all = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const response = await productService.list({
      page,
      limit: EXPORT_PAGE_SIZE,
      search,
      ordering,
    });
    const batch = response.data || [];
    all.push(...batch);
    const total = Number(response.total || 0);
    totalPages = Math.max(1, Math.ceil(total / EXPORT_PAGE_SIZE));
    if (!batch.length) break;
    page += 1;
  }

  return all;
};

const downloadProductsXlsx = (products, accountMaps) => {
  const { inventoryAccounts, cogsAccounts, revenueAccounts } = accountMaps;
  const rows = products.map((row) => ({
    SKU: row.sku || "",
    Name: row.name || "",
    UOM: row.unit_name || "",
    Quantity: Number(row.quantity || 0),
    "Inventory Account": accountCodeById(
      inventoryAccounts,
      row.inventory_account,
    ),
    "COGS Account": accountCodeById(cogsAccounts, row.cogs_account),
    "Revenue Account": accountCodeById(revenueAccounts, row.revenue_account),
    "Per Piece Price": Number(row.direct_price || 0),
    "Net Amount": Number(row.net_amount || 0),
    "Avg Cost": Number(row.average_cost || 0),
    "Stock Value": Number(row.stock_value || 0),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Products");
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `products-export-${stamp}.xlsx`);
};

const extractErrorMessage = (error) => {
  const data = error?.response?.data;
  if (!data) return error?.message || "Delete failed";
  if (typeof data === "string") return data;
  if (data.message) return data.message;
  if (typeof data.detail === "string") return data.detail;

  const fieldEntry = Object.entries(data).find(
    ([, value]) => typeof value === "string" || Array.isArray(value),
  );
  if (fieldEntry) {
    const [, value] = fieldEntry;
    return Array.isArray(value) ? value.join(", ") : value;
  }
  return "Delete failed";
};

const orderingFields = {
  sku: "sku",
  name: "name",
  uom: "unit__name",
  quantity: "quantity",
  accounts: "inventory_account__code",
  netAmount: "net_amount",
  avgCost: "_average_cost",
  stockValue: "_stock_value",
};

const getOrdering = (sortConfig) => {
  const field = orderingFields[sortConfig.key] || "sku";
  return sortConfig.direction === "desc" ? `-${field}` : field;
};

const ProductPage = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [inventoryAccounts, setInventoryAccounts] = useState([]);
  const [cogsAccounts, setCogsAccounts] = useState([]);
  const [revenueAccounts, setRevenueAccounts] = useState([]);
  const [deleteId, setDeleteId] = useState("");
  const [exporting, setExporting] = useState(false);
  const [limit, setLimit] = useState(10);
  const [sortConfig, setSortConfig] = useState({
    key: "sku",
    direction: "asc",
  });

  const load = async (
    nextPage = page,
    nextSearch = search,
    nextLimit = limit,
    nextSortConfig = sortConfig,
  ) => {
    setLoading(true);
    setError("");
    try {
      const response = await productService.list({
        page: nextPage,
        limit: nextLimit,
        search: nextSearch,
        ordering: getOrdering(nextSortConfig),
      });
      setRecords(response.data || []);
      setTotal(response.total || 0);
      setPage(response.page || nextPage);
    } catch (loadError) {
      setError(loadError?.response?.data?.message || "Failed to load products");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(1, "");
    accountService
      .list()
      .then((accountRes) => {
        const flatAccounts = flattenAccountTree(accountRes || []);
        setInventoryAccounts(getPostableInventoryAccounts(flatAccounts));
        setCogsAccounts(getSelectablePostingAccounts(flatAccounts, "COGS"));
        setRevenueAccounts(
          getSelectablePostingAccounts(flatAccounts, "REVENUE"),
        );
      })
      .catch(() => toast.error("Failed to load product setup options"));
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const onDelete = async (id) => {
    try {
      await productService.remove(id);
      toast.success("Product deleted");
      await load();
    } catch (deleteError) {
      const message = extractErrorMessage(deleteError);
      setError(message);
      toast.error(message);
    }
  };

  const onExportXlsx = async () => {
    setExporting(true);
    try {
      const products = await fetchAllProducts(search, getOrdering(sortConfig));
      if (!products.length) {
        toast.error("No products to export");
        return;
      }
      downloadProductsXlsx(products, {
        inventoryAccounts,
        cogsAccounts,
        revenueAccounts,
      });
      toast.success(`Exported ${products.length} product(s)`);
    } catch (exportError) {
      toast.error(
        exportError?.response?.data?.message ||
          extractErrorMessage(exportError) ||
          "Failed to export products",
      );
    } finally {
      setExporting(false);
    }
  };

  const handlePageSizeChange = (value) => {
    setLimit(value);
    setPage(1);
    load(1, search, value, sortConfig);
  };
  const handleSort = (key) => {
    const nextSortConfig = {
      key,
      direction:
        sortConfig.key === key && sortConfig.direction === "asc"
          ? "desc"
          : "asc",
    };
    setSortConfig(nextSortConfig);
    setPage(1);
    load(1, search, limit, nextSortConfig);
  };

  return (
    <section className="space-y-6">
      <ConfirmModal
        open={Boolean(deleteId)}
        title="Delete Product"
        description="This action will soft delete the product if it has no active stock references. Continue?"
        onCancel={() => setDeleteId("")}
        onConfirm={async () => {
          const selectedId = deleteId;
          setDeleteId("");
          await onDelete(selectedId);
        }}
      />

      <Card className="bg-[linear-gradient(135deg,rgba(255,255,255,0.92),rgba(240,248,255,0.96))]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Products
            </h2>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <input
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 sm:w-64"
              placeholder="Search products"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  load(1, search);
                }
              }}
            />
            <Button variant="secondary" onClick={() => load(1, search)}>
              Search
            </Button>
            <Button
              variant="secondary"
              onClick={onExportXlsx}
              disabled={exporting || loading}
            >
              {exporting ? "Exporting…" : "Export XLSX"}
            </Button>
            <Button onClick={() => navigate("/products/create")}>
              Create Product
            </Button>
          </div>
        </div>
      </Card>

      <StateView
        loading={loading}
        error={error}
        isEmpty={!loading && !error && records.length === 0}
        emptyMessage="No products found"
      >
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-left">
                <tr>
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="SKU"
                    sortKey="sku"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Name"
                    sortKey="name"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="UOM"
                    sortKey="uom"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Qty"
                    sortKey="quantity"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Accounts"
                    sortKey="accounts"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Net Amount"
                    sortKey="netAmount"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Avg Cost"
                    sortKey="avgCost"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-500"
                    label="Stock Value"
                    sortKey="stockValue"
                    sortConfig={sortConfig}
                    onSort={handleSort}
                  />
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wide text-slate-500">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((row) => (
                  <tr
                    key={row.id}
                    className="bg-white transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {row.sku || "-"}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {row.name}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {row.unit_name || "-"}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      {formatDecimal(row.quantity)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>
                        Inv:{" "}
                        {inventoryAccounts.find(
                          (account) => account.id === row.inventory_account,
                        )?.code || "-"}
                      </div>
                      <div>
                        COGS:{" "}
                        {cogsAccounts.find(
                          (account) => account.id === row.cogs_account,
                        )?.code || "-"}
                      </div>
                      <div>
                        Rev:{" "}
                        {revenueAccounts.find(
                          (account) => account.id === row.revenue_account,
                        )?.code || "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums font-medium text-slate-800">
                      {formatDecimal(row.net_amount)}
                    </td>
                    <td className="px-4 py-3 tabular-nums font-semibold text-emerald-700">
                      {formatDecimal(row.average_cost)}
                    </td>
                    <td className="px-4 py-3 tabular-nums font-semibold text-slate-800">
                      {formatDecimal(row.stock_value)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex gap-2">
                        <IconButton
                          icon="edit"
                          label="Edit product"
                          onClick={() =>
                            navigate(`/products/${row.id}/edit`, {
                              state: { tenantId: row.tenant_id },
                            })
                          }
                        />
                        <IconButton
                          icon="delete"
                          label="Delete product"
                          onClick={() => setDeleteId(row.id)}
                        />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col items-center gap-2 sm:flex-row">
              <span className="text-center text-xs sm:text-left">
                {total} total records
              </span>
              <PageSizeSelect
                value={limit}
                onChange={handlePageSizeChange}
                disabled={loading}
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
              <Button
                variant="secondary"
                type="button"
                disabled={page <= 1}
                onClick={() => load(page - 1, search)}
              >
                Prev
              </Button>
              <span className="text-xs font-medium text-slate-700">
                Page {page} / {totalPages}
              </span>
              <Button
                variant="secondary"
                type="button"
                disabled={page >= totalPages}
                onClick={() => load(page + 1, search)}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      </StateView>
    </section>
  );
};

export default ProductPage;
