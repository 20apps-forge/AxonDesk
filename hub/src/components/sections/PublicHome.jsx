import { Link } from "../../router/AppRouter";
import { Badge, Card, Icon, Table, Text } from "../ui";

const CAPABILITIES = [
  { id: "wss", capability: "Outbound WSS agent", transport: "WebSocket Hibernation", scope: "Zero open ports" },
  { id: "mcp", capability: "MCP Streamable HTTP", transport: "/mcp/:deviceId", scope: "6 hardware-guarded tools" },
  { id: "files", capability: "Chunked file transfer", transport: "256 KB frames", scope: "Dropzone upload" },
  { id: "guardrails", capability: "Resource guardrails", transport: "psutil circuit breaker", scope: "RAM / CPU / timeout caps" },
];

export function PublicHome({ status }) {
  const serviceOnline = status?.service !== "offline";
  const activeAgents = status?.active_agents ?? 0;
  const totalDevices = status?.total_devices ?? 0;
  const regOpen = status?.registration_enabled !== false;

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">AxonDesk</Text>
        <div className="table-actions">
          <Link to="/users/login" className="btn btn--secondary btn--sm">
            Login
          </Link>
          <Link to="/users/register" className="btn btn--primary btn--sm">
            Register
          </Link>
        </div>
      </div>

      <div className="grid grid--stats">
        <div className="stat">
          <Text as="span" variant="caption">Service</Text>
          <div>
            <Badge tone={serviceOnline ? "success" : "error"}>
              {serviceOnline ? "online" : "offline"}
            </Badge>
          </div>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Active agents</Text>
          <span className="stat__value">{activeAgents}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Registered devices</Text>
          <span className="stat__value">{totalDevices}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Registration</Text>
          <div>
            <Badge tone={regOpen ? "primary" : "neutral"}>
              {regOpen ? "open" : "closed"}
            </Badge>
          </div>
        </div>
      </div>

      <Card title="Capabilities" padding="sm">
        <Table
          columns={[
            { key: "capability", label: "Capability", render: (r) => <Text as="span" variant="body">{r.capability}</Text> },
            { key: "transport", label: "Interface", render: (r) => <Text as="span" variant="mono" color="secondary">{r.transport}</Text> },
            { key: "scope", label: "Scope", render: (r) => <Text as="span" variant="caption">{r.scope}</Text> },
          ]}
          rows={CAPABILITIES}
          emptyMessage="No capabilities"
        />
      </Card>

      <div className="grid grid--2">
        <Card title="User workspace" padding="sm">
          <div className="table-actions">
            <Link to="/users/login" className="btn btn--primary btn--sm">
              <Icon name="users" size={13} /> User login
            </Link>
            <Link to="/users/register" className="btn btn--secondary btn--sm">
              <Icon name="plus" size={13} /> Create account
            </Link>
          </div>
        </Card>
        <Card title="Administration" padding="sm">
          <div className="table-actions">
            <Link to="/admin/login" className="btn btn--secondary btn--sm">
              <Icon name="shield" size={13} /> Admin console
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
