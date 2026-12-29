import { useEffect, useMemo, useState } from "react";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import FormInput from "../../components/ui/FormInput";
import SearchableSelect from "../../components/ui/SearchableSelect";
import StateView from "../../components/StateView";
import productService from "../../api/services/productService";
import warehouseService from "../../api/services/warehouseService";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import ReportPrintWrapper from "../../components/print/ReportPrintWrapper";
import { formatDate, formatDecimal } from "../../utils/format";
import { extractErrorMessage, startOfYear, todayIso } from "./shared/reportHelpers";

const money = (value) => formatDecimal(value);

const KpiCard = ({ label, value, tone = "slate" }) => {
  const toneMap = {
    slate: "border-slate-200 bg-slate-50 text-slate-900",
    blue: "border-blue-200 bg-blue-50 text-blue-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    rose: "border-rose-200 bg-rose-50 text-rose-900",
  };
  return (
    <div className={`rounded-2xl border px-4 py-3 ${toneMap[tone]}`}>
      <p className="text-[11px] font-bold uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 text-xl font-extrabold">{value}</p>
    </div>
  );
};

const DataTable = ({ title, rows, columns, emptyMessage }) => (
  <Card className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-lg font-bold text-slate-900">{title}</h3>
      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
        {rows.length} rows
      </span>
    </div>
    {rows.length ? (
      <div className="overflow-hidden rounded-[24px] border border-slate-200">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.key}
                    className={`px-4 py-3 ${column.align === "right" ? "text-right" : ""}`}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {rows.map((row, index) => (
                <tr key={row.id || row.product_id || row.date || `${title}-${index}`}>
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`px-4 py-3 text-slate-700 ${
                        column.align === "right" ? "text-right" : ""
                      } ${column.strong ? "font-semibold text-slate-900" : ""}`}
                    >
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    ) : (
      <p className="text-sm text-slate-500">{emptyMessage}</p>
    )}
  </Card>
);

const InventoryReportPage = () => {
  const toast = useToast();
  const { tenantId } = useAuth();
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loadingSetup, setLoadingSetup] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  const [form, setForm] = useState({
    fromDate: startOfYear(),
    toDate: todayIso(),
    productId: "",
    warehouseId: "",
  });

  useEffect(() => {
    const loadSetup = async () => {
      setLoadingSetup(true);
      try {
        const [productItems, warehouseItems] = await Promise.all([
          productService.options(tenantId),
          warehouseService.options(tenantId),
        ]);
        setProducts(productItems || []);
        setWarehouses(warehouseItems || []);
      } catch {
        toast.error("Failed to load report filters");
        setProducts([]);
        setWarehouses([]);
      } finally {
        setLoadingSetup(false);
      }
    };
    loadSetup();
  }, [tenantId, toast]);

  const handleChange = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleGenerate = async (event) => {
    event.preventDefault();
    setError("");
    if (!form.fromDate || !form.toDate) {
      toast.error("Please select both from and to dates");
      return;
    }
    if (form.fromDate > form.toDate) {
      toast.error("From date cannot be after to date");
      return;
    }

    setLoadingReport(true);
    try {
      const params = {
        from_date: form.fromDate,
        to_date: form.toDate,
      };
      if (form.productId) params.product_id = form.productId;
      if (form.warehouseId) params.warehouse_id = form.warehouseId;
      const response = await productService.getInventoryReport(params, tenantId);
      setReport(response);
    } catch (reportError) {
      const message = extractErrorMessage(reportError) || "Failed to generate inventory report";
      setError(message);
      toast.error(message);
    } finally {
      setLoadingReport(false);
    }
  };

  const summary = report?.summary || {};
  const productColumns = useMemo(
    () => [
      { key: "product_name", label: "Product", strong: true },
      { key: "unit_name", label: "UOM" },
      { key: "opening_quantity", label: "Opening", align: "right", render: (row) => money(row.opening_quantity) },
      { key: "inward_quantity", label: "In", align: "right", render: (row) => money(row.inward_quantity) },
      { key: "outward_quantity", label: "Out", align: "right", render: (row) => money(row.outward_quantity) },
      { key: "closing_quantity", label: "Closing", align: "right", render: (row) => money(row.closing_quantity) },
      { key: "average_cost", label: "Avg Cost", align: "right", render: (row) => money(row.average_cost) },
      { key: "closing_value", label: "Closing Value", align: "right", render: (row) => money(row.closing_value) },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <Card className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Inventory Report</h2>
          <p className="mt-1 text-sm text-slate-500">
            Review stock by product and follow inventory movements across a date timeline.
          </p>
        </div>

        <form className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" onSubmit={handleGenerate}>
          <FormInput
            label="From Date"
            type="date"
            required
            value={form.fromDate}
            onChange={(event) => handleChange("fromDate", event.target.value)}
          />
          <FormInput
            label="To Date"
            type="date"
            required
            value={form.toDate}
            onChange={(event) => handleChange("toDate", event.target.value)}
          />
          <SearchableSelect
            label="Product"
            value={form.productId}
            disabled={loadingSetup}
            options={products}
            onChange={(productId) => handleChange("productId", productId)}
            getOptionLabel={(product) => product.name || "Product"}
            placeholder="All products"
          />
          <SearchableSelect
            label="Warehouse"
            value={form.warehouseId}
            disabled={loadingSetup}
            options={warehouses}
            onChange={(warehouseId) => handleChange("warehouseId", warehouseId)}
            getOptionLabel={(warehouse) => warehouse.name || "Warehouse"}
            placeholder="All warehouses"
          />
          <div className="flex items-end md:col-span-2 xl:col-span-4">
            <Button type="submit" disabled={loadingSetup || loadingReport}>
              {loadingReport ? "Generating..." : "Generate Report"}
            </Button>
          </div>
        </form>
      </Card>

      <StateView
        loading={loadingReport}
        error={error}
        isEmpty={!loadingReport && !error && !report}
        emptyMessage="Generate the report to view inventory data."
      >
        {report ? (
          <ReportPrintWrapper
            title="Inventory Report"
            subtitle={`${formatDate(report.from_date)} to ${formatDate(report.to_date)}`}
            orientation="landscape"
            metaLeft={[
              { label: "Report Type", value: "Inventory Report" },
              {
                label: "Range",
                value: `${formatDate(report.from_date)} to ${formatDate(report.to_date)}`,
              },
              ...(report.warehouse_name
                ? [{ label: "Warehouse", value: report.warehouse_name }]
                : []),
            ]}
          >
            <div className="space-y-6">
              <Card className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
                  <KpiCard label="Products" value={summary.product_count || 0} />
                  <KpiCard label="Opening Qty" value={money(summary.opening_quantity)} />
                  <KpiCard label="Inward Qty" value={money(summary.inward_quantity)} tone="emerald" />
                  <KpiCard label="Outward Qty" value={money(summary.outward_quantity)} tone="rose" />
                  <KpiCard label="Closing Qty" value={money(summary.closing_quantity)} tone="blue" />
                  <KpiCard label="Closing Value" value={money(summary.closing_value)} tone="amber" />
                </div>
              </Card>

              <DataTable
                title="Date Timeline"
                rows={report.daily_rows || []}
                columns={[
                  { key: "date", label: "Date", strong: true, render: (row) => formatDate(row.date) },
                  { key: "qty_in", label: "In", align: "right", render: (row) => money(row.qty_in) },
                  { key: "qty_out", label: "Out", align: "right", render: (row) => money(row.qty_out) },
                  { key: "closing_quantity", label: "Closing Qty", align: "right", render: (row) => money(row.closing_quantity) },
                  { key: "movement_count", label: "Movements", align: "right" },
                ]}
                emptyMessage="No inventory movements in this date range."
              />

              <DataTable
                title="By Product"
                rows={report.product_rows || []}
                columns={productColumns}
                emptyMessage="No product stock found for this period."
              />

              <DataTable
                title="Movement Timeline"
                rows={report.timeline_rows || []}
                columns={[
                  { key: "date", label: "Date", render: (row) => formatDate(row.date) },
                  { key: "product_name", label: "Product", strong: true },
                  { key: "warehouse_name", label: "Warehouse" },
                  { key: "source_label", label: "Type" },
                  { key: "reference", label: "Reference" },
                  { key: "qty_in", label: "In", align: "right", render: (row) => money(row.qty_in) },
                  { key: "qty_out", label: "Out", align: "right", render: (row) => money(row.qty_out) },
                  { key: "running_quantity", label: "Running Qty", align: "right", render: (row) => money(row.running_quantity) },
                  { key: "value", label: "Value", align: "right", render: (row) => money(row.value) },
                ]}
                emptyMessage="No inventory movements in this date range."
              />
            </div>
          </ReportPrintWrapper>
        ) : null}
      </StateView>
    </div>
  );
};

export default InventoryReportPage;
