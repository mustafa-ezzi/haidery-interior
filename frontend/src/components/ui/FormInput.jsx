import { forwardRef, useEffect, useState } from "react";
import {
  formatDateInput,
  parseDisplayDateToIso,
} from "../../utils/format";

const inputClassName = (className = "") => `theme-input ${className}`;

const DateTextInput = forwardRef(function DateTextInput(
  {
    className = "",
    value,
    defaultValue,
    onChange,
    onBlur,
    name,
    required,
    disabled,
    placeholder = "DD/MM/YYYY",
    onFocus,
    ...rest
  },
  ref,
) {
  const initialIso =
    value !== undefined && value !== null && value !== ""
      ? String(value)
      : defaultValue != null && defaultValue !== ""
        ? String(defaultValue)
        : "";
  const [text, setText] = useState(() => formatDateInput(initialIso));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused && value !== undefined) {
      setText(formatDateInput(value));
    }
  }, [value, focused]);

  const emit = (nextIso, originalEvent) => {
    if (!onChange) return;
    onChange({
      ...originalEvent,
      target: {
        ...(originalEvent?.target || {}),
        name: name || originalEvent?.target?.name,
        value: nextIso,
        type: "date",
      },
      currentTarget: {
        ...(originalEvent?.currentTarget || {}),
        name: name || originalEvent?.currentTarget?.name,
        value: nextIso,
        type: "date",
      },
    });
  };

  return (
    <input
      {...rest}
      ref={ref}
      name={name}
      required={required}
      disabled={disabled}
      type="text"
      inputMode="numeric"
      placeholder={placeholder}
      autoComplete="off"
      className={inputClassName(className)}
      value={text}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const iso = parseDisplayDateToIso(next);
        if (iso) emit(iso, event);
      }}
      onBlur={(event) => {
        setFocused(false);
        const iso = parseDisplayDateToIso(event.target.value);
        if (iso) {
          setText(formatDateInput(iso));
          emit(iso, event);
        } else if (!String(event.target.value).trim()) {
          setText("");
          emit("", event);
        } else if (value !== undefined) {
          setText(formatDateInput(value));
        } else {
          setText(formatDateInput(initialIso));
        }
        onBlur?.(event);
      }}
    />
  );
});

const FormInput = forwardRef(function FormInput(
  {
    label,
    required = false,
    error,
    as = "input",
    className = "",
    type,
    step,
    min,
    ...props
  },
  ref,
) {
  const isNumber = as === "input" && type === "number";
  const isDate = as === "input" && type === "date";
  // Amount arrows must move 1,2,3… — min 0.01 + step 1 causes 0.01, 1.01, 2.01
  const resolvedStep = isNumber ? (step ?? "1") : step;
  const resolvedMin =
    isNumber && (min === "0.01" || min === 0.01) ? "1" : min;

  return (
    <div className="space-y-2">
      {label && (
        <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}
      {isDate ? (
        <DateTextInput
          ref={ref}
          className={className}
          required={required}
          {...props}
        />
      ) : (
        (() => {
          const Component = as;
          return (
            <Component
              ref={ref}
              className={inputClassName(className)}
              type={type}
              step={resolvedStep}
              min={resolvedMin}
              {...props}
            />
          );
        })()
      )}
      {error && (
        <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
});

export default FormInput;
