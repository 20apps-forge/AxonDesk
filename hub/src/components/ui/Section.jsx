import { cn } from "../../lib/cn";

export function Section({ title, actions, className, children }) {
  return (
    <section className={cn("section", className)}>
      <div className="section__header">
        <span className="txt txt--h2">{title}</span>
        {actions && <div>{actions}</div>}
      </div>
      <div className="section__body">{children}</div>
    </section>
  );
}
