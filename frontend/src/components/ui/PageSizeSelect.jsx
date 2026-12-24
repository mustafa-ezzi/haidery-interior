import SearchableSelect from "./SearchableSelect";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100].map((size) => ({
  value: size,
  label: String(size),
}));

const compactInputClassName =
  "w-[4.5rem] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:focus:ring-blue-900/40";

const PageSizeSelect = ({ value, onChange, disabled = false }) => (
  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
    Rows
    <SearchableSelect
      value={value}
      onChange={(nextValue) => onChange(Number(nextValue))}
      options={PAGE_SIZE_OPTIONS}
      placeholder="Rows"
      disabled={disabled}
      sortOptions={false}
      inputClassName={compactInputClassName}
      className="!space-y-0"
      labelClassName="sr-only"
      label="Rows per page"
    />
  </label>
);

export default PageSizeSelect;
