import { AdminFleetTable } from "../../components/sections/AdminFleetTable";
import { Button, Icon, Text } from "../../components/ui";

export function AdminDevicesPage({ devices = [], loading = false, onRefresh, onKillSwitch }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Fleet monitor</Text>
        <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
          <Icon name="refresh" size={12} /> Refresh
        </Button>
      </div>
      <AdminFleetTable devices={devices} loading={loading} onKillSwitch={onKillSwitch} />
    </div>
  );
}
