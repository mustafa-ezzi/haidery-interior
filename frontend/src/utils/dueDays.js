import { formatDate, parseDateOnly } from "./format";

const toIsoDate = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

export const normalizeDueDays = (value) => {
  if (value === "" || value == null) return "";
  const days = Number(value);
  if (!Number.isFinite(days) || days < 0) return "";
  return String(Math.trunc(days));
};

export const addDaysToIsoDate = (isoDate, daysValue) => {
  const days = normalizeDueDays(daysValue);
  const start = parseDateOnly(isoDate);
  if (!start || days === "") return "";
  const next = new Date(start);
  next.setDate(next.getDate() + Number(days));
  return toIsoDate(next);
};

export const daysBetweenIsoDates = (fromIso, toIso) => {
  const start = parseDateOnly(fromIso);
  const end = parseDateOnly(toIso);
  if (!start || !end) return "";
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  return diff >= 0 ? String(diff) : "";
};

export const formatCalculatedDueDate = (isoDate, daysValue) => {
  const dueDate = addDaysToIsoDate(isoDate, daysValue);
  return dueDate ? formatDate(dueDate) : "";
};
