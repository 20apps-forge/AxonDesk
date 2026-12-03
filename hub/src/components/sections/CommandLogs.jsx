import { useState } from "react";
import { Link } from "../../router/AppRouter";
import { Badge, Button, Card, Form, Input, Modal, Select, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

const LOG_TONE = {
  ok: "success",
  error: "error",
  timeout: "warning",
  rejected: "warning",
};

function formatCommandOutput(result) {
  if (!result) return "";
  const data = result.data;
  if (data && typeof data === "object") {
    const parts = [];
    if (typeof data.stdout === "string" && data.stdout) parts.push(data.stdout);
    if (typeof data.stderr === "string" && data.stderr) parts.push(`[stderr]\n${data.stderr}`);
    if (parts.length > 0) return parts.join("\n");
    if (typeof data.output === "string" && data.output) return data.output;
    if (typeof data.content === "string") return data.content;
    return JSON.stringify(data, null, 2);
  }
  return result.error || result.message || "";
}

export function CommandLogs({
  devices = [],
  logs = [],
  onCommand,
  running = false,
  loading = false,
}) {
  const [deviceId, setDeviceId] = useState("");
  const [command, setCommand] = useState("");
  const [detail, setDetail] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  const selectedDeviceId = deviceId || devices[0]?.id || "";
  const nicknameById = new Map(
    devices.map((d) => [d.id, d.nickname || d.name || d.id])
  );

  const run = async () => {
    if (!selectedDeviceId.trim() || !command.trim()) {
      toast.warning("Device ID and command are required.");
      return;
    }
    const targetDevice = selectedDeviceId.trim();
    const targetNickname = nicknameById.get(targetDevice) || targetDevice;
    const targetCommand = command.trim();
    try {
      const result = await onCommand?.({
        deviceId: targetDevice,
        command: targetCommand,
      });
      const message = result?.message ?? result?.error ?? "Command executed.";
      const ok = !result || result.ok !== false;
      if (ok) {
        setCommand("");
      }
      setLastResult({
        deviceId: targetDevice,
        deviceNickname: targetNickname,
        command: targetCommand,
        ok,
        message,
        output: formatCommandOutput(result) || message,
      });
      toast.report({
        action: "command.exec",
        deviceId: targetDevice,
        status: ok ? "ok" : "error",
        message,
      });
    } catch (err) {
      const msg = err?.message ?? String(err);
      setLastResult({
        deviceId: targetDevice,
        command: targetCommand,
        ok: false,
        message: msg,
        output: msg,
      });
      toast.error(msg);
    }
  };

  return (
    <>
      <Card title="Run command" padding="sm">
        <Form onSubmit={run}>
          <Form.Row>
            {devices.length > 0 ? (
              <Select
                label="Device"
                size="sm"
                value={selectedDeviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                options={devices.map((d) => ({
                  value: d.id,
                  label: `${d.nickname || d.name || d.id} (${d.status})`,
                }))}
              />
            ) : loading ? (
              <Select
                label="Device"
                size="sm"
                value=""
                disabled
                options={[{ value: "", label: "Loading devices..." }]}
              />
            ) : (
              <div className="field">
                <Text as="span" variant="label">Device</Text>
                <div className="table-actions">
                  <Text as="span" variant="caption" color="secondary">No devices registered.</Text>
                  <Link to="/users/devices" className="btn btn--secondary btn--sm">
                    Register device
                  </Link>
                </div>
              </div>
            )}
            <Input
              label="Command"
              size="sm"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="hostname"
              disabled={devices.length === 0}
              required
            />
            <Button
              variant="primary"
              type="submit"
              loading={running}
              disabled={!selectedDeviceId || devices.length === 0}
            >
              Run
            </Button>
          </Form.Row>
        </Form>
      </Card>

      {lastResult && (
        <Card
          title="Last output"
          padding="sm"
          actions={
            <Badge tone={lastResult.ok ? "success" : "error"}>
              {lastResult.ok ? "ok" : "error"}
            </Badge>
          }
        >
          <div className="stack-sm">
            <Text as="div" variant="mono" color="secondary">
              {lastResult.deviceNickname || lastResult.deviceId} · {lastResult.command} · {lastResult.message}
            </Text>
            <pre className="mono-pre">{lastResult.output || "—"}</pre>
          </div>
        </Card>
      )}

      <Card title="Recent commands" padding="sm">
        <Table
          columns={[
            {
              key: "time",
              label: "Time",
              render: (l) => <Text as="span" variant="mono" color="secondary">{l.time || l.created_at}</Text>,
            },
            {
              key: "deviceId",
              label: "Device",
              render: (l) => {
                const devId = l.deviceId || l.device_id;
                const nick = l.device_nickname || l.deviceNickname || nicknameById.get(devId) || devId;
                return <Text as="span" variant="body">{nick}</Text>;
              },
            },
            {
              key: "command",
              label: "Command",
              render: (l) => <Text as="span" variant="mono">{l.command || l.summary || l.tool_name}</Text>,
            },
            {
              key: "status",
              label: "Status",
              render: (l) => {
                const status = l.status || (l.ok ? "ok" : "error");
                return (
                  <div>
                    <Badge tone={LOG_TONE[status] || "neutral"}>{status}</Badge>
                  </div>
                );
              },
            },
          ]}
          rows={logs}
          emptyMessage="No commands executed yet"
          onRowClick={setDetail}
        />
      </Card>

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.command || detail?.tool_name || "Output"}
      >
        {detail && (
          <pre className="mono-pre">
            {detail.output || detail.error_message || detail.message || "—"}
          </pre>
        )}
      </Modal>
    </>
  );
}
