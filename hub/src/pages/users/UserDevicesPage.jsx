import { useState } from "react";
import { Link, useNavigate, useParams } from "../../router/AppRouter";
import { DeviceList } from "../../components/sections/DeviceList";
import { McpEndpoints } from "../../components/sections/McpEndpoints";
import { Badge, Button, Card, Form, Icon, Input, Modal, Text } from "../../components/ui";
import { toast } from "../../lib/toast";

const STATUS_TONE = {
  online: "success",
  degraded: "warning",
  paused: "error",
  offline: "neutral",
};

export function UserDevicesPage({
  devices = [],
  loading = false,
  onRefresh,
  onRegister,
  onRotateToken,
  onTogglePause,
  onDelete,
  onInvokeTool,
}) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [addOpen, setAddOpen] = useState(false);
  const [devId, setDevId] = useState("");
  const [devName, setDevName] = useState("");
  const [busy, setBusy] = useState(false);
  const [issuedCreds, setIssuedCreds] = useState(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const wsProto = origin.startsWith("https://") ? "wss://" : "ws://";
  const host = origin.replace(/^https?:\/\//, "");

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied.`);
    } catch {
      toast.info(value);
    }
  };

  const handleCreate = async () => {
    if (!onRegister) return;
    setBusy(true);
    try {
      const res = await onRegister({ id: devId.trim(), name: devName.trim() });
      toast.report({
        action: "device.register",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Device registered.",
      });
      if (res?.ok && res.token && res.device) {
        setAddOpen(false);
        setDevId("");
        setDevName("");
        setIssuedCreds({
          deviceId: res.device.id,
          token: res.token,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRotate = async (deviceId) => {
    if (!onRotateToken) return;
    setBusy(true);
    try {
      const res = await onRotateToken(deviceId);
      if (res?.ok && res.token) {
        setIssuedCreds({ deviceId, token: res.token });
      }
      return res;
    } finally {
      setBusy(false);
    }
  };

  const tokenModal = (
    <Modal
      open={!!issuedCreds}
      onClose={() => setIssuedCreds(null)}
      title={`Agent credentials: ${issuedCreds?.deviceId || ""}`}
      footer={
        <Button size="sm" variant="primary" onClick={() => setIssuedCreds(null)}>
          Done
        </Button>
      }
    >
      {issuedCreds && (
        <div className="grid">
          <Text as="span" variant="label">Device ID</Text>
          <Text as="span" variant="mono">{issuedCreds.deviceId}</Text>
          <Text as="span" variant="label">Device token</Text>
          <pre className="mono-pre">{issuedCreds.token}</pre>
          <Text as="span" variant="label">Agent WSS URL</Text>
          <pre className="mono-pre">{`${wsProto}${host}/ws/agent`}</pre>
          <Text as="span" variant="label">MCP HTTP URL</Text>
          <pre className="mono-pre">{`${origin}/mcp/${encodeURIComponent(issuedCreds.deviceId)}`}</pre>
          <div className="table-actions">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => copyText(issuedCreds.token, "Device token")}
            >
              <Icon name="copy" size={12} /> Copy token
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                copyText(`${origin}/mcp/${encodeURIComponent(issuedCreds.deviceId)}`, "MCP URL")
              }
            >
              <Icon name="copy" size={12} /> Copy MCP URL
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );

  // Detail route: /users/devices/:id
  if (id) {
    const device = devices.find((d) => d.id === id);
    if (!device) {
      return (
        <div className="page">
          <div className="page__header">
            <Text as="h1" variant="h1">Device</Text>
            <Link to="/users/devices" className="btn btn--secondary btn--sm">
              Back
            </Link>
          </div>
          <Card padding="sm">
            <Text as="span" variant="body" color="secondary">
              {loading ? "Loading device..." : `Device '${id}' not found.`}
            </Text>
          </Card>
          {tokenModal}
        </div>
      );
    }

    const mcpUrl = `${origin}/mcp/${encodeURIComponent(device.id)}`;
    const cpu = typeof device.cpu_percent === "number" ? `${device.cpu_percent.toFixed(1)}%` : "—";
    const ram = typeof device.ram_percent === "number" ? `${device.ram_percent.toFixed(1)}%` : "—";

    const handleDetailPause = async () => {
      if (busy) return;
      setBusy(true);
      try {
        const res = await onTogglePause?.(device.id, !device.paused);
        toast.report({
          action: device.paused ? "device.resume" : "device.pause",
          deviceId: device.id,
          status: res?.ok === false ? "error" : "ok",
          message: res?.message ?? "Device updated.",
        });
      } finally {
        setBusy(false);
      }
    };

    const handleDetailRotate = async () => {
      if (busy) return;
      const res = await handleRotate(device.id);
      toast.report({
        action: "device.rotate_token",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Token rotated.",
      });
    };

    const handleDetailDelete = async () => {
      if (busy) return;
      setBusy(true);
      try {
        const res = await onDelete?.(device.id);
        toast.report({
          action: "device.delete",
          deviceId: device.id,
          status: res?.ok === false ? "error" : "ok",
          message: res?.message ?? "Device removed.",
        });
        if (res?.ok !== false) navigate("/users/devices");
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="page">
        <div className="page__header">
          <div className="table-actions">
            <Link to="/users/devices" className="btn btn--ghost btn--sm">
              Devices
            </Link>
            <Text as="h1" variant="h1">{device.name || device.id}</Text>
            <Badge tone={STATUS_TONE[device.status] || "neutral"}>{device.status}</Badge>
          </div>
          <div className="table-actions">
            <Button size="sm" variant="secondary" loading={busy} disabled={busy} onClick={handleDetailRotate}>
              <Icon name="refresh" size={12} /> Rotate token
            </Button>
            <Button size="sm" variant="secondary" loading={busy} disabled={busy} onClick={handleDetailPause}>
              <Icon name={device.paused ? "play" : "pause"} size={12} />
              {device.paused ? "Resume" : "Pause"}
            </Button>
            <Button size="sm" variant="danger" loading={busy} disabled={busy} onClick={handleDetailDelete}>
              <Icon name="trash" size={12} /> Remove
            </Button>
          </div>
        </div>

        <div className="grid grid--stats">
          <div className="stat">
            <Text as="span" variant="caption">CPU</Text>
            <span className="stat__value">{cpu}</span>
          </div>
          <div className="stat">
            <Text as="span" variant="caption">RAM</Text>
            <span className="stat__value">{ram}</span>
          </div>
          <div className="stat">
            <Text as="span" variant="caption">OS</Text>
            <Text as="span" variant="body">{device.os || device.os_info || "—"}</Text>
          </div>
          <div className="stat">
            <Text as="span" variant="caption">Last seen</Text>
            <Text as="span" variant="mono" color="secondary">{device.lastSeen || device.last_seen || "—"}</Text>
          </div>
        </div>

        <Card
          title="MCP endpoint"
          padding="sm"
          actions={
            <Button size="sm" variant="secondary" onClick={() => copyText(mcpUrl, "MCP URL")}>
              <Icon name="copy" size={12} /> Copy
            </Button>
          }
        >
          <Text as="span" variant="mono" color="secondary">{mcpUrl}</Text>
        </Card>

        <McpEndpoints
          onInvoke={({ tool, args }) =>
            onInvokeTool?.({ deviceId: device.id, tool, args })
          }
        />

        {tokenModal}
      </div>
    );
  }

  // List route: /users/devices
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Devices</Text>
        <div className="table-actions">
          <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
            <Icon name="refresh" size={12} /> Refresh
          </Button>
          <Button size="sm" variant="primary" onClick={() => setAddOpen(true)}>
            <Icon name="plus" size={12} /> Add device
          </Button>
        </div>
      </div>

      <DeviceList
        devices={devices}
        loading={loading}
        basePath="/users/devices"
        onTogglePause={onTogglePause}
        onRotateToken={handleRotate}
        onDelete={onDelete}
      />

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Register device">
        <Form onSubmit={handleCreate}>
          <Input
            label="Name"
            size="sm"
            value={devName}
            onChange={(e) => setDevName(e.target.value)}
            placeholder="Office-PC"
            required
          />
          <Input
            label="Device ID (optional)"
            size="sm"
            value={devId}
            onChange={(e) => setDevId(e.target.value)}
            placeholder="pc-office-01"
          />
          <Form.Actions>
            <Button size="sm" variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" loading={busy}>
              Create
            </Button>
          </Form.Actions>
        </Form>
      </Modal>

      {tokenModal}
    </div>
  );
}
