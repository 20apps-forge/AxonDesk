import { Link } from "../../router/AppRouter";
import { Badge, Button, Card, Icon, Text } from "../../components/ui";

export function AdminDashboardPage({ stats, loading = false, onRefresh }) {
  const totalUsers = stats?.total_users ?? 0;
  const activeAgents = stats?.active_agents ?? 0;
  const totalDevices = stats?.total_devices ?? 0;
  const totalCalls = stats?.total_calls ?? 0;
  const health = stats?.system_health || "healthy";

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">System overview</Text>
        <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
          <Icon name="refresh" size={12} /> Refresh
        </Button>
      </div>

      <div className="grid grid--stats">
        <div className="stat">
          <Text as="span" variant="caption">Total users</Text>
          <span className="stat__value">{totalUsers}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Active WSS agents</Text>
          <span className="stat__value">{activeAgents}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Registered devices</Text>
          <span className="stat__value">{totalDevices}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Total MCP calls</Text>
          <span className="stat__value">{totalCalls}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">System health</Text>
          <div>
            <Badge tone={health === "healthy" ? "success" : "warning"}>{health}</Badge>
          </div>
        </div>
      </div>

      <div className="grid grid--2">
        <Card title="Control sections" padding="sm">
          <div className="table-actions">
            <Link to="/admin/users" className="btn btn--secondary btn--sm">
              <Icon name="users" size={12} /> Users
            </Link>
            <Link to="/admin/devices" className="btn btn--secondary btn--sm">
              <Icon name="devices" size={12} /> Fleet kill-switch
            </Link>
            <Link to="/admin/logs" className="btn btn--secondary btn--sm">
              <Icon name="logs" size={12} /> Audit logs
            </Link>
            <Link to="/admin/settings" className="btn btn--primary btn--sm">
              <Icon name="settings" size={12} /> Guardrails
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
