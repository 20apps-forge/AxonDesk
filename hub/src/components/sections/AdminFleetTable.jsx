import { useState } from "react";
import { Badge, Button, Card, Icon, Input, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

const STATUS_TONE = {
  online: "success",
  degraded: "warning",
  paused: "error",
  offline: "neutral",
};

export function AdminFleetTable({ devices = [], loading = false, onKillSwitch }) {
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState("");

  const filtered = devices.filter(
    (d) =>
      !query ||
      (d.id || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.nickname || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.name || "").toLowerCase().includes(query.toLowerCase()) ||
      (d.owner_email || "").toLowerCase().includes(query.toLowerCase())
  );

  const handleKill = async (device, nextPaused) => {
    if (!onKillSwitch) return;
    setBusyId(device.id);
    try {
      const res = await onKillSwitch(device.id, nextPaused);
      toast.report({
        action: nextPaused ? "admin.device.kill" : "admin.device.resume",
        deviceId: device.id,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Fleet action executed.",
      });
    } finally {
      setBusyId("");
    }
  };

  return (
    <Card
      title="Global device fleet"
      padding="sm"
      actions={
        <Input
          size="sm"
          placeholder="Filter fleet"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      }
    >
      <Table
        columns={[
          { key: "nickname", label: "Nickname", render: (d) => <Text as="span" variant="body">{d.nickname || d.name || d.id}</Text> },
          { key: "id", label: "Device ID", render: (d) => <Text as="span" variant="mono" color="secondary">{d.id}</Text> },
          { key: "owner", label: "Owner", render: (d) => <Text as="span" variant="caption">{d.owner_email || d.user_id}</Text> },
          {
            key: "status",
            label: "Status",
            render: (d) => (
              <div>
                <Badge tone={STATUS_TONE[d.status] || "neutral"}>{d.status}</Badge>
              </div>
            ),
          },
          {
            key: "telemetry",
            label: "CPU / RAM",
            render: (d) => (
              <Text as="span" variant="mono" color="secondary">
                {typeof d.cpu_percent === "number" ? `${d.cpu_percent.toFixed(0)}%` : "—"} /{" "}
                {typeof d.ram_percent === "number" ? `${d.ram_percent.toFixed(0)}%` : "—"}
              </Text>
            ),
          },
          {
            key: "actions",
            label: "Kill-switch",
            render: (d) => (
              <div className="table-actions">
                <Button
                  size="sm"
                  variant={d.paused ? "secondary" : "danger"}
                  loading={busyId === d.id}
                  onClick={() => handleKill(d, !d.paused)}
                >
                  <Icon name={d.paused ? "play" : "pause"} size={12} />
                  {d.paused ? "Resume" : "Force disconnect"}
                </Button>
              </div>
            ),
          },
        ]}
        rows={filtered}
        emptyMessage={loading ? "Loading fleet" : "No devices registered"}
      />
    </Card>
  );
}
