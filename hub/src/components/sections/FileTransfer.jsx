import { useState } from "react";
import { Button, Card, Dropzone, Form, Input, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

/**
 * File transfer skeleton. `onSend` is injected by the page/backend layer.
 * RULE: toast messages must be the EXACT backend/agent response — never generic.
 */
export function FileTransfer({ devices = [], onSend, sending = false }) {
  const [deviceId, setDeviceId] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [files, setFiles] = useState([]);

  const handleSend = async () => {
    if (!deviceId || files.length === 0) {
      toast.warning("Select a device and at least one file.");
      return;
    }
    try {
      const result = await onSend?.({ deviceId, remotePath, files });
      const message = result?.message ?? result?.error ?? "Transfer request completed.";
      if (result && result.ok === false) toast.error(message);
      else toast.report({ action: "file.push", deviceId, status: "ok", message });
    } catch (err) {
      toast.error(err?.message ?? String(err));
    }
  };

  return (
    <Card title="File transfer" padding="sm">
      <Form onSubmit={handleSend}>
        <Form.Row>
          <Input
            label="Device"
            size="sm"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            placeholder="Device ID"
            required
          />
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
          <Button variant="primary" type="submit" loading={sending} disabled={!deviceId || files.length === 0}>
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
