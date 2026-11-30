import { cn } from "../../lib/cn";

const TONES = ["success", "warning", "error", "info", "neutral", "primary"];

export function Badge({ tone = "neutral", className, children }) {
  const t = TONES.includes(tone) ? tone : "neutral";
  return <span className={cn("badge", `badge--${t}`, className)}>{children}</span>;
}
