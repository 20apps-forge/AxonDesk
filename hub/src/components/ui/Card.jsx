import { cn } from "../../lib/cn";

export function Card({ title, actions, padding = "md", className, children }) {
  return (
    <div className={cn("card", `card--pad-${padding}`, className)}>
      {(title || actions) && (
        <div className="card__header">
          <span className="txt txt--h3">{title}</span>
          {actions && <div className="card__actions">{actions}</div>}
        </div>
      )}
      <div className="card__body">{children}</div>
    </div>
  );
}
