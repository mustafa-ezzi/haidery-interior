import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Card from "../../../components/ui/Card";
import Button from "../../../components/ui/Button";
import FormInput from "../../../components/ui/FormInput";
import SearchableSelect from "../../../components/ui/SearchableSelect";
import customerService from "../../../api/services/customerService";
import warehouseService from "../../../api/services/warehouseService";
import quotationService from "../../../api/services/quotationService";
import salesmanService from "../../../api/services/salesmanService";
import { formatDecimal } from "../../../utils/format";
import {
  daysBetweenIsoDates,
  formatCalculatedDueDate,
  normalizeDueDays,
} from "../../../utils/dueDays";
import { useToast } from "../../../context/ToastContext";

const QUOTATION_LINE_GRID_COLUMNS =
  "280px 80px 90px 70px 110px 110px 85px 85px 40px";
const QUOTATION_LINE_GRID_MIN_WIDTH = "980px";

const createEmptyLine = () => ({
  productId: "",
  quantity: "1",
  rate: "0",
  discount: "0",
  discountPercent: "0",
});
const toNumber = (value) => {
  const parsedValue = Number(value);
  return Number.isFinite(parsedValue) ? parsedValue : 0;
};
const toRateString = (value) => String(toNumber(value));
const roundMoney = (value) => Math.round(toNumber(value) * 100) / 100;
const roundPercent = (value) => Math.round(toNumber(value) * 100) / 100;
const formatInputNumber = (value) => String(Math.round(toNumber(value)));
const amountFromPercent = (baseAmount, percent) => {
  const base = roundMoney(baseAmount);
  if (base <= 0) return 0;
  const normalizedPercent = Math.min(100, Math.max(0, toNumber(percent)));
  return roundMoney(Math.min(base, (base * normalizedPercent) / 100));
};
const percentFromAmount = (baseAmount, amount) => {
  const base = roundMoney(baseAmount);
  if (base <= 0) return 0;
  return roundPercent(
    (Math.min(base, Math.max(0, toNumber(amount))) / base) * 100,
  );
};
const recalcLineFromPercent = (line) => {
  const baseAmount = toNumber(line.quantity) * toNumber(line.rate);
  const percent = Math.min(100, Math.max(0, toNumber(line.discountPercent)));
  const discount = amountFromPercent(baseAmount, percent);
  return {
    ...line,
    discountPercent: formatInputNumber(percent),
    discount: formatInputNumber(discount),
  };
};
const recalcLineFromAmount = (line) => {
  const baseAmount = toNumber(line.quantity) * toNumber(line.rate);
  const discount = Math.min(baseAmount, Math.max(0, toNumber(line.discount)));
  return {
    ...line,
    discount: formatInputNumber(discount),
    discountPercent: formatInputNumber(percentFromAmount(baseAmount, discount)),
  };
};
const mapLineFromQuotation = (line) => {
  const baseAmount = toNumber(line.quantity) * toNumber(line.rate);
  const discount = toNumber(line.discount);
  return {
    productId: line.productId,
    quantity: String(line.quantity),
    rate: String(line.rate),
    discount: String(line.discount ?? 0),
    discountPercent: formatInputNumber(percentFromAmount(baseAmount, discount)),
  };
};
const lineGrossTotal = (line) => {
  const amount = toNumber(line.quantity) * toNumber(line.rate);
  return Math.max(amount - toNumber(line.discount), 0);
};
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

const CreateUpdateQuotation = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const editingId = id || "";
  const [customers, setCustomers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [salesmen, setSalesmen] = useState([]);
  const [productOptions, setProductOptions] = useState([]);
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    dueDays: "",
    customerId: "",
    warehouseId: "",
    salesmanId: "",
    remarks: "",
    quotationDiscount: "0",
    quotationDiscountPercent: "0",
    lines: [createEmptyLine()],
  });
  const [submitting, setSubmitting] = useState(false);
  const [converting, setConverting] = useState(false);
  const [loadingQuotation, setLoadingQuotation] = useState(Boolean(id));
  const productMap = useMemo(
    () =>
      productOptions.reduce((accumulator, product) => {
        accumulator[product.id] = product;
        return accumulator;
      }, {}),
    [productOptions],
  );
  const lineMetrics = useMemo(
    () =>
      form.lines.map((line) => {
        const quantity = toNumber(line.quantity);
        const rate = toNumber(line.rate);
        const discount = toNumber(line.discount);
        const amount = quantity * rate;
        const totalAmount = Math.max(amount - discount, 0);
        return { amount, discount, totalAmount };
      }),
    [form.lines],
  );
  const grossAmount = useMemo(
    () => lineMetrics.reduce((sum, line) => sum + line.totalAmount, 0),
    [lineMetrics],
  );
  const netAmount = useMemo(
    () => Math.max(grossAmount - toNumber(form.quotationDiscount), 0),
    [grossAmount, form.quotationDiscount],
  );

  const handleCustomerSelect = (customerId, customer) => {
    handleChange("customerId", customerId);
    if (customer) {
      setCustomers((current) =>
        current.some((item) => item.id === customer.id)
          ? current
          : [customer, ...current],
      );
    }
  };
  const handleSalesmanSelect = (salesmanId, salesman) => {
    handleChange("salesmanId", salesmanId);
    if (salesman) {
      setSalesmen((current) =>
        current.some((item) => item.id === salesman.id)
          ? current
          : [salesman, ...current],
      );
    }
  };
  const loadProductOptions = async (warehouseId) => {
    try {
      const response = await quotationService.getProductOptions(warehouseId);
      setProductOptions(response);
    } catch {
      toast.error("Failed to load products");
    }
  };

  useEffect(() => {
    Promise.all([
      customerService.options(),
      warehouseService.options(),
      salesmanService.options(),
    ])
      .then(([customerResponse, warehouseResponse, salesmanResponse]) => {
        setCustomers(customerResponse || []);
        setWarehouses(warehouseResponse || []);
        setSalesmen(salesmanResponse || []);
      })
      .catch(() => toast.error("Failed to load quotation setup options"));
  }, [toast]);

  useEffect(() => {
    loadProductOptions(form.warehouseId);
  }, [form.warehouseId]);

  useEffect(() => {
    const percent = toNumber(form.quotationDiscountPercent);
    if (percent <= 0) return;
    const nextAmount = amountFromPercent(grossAmount, percent);
    setForm((current) => {
      if (roundMoney(current.quotationDiscount) === nextAmount) return current;
      return {
        ...current,
        quotationDiscount: formatInputNumber(nextAmount),
      };
    });
  }, [grossAmount, form.quotationDiscountPercent]);

  useEffect(() => {
    if (!id) {
      setLoadingQuotation(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoadingQuotation(true);
      try {
        const quotation = await quotationService.getById(id);
        if (cancelled) return;
        if (quotation.isInvoiced) {
          toast.error("This quotation is already converted to an invoice.");
          navigate("/quotations", { replace: true });
          return;
        }
        const loadedLines =
          quotation.lines?.length > 0
            ? quotation.lines.map((line) =>
                mapLineFromQuotation({
                  productId: line.productId,
                  quantity: line.quantity,
                  rate: line.rate,
                  discount: line.discount,
                }),
              )
            : [createEmptyLine()];
        const loadedGross = loadedLines.reduce(
          (sum, line) => sum + lineGrossTotal(line),
          0,
        );
        const loadedDiscount = toNumber(quotation.quotationDiscount);
        setForm({
          date: quotation.date,
          dueDays:
            quotation.dueDays !== "" && quotation.dueDays != null
              ? String(quotation.dueDays)
              : daysBetweenIsoDates(quotation.date, quotation.dueDate),
          customerId: quotation.customerId,
          warehouseId: quotation.warehouseId,
          salesmanId: quotation.salesmanId || "",
          remarks: quotation.remarks || "",
          quotationDiscount: formatInputNumber(loadedDiscount),
          quotationDiscountPercent: formatInputNumber(
            percentFromAmount(loadedGross, loadedDiscount),
          ),
          lines: loadedLines,
        });
        await loadProductOptions(quotation.warehouseId);
      } catch (editError) {
        if (!cancelled) {
          toast.error(
            extractErrorMessage(editError) || "Failed to load quotation",
          );
          navigate("/quotations", { replace: true });
        }
      } finally {
        if (!cancelled) setLoadingQuotation(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [id, navigate, toast]);

  const handleChange = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };
  const handleDiscountAmount = (value) => {
    const amount = Math.min(grossAmount, Math.max(0, toNumber(value)));
    setForm((current) => ({
      ...current,
      quotationDiscount: formatInputNumber(amount),
      quotationDiscountPercent: formatInputNumber(
        percentFromAmount(grossAmount, amount),
      ),
    }));
  };
  const handleDiscountPercent = (value) => {
    const percent = Math.min(100, Math.max(0, toNumber(value)));
    const amount = amountFromPercent(grossAmount, percent);
    setForm((current) => ({
      ...current,
      quotationDiscountPercent: formatInputNumber(percent),
      quotationDiscount: formatInputNumber(amount),
    }));
  };
  const handleLineChange = (index, field, value) => {
    setForm((current) => {
      const nextLines = [...current.lines];
      let nextLine = { ...nextLines[index], [field]: value };

      if (field === "productId") {
        nextLine.productId = value;
        nextLine.rate = value ? toRateString(productMap[value]?.net_amount) : "0";
      }

      if (field === "discountPercent") {
        nextLine = recalcLineFromPercent(nextLine);
      } else if (field === "discount") {
        nextLine = recalcLineFromAmount(nextLine);
      } else if (["quantity", "rate", "productId"].includes(field)) {
        nextLine =
          toNumber(nextLine.discountPercent) > 0
            ? recalcLineFromPercent(nextLine)
            : recalcLineFromAmount(nextLine);
      }

      nextLines[index] = nextLine;
      return { ...current, lines: nextLines };
    });
  };
  const addLine = () => {
    setForm((current) => ({
      ...current,
      lines: [...current.lines, createEmptyLine()],
    }));
  };
  const removeLine = (index) => {
    setForm((current) => ({
      ...current,
      lines:
        current.lines.length === 1
          ? [createEmptyLine()]
          : current.lines.filter((_, lineIndex) => lineIndex !== index),
    }));
  };
  const buildPayload = () => ({
    date: form.date,
    due_days: form.dueDays === "" ? null : Number(form.dueDays),
    customer_id: form.customerId,
    warehouse_id: form.warehouseId,
    salesman_id: form.salesmanId || null,
    remarks: form.remarks,
    order_discount: toNumber(form.quotationDiscount),
    lines: form.lines
      .filter((line) => line.productId)
      .map((line) => ({
        product_id: line.productId,
        quantity: toNumber(line.quantity),
        rate: toNumber(line.rate),
        discount: toNumber(line.discount),
      })),
  });
  const validateBeforeSubmit = () => {
    if (!form.customerId) {
      toast.error("Please select a customer");
      return false;
    }
    if (!form.warehouseId) {
      toast.error("Please select a warehouse");
      return false;
    }
    if (!form.date) {
      toast.error("Please select a quotation date");
      return false;
    }
    if (!form.lines.some((line) => line.productId)) {
      toast.error("Please add at least one product line");
      return false;
    }
    if (
      form.lines.some((line) => !line.productId || toNumber(line.quantity) <= 0)
    ) {
      toast.error("Each line needs a product and quantity greater than zero");
      return false;
    }
    return true;
  };

  const saveQuotation = async () => {
    const payload = buildPayload();
    if (editingId) {
      return quotationService.update(editingId, payload);
    }
    return quotationService.create(payload);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validateBeforeSubmit()) return;
    setSubmitting(true);
    try {
      const response = await saveQuotation();
      toast.success(
        response.message ||
          (editingId
            ? "Quotation updated successfully"
            : "Quotation created successfully"),
      );
      navigate("/quotations");
    } catch (submitError) {
      toast.error(extractErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateInvoice = async () => {
    if (!validateBeforeSubmit()) return;
    setConverting(true);
    try {
      const saved = await saveQuotation();
      const quotationId = editingId || saved.data?.id;
      if (!quotationId) {
        throw new Error("Quotation saved but could not be converted.");
      }
      const response = await quotationService.convert(quotationId);
      toast.success(response.message || "Invoice created from quotation");
      const invoiceId = response.data?.id;
      navigate(invoiceId ? `/sales-invoices/${invoiceId}/edit` : "/sales-invoices");
    } catch (convertError) {
      toast.error(extractErrorMessage(convertError));
    } finally {
      setConverting(false);
    }
  };

  const title = editingId ? "Edit Quotation" : "Quotation";
  if (loadingQuotation) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Loading quotation…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              For the customer only. Nothing is posted to stock, balances, or accounts until you create an invoice.
            </p>
          </div>
          <Button
            variant="secondary"
            type="button"
            onClick={() => navigate("/quotations")}
          >
            Back to list
          </Button>
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <FormInput
              label="Quotation Date *"
              type="date"
              required
              value={form.date}
              onChange={(e) => handleChange("date", e.target.value)}
            />
            <div>
              <FormInput
                label="Due Days"
                type="number"
                min="0"
                step="1"
                placeholder="e.g. 5"
                value={form.dueDays}
                onChange={(e) =>
                  handleChange("dueDays", normalizeDueDays(e.target.value))
                }
              />
              {form.dueDays !== "" ? (
                <p className="mt-1 text-xs font-medium text-slate-500">
                  Valid until: {formatCalculatedDueDate(form.date, form.dueDays)}
                </p>
              ) : null}
            </div>
            <SearchableSelect
              label="Customer"
              required
              value={form.customerId}
              onChange={handleCustomerSelect}
              options={customers}
              getOptionLabel={(customer) =>
                customer.business_name || customer.name || "Customer"
              }
              placeholder="Type to search customer"
            />
            <SearchableSelect
              label="Warehouse"
              required
              value={form.warehouseId}
              onChange={(nextValue) => handleChange("warehouseId", nextValue)}
              options={warehouses}
              getOptionLabel={(warehouse) => warehouse.name}
              placeholder="Type to search warehouse"
            />
            <SearchableSelect
              label="Salesman"
              value={form.salesmanId}
              onChange={handleSalesmanSelect}
              options={salesmen}
              getOptionLabel={(salesman) =>
                `${salesman.code ? `${salesman.code} - ` : ""}${salesman.name}`
              }
              placeholder="Type to search salesman"
            />
          </div>
          <FormInput
            label="Remarks"
            as="textarea"
            rows={2}
            placeholder="Notes for this quotation (optional)"
            value={form.remarks}
            onChange={(e) => handleChange("remarks", e.target.value)}
          />
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
            <div style={{ minWidth: QUOTATION_LINE_GRID_MIN_WIDTH }}>
              <div
                className="grid gap-2 bg-indigo-50 px-4 py-3 text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
                style={{ gridTemplateColumns: QUOTATION_LINE_GRID_COLUMNS }}
              >
                <span>Product Name</span>
                <span>Qty</span>
                <span>In Stock</span>
                <span>Unit</span>
                <span>Rate (Price)</span>
                <span>Amount</span>
                <span>Disc %</span>
                <span>Disc (Amt)</span>
                <span />
              </div>
              <div className="space-y-0 divide-y divide-slate-100 px-4 py-2 dark:divide-slate-700">
                {form.lines.map((line, index) => {
                  const selectedProduct = productMap[line.productId];
                  const metrics = lineMetrics[index];
                  return (
                    <div
                      key={`${index}-${line.productId}`}
                      className="grid shrink-0 items-center gap-2 py-3"
                      style={{ gridTemplateColumns: QUOTATION_LINE_GRID_COLUMNS }}
                    >
                      <div className="w-[280px] shrink-0">
                        <SearchableSelect
                          value={line.productId}
                          onChange={(nextValue) =>
                            handleLineChange(index, "productId", nextValue)
                          }
                          options={productOptions}
                          getOptionLabel={(product) =>
                            product.dimension_name
                              ? `${product.name} (${product.dimension_name})`
                              : product.name
                          }
                          placeholder="Type to search product"
                        />
                      </div>
                      <FormInput
                        type="number"
                        min="1"
                        step="1"
                        placeholder="0"
                        value={line.quantity}
                        onChange={(e) =>
                          handleLineChange(index, "quantity", e.target.value)
                        }
                      />
                      <div className="flex items-center rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                        {formatDecimal(selectedProduct?.quantity || 0)}
                      </div>
                      <div className="flex items-center rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                        {selectedProduct?.unit ?? "—"}
                      </div>
                      <FormInput
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={line.rate}
                        onChange={(e) =>
                          handleLineChange(index, "rate", e.target.value)
                        }
                      />
                      <div className="flex items-center rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200">
                        {formatDecimal(metrics?.amount || 0)}
                      </div>
                      <FormInput
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        placeholder="0"
                        value={line.discountPercent}
                        onChange={(e) =>
                          handleLineChange(
                            index,
                            "discountPercent",
                            e.target.value,
                          )
                        }
                      />
                      <FormInput
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={line.discount}
                        onChange={(e) =>
                          handleLineChange(index, "discount", e.target.value)
                        }
                      />
                      <button
                        type="button"
                        onClick={() => removeLine(index)}
                        className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-rose-400 transition hover:bg-rose-50 hover:text-rose-600 dark:bg-rose-950/40 dark:text-rose-400"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="px-4 pb-4">
                <Button type="button" variant="secondary" onClick={addLine}>
                  + Add Product Line
                </Button>
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-3">
            <div className="flex flex-wrap justify-end gap-3">
              <div className="min-w-[180px] rounded-2xl border border-slate-200 bg-white px-5 py-3 dark:border-slate-700 dark:bg-slate-800">
                <p className="mb-1 text-xs text-slate-400 dark:text-slate-500">
                  Quotation Discount (%)
                </p>
                <FormInput
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={form.quotationDiscountPercent}
                  onChange={(e) => handleDiscountPercent(e.target.value)}
                />
              </div>
              <div className="min-w-[180px] rounded-2xl border border-slate-200 bg-white px-5 py-3 dark:border-slate-700 dark:bg-slate-800">
                <p className="mb-1 text-xs text-slate-400 dark:text-slate-500">
                  Quotation Discount (Amount)
                </p>
                <FormInput
                  type="number"
                  min="0"
                  step="1"
                  value={form.quotationDiscount}
                  onChange={(e) => handleDiscountAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="flex w-full justify-end gap-6 border-t border-slate-200 pt-3 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <div className="text-right">
                <p className="mb-0.5 text-xs uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Gross Amount
                </p>
                <p className="text-base font-bold text-slate-800 dark:text-slate-100">
                  {formatDecimal(grossAmount)}
                </p>
              </div>
              <div className="text-right">
                <p className="mb-0.5 text-xs uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Quotation Discount
                </p>
                <p className="text-base font-bold text-slate-800 dark:text-slate-100">
                  - {formatDecimal(toNumber(form.quotationDiscount))}
                </p>
              </div>
              <div className="border-l border-slate-200 pl-6 text-right dark:border-slate-700">
                <p className="mb-0.5 text-xs uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  Quoted Amount
                </p>
                <p className="text-xl font-extrabold text-blue-600 dark:text-blue-400">
                  {formatDecimal(netAmount)}
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-700">
            <Button type="submit" disabled={submitting || converting}>
              {submitting
                ? "Saving..."
                : editingId
                  ? "Update Quotation"
                  : "Save Quotation"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting || converting}
              onClick={handleCreateInvoice}
            >
              {converting ? "Creating invoice..." : "Create invoice"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

export default CreateUpdateQuotation;
