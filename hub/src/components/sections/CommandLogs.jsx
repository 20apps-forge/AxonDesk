import { useState } from "react";
import { Badge, Button, Card, Form, Input, Modal, Select, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

const LOG_TONE = {
  ok: "success",
  error: "error",
  timeout: "warning",
  rejected: "warning",
};

export function CommandLogs({ devices = [], logs = [], onCommand, running = false }) {
  const [deviceId, setDeviceId] = useState("");
  const [command, setCommand] = useState("");
  const [detail, setDetail] = useState(null);

  const selectedDeviceId = deviceId || devices[0]?.id || "";

  const run = async () => {
    if (!selectedDeviceId.trim() || !command.trim()) {
      toast.warning("Device ID and command are required.");
      return;
    }
    try {
      const result = await onCommand?.({
        deviceId: selectedDeviceId.trim(),
        command: command.trim(),
      });
      const message = result?.message ?? result?.error ?? "Command executed.";
      toast.report({
        action: "command.exec",
        deviceId: selectedDeviceId.trim(),
        status: result && result.ok === false ? "error" : "ok",
        message,
      });
    } catch (err) {
      toast.error(err?.message ?? String(err));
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
                  label: `${d.name || d.id} (${d.status})`,
                }))}
              />
            ) : (
              <Input
                label="Device ID"
                size="sm"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                placeholder="device-id"
                required
              />
            )}
            <Input
              label="Command"
              size="sm"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="hostname"
              required
            />
            <Button variant="primary" type="submit" loading={running}>
              Run
            </Button>
          </Form.Row>
        </Form>
      </Card>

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
              render: (l) => <Text as="span" variant="mono">{l.deviceId || l.device_id}</Text>,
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
