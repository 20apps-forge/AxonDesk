import { useState } from "react";
import { Link } from "../../router/AppRouter";
import { Button, Card, Dropzone, Form, Input, Select, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

const MAX_FILES_PER_BATCH = 20;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BATCH_BYTES = 10 * 1024 * 1024;

function validateFileBatch(selected) {
  if (!Array.isArray(selected) || selected.length === 0) return null;
  if (selected.length > MAX_FILES_PER_BATCH) {
    return `Max ${MAX_FILES_PER_BATCH} files allowed per batch.`;
  }
  let total = 0;
  for (const f of selected) {
    if ((f?.size ?? 0) > MAX_FILE_BYTES) {
      return `File '${f.name}' exceeds the 5 MB transfer limit.`;
    }
    total += f?.size ?? 0;
  }
  if (total > MAX_BATCH_BYTES) {
    return "Total upload batch exceeds the 10 MB transfer limit.";
  }
  return null;
}

export function FileTransfer({ devices = [], loading = false, onSend, sending = false }) {
  const [deviceId, setDeviceId] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [files, setFiles] = useState([]);

  const selectedDeviceId = deviceId || devices[0]?.id || "";

  const handleSelectFiles = (nextFiles) => {
    const err = validateFileBatch(nextFiles);
    if (err) {
      toast.error(err);
      return;
    }
    setFiles(nextFiles);
  };

  const handleSend = async () => {
    if (!selectedDeviceId || files.length === 0) {
      toast.warning("Select a device and at least one file.");
      return;
    }
    const batchError = validateFileBatch(files);
    if (batchError) {
      toast.error(batchError);
      return;
    }
    try {
      const result = await onSend?.({
        deviceId: selectedDeviceId,
        remotePath: remotePath.trim(),
        files,
      });
      const message = result?.message ?? result?.error ?? "Transfer request completed.";
      if (result && result.ok === false) {
        toast.error(message);
      } else {
        setFiles([]);
        toast.report({ action: "file.push", deviceId: selectedDeviceId, status: "ok", message });
      }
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
            label="Remote path"
            size="sm"
            value={remotePath}
            onChange={(e) => setRemotePath(e.target.value)}
            placeholder="C:/Users/..."
          />
        </Form.Row>
        <Dropzone
          label={files.length ? `${files.length} file(s) selected` : "Drop files or click to browse (max 5 MB/file)"}
          onFiles={handleSelectFiles}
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
            rows={files.map((f, idx) => ({ id: `${f.name}-${f.size}-${idx}`, name: f.name, size: f.size }))}
            emptyMessage="No files"
          />
        </div>
      )}
    </Card>
  );
}
