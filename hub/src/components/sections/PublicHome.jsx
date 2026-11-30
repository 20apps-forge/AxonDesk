import { Link } from "../../router/AppRouter";
import { Badge, Card, Icon, Section, Table, Text } from "../ui";

const SUPPORTED_CLIENTS = ["ChatGPT MCP", "Claude", "Cursor", "Windows x64"];

const PIPELINE_STEPS = [
  {
    id: "step-01",
    title: "Step 01 — Register & Create Device",
    rows: [
      { key: "Route", val: "/users/register" },
      { key: "Output", val: "device_id + device_token" },
      { key: "Scope", val: "Isolated per-PC credentials" },
    ],
  },
  {
    id: "step-02",
    title: "Step 02 — Run AxonDesk.exe",
    rows: [
      { key: "Runtime", val: "Standalone Windows x64" },
      { key: "Deps", val: "Zero Node.js or cloudflared" },
      { key: "Link", val: "Outbound wss:// auto-reconnect" },
    ],
  },
  {
    id: "step-03",
    title: "Step 03 — Connect AI Client",
    rows: [
      { key: "Transport", val: "Streamable HTTP MCP" },
      { key: "Endpoint", val: "/mcp/<deviceId>?token=<token>" },
      { key: "Clients", val: "ChatGPT, Claude, Cursor" },
    ],
  },
];

const MCP_TOOLS = [
  "get_system_info",
  "execute_command",
  "read_file",
  "write_file",
  "list_directory",
  "delete_path",
];

const MATRIX_ROWS = [
  {
    id: "wss",
    mechanism: "Outbound WSS Tunnel",
    impl: "WebSocket Hibernation",
    guarantee: "Zero open ports, auto-reconnect",
  },
  {
    id: "breaker",
    mechanism: "RAM / CPU Circuit Breaker",
    impl: "psutil pre-execution check",
    guarantee: "Blocks tasks if RAM > 85% or CPU > 90%",
  },
  {
    id: "isolation",
    mechanism: "Process Isolation",
    impl: "BELOW_NORMAL priority + 15s cap",
    guarantee: "Prevents UI freeze & kills hung trees",
  },
  {
    id: "pwa",
    mechanism: "Multi-Device & PWA",
    impl: "Isolated per-PC MCP endpoints",
    guarantee: "Desktop sidebar + Mobile PWA control",
  },
];

export function PublicHome({ status, host = "hub.yourdomain.com" }) {
  const serviceOnline = status?.service !== "offline";
  const activeAgents = status?.active_agents ?? 0;
  const totalDevices = status?.total_devices ?? 0;

  const mcpPreview = `POST https://${host}/mcp/<device_id>?token=<device_token>`;
  const configPreview = JSON.stringify(
    {
      hub_ws_url: `wss://${host}/ws/agent`,
      device_id: "<device_id>",
      device_token: "<device_token>",
    },
    null,
    2
  );

  return (
    <div className="page">
      <div className="page__header">
        <div className="stack-sm">
          <div className="pill-row">
            <Text as="h1" variant="h1">AxonDesk</Text>
            <Badge tone={serviceOnline ? "success" : "error"}>
              {serviceOnline ? "Hub Online" : "Hub Offline"}
            </Badge>
            <Badge tone="info">WSS Ready</Badge>
          </div>
          <div className="pill-row">
            {SUPPORTED_CLIENTS.map((client) => (
              <Badge key={client} tone="neutral">{client}</Badge>
            ))}
          </div>
        </div>
        <div className="table-actions">
          <Link to="/users/register" className="btn btn--primary btn--sm">
            Get Started
          </Link>
          <Link to="/users/login" className="btn btn--secondary btn--sm">
            Sign In
          </Link>
        </div>
      </div>

      <div className="grid grid--stats">
        <div className="stat">
          <Text as="span" variant="caption">Hub Status</Text>
          <div>
            <Badge tone={serviceOnline ? "success" : "error"}>
              {serviceOnline ? "Online" : "Offline"}
            </Badge>
          </div>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Connected PCs</Text>
          <span className="stat__value">{totalDevices}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Active Agents</Text>
          <span className="stat__value">{activeAgents}</span>
        </div>
        <div className="stat">
          <Text as="span" variant="caption">Idle Agent RAM</Text>
          <span className="stat__value">~15–25 MB</span>
        </div>
      </div>

      <Section title="Connection Pipeline">
        <div className="grid grid--3">
          {PIPELINE_STEPS.map((step) => (
            <Card key={step.id} title={step.title} padding="sm">
              <div className="stack-sm">
                {step.rows.map((item) => (
                  <div key={item.key} className="pill-row">
                    <Text as="span" variant="label">{item.key}:</Text>
                    <Text as="span" variant="mono" color="secondary">{item.val}</Text>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </Section>

      <div className="grid grid--2">
        <Card title="MCP Endpoint Format" padding="sm">
          <div className="stack-sm">
            <pre className="mono-pre">{mcpPreview}</pre>
            <div className="pill-row">
              {MCP_TOOLS.map((tool) => (
                <Badge key={tool} tone="neutral">
                  <Text as="code" variant="mono">{tool}</Text>
                </Badge>
              ))}
            </div>
          </div>
        </Card>

        <Card title="Desktop Agent Release" padding="sm">
          <div className="stack-sm">
            <div className="pill-row">
              <Badge tone="primary">
                <Icon name="devices" size={12} /> AxonDesk-win64.exe
              </Badge>
              <Badge tone="neutral">~15–25 MB RAM</Badge>
              <Badge tone="neutral">0% Idle CPU</Badge>
              <Badge tone="neutral">Windows 10/11/Server</Badge>
            </div>
            <pre className="mono-pre">{configPreview}</pre>
          </div>
        </Card>
      </div>

      <Section title="Hardware Guardrails & Architecture">
        <Table
          columns={[
            {
              key: "mechanism",
              label: "Mechanism",
              render: (r) => <Text as="span" variant="label">{r.mechanism}</Text>,
            },
            {
              key: "impl",
              label: "Implementation",
              render: (r) => <Text as="span" variant="mono" color="secondary">{r.impl}</Text>,
            },
            {
              key: "guarantee",
              label: "Guarantee",
              render: (r) => <Text as="span" variant="caption">{r.guarantee}</Text>,
            },
          ]}
          rows={MATRIX_ROWS}
          emptyMessage="No specifications"
        />
      </Section>
    </div>
  );
}
