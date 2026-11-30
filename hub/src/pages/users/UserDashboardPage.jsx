import { DeviceList } from "../../components/sections/DeviceList";
import { UnifiedMcpCard } from "../../components/sections/McpEndpoints";
import { Icon, Text } from "../../components/ui";
import { Link } from "../../router/AppRouter";

export function UserDashboardPage({
  devices = [],
  loading = false,
  mcpHubUrl = "",
  loadingMcpHub = false,
  rotatingMcpHub = false,
  onRotateMcpHub,
  onRenameDevice,
  onTogglePause,
  onDelete,
}) {
  const onlineCount = devices.filter((d) => d.status === "online").length;
  const pausedCount = devices.filter((d) => d.paused).length;

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Workspace</Text>
        <div className="table-actions">
          <Link to="/users/devices" className="btn btn--secondary btn--sm">
            <Icon name="devices" size={13} /> Devices
          </Link>
          <Link to="/users/files" className="btn btn--primary btn--sm">
            <Icon name="send" size={13} /> Send file
          </Link>
        </div>
      </div>

      <div className="grid grid--stats">
        <div className="stat">
          <Text as="span" variant="caption">Online</Text>
          <span className="stat__value">{onlineCount}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Paused</Text>
          <span className="stat__value">{pausedCount}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Total devices</Text>
          <span className="stat__value">{devices.length}</span>
        </div>
      </div>

      <UnifiedMcpCard
        mcpUrl={mcpHubUrl}
        loading={loadingMcpHub}
        rotating={rotatingMcpHub}
        onRotate={onRotateMcpHub}
      />

      <DeviceList
        devices={devices}
        loading={loading}
        basePath="/users/devices"
        onRename={onRenameDevice}
        onTogglePause={onTogglePause}
        onDelete={onDelete}
      />
    </div>
  );
}
