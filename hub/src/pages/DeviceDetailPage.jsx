import { useParams, Link } from "../router/AppRouter";
import { Badge, Button, Card, Text } from "../components/ui";
import { Icon } from "../components/ui";

const STATUS_TONE = { online: "success", offline: "neutral", busy: "warning" };

export function DeviceDetailPage({ devices = [] }) {
  const { id } = useParams();
  const device = devices.find((d) => String(d.id) === String(id));

  if (!device) {
    return (
      <div className="page">
        <Text as="h1" variant="h1">Device not found</Text>
        <Link to="/devices" className="btn btn--secondary btn--sm">Back to devices</Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">{device.name}</Text>
        <Badge tone={STATUS_TONE[device.status] || "neutral"}>{device.status}</Badge>
      </div>

      <div className="grid grid--2">
        <Card title="Info" padding="sm">
          <div className="grid">
            <Text as="span" variant="label">Hostname</Text>
            <Text as="span" variant="mono">{device.hostname}</Text>
            <Text as="span" variant="label">OS</Text>
            <Text as="span" variant="body">{device.os || "—"}</Text>
            <Text as="span" variant="label">Last seen</Text>
            <Text as="span" variant="body">{device.lastSeen || "—"}</Text>
          </div>
        </Card>
        <Card title="Actions" padding="sm">
          <div className="form__row">
            <Link to="/files" className="btn btn--primary btn--sm">
              <Icon name="upload" size={13} /> Send file
            </Link>
            <Link to="/logs" className="btn btn--secondary btn--sm">
              <Icon name="terminal" size={13} /> Commands
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
