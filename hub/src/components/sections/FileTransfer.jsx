import { useState } from "react";
import { Button, Card, Dropzone, Form, Input, Select, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

export function FileTransfer({ devices = [], onSend, sending = false }) {
  const [deviceId, setDeviceId] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [files, setFiles] = useState([]);

  const selectedDeviceId = deviceId || devices[0]?.id || "";

  const handleSend = async () => {
    if (!selectedDeviceId || files.length === 0) {
      toast.warning("Select a device and at least one file.");
      return;
    }
    try {
      const result = await onSend?.({
        deviceId: selectedDeviceId,
        remotePath: remotePath.trim(),
        files,
      });
      const message = result?.message ?? result?.error ?? "Transfer request completed.";
      if (result && result.ok === false) toast.error(message);
      else toast.report({ action: "file.push", deviceId: selectedDeviceId, status: "ok", message });
    } catch (err) {
      toast.error(err?.message ?? String(err));
    }
  };

  return (
    <Card title="File transfer" padding="sm">
      <Form onSubmit={handleSend}>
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
              label="Device"
              size="sm"
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="Device ID"
              required
            />
          )}
          <Input
            label="Remote path"
            size="sm"
            value={remotePath}
            onChange={(e) => setRemotePath(e.target.value)}
            placeholder="C:/Users/..."
          />
        </Form.Row>
        <Dropzone
          label={files.length ? `${files.length} file(s) selected` : "Drop files or click to browse"}
          onFiles={setFiles}
          disabled={sending}
        />
        <Form.Actions>
          <Button
            variant="primary"
            type="submit"
            loading={sending}
            disabled={!selectedDeviceId || files.length === 0}
          >
            Send
          </Button>
        </Form.Actions>
      </Form>

      {files.length > 0 && (
        <div className="grid">
          <Text as="span" variant="label">Queued files</Text>
          <Table
            columns={[
              { key: "name", label: "Name" },
              { key: "size", label: "Size", render: (f) => `${(f.size / 1024).toFixed(1)} KB` },
            ]}
            rows={files.map((f) => ({ ...f, id: f.name }))}
            emptyMessage="No files"
          />
        </div>
      )}
    </Card>
  );
}
