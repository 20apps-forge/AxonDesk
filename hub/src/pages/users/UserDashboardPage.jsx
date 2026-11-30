import { DeviceList } from "../../components/sections/DeviceList";
import { Button, Card, Icon, Text } from "../../components/ui";
import { Link } from "../../router/AppRouter";
import { toast } from "../../lib/toast";

export function UserDashboardPage({
  devices = [],
  loading = false,
  onTogglePause,
  onDelete,
}) {
  const onlineCount = devices.filter((d) => d.status === "online").length;
  const pausedCount = devices.filter((d) => d.paused).length;
  const primaryDevice = devices[0];
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const quickMcpUrl = primaryDevice
    ? `${origin}/mcp/${encodeURIComponent(primaryDevice.id)}`
    : `${origin}/mcp/<deviceId>`;

  const copyMcp = async () => {
    try {
      await navigator.clipboard.writeText(quickMcpUrl);
      toast.success("MCP URL copied.");
    } catch {
      toast.info(quickMcpUrl);
    }
  };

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

      <Card
        title="Quick MCP endpoint"
        padding="sm"
        actions={
          <Button size="sm" variant="secondary" onClick={copyMcp}>
            <Icon name="copy" size={12} /> Copy URL
          </Button>
        }
      >
        <Text as="span" variant="mono" color="secondary">{quickMcpUrl}</Text>
      </Card>

      <DeviceList
        devices={devices}
        loading={loading}
        basePath="/users/devices"
        onTogglePause={onTogglePause}
        onDelete={onDelete}
      />
    </div>
  );
}
