import axiosInstance from "../axiosInstance";

const BASE_URL = "/sales/quotations/";

const mapQuotation = (quotation) => ({
  ...quotation,
  quotationNumber: quotation.order_number ?? quotation.quotationNumber ?? "",
  customerId: quotation.customer?.id || "",
  warehouseId: quotation.warehouse?.id || "",
  salesmanId: quotation.salesman?.id || "",
  dueDate: quotation.due_date ?? quotation.dueDate ?? "",
  dueDays: quotation.due_days ?? quotation.dueDays ?? "",
  quotationDiscount: quotation.order_discount ?? quotation.orderDiscount ?? 0,
  grossAmount: quotation.gross_amount ?? quotation.grossAmount ?? 0,
  netAmount: quotation.net_amount ?? quotation.netAmount ?? 0,
  isInvoiced: Boolean(quotation.is_invoiced ?? quotation.isInvoiced),
  invoiceId: quotation.invoice_id ?? quotation.invoiceId ?? "",
  invoiceNumber: quotation.invoice_number ?? quotation.invoiceNumber ?? "",
  lines: (quotation.lines || []).map((line) => ({
    ...line,
    productId: line.product?.id || line.product_id || "",
    productName: line.product?.name || "",
  })),
});

class QuotationService {
  async list({ page = 1, limit = 20, search = "", invoiced = "", ordering = "" } = {}) {
    const params = { page, limit, search, ordering };
    if (invoiced === true || invoiced === false) {
      params.invoiced = invoiced ? "true" : "false";
    }
    const response = await axiosInstance.get(BASE_URL, { params });
    const items = response.data.data || response.data.results || [];
    return {
      data: items.map(mapQuotation),
      total: response.data.total || 0,
      page: response.data.page || page,
      limit: response.data.limit || limit,
    };
  }

  async getById(id) {
    const response = await axiosInstance.get(`${BASE_URL}${id}/`);
    return mapQuotation(response.data.data || response.data);
  }

  async create(payload) {
    const response = await axiosInstance.post(BASE_URL, payload);
    return {
      data: mapQuotation(response.data.data || response.data),
      message: response.data.message || "Quotation created successfully",
    };
  }

  async update(id, payload) {
    const response = await axiosInstance.put(`${BASE_URL}${id}/`, payload);
    return {
      data: mapQuotation(response.data.data || response.data),
      message: response.data.message || "Quotation updated successfully",
    };
  }

  async remove(id) {
    const response = await axiosInstance.delete(`${BASE_URL}${id}/`);
    return {
      data: null,
      message: response.data.message || "Quotation deleted successfully",
    };
  }

  async convert(id) {
    const response = await axiosInstance.post(`${BASE_URL}${id}/convert/`);
    return {
      data: response.data.data || response.data,
      message: response.data.message || "Invoice created from quotation",
    };
  }

  async getProductOptions(warehouseId, search = "") {
    const response = await axiosInstance.get(`${BASE_URL}product-options/`, {
      params: {
        warehouse_id: warehouseId || "",
        search,
      },
    });
    return response.data.data || [];
  }
}

export default new QuotationService();
