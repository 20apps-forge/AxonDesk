import { cn } from "../../lib/cn";

const TAGS = {
  h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6",
  p: "p", span: "span", label: "label", code: "code", div: "div",
};

const COLORS = {
  primary: "txt--primary",
  secondary: "txt--secondary",
  muted: "txt--muted",
  success: "txt--success",
  warning: "txt--warning",
  error: "txt--error",
};

/**
 * The ONLY text primitive allowed in pages/sections.
 * variant: h1|h2|h3|body|label|caption|mono ; color: primary|secondary|muted|success|warning|error
 */
export function Text({
  as,
  variant = "body",
  color = "primary",
  truncate = false,
  className,
  children,
  ...rest
}) {
  const Tag = TAGS[as] ? as : variant.startsWith("h") && TAGS[variant] ? variant : "span";
  return (
    <Tag
      className={cn(
        "txt",
        `txt--${variant}`,
        COLORS[color],
        truncate && "txt--truncate",
        className
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}
