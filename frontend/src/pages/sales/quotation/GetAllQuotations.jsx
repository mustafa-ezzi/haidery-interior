import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Card from "../../../components/ui/Card";
import Button from "../../../components/ui/Button";
import FormInput from "../../../components/ui/FormInput";
import ConfirmModal from "../../../components/ui/ConfirmModal";
import StateView from "../../../components/StateView";
import PageSizeSelect from "../../../components/ui/PageSizeSelect";
import SortableHeader from "../../../components/ui/SortableHeader";
import DimensionPrintButtons from "../../../components/ui/DimensionPrintButtons";
import QuotationPrintModal from "../../../components/sales/QuotationPrintModal";
import { dimensionToCompanyConfig } from "../../../utils/dimensionCompany";
import { formatDisplayDate } from "../invoice/salesInvoiceShared";
import quotationService from "../../../api/services/quotationService";
import dimensionService from "../../../api/services/dimensionService";
import { formatDecimal } from "../../../utils/format";
import { useToast } from "../../../context/ToastContext";
import { useAuth } from "../../../context/AuthContext";
import IconButton from "../../../components/ui/IconButton";

const extractErrorMessage = (error) => {
  const data = error?.response?.data;
  if (!data) return "Something went wrong";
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
  return "Something went wrong";
};

const orderingFields = {
  quotation: "order_number",
  date: "date",
  customer: "customer__business_name",
  warehouse: "warehouse__name",
  gross: "gross_amount",
  net: "net_amount",
  status: "_is_invoiced",
};

const getOrdering = (sortConfig) => {
  const field = orderingFields[sortConfig.key] || "date";
  return sortConfig.direction === "desc" ? `-${field}` : field;
};

const GetAllQuotations = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const { allowedDimensions, tenantId } = useAuth();
  const printDimensions = useMemo(
    () =>
      (allowedDimensions || []).filter(
        (dimension) => dimension?.code && dimension.is_active !== false,
      ),
    [allowedDimensions],
  );
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [deleteId, setDeleteId] = useState("");
  const [convertRecord, setConvertRecord] = useState(null);
  const [converting, setConverting] = useState(false);
  const [printModal, setPrintModal] = useState(null);
  const [printLoadingId, setPrintLoadingId] = useState("");
  const printCancelledRef = useRef(false);
  const [limit, setLimit] = useState(10);
  const [sortConfig, setSortConfig] = useState({
    key: "date",
    direction: "desc",
  });

  const loadQuotations = async (
    nextPage = page,
    nextSearch = search,
    nextLimit = limit,
    nextSortConfig = sortConfig,
  ) => {
    setLoading(true);
    setError("");
    try {
      const response = await quotationService.list({
        page: nextPage,
        limit: nextLimit,
        search: nextSearch,
        ordering: getOrdering(nextSortConfig),
      });
      setRecords(response.data || []);
      setTotal(response.total || 0);
      setPage(response.page || nextPage);
    } catch (loadError) {
      setError(
        extractErrorMessage(loadError) || "Failed to load quotations",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuotations(1, "");
  }, []);

  const handleClosePrint = () => {
    printCancelledRef.current = true;
    setPrintModal(null);
  };

  const handleOpenPrint = async (recordId, dimensionCode) => {
    printCancelledRef.current = false;
    setPrintLoadingId(recordId);
    const dimension =
      printDimensions.find((item) => item.code === dimensionCode) ||
      printDimensions.find((item) => item.code === tenantId) ||
      printDimensions[0] ||
      (dimensionCode || tenantId
        ? { code: dimensionCode || tenantId, name: dimensionCode || tenantId }
        : null);
    setPrintModal({
      loading: true,
      quotation: null,
      company: dimensionToCompanyConfig(dimension),
    });
    try {
      let companyDimension = dimension;
      try {
        const items = await dimensionService.list();
        const match =
          (items || []).find((item) => item.code === dimension?.code) ||
          (items || []).find((item) => item.code === tenantId) ||
          (items || [])[0];
        if (match) companyDimension = match;
      } catch {
        // Keep login dimension if lookup fails.
      }
      const quotation = await quotationService.getById(recordId);
      if (printCancelledRef.current) return;
      setPrintModal({
        loading: false,
        quotation,
        company: dimensionToCompanyConfig(companyDimension),
      });
    } catch (printError) {
      if (!printCancelledRef.current) {
        toast.error(
          extractErrorMessage(printError) ||
            "Could not load quotation for printing",
        );
        setPrintModal(null);
      }
    } finally {
      setPrintLoadingId("");
    }
  };

  const confirmDelete = async () => {
    try {
      const response = await quotationService.remove(deleteId);
      toast.success(response.message || "Quotation deleted successfully");
      setDeleteId("");
      await loadQuotations(page, search);
    } catch (deleteError) {
      toast.error(
        extractErrorMessage(deleteError) || "Failed to delete quotation",
      );
    }
  };

  const confirmConvert = async () => {
    if (!convertRecord) return;
    setConverting(true);
    try {
      const response = await quotationService.convert(convertRecord.id);
      toast.success(response.message || "Invoice created from quotation");
      setConvertRecord(null);
      const invoiceId = response.data?.id;
      if (invoiceId) {
        navigate(`/sales-invoices/${invoiceId}/edit`);
        return;
      }
      await loadQuotations(page, search);
    } catch (convertError) {
      toast.error(
        extractErrorMessage(convertError) || "Could not create invoice",
      );
    } finally {
      setConverting(false);
    }
  };

  const handlePageSizeChange = (value) => {
    setLimit(value);
    setPage(1);
    loadQuotations(1, search, value, sortConfig);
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
    loadQuotations(1, search, limit, nextSortConfig);
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Quotations
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Customer offers only. Amounts stay off balances, accounts, and reports until converted to an invoice.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/quotations/create">
              <Button type="button">New quotation</Button>
            </Link>
            <FormInput
              placeholder="Search quotation, customer, warehouse"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  setPage(1);
                  loadQuotations(1, search);
                }
              }}
            />
            <Button
              variant="secondary"
              onClick={() => {
                setPage(1);
                loadQuotations(1, search);
              }}
            >
              Search
            </Button>
          </div>
        </div>
        <StateView
          loading={loading}
          error={error}
          isEmpty={!loading && !error && records.length === 0}
          emptyMessage="No quotations found yet."
        >
          <div className="overflow-hidden rounded-[24px] border border-slate-200 dark:border-slate-700">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-[0.2em] text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    <SortableHeader className="px-4 py-3" label="Quotation" sortKey="quotation" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Date" sortKey="date" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Customer" sortKey="customer" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Warehouse" sortKey="warehouse" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Gross" sortKey="gross" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Net" sortKey="net" sortConfig={sortConfig} onSort={handleSort} />
                    <SortableHeader className="px-4 py-3" label="Status" sortKey="status" sortConfig={sortConfig} onSort={handleSort} />
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-700 dark:bg-slate-800">
                  {records.map((record) => (
                    <tr key={record.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {record.quotationNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {formatDisplayDate(record.date)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {record.customer?.business_name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {record.warehouse?.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {formatDecimal(record.grossAmount)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-blue-600 dark:text-blue-400">
                        {formatDecimal(record.netAmount)}
                      </td>
                      <td className="px-4 py-3">
                        {record.isInvoiced ? (
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            Invoiced {record.invoiceNumber || ""}
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                            Open
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="inline-flex flex-nowrap items-center gap-1 whitespace-nowrap">
                          <DimensionPrintButtons
                            dimensions={printDimensions}
                            recordId={record.id}
                            disabled={printLoadingId === record.id}
                            onPrint={handleOpenPrint}
                          />
                          {!record.isInvoiced ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                className="!px-3 !py-1.5 text-xs"
                                onClick={() => setConvertRecord(record)}
                              >
                                Create invoice
                              </Button>
                              <IconButton
                                icon="edit"
                                label="Edit quotation"
                                onClick={() =>
                                  navigate(`/quotations/${record.id}/edit`)
                                }
                              />
                              <IconButton
                                icon="delete"
                                label="Delete quotation"
                                onClick={() => setDeleteId(record.id)}
                              />
                            </>
                          ) : record.invoiceId ? (
                            <IconButton
                              icon="edit"
                              label="Open invoice"
                              onClick={() =>
                                navigate(`/sales-invoices/${record.invoiceId}/edit`)
                              }
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <PageSizeSelect
              value={limit}
              onChange={handlePageSizeChange}
              disabled={loading}
            />
            {total > limit ? (
              <div className="flex items-center justify-end gap-3">
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => loadQuotations(page - 1, search)}
                >
                  Previous
                </Button>
                <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  Page {page} of {Math.max(1, Math.ceil(total / limit))}
                </span>
                <Button
                  variant="secondary"
                  disabled={page >= Math.ceil(total / limit)}
                  onClick={() => loadQuotations(page + 1, search)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        </StateView>
      </Card>
      <ConfirmModal
        open={Boolean(deleteId)}
        title="Delete Quotation"
        description="This quotation will be removed. It has no effect on stock, balances, or accounts."
        onCancel={() => setDeleteId("")}
        onConfirm={confirmDelete}
      />
      <ConfirmModal
        open={Boolean(convertRecord)}
        title="Create invoice from quotation"
        description={`This will create a sales invoice from ${convertRecord?.quotationNumber || "this quotation"} using today's date. Stock and customer balances will update only after the invoice is created.`}
        confirmLabel="Create invoice"
        confirmVariant="primary"
        confirming={converting}
        onCancel={() => setConvertRecord(null)}
        onConfirm={confirmConvert}
      />
      {printModal ? (
        <QuotationPrintModal
          quotation={printModal.quotation}
          company={printModal.company}
          loading={printModal.loading}
          onClose={handleClosePrint}
          formatDisplayDate={formatDisplayDate}
        />
      ) : null}
    </div>
  );
};

export default GetAllQuotations;
