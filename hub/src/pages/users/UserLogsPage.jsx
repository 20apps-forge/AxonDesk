import { CommandLogs } from "../../components/sections/CommandLogs";
import { Button, Icon, Text } from "../../components/ui";

export function UserLogsPage({
  devices = [],
  logs = [],
  onCommand,
  onRefresh,
  running = false,
  loading = false,
  loadingDevices = false,
}) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Command logs</Text>
        <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
          <Icon name="refresh" size={12} /> Refresh
        </Button>
      </div>
      <CommandLogs
        devices={devices}
        logs={logs}
        onCommand={onCommand}
        running={running}
        loading={loadingDevices}
      />
    </div>
  );
}
