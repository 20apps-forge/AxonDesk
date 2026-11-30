import { forwardRef, useId } from "react";
import { cn } from "../../lib/cn";

export const Input = forwardRef(function Input(
  { label, error, hint, className, id, size, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={cn("field", className)}>
      {label && (
        <label className="field__label" htmlFor={inputId}>
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        className={cn("input", size === "sm" && "input--sm", error && "input--error")}
        aria-invalid={!!error}
        {...rest}
      />
      {error ? (
        <span className="field__error">{error}</span>
      ) : hint ? (
        <span className="field__hint">{hint}</span>
      ) : null}
    </div>
  );
});
