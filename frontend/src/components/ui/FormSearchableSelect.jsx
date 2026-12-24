import { Controller } from "react-hook-form";
import SearchableSelect from "./SearchableSelect";

const formLabelClassName =
  "block text-sm font-semibold text-slate-700 dark:text-slate-200";

/**
 * react-hook-form wrapper around SearchableSelect.
 * Use for any typable dropdown bound with `control` + `name`.
 */
const FormSearchableSelect = ({
  control,
  name,
  label,
  required = false,
  options = [],
  getOptionLabel,
  getOptionValue,
  placeholder = "Type to search…",
  disabled = false,
  error,
  rules,
  showAllOptions = false,
  sortOptions = true,
  className = "",
  onChange: onChangeExtra,
}) => (
  <Controller
    control={control}
    name={name}
    rules={rules}
    render={({ field }) => (
      <SearchableSelect
        label={label}
        required={required}
        value={field.value ?? ""}
        onChange={(nextValue, option) => {
          field.onChange(nextValue);
          onChangeExtra?.(nextValue, option);
        }}
        options={options}
        getOptionLabel={getOptionLabel}
        getOptionValue={getOptionValue}
        placeholder={placeholder}
        disabled={disabled}
        error={error}
        showAllOptions={showAllOptions}
        sortOptions={sortOptions}
        className={className}
        labelClassName={formLabelClassName}
      />
    )}
  />
);

export default FormSearchableSelect;
