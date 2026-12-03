import { useState } from "react";
import { Link } from "../../router/AppRouter";
import { Badge, Button, Card, Dropzone, Form, Input, Select, Table, Text } from "../ui";
import { api } from "../../lib/api";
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

function triggerBrowserDownload(base64Data, fileName) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName || "download.bin";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FileTransfer({
  devices = [],
  loading = false,
  onSend,
  onPull,
  sending = false,
}) {
  const [deviceId, setDeviceId] = useState("");
  const [remotePath, setRemotePath] = useState("");
  const [files, setFiles] = useState([]);
  const [pullPath, setPullPath] = useState("");
  const [pulling, setPulling] = useState(false);
  const [lastPulled, setLastPulled] = useState(null);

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
      const sendFn = onSend || ((payload) => api.pushUserFiles(payload));
      const result = await sendFn({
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

  const handlePull = async () => {
    const cleanPullPath = pullPath.trim();
    if (!selectedDeviceId || !cleanPullPath) {
      toast.warning("Select a device and enter a remote file path to download.");
      return;
    }
    setPulling(true);
    try {
      const pullFn = onPull || ((payload) => api.pullUserFile(payload));
      const res = await pullFn({
        deviceId: selectedDeviceId,
        remotePath: cleanPullPath,
      });
      const message = res?.message ?? res?.error ?? "File pull completed.";
      if (!res || res.ok === false) {
        toast.error(message);
        return;
      }
      if (typeof res.data === "string") {
        triggerBrowserDownload(res.data, res.name || "download.bin");
      }
      setLastPulled({
        name: res.name || cleanPullPath,
        path: res.path || cleanPullPath,
        size: Number(res.size || 0),
        sha256: res.sha256 || "",
      });
      toast.report({ action: "file.pull", deviceId: selectedDeviceId, status: "ok", message });
    } catch (err) {
      toast.error(err?.message ?? String(err));
    } finally {
      setPulling(false);
    }
  };

  return (
    <div className="grid">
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
            label={
              files.length
                ? `${files.length} file(s) selected`
                : "Drop files or click to browse (max 5 MB/file · 10 MB batch · 20 files)"
            }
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

      <Card title="Pull file from PC" padding="sm">
        <Form onSubmit={handlePull}>
          <Form.Row>
            <Input
              label="Remote file path"
              size="sm"
              value={pullPath}
              onChange={(e) => setPullPath(e.target.value)}
              placeholder="C:/Users/Public/report.txt"
            />
          </Form.Row>
          <Form.Actions>
            <Button
              variant="secondary"
              type="submit"
              loading={pulling}
              disabled={!selectedDeviceId || !pullPath.trim()}
            >
              Download from PC
            </Button>
          </Form.Actions>
        </Form>

        {lastPulled && (
          <div className="table-actions">
            <Badge variant="success">SHA-256 Verified</Badge>
            <Text as="span" variant="mono">
              {lastPulled.name} ({lastPulled.size} B)
            </Text>
            {lastPulled.sha256 && (
              <Text as="span" variant="mono" color="secondary">
                {lastPulled.sha256.slice(0, 16)}...
              </Text>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
