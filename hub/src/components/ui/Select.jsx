import { forwardRef, useId } from "react";
import { cn } from "../../lib/cn";

export const Select = forwardRef(function Select(
  { label, error, hint, className, id, size, options = [], children, ...rest },
  ref
) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className={cn("field", className)}>
      {label && (
        <label className="field__label" htmlFor={selectId}>
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        className={cn("input", size === "sm" && "input--sm", error && "input--error")}
        aria-invalid={!!error}
        {...rest}
      >
        {children}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <span className="field__error">{error}</span>
      ) : hint ? (
        <span className="field__hint">{hint}</span>
      ) : null}
    </div>
  );
});
