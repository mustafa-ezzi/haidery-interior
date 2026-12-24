import InvoicePrintLayout, { num } from "../print/InvoicePrintLayout";
import { formatMoney } from "../../utils/format";

const QUOTATION_TERMS = [
  "This quotation is an offer only and is not a tax invoice.",
  "Prices are valid until the due date mentioned above, unless withdrawn earlier.",
  "Quoted amounts are not posted to customer balances or accounts until an invoice is issued.",
  "All disputes are subject to local jurisdiction only.",
];

const QuotationPrintDocument = ({ quotation, formatDisplayDate, company }) => {
  if (!quotation) return null;

  const quoteNo =
    quotation.quotationNumber || quotation.order_number || quotation.orderNumber || "—";
  const customer = quotation.customer || {};
  const customerName = customer.name || customer.business_name || "—";
  const companyName = customer.business_name || "";
  const address = customer.address || "";
  const phone = customer.phone_number || customer.phone || "";
  const dateStr = quotation.date ? formatDisplayDate(quotation.date) : "—";
  const dueRaw = quotation.dueDate ?? quotation.due_date;
  const dueStr = dueRaw ? formatDisplayDate(dueRaw) : "—";
  const remarks = (quotation.remarks || "").trim();
  const lines = quotation.lines || [];
  const hasLineDiscount = lines.some((line) => num(line.discount) > 0);

  const subTotal = num(quotation.gross_amount ?? quotation.grossAmount);
  const quotationDiscount = num(
    quotation.quotationDiscount ?? quotation.order_discount ?? quotation.orderDiscount,
  );
  const total = num(quotation.net_amount ?? quotation.netAmount);

  const columns = [
    {
      key: "index",
      label: "#",
      width: "w-10",
      render: (_line, index) => (
        <span className="text-slate-500">{index + 1}</span>
      ),
    },
    {
      key: "item",
      label: "Item & Description",
      render: (line) => {
        const name = line.productName || line.product?.name || "—";
        const sku = line.product?.sku || line.sku || "";
        return (
          <div>
            <p className="font-bold text-slate-900">{name}</p>
            {sku ? (
              <p className="mt-0.5 text-[11px] text-slate-500">{sku}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "qty",
      label: "Qty",
      align: "right",
      render: (line) => {
        const qty = num(line.quantity);
        const uom = line.uomName || line.uom_name || line.product?.uom_name || "";
        return (
          <div>
            <p className="font-semibold">{formatMoney(qty)}</p>
            {uom ? (
              <p className="mt-0.5 text-[11px] font-normal text-slate-500">
                {uom}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "rate",
      label: "Rate",
      align: "right",
      render: (line) => formatMoney(num(line.rate)),
    },
    ...(hasLineDiscount
      ? [
          {
            key: "discount",
            label: "Discount",
            align: "right",
            render: (line) => {
              const disc = num(line.discount);
              return disc > 0 ? formatMoney(disc) : "—";
            },
          },
        ]
      : []),
    {
      key: "amount",
      label: "Amount",
      align: "right",
      className: "font-bold text-slate-900",
      render: (line) =>
        formatMoney(num(line.total_amount ?? line.totalAmount)),
    },
  ];

  return (
    <InvoicePrintLayout
      documentTitle="QUOTATION"
      numberLabel="Quotation#"
      dateLabel="Quotation Date"
      balanceLabel="Quoted Amount"
      company={company}
      invoiceNumber={quoteNo}
      partyLabel="Prepared For"
      partyName={customerName}
      partyCompany={companyName !== customerName ? companyName : ""}
      partyAddress={address}
      partyPhone={phone}
      invoiceDate={dateStr}
      dueDate={dueStr}
      termsLabel={dueRaw ? "Valid until" : "Offer"}
      lines={lines}
      columns={columns}
      subTotal={subTotal}
      discount={quotationDiscount}
      total={total}
      balanceDue={total}
      remarks={remarks}
      notes="This quotation is for customer review. It does not create a receivable until converted to an invoice."
      terms={QUOTATION_TERMS}
    />
  );
};

export default QuotationPrintDocument;
