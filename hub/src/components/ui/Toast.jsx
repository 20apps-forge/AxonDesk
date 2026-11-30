import { useEffect, useState } from "react";
import { subscribeToasts } from "../../lib/toast";
import { cn } from "../../lib/cn";
import { Icon } from "./Icon";

const AUTO_DISMISS = { success: 4000, info: 4000, warning: 6000, error: 8000 };
const ICONS = { success: "check", warning: "alert", error: "alert", info: "info" };

export function ToastHost() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => subscribeToasts((entry) => {
    setToasts((prev) => [...prev.slice(-4), entry]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== entry.id));
    }, AUTO_DISMISS[entry.type] ?? 4000);
  }), []);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cn("toast", `toast--${t.type}`)}>
          <Icon name={ICONS[t.type]} size={14} />
          <span className="toast__msg">{t.message}</span>
          <button
            className="toast__close"
            aria-label="Dismiss"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
