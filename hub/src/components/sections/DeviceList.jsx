import { useState } from "react";
import { Badge, Button, Card, Icon, Input, Modal, Table, Text } from "../ui";
import { Link } from "../../router/AppRouter";
import { toast } from "../../lib/toast";

const STATUS_TONE = {
  online: "success",
  degraded: "warning",
  busy: "warning",
  paused: "error",
  offline: "neutral",
};

function formatTelemetry(device) {
  const cpu = typeof device.cpu_percent === "number" ? `${device.cpu_percent.toFixed(0)}%` : "—";
  const ram = typeof device.ram_percent === "number" ? `${device.ram_percent.toFixed(0)}%` : "—";
  return `${cpu} / ${ram}`;
}

export function DeviceList({
  devices = [],
  loading = false,
  basePath = "/users/devices",
  onTogglePause,
  onRotateToken,
  onRename,
  onDelete,
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draftNickname, setDraftNickname] = useState("");
  const [savingId, setSavingId] = useState("");

  const filtered = devices.filter(
    (d) =>
      !query ||
      (d.nickname || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.name || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.id || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.hostname || "").toLowerCase().includes(query.toLowerCase())
  );

  const startEdit = (e, device) => {
    e?.stopPropagation();
    setEditingId(device.id);
    setDraftNickname(device.nickname || device.name || device.id || "");
  };

  const cancelEdit = (e) => {
    e?.stopPropagation();
    setEditingId("");
    setDraftNickname("");
  };

  const saveEdit = async (e, device) => {
    e?.stopPropagation();
    if (!onRename || savingId) return;
    setSavingId(device.id);
    try {
      const res = await onRename(device.id, draftNickname);
      const savedNickname = res?.device?.nickname || draftNickname.trim();
      const message =
        res?.message ||
        (res?.ok === false
          ? "Failed to update nickname."
          : `Nickname saved: "${savedNickname}"`);
      toast.report({
        action: "device.nickname",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message,
      });
      if (res?.ok !== false) {
        setEditingId("");
        setDraftNickname("");
        if (selected?.id === device.id && res?.device) {
          setSelected(res.device);
        }
      }
    } catch (err) {
      toast.error(err?.message ?? String(err));
    } finally {
      setSavingId("");
    }
  };

  const handlePauseToggle = async (device) => {
    if (!onTogglePause) return;
    setBusyId(device.id);
    try {
      const res = await onTogglePause(device.id, !device.paused);
      toast.report({
        action: device.paused ? "device.resume" : "device.pause",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Updated device state.",
      });
      if (res?.device) setSelected(res.device);
    } finally {
      setBusyId("");
    }
  };

  const handleRotate = async (device) => {
    if (!onRotateToken) return;
    setBusyId(device.id);
    try {
      const res = await onRotateToken(device.id);
      toast.report({
        action: "device.rotate_token",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Token rotated.",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleDelete = async (device) => {
    if (!onDelete) return;
    setBusyId(device.id);
    try {
      const res = await onDelete(device.id);
      toast.report({
        action: "device.delete",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Device removed.",
      });
      if (res?.ok !== false) setSelected(null);
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <Card
        title="Devices"
        padding="sm"
        actions={
          <Input
            size="sm"
            placeholder="Filter devices"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        }
      >
        <Table
          columns={[
            {
              key: "nickname",
              label: "Nickname",
              render: (d) => {
                const displayNick = d.nickname || d.name || d.id;
                if (editingId === d.id) {
                  return (
                    <div
                      className="inline-edit"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Input
                        size="sm"
                        className="inline-edit__input"
                        value={draftNickname}
                        aria-label="Edit device nickname"
                        onChange={(e) => setDraftNickname(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            saveEdit(e, d);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEdit(e);
                          }
                        }}
                        autoFocus
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        loading={savingId === d.id}
                        disabled={savingId === d.id}
                        onClick={(e) => saveEdit(e, d)}
                      >
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={savingId === d.id}
                        onClick={cancelEdit}
                      >
                        Cancel
                      </Button>
                    </div>
                  );
                }
                return (
                  <div className="inline-edit">
                    <Text as="span" variant="body">{displayNick}</Text>
                    {onRename && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit nickname for ${displayNick}`}
                        onClick={(e) => startEdit(e, d)}
                      >
                        <Icon name="edit" size={12} /> Edit
                      </Button>
                    )}
                  </div>
                );
              },
            },
            {
              key: "id",
              label: "ID",
              render: (d) => <Text as="span" variant="mono" color="secondary">{d.id}</Text>,
            },
            {
              key: "status",
              label: "Status",
              render: (d) => (
                <div>
                  <Badge tone={STATUS_TONE[d.status] || "neutral"}>{d.status || "offline"}</Badge>
                </div>
              ),
            },
            {
              key: "telemetry",
              label: "CPU / RAM",
              render: (d) => <Text as="span" variant="mono" color="secondary">{formatTelemetry(d)}</Text>,
            },
            {
              key: "lastSeen",
              label: "Last seen",
              render: (d) => <Text as="span" variant="caption">{d.lastSeen || d.last_seen || "—"}</Text>,
            },
          ]}
          rows={filtered}
          emptyMessage={loading ? "Loading devices" : "No devices connected"}
          onRowClick={(d) => {
            if (editingId === d.id) return;
            setSelected(d);
          }}
        />
      </Card>

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.nickname || selected?.name || selected?.id || "Device"}
        footer={
          selected && (
            <>
              {onDelete && (
                <Button
                  variant="danger"
                  size="sm"
                  loading={busyId === selected.id}
                  onClick={() => handleDelete(selected)}
                >
                  <Icon name="trash" size={13} /> Remove
                </Button>
              )}
              {onRotateToken && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyId === selected.id}
                  onClick={() => handleRotate(selected)}
                >
                  <Icon name="refresh" size={13} /> Rotate token
                </Button>
              )}
              {onTogglePause && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyId === selected.id}
                  onClick={() => handlePauseToggle(selected)}
                >
                  <Icon name={selected.paused ? "play" : "pause"} size={13} />
                  {selected.paused ? "Resume" : "Pause"}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
              <Link
                to={`${basePath}/${encodeURIComponent(selected.id)}`}
                className="btn btn--primary btn--sm"
              >
                Open
              </Link>
            </>
          )
        }
      >
        {selected && (
          <div className="grid grid--2">
            <Text as="span" variant="label">Nickname</Text>
            <Text as="span" variant="body">{selected.nickname || selected.name || selected.id}</Text>
            <Text as="span" variant="label">Device ID</Text>
            <Text as="span" variant="mono">{selected.id}</Text>
            <Text as="span" variant="label">Status</Text>
            <div>
              <Badge tone={STATUS_TONE[selected.status] || "neutral"}>{selected.status}</Badge>
            </div>
            <Text as="span" variant="label">OS</Text>
            <Text as="span" variant="body">{selected.os || selected.os_info || "—"}</Text>
            <Text as="span" variant="label">CPU / RAM</Text>
            <Text as="span" variant="mono">{formatTelemetry(selected)}</Text>
            <Text as="span" variant="label">Last seen</Text>
            <Text as="span" variant="caption">{selected.lastSeen || selected.last_seen || "—"}</Text>
          </div>
        )}
      </Modal>
    </>
  );
}
