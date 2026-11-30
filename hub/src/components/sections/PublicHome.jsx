import { Link } from "../../router/AppRouter";
import { Badge, Button, Card, Icon, Table, Text } from "../ui";

const AI_CLIENTS = [
  {
    name: "ChatGPT",
    detail: "Custom MCP Plugins / Streamable HTTP",
    icon: "link",
  },
  {
    name: "Claude",
    detail: "Claude Desktop & Web MCP",
    icon: "terminal",
  },
  {
    name: "Cursor",
    detail: "MCP Server Integration",
    icon: "dashboard",
  },
  {
    name: "VS Code",
    detail: "GitHub Copilot & Cline MCP",
    icon: "devices",
  },
];

const CAPABILITIES = [
  {
    id: "exec",
    icon: "terminal",
    title: "Guarded Terminal Execution (execute_command)",
    desc: "Runs CMD/PowerShell at BELOW_NORMAL priority with 15s hard timeouts and full process-tree cleanup.",
  },
  {
    id: "breaker",
    icon: "shield",
    title: "RAM & CPU Circuit Breaker",
    desc: "Pre-execution psutil check automatically blocks heavy commands if system RAM > 85% or CPU > 90%.",
  },
  {
    id: "fs",
    icon: "folder",
    title: "Safe Filesystem Tools",
    desc: "read_file, write_file, list_directory, and delete_path with strict 100 KB / 500-line memory caps.",
  },
  {
    id: "native",
    icon: "wifi",
    title: "Zero-Tunnel Native .exe",
    desc: "Standalone Nuitka-compiled Windows agent (~15–25 MB idle RAM) with persistent outbound wss:// and auto-reconnect.",
  },
  {
    id: "multi",
    icon: "devices",
    title: "Multi-Device Edge Hub",
    desc: "Connect Home PC, Office PC, and Windows Servers under one /users/ workspace with nickname-routed /mcp/hub and per-device tokens.",
  },
  {
    id: "files",
    icon: "upload",
    title: "Drag-and-Drop File Transfer",
    desc: "Upload files directly from mobile PWA or desktop browser to any connected PC via chunked WebSocket streaming.",
  },
];

const GUARDRAIL_ROWS = [
  {
    id: "wss",
    mechanism: "Outbound WSS Tunnel",
    impl: "WebSocket Hibernation",
    guarantee: "Zero open firewall ports with automatic reconnect",
  },
  {
    id: "breaker",
    mechanism: "RAM / CPU Circuit Breaker",
    impl: "psutil pre-execution check",
    guarantee: "Blocks execution when RAM > 85% or CPU > 90%",
  },
  {
    id: "isolation",
    mechanism: "Process Isolation",
    impl: "BELOW_NORMAL priority + 15s cap",
    guarantee: "Prevents Windows UI freeze and terminates hung trees",
  },
  {
    id: "memory",
    mechanism: "Memory-Capped File Tools",
    impl: "100 KB / 500-line & 32 KB stdout cap",
    guarantee: "Stops token overflow and agent memory spikes",
  },
];

export function PublicHome({ status, host = "hub.yourdomain.com" }) {
  const serviceOnline = Boolean(status?.ok && status?.service === "online");
  const registrationClosed = status?.registration_enabled === false;
  const activeAgents = typeof status?.active_agents === "number" ? status.active_agents : 0;
  const totalDevices = typeof status?.total_devices === "number" ? status.total_devices : 0;

  const quickstartSteps = [
    {
      num: "01",
      title: "Register & Add Device",
      desc: "Create a free user account at /users/register and generate a device_id + device_token.",
    },
    {
      num: "02",
      title: "Launch AxonDesk.exe",
      desc: "Place config.json next to the lightweight Windows agent and run it—no cloudflared or Node.js required.",
    },
    {
      num: "03",
      title: "Connect AI Client",
      desc: `Copy https://${host}/mcp/hub (Bearer, OAuth 2.0, or No-Auth from /users/mcp-settings) into ChatGPT or Claude and start working.`,
    },
  ];

  return (
    <div className="landing-page">
      {/* Hero + Live AI-to-PC Execution Showcase */}
      <section className="landing-hero">
        <div className="landing-hero__copy">
          <Badge tone="info">Open-Source Edge MCP Bridge • Windows x64</Badge>

          <Text as="h1" variant="hero">
            Control Your Windows PCs from ChatGPT &amp; Claude—Without Freezing Your System.
          </Text>

          <Text as="p" variant="body" color="secondary" className="landing-hero__summary">
            Replace heavy local Node.js wrappers and unstable tunnels with a lightweight native
            Windows agent (~15–25 MB RAM) and a serverless Cloudflare Edge hub.
          </Text>

          <div className="landing-hero__actions">
            {registrationClosed ? (
              <Button variant="secondary" size="md" disabled>
                Registration Closed
              </Button>
            ) : (
              <Link to="/users/register" className="btn btn--primary btn--md">
                Create Free Account
              </Link>
            )}
            <Link to="/users/login" className="btn btn--secondary btn--md">
              Sign In
            </Link>
          </div>
        </div>

        <div className="landing-terminal" aria-label="Live MCP execution showcase">
          <div className="landing-terminal__header">
            <div className="pill-row">
              <Icon name="terminal" size={14} />
              <Text as="span" variant="label">AI Prompt → Edge Hub → Home-PC</Text>
            </div>
            <div className="pill-row">
              {serviceOnline && (
                <Badge tone="neutral">
                  {activeAgents}/{totalDevices} online
                </Badge>
              )}
              <Badge tone={serviceOnline ? "success" : "warning"}>
                {serviceOnline ? "WSS Active" : status === null ? "Connecting" : "Hub Offline"}
              </Badge>
            </div>
          </div>

          <div className="landing-terminal__body">
            <div className="landing-terminal__block">
              <Text as="span" variant="caption">AI Prompt (ChatGPT / Claude)</Text>
              <div className="landing-terminal__prompt">
                &ldquo;Check D:\Projects on Home-PC, inspect recent logs, and run build safely.&rdquo;
              </div>
            </div>

            <div className="landing-terminal__block">
              <Text as="span" variant="caption">Edge Hub → Agent Execution Output</Text>
              <div className="landing-terminal__output">
                <Text as="span" variant="mono" className="landing-terminal__line">
                  [AxonDesk WSS → Home-PC]
                </Text>
                <Text as="span" variant="mono" className="landing-terminal__line landing-terminal__line--ok">
                  ✓ Circuit Breaker: RAM 41% / CPU 12% (Within safe limits)
                </Text>
                <Text as="span" variant="mono" className="landing-terminal__line landing-terminal__line--ok">
                  ✓ Priority: BELOW_NORMAL | Timeout: 15s | Output Cap: 32 KB
                </Text>
                <Text as="span" variant="mono" className="landing-terminal__line landing-terminal__line--ok">
                  ✓ Tool: execute_command → Build passed in 2.3s
                </Text>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Supported AI Clients Strip */}
      <section id="clients" className="landing-section">
        <div className="landing-section__head">
          <Text as="h2" variant="h2">Supported MCP Clients</Text>
          <Badge tone="neutral">Streamable HTTP MCP</Badge>
        </div>
        <div className="landing-clients">
          {AI_CLIENTS.map((client) => (
            <div key={client.name} className="landing-client-card">
              <div className="pill-row">
                <Icon name={client.icon} size={14} />
                <Text as="span" variant="h3">{client.name}</Text>
              </div>
              <Text as="span" variant="caption">{client.detail}</Text>
            </div>
          ))}
        </div>
      </section>

      {/* Core Capabilities Grid (3x2 Desktop / 1-Col Mobile) */}
      <section id="features" className="landing-section">
        <div className="landing-section__head">
          <Text as="h2" variant="h2">Core Capabilities</Text>
          <Badge tone="primary">7 Built-In MCP Tools</Badge>
        </div>
        <div className="landing-features">
          {CAPABILITIES.map((item) => (
            <Card key={item.id} padding="sm">
              <div className="stack-sm">
                <div className="landing-feature__head">
                  <Icon name={item.icon} size={15} />
                  <Text as="h3" variant="h3">{item.title}</Text>
                </div>
                <Text as="p" variant="caption" color="secondary">
                  {item.desc}
                </Text>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 3-Step Quickstart Pipeline */}
      <section id="how-it-works" className="landing-section">
        <div className="landing-section__head">
          <Text as="h2" variant="h2">How It Works</Text>
          <Badge tone="neutral">3-Step Quickstart</Badge>
        </div>
        <div className="landing-steps">
          {quickstartSteps.map((step) => (
            <Card key={step.num} padding="sm">
              <div className="stack-sm">
                <div className="pill-row">
                  <span className="landing-step__num">{step.num}</span>
                  <Text as="h3" variant="h3">{step.title}</Text>
                </div>
                <Text as="p" variant="caption" color="secondary">
                  {step.desc}
                </Text>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* Hardware Guardrails & Architecture */}
      <section id="guardrails" className="landing-section">
        <div className="landing-section__head">
          <Text as="h2" variant="h2">Hardware Guardrails</Text>
          <Badge tone="success">Zero-Freeze Protection</Badge>
        </div>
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
          rows={GUARDRAIL_ROWS}
          emptyMessage="No specifications"
        />
      </section>
    </div>
  );
}
