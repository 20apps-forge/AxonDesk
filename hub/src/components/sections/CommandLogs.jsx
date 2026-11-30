import { useState } from "react";
import { Button, Card, Form, Input, Modal, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

/**
 * Command log skeleton. `onCommand` is injected; results must be reported
 * verbatim via toast.report / toast.error.
 */
export function CommandLogs({ logs = [], onCommand, running = false }) {
  const [deviceId, setDeviceId] = useState("");
  const [command, setCommand] = useState("");
  const [detail, setDetail] = useState(null);

  const run = async () => {
    if (!deviceId.trim() || !command.trim()) {
      toast.warning("Device ID and command are required.");
      return;
    }
    try {
      const result = await onCommand?.({ deviceId: deviceId.trim(), command: command.trim() });
      const message = result?.message ?? result?.error ?? "Command executed.";
      toast.report({
        action: "command.exec",
        deviceId: deviceId.trim(),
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
            <Input
              label="Device ID"
              size="sm"
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="device-id"
              required
            />
            <Input
              label="Command"
              size="sm"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="hostname"
              required
            />
            <Button variant="primary" type="submit" loading={running}>Run</Button>
          </Form.Row>
        </Form>
      </Card>

      <Card title="Recent commands" padding="sm">
        <Table
          columns={[
            { key: "time", label: "Time", render: (l) => <Text as="span" variant="mono" color="secondary">{l.time}</Text> },
            { key: "deviceId", label: "Device", render: (l) => <Text as="span" variant="mono">{l.deviceId}</Text> },
            { key: "command", label: "Command", render: (l) => <Text as="span" variant="mono">{l.command}</Text> },
            { key: "status", label: "Status", render: (l) => (
              <Text as="span" variant="body" color={l.ok ? "success" : "error"}>{l.ok ? "ok" : "error"}</Text>
            )},
          ]}
          rows={logs}
          emptyMessage="No commands executed yet"
          onRowClick={setDetail}
        />
      </Card>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.command || "Output"}>
        {detail && <pre className="mono-pre">{detail.output ?? detail.message ?? "—"}</pre>}
      </Modal>
    </>
  );
}
