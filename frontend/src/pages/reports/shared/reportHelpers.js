export const extractErrorMessage = (error) => {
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

const toLocalIsoDate = (value) => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const startOfYear = () => {
  const now = new Date();
  return toLocalIsoDate(new Date(now.getFullYear(), 0, 1));
};

export const todayIso = () => toLocalIsoDate(new Date());

export const COMPANY_NAME = "Haidery Interior";

export const scopeLabel = (_tenantScope) => COMPANY_NAME;

/** Single-company mode: always resolve to the user's tenant. */
export const resolveReportTenant = (_tenantScope, tenantId, _dimensions = []) =>
  tenantId || "";


/** Standard left-column meta for report print vouchers. */
export const reportPrintMetaLeft = (entries = []) =>
  entries.filter((item) => item && item.label && item.value != null && item.value !== "");


