const toFiniteNumber = (value) => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
};

/**
 * Display amounts everywhere with thousand commas and NO decimals.
 * e.g. 1456 → "1,456", 1456.7 → "1,457"
 */
export const formatDecimal = (value) => {
  const numberValue = toFiniteNumber(value);
  if (numberValue === null) {
    return "0";
  }

  const rounded = Math.round(numberValue);
  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
};

/** Alias kept for print layouts — same rules as formatDecimal. */
export const formatMoney = (value) => formatDecimal(value);

/** Parse YYYY-MM-DD (or ISO datetime) as a local calendar date. */
export const parseDateOnly = (value) => {
  if (value == null || value === "") return null;
  const s = String(value).slice(0, 10);
  const parts = s.split("-").map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d);
};

/**
 * Display dates everywhere as day/month/year.
 * e.g. 2026-07-29 → "29/07/2026"
 */
export const formatDate = (value) => {
  if (!value) return "—";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const dd = String(value.getDate()).padStart(2, "0");
    const mm = String(value.getMonth() + 1).padStart(2, "0");
    const yyyy = value.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  const parsed = parseDateOnly(value);
  if (parsed) {
    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const yyyy = parsed.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  const fallback = new Date(value);
  if (!Number.isNaN(fallback.getTime())) {
    const dd = String(fallback.getDate()).padStart(2, "0");
    const mm = String(fallback.getMonth() + 1).padStart(2, "0");
    const yyyy = fallback.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return String(value);
};

/** Empty-safe display for inputs (no em dash). */
export const formatDateInput = (value) => {
  if (!value) return "";
  const formatted = formatDate(value);
  return formatted === "—" ? "" : formatted;
};

/**
 * Parse day/month/year (or ISO) into YYYY-MM-DD for APIs / form state.
 * Returns "" if empty, null if invalid.
 */
export const parseDisplayDateToIso = (value) => {
  if (value == null) return "";
  const raw = String(value).trim();
  if (!raw) return "";

  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }

  const match = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
};

/** Alias used by invoice print helpers. */
export const formatDisplayDate = (value) => formatDate(value);

/** Date + time for audit/support style rows: 29/07/2026, 3:15 PM */
export const formatDateTime = (value) => {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const datePart = formatDate(date);
  const timePart = date.toLocaleTimeString("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
};

/** @deprecated Prefer invoiceDownloadFilename from InvoicePrintLayout */
export const salesInvoicePdfTitle = (invoiceNumber, businessName = "Invoice") => {
  const slug =
    String(businessName || "Invoice")
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "Invoice";
  const digits = String(invoiceNumber || "").match(/(\d+)/g);
  const seq = digits?.length ? digits[digits.length - 1] : "0001";
  return `${slug}-${seq}`;
};

const BELOW_TWENTY = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

const chunkToWords = (n) => {
  if (n === 0) return "";
  if (n < 20) return BELOW_TWENTY[n];
  if (n < 100) {
    const remainder = n % 10;
    return remainder
      ? `${TENS[Math.floor(n / 10)]} ${BELOW_TWENTY[remainder]}`
      : TENS[Math.floor(n / 10)];
  }
  const remainder = n % 100;
  const head = `${BELOW_TWENTY[Math.floor(n / 100)]} Hundred`;
  return remainder ? `${head} ${chunkToWords(remainder)}` : head;
};

const integerToWords = (n) => {
  if (n === 0) return "Zero";

  const scales = [
    { value: 1_000_000_000, label: "Billion" },
    { value: 1_000_000, label: "Million" },
    { value: 1_000, label: "Thousand" },
  ];

  let remaining = n;
  const parts = [];

  for (const scale of scales) {
    if (remaining >= scale.value) {
      const count = Math.floor(remaining / scale.value);
      remaining %= scale.value;
      parts.push(`${chunkToWords(count)} ${scale.label}`);
    }
  }

  if (remaining > 0) {
    parts.push(chunkToWords(remaining));
  }

  return parts.join(" ").replace(/\s+/g, " ").trim();
};

/** e.g. 30000 -> "Rupees Thirty Thousand Only" (whole amounts only) */
export const amountInWords = (value, currencyLabel = "Rupees") => {
  const numberValue = Number(value);
  if (Number.isNaN(numberValue)) {
    return `${currencyLabel} Zero Only`;
  }

  const whole = Math.abs(Math.round(numberValue));
  return `${currencyLabel} ${integerToWords(whole)} Only`;
};
