import { useEffect, useMemo, useState } from "react";
import Button from "../../components/ui/Button";
import FormInput from "../../components/ui/FormInput";
import SearchableSelect from "../../components/ui/SearchableSelect";
import accountService from "../../api/services/accountService";
import { flattenAccountTree } from "../../utils/accounts";
import { formatDecimal } from "../../utils/format";
import { useToast } from "../../context/ToastContext";

const todayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

/**
 * Shared Record Payment dialog for sales (receive) and purchase (pay) invoices.
 *
 * @param {"sales"|"purchase"} mode
 * @param {object} invoice — mapped list row with balanceAmount / invoice_number
 * @param {(payload) => Promise} onSubmit — service.recordPayment(id, payload)
 */
const RecordPaymentModal = ({ open, mode, invoice, onClose, onSubmit }) => {
  const toast = useToast();
  const outstanding = Number(invoice?.balanceAmount || 0);
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const title = mode === "purchase" ? "Record Payment" : "Record Receipt";
  const partyLabel = mode === "purchase" ? "Supplier" : "Customer";
  const partyName =
    mode === "purchase"
      ? invoice?.supplier?.business_name || invoice?.supplier?.name || "—"
      : invoice?.customer?.business_name || invoice?.customer?.name || "—";

  useEffect(() => {
    if (!open || !invoice) return;
    setDate(todayIso());
    setAmount(String(outstanding > 0 ? Math.round(outstanding) : ""));
    setBankAccountId("");
    setRemarks("");
    setError("");

    let cancelled = false;
    (async () => {
      setLoadingAccounts(true);
      try {
        const accountsResponse = await accountService.list();
        const flatAccounts = flattenAccountTree(
          Array.isArray(accountsResponse)
            ? accountsResponse
            : accountsResponse.data || [],
        );
        const bankCash = flatAccounts.filter(
          (account) =>
            account.is_postable &&
            account.account_group === "ASSET" &&
            account.is_active &&
            (account.account_type === "BANK" || account.account_type === "CASH"),
        );
        if (!cancelled) {
          setAccounts(bankCash);
          if (bankCash.length === 1) {
            setBankAccountId(String(bankCash[0].id));
          }
        }
      } catch {
        if (!cancelled) {
          toast.error("Failed to load bank/cash accounts");
        }
      } finally {
        if (!cancelled) setLoadingAccounts(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, invoice?.id, outstanding, toast]);

  const accountOptions = useMemo(
    () =>
      accounts.map((account) => ({
        id: String(account.id),
        label: `${account.code} - ${account.name} (${account.account_type})`,
      })),
    [accounts],
  );

  if (!open || !invoice) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    const parsedAmount = Number(amount);
    if (!date) {
      setError("Payment date is required.");
      return;
    }
    if (!bankAccountId) {
      setError("Select a bank or cash account.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Enter a valid amount greater than zero.");
      return;
    }
    if (parsedAmount - outstanding > 0.009) {
      setError(`Amount cannot exceed outstanding ${formatDecimal(outstanding)}.`);
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmit({
        date,
        bank_account_id: bankAccountId,
        amount: String(Math.round(parsedAmount)),
        remarks: remarks.trim(),
      });
      toast.success(result?.message || "Payment recorded successfully");
      onClose(true);
    } catch (submitError) {
      setError(extractErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-md dark:bg-black/60">
      <div className="w-full max-w-lg rounded-[30px] border border-white/65 bg-white/92 p-6 shadow-[0_30px_100px_-32px_rgba(15,23,42,0.5)] dark:border-slate-700 dark:bg-slate-900/95">
        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {title}
        </h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Invoice {invoice.invoice_number || invoice.invoiceNumber} · {partyLabel}:{" "}
          {partyName}
        </p>
        <p className="mt-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
          Outstanding: {formatDecimal(outstanding)}
        </p>

        <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
          <FormInput
            label="Payment date"
            required
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <FormInput
            label="Amount"
            required
            type="number"
            step="1"
            min="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <SearchableSelect
            label="Bank / Cash account"
            required
            value={bankAccountId}
            onChange={(nextValue) => setBankAccountId(String(nextValue || ""))}
            options={accountOptions}
            getOptionLabel={(opt) => opt.label}
            getOptionValue={(opt) => opt.id}
            placeholder={
              loadingAccounts ? "Loading accounts…" : "Type to search account"
            }
            disabled={loadingAccounts}
            labelClassName="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          />
          <FormInput
            label="Reference / notes"
            as="textarea"
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
          {error ? (
            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => onClose(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || outstanding <= 0}>
              {submitting ? "Saving…" : "Save payment"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RecordPaymentModal;
