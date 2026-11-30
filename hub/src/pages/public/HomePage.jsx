import { useEffect, useState } from "react";
import { PublicHome } from "../../components/sections/PublicHome";
import { api } from "../../lib/api";

export function HomePage() {
  const [status, setStatus] = useState(null);
  const host =
    typeof window !== "undefined" && window.location?.host
      ? window.location.host
      : "hub.yourdomain.com";

  useEffect(() => {
    let active = true;
    api
      .getPublicStatus()
      .then((res) => {
        if (active && res && res.ok !== false) {
          setStatus(res);
        } else if (active && res && res.status === 0) {
          setStatus({ service: "offline", active_agents: 0, total_devices: 0 });
        }
      })
      .catch(() => {
        if (active) {
          setStatus({ service: "offline", active_agents: 0, total_devices: 0 });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash) return;
    const id = window.location.hash.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  return <PublicHome status={status} host={host} />;
}
