import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

const defaultInputClassName =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-100 dark:focus:ring-blue-900/40";

const defaultGetOptionLabel = (option) =>
  option?.label ?? option?.name ?? String(option ?? "");

const defaultGetOptionValue = (option) =>
  option?.value ?? option?.id ?? "";

const filterLocalOptions = (options, query, getOptionLabel) => {
  const term = String(query || "")
    .trim()
    .toLowerCase();
  if (!term) return options;
  return options.filter((option) =>
    String(getOptionLabel(option) || "")
      .toLowerCase()
      .includes(term),
  );
};

const sortOptionsAlphabetically = (options, getOptionLabel) =>
  [...(options || [])].sort((first, second) =>
    String(getOptionLabel(first) || "").localeCompare(
      String(getOptionLabel(second) || ""),
      undefined,
      { numeric: true, sensitivity: "base" },
    ),
  );

const SearchableSelect = ({
  label,
  required = false,
  value = "",
  onChange,
  options: localOptions,
  onSearch,
  resolveValue,
  getOptionLabel = defaultGetOptionLabel,
  getOptionValue = defaultGetOptionValue,
  placeholder = "Type to search…",
  disabled = false,
  showAllOptions = false,
  error,
  className = "",
  inputClassName = "",
  labelClassName = "",
  sortOptions = true,
}) => {
  const listId = useId();
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const usesLocalOptions = Array.isArray(localOptions);
  const [query, setQuery] = useState("");
  const [remoteOptions, setRemoteOptions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resolvedLabel, setResolvedLabel] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 240,
  });

  const displayOptions = useMemo(() => {
    let nextOptions;
    if (usesLocalOptions) {
      // While a selected label is showing unchanged, list everything so the
      // user can pick another option without clearing first.
      const filterQuery =
        open && resolvedLabel && query === resolvedLabel ? "" : query;
      nextOptions = filterLocalOptions(
        localOptions,
        open ? filterQuery : "",
        getOptionLabel,
      );
    } else {
      nextOptions = remoteOptions;
    }
    return sortOptions
      ? sortOptionsAlphabetically(nextOptions, getOptionLabel)
      : nextOptions;
  }, [
    getOptionLabel,
    localOptions,
    open,
    query,
    remoteOptions,
    resolvedLabel,
    sortOptions,
    usesLocalOptions,
  ]);

  const updateMenuPosition = () => {
    const input = inputRef.current;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    const viewportPadding = 8;
    let maxHeight = null;
    let top = rect.bottom + 4;

    if (!showAllOptions) {
      const preferredMaxHeight = 280;
      const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
      const spaceAbove = rect.top - viewportPadding;
      const openUpward = spaceBelow < 160 && spaceAbove > spaceBelow;
      maxHeight = Math.max(
        120,
        Math.min(preferredMaxHeight, openUpward ? spaceAbove : spaceBelow),
      );
      top = openUpward
        ? Math.max(viewportPadding, rect.top - maxHeight - 4)
        : rect.bottom + 4;
    } else {
      const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
      const spaceAbove = rect.top - viewportPadding;
      const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
      const preferredMaxHeight = Math.min(560, Math.floor(window.innerHeight * 0.72));
      maxHeight = Math.max(
        220,
        Math.min(preferredMaxHeight, openUpward ? spaceAbove : spaceBelow),
      );
      top = openUpward
        ? Math.max(viewportPadding, rect.top - maxHeight - 4)
        : rect.bottom + 4;
    }

    setMenuStyle({
      top,
      left: rect.left,
      width: rect.width,
      maxHeight,
    });
  };

  useLayoutEffect(() => {
    if (!open || disabled) return undefined;
    updateMenuPosition();
    const handleReposition = () => updateMenuPosition();
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, disabled, displayOptions.length, loading]);

  useEffect(() => {
    if (!value && value !== 0) {
      setResolvedLabel("");
      if (!open) setQuery("");
      return;
    }

    let cancelled = false;
    const loadSelected = async () => {
      try {
        let option = null;
        if (usesLocalOptions) {
          option =
            localOptions.find(
              (item) => String(getOptionValue(item)) === String(value),
            ) || null;
        } else if (resolveValue) {
          option = await resolveValue(value);
        }
        if (cancelled || !option) return;
        const labelText = getOptionLabel(option);
        setResolvedLabel(labelText);
        if (!open) setQuery(labelText);
      } catch {
        if (!cancelled) {
          setResolvedLabel("");
        }
      }
    };

    loadSelected();
    return () => {
      cancelled = true;
    };
  }, [
    getOptionLabel,
    getOptionValue,
    localOptions,
    open,
    resolveValue,
    usesLocalOptions,
    value,
  ]);

  useEffect(() => {
    if (!open || usesLocalOptions) return undefined;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const results = await onSearch(query.trim());
        if (!cancelled) setRemoteOptions(results || []);
      } catch {
        if (!cancelled) setRemoteOptions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, onSearch, usesLocalOptions]);

  useEffect(() => {
    if (!open) {
      setHighlightIndex(-1);
      return;
    }
    setHighlightIndex((current) =>
      displayOptions.length === 0
        ? -1
        : Math.min(Math.max(current, 0), displayOptions.length - 1),
    );
  }, [displayOptions, open]);

  useEffect(() => {
    const handlePointerDown = (event) => {
      const target = event.target;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
      if ((value || value === 0) && resolvedLabel) {
        setQuery(resolvedLabel);
      } else if (!value && value !== 0) {
        setQuery("");
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [value, resolvedLabel]);

  const handleSelect = (option) => {
    const nextValue = getOptionValue(option);
    const nextLabel = getOptionLabel(option);
    setResolvedLabel(nextLabel);
    setQuery(nextLabel);
    setOpen(false);
    onChange?.(nextValue, option);
  };

  const handleInputChange = (event) => {
    const nextQuery = event.target.value;
    setQuery(nextQuery);
    setOpen(true);
    if ((value || value === 0) && nextQuery !== resolvedLabel) {
      onChange?.("", null);
      setResolvedLabel("");
    }
  };

  const handleFocus = () => {
    setOpen(true);
    if ((value || value === 0) && resolvedLabel && !query) {
      setQuery(resolvedLabel);
    }
  };

  const handleKeyDown = (event) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlightIndex((current) => {
        if (displayOptions.length === 0) return -1;
        return current < displayOptions.length - 1 ? current + 1 : 0;
      });
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setHighlightIndex((current) => {
        if (displayOptions.length === 0) return -1;
        return current > 0 ? current - 1 : displayOptions.length - 1;
      });
      return;
    }

    if (event.key === "Enter" && open && highlightIndex >= 0) {
      event.preventDefault();
      const option = displayOptions[highlightIndex];
      if (option) handleSelect(option);
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      if ((value || value === 0) && resolvedLabel) {
        setQuery(resolvedLabel);
      }
    }
  };

  const showDropdown = open && !disabled;

  const menu =
    showDropdown && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            className={`overflow-auto rounded-2xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800 ${
              showAllOptions ? "scrollbar-thin" : ""
            }`}
            style={{
              position: "fixed",
              top: menuStyle.top,
              left: menuStyle.left,
              width: menuStyle.width,
              maxHeight: menuStyle.maxHeight || 280,
              zIndex: 9999,
            }}
            role="listbox"
          >
            {loading ? (
              <p className="px-4 py-2 text-sm text-slate-500 dark:text-slate-400">
                Searching…
              </p>
            ) : null}
            {!loading && displayOptions.length === 0 ? (
              <p className="px-4 py-2 text-sm text-slate-500 dark:text-slate-400">
                No matches found
              </p>
            ) : null}
            {!loading
              ? displayOptions.map((option, index) => {
                  const optionValue = getOptionValue(option);
                  const isSelected = String(optionValue) === String(value);
                  const isHighlighted = index === highlightIndex;
                  return (
                    <button
                      key={`${optionValue}-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`flex w-full px-4 py-2 text-left text-sm transition hover:bg-blue-50 dark:hover:bg-blue-950/40 ${
                        isSelected || isHighlighted
                          ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                          : "text-slate-800 dark:text-slate-100"
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setHighlightIndex(index)}
                      onClick={() => handleSelect(option)}
                    >
                      {getOptionLabel(option)}
                    </button>
                  );
                })
              : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <div className={`space-y-1 ${className}`.trim()} ref={containerRef}>
      {label ? (
        <label
          htmlFor={listId}
          className={
            labelClassName ||
            "block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
          }
        >
          {label} {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <div className="relative">
        <input
          ref={inputRef}
          id={listId}
          type="text"
          className={inputClassName || defaultInputClassName}
          value={query}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listId}
          aria-autocomplete="list"
          onChange={handleInputChange}
          onFocus={handleFocus}
          onKeyDown={handleKeyDown}
        />
      </div>
      {error ? (
        <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
      {menu}
    </div>
  );
};

export default SearchableSelect;
