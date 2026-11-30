import { DeviceList } from "../components/sections/DeviceList";
import { Button, Text } from "../components/ui";
import { Icon } from "../components/ui";
import { toast } from "../lib/toast";

export function DevicesPage({ devices = [], loading = false, onRefresh }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Devices</Text>
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            const res = await onRefresh?.();
            toast.report({
              action: "devices.refresh",
              status: res && res.ok === false ? "error" : "ok",
              message: res?.message ?? "Device list refreshed.",
            });
          }}
        >
          <Icon name="refresh" size={13} /> Refresh
        </Button>
      </div>
      <DeviceList devices={devices} loading={loading} />
    </div>
  );
}
