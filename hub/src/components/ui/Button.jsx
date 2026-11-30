import { cn } from "../../lib/cn";

const VARIANTS = ["primary", "secondary", "ghost", "danger"];
const SIZES = ["sm", "md"];

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled = false,
  className,
  children,
  ...rest
}) {
  const v = VARIANTS.includes(variant) ? variant : "secondary";
  const s = SIZES.includes(size) ? size : "md";
  return (
    <button
      type="button"
      className={cn("btn", `btn--${v}`, `btn--${s}`, className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="btn__spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
