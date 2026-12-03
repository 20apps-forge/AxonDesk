import { useState } from "react";
import { Link, useNavigate, useParams } from "../../router/AppRouter";
import { DeviceList } from "../../components/sections/DeviceList";
import { McpEndpoints, UnifiedMcpCard } from "../../components/sections/McpEndpoints";
import { Badge, Button, Card, Form, Icon, Input, Modal, Text } from "../../components/ui";
import { getHubSettings } from "../../lib/api";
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
  mcpHubUrl = "",
  loadingMcpHub = false,
  rotatingMcpHub = false,
  onRotateMcpHub,
  onRefresh,
  onRegister,
  onRenameDevice,
  onRotateToken,
  onTogglePause,
  onDelete,
  onInvokeTool,
}) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [addOpen, setAddOpen] = useState(false);
  const [devId, setDevId] = useState("");
  const [devNickname, setDevNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [issuedCreds, setIssuedCreds] = useState(null);
  const [editingDetail, setEditingDetail] = useState(false);
  const [detailDraft, setDetailDraft] = useState("");
  const [savingDetail, setSavingDetail] = useState(false);

  const origin = (
    getHubSettings().hubUrl ||
    (typeof window !== "undefined" ? window.location.origin : "")
  ).replace(/\/+$/, "");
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
      const cleanNick = devNickname.trim();
      const res = await onRegister({
        id: devId.trim(),
        nickname: cleanNick,
        name: cleanNick,
      });
      toast.report({
        action: "device.register",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Device registered.",
      });
      const issuedToken = res?.device_token || res?.token;
      if (res?.ok && issuedToken && res.device) {
        setAddOpen(false);
        setDevId("");
        setDevNickname("");
        setIssuedCreds({
          deviceId: res.device.id,
          nickname: res.device.nickname || res.device.name || cleanNick,
          token: issuedToken,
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
        const target = devices.find((d) => d.id === deviceId);
        setIssuedCreds({
          deviceId,
          nickname: target?.nickname || target?.name || deviceId,
          token: res.token,
        });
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
      title={`Agent credentials: ${issuedCreds?.nickname || issuedCreds?.deviceId || ""}`}
      footer={
        <Button size="sm" variant="primary" onClick={() => setIssuedCreds(null)}>
          Done
        </Button>
      }
    >
      {issuedCreds && (
        <div className="grid">
          <Text as="span" variant="label">Nickname</Text>
          <Text as="span" variant="body">{issuedCreds.nickname || issuedCreds.deviceId}</Text>
          <Text as="span" variant="label">Device ID</Text>
          <Text as="span" variant="mono">{issuedCreds.deviceId}</Text>
          <Text as="span" variant="label">Device token</Text>
          <pre className="mono-pre">{issuedCreds.token}</pre>
          <Text as="span" variant="label">Agent WSS URL</Text>
          <pre className="mono-pre">{`${wsProto}${host}/ws/agent`}</pre>
          <Text as="span" variant="label">Direct Device MCP URL</Text>
          <pre className="mono-pre">{`${origin}/mcp/${encodeURIComponent(issuedCreds.deviceId)}?token=${encodeURIComponent(issuedCreds.token)}`}</pre>
          <Text as="span" variant="label">Direct Device Auth Header</Text>
          <pre className="mono-pre">{`Authorization: Bearer ${issuedCreds.token}`}</pre>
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
                copyText(
                  `${origin}/mcp/${encodeURIComponent(issuedCreds.deviceId)}?token=${encodeURIComponent(issuedCreds.token)}`,
                  "Direct Device MCP URL"
                )
              }
            >
              <Icon name="copy" size={12} /> Copy Direct MCP URL
            </Button>
            {mcpHubUrl && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copyText(mcpHubUrl, "Unified MCP URL")}
              >
                <Icon name="copy" size={12} /> Copy Unified MCP URL
              </Button>
            )}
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

    const displayNickname = device.nickname || device.name || device.id;
    const mcpUrl = `${origin}/mcp/${encodeURIComponent(device.id)}`;
    const cpu = typeof device.cpu_percent === "number" ? `${device.cpu_percent.toFixed(1)}%` : "—";
    const ram = typeof device.ram_percent === "number" ? `${device.ram_percent.toFixed(1)}%` : "—";

    const startDetailEdit = () => {
      setDetailDraft(displayNickname);
      setEditingDetail(true);
    };

    const cancelDetailEdit = () => {
      setEditingDetail(false);
      setDetailDraft("");
    };

    const saveDetailEdit = async () => {
      if (!onRenameDevice || savingDetail) return;
      setSavingDetail(true);
      try {
        const res = await onRenameDevice(device.id, detailDraft);
        const savedNickname = res?.device?.nickname || detailDraft.trim();
        toast.report({
          action: "device.nickname",
          deviceId: device.id,
          status: res?.ok === false ? "error" : "ok",
          message:
            res?.message ||
            (res?.ok === false
              ? "Failed to update nickname."
              : `Nickname saved: "${savedNickname}"`),
        });
        if (res?.ok !== false) {
          setEditingDetail(false);
          setDetailDraft("");
        }
      } catch (err) {
        toast.error(err?.message ?? String(err));
      } finally {
        setSavingDetail(false);
      }
    };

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
            {editingDetail ? (
              <div className="inline-edit">
                <Input
                  size="sm"
                  className="inline-edit__input"
                  value={detailDraft}
                  aria-label="Edit device nickname"
                  onChange={(e) => setDetailDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saveDetailEdit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelDetailEdit();
                    }
                  }}
                  autoFocus
                />
                <Button
                  size="sm"
                  variant="primary"
                  loading={savingDetail}
                  disabled={savingDetail}
                  onClick={saveDetailEdit}
                >
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={savingDetail}
                  onClick={cancelDetailEdit}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <>
                <Text as="h1" variant="h1">{displayNickname}</Text>
                {onRenameDevice && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Edit device nickname"
                    onClick={startDetailEdit}
                  >
                    <Icon name="edit" size={12} /> Edit
                  </Button>
                )}
              </>
            )}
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
          title="Direct Device MCP Endpoint"
          padding="sm"
          actions={
            <Button size="sm" variant="secondary" onClick={() => copyText(mcpUrl, "MCP URL")}>
              <Icon name="copy" size={12} /> Copy
            </Button>
          }
        >
          <div className="stack-sm">
            <Text as="span" variant="mono" color="secondary">{mcpUrl}</Text>
            <Text as="span" variant="caption" color="secondary">
              Authenticate with your device token via query parameter or Bearer header:
            </Text>
            <pre className="mono-pre">{`${mcpUrl}?token=<device_token>\nAuthorization: Bearer <device_token>`}</pre>
          </div>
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
        onRotateToken={handleRotate}
        onDelete={onDelete}
      />

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Register device">
        <Form onSubmit={handleCreate}>
          <Input
            label="Device Nickname"
            size="sm"
            value={devNickname}
            onChange={(e) => setDevNickname(e.target.value)}
            placeholder="e.g., Home-PC or Office-Laptop"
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
