import { useEffect, useState } from "react";
import { PublicHome } from "../../components/sections/PublicHome";
import { api } from "../../lib/api";

export function HomePage() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let active = true;
    api.getPublicStatus().then((res) => {
      if (active && res && res.ok !== false) {
        setStatus(res);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return <PublicHome status={status} />;
}
