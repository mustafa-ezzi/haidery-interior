import { useEffect, useMemo, useState } from "react";
import Button from "../ui/Button";
import FormInput from "../ui/FormInput";
import SearchableSelect from "../ui/SearchableSelect";
import { formatMoney } from "../../utils/format";
import { useAuth } from "../../context/AuthContext";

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

const PartyOpeningBalanceModal = ({
  open,
  onClose,
  partyType,
  partyLabel,
  partyOptions = [],
  loadingParties = false,
  editingRecord = null,
  onSubmit,
}) => {
  const { tenantId } = useAuth();
  const [partyId, setPartyId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const isCustomer = partyType === "customer";
  const partyTypeValue = isCustomer ? "CUSTOMER" : "SUPPLIER";

  const availableParties = useMemo(() => {
    if (!editingRecord) return partyOptions;
    const currentId = isCustomer
      ? editingRecord.customerId || editingRecord.customer?.id
      : editingRecord.supplierId || editingRecord.supplier?.id;
    if (currentId && !partyOptions.some((party) => party.id === currentId)) {
      const name =
        editingRecord.partyName ||
        editingRecord.customer?.business_name ||
        editingRecord.supplier?.business_name ||
        "Selected party";
      return [{ id: currentId, business_name: name }, ...partyOptions];
    }
    return partyOptions;
  }, [editingRecord, isCustomer, partyOptions]);

  const filteredParties = useMemo(() => availableParties, [availableParties]);

  useEffect(() => {
    if (!open) return;
    setError("");
    if (editingRecord) {
      const selectedPartyId = isCustomer
        ? editingRecord.customerId || editingRecord.customer?.id || ""
        : editingRecord.supplierId || editingRecord.supplier?.id || "";
      setPartyId(selectedPartyId);
      setDate(String(editingRecord.date || "").slice(0, 10));
      setAmount(String(editingRecord.amount ?? ""));
      setRemarks(editingRecord.remarks || "");
    } else {
      setPartyId(availableParties[0]?.id || "");
      setDate(new Date().toISOString().slice(0, 10));
      setAmount("");
      setRemarks("");
    }
  }, [open, editingRecord, isCustomer, availableParties]);

  if (!open) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (!partyId) {
      setError(`Please select a ${partyLabel.toLowerCase()}.`);
      return;
    }
    if (!tenantId) {
      setError("Company workspace is not available.");
      return;
    }
    if (!date) {
      setError("Please select an opening date.");
      return;
    }
    if (!amount || Number(amount) <= 0) {
      setError("Opening amount must be greater than zero.");
      return;
    }

    const payload = {
      party_type: partyTypeValue,
      tenant_id: tenantId,
      date,
      amount: Number(amount),
      remarks: remarks.trim(),
    };
    if (isCustomer) {
      payload.customer_id = partyId;
    } else {
      payload.supplier_id = partyId;
    }

    setSubmitting(true);
    try {
      await onSubmit(payload, editingRecord?.id || "", tenantId);
      onClose();
    } catch (submitError) {
      setError(extractErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-md">
      <div className="w-full max-w-md rounded-[30px] border border-white/65 bg-white/95 p-6 shadow-[0_30px_100px_-32px_rgba(15,23,42,0.5)]">
        <h3 className="text-lg font-bold text-slate-900">
          {editingRecord ? "Edit" : "Add"} Opening Account
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Pick a customer or supplier for this opening balance.
        </p>

        <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-1">
            <SearchableSelect
              label={`${partyLabel}`}
              required
              value={partyId}
              disabled={Boolean(editingRecord) || loadingParties}
              showAllOptions
              options={filteredParties}
              onChange={(nextValue) => setPartyId(nextValue)}
              getOptionLabel={(party) => party.business_name || "Unnamed"}
              getOptionValue={(party) => party.id}
              placeholder={
                loadingParties
                  ? "Loading parties..."
                  : `Type to search ${partyLabel.toLowerCase()}`
              }
            />
          </div>

          <FormInput
            label="Opening Date"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />

          <FormInput
            label="Opening Amount"
            type="number"
            min="1"
            step="1"
            required
            placeholder="0"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />

          {amount ? (
            <p className="text-xs text-slate-500">
              Amount preview: {formatMoney(amount)}
            </p>
          ) : null}

          <FormInput
            label="Remarks"
            as="textarea"
            rows={2}
            placeholder="Optional notes"
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
          />

          {error ? <p className="text-sm text-rose-600">{error}</p> : null}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : editingRecord ? "Update" : "Save"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default PartyOpeningBalanceModal;
