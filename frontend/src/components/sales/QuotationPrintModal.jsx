import PrintPreviewShell from "../print/PrintPreviewShell";
import { invoiceDownloadFilename } from "../print/InvoicePrintLayout";
import QuotationPrintDocument from "./QuotationPrintDocument";

const QuotationPrintModal = ({
  quotation,
  company,
  loading = false,
  onClose,
  formatDisplayDate,
}) => {
  if (!quotation && !loading) return null;

  const quoteNo =
    quotation?.quotationNumber ||
    quotation?.order_number ||
    quotation?.orderNumber ||
    "Quotation";
  const downloadName = invoiceDownloadFilename(
    `${company?.name || "Quotation"}-Quotation`,
    quoteNo,
  );

  return (
    <PrintPreviewShell
      title={`Quotation preview · ${quoteNo}`}
      subtitle="Print or save as PDF to share with the customer"
      documentTitle={quotation ? downloadName : ""}
      onClose={onClose}
    >
      {loading ? (
        <div className="py-16 text-center text-slate-500">Loading quotation…</div>
      ) : (
        <QuotationPrintDocument
          quotation={quotation}
          formatDisplayDate={formatDisplayDate}
          company={company}
        />
      )}
    </PrintPreviewShell>
  );
};

export default QuotationPrintModal;
