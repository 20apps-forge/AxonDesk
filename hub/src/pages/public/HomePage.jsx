import { useEffect, useState } from "react";
import { PublicHome } from "../../components/sections/PublicHome";
import { api } from "../../lib/api";

export function HomePage({ status: statusProp } = {}) {
  const [fetchedStatus, setFetchedStatus] = useState(null);
  const host =
    typeof window !== "undefined" && window.location?.host
      ? window.location.host
      : "hub.yourdomain.com";

  useEffect(() => {
    if (statusProp !== undefined) return;
    let active = true;
    api
      .getPublicStatus()
      .then((res) => {
        if (!active) return;
        if (res && res.ok && res.service === "online") {
          setFetchedStatus(res);
        } else {
          setFetchedStatus({ ok: false, service: "offline", active_agents: 0, total_devices: 0 });
        }
      })
      .catch(() => {
        if (active) {
          setFetchedStatus({ ok: false, service: "offline", active_agents: 0, total_devices: 0 });
        }
      });
    return () => {
      active = false;
    };
  }, [statusProp]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash) return;
    const id = window.location.hash.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const status = statusProp !== undefined ? statusProp : fetchedStatus;
  return <PublicHome status={status} host={host} />;
}
