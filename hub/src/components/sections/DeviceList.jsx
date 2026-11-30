import { useState } from "react";
import { Badge, Button, Card, Icon, Input, Modal, Table, Text } from "../ui";
import { Link } from "../../router/AppRouter";
import { toast } from "../../lib/toast";

const STATUS_TONE = { online: "success", offline: "neutral", busy: "warning" };

/** Skeleton device list — data wiring TBD; renders empty-state safely. */
export function DeviceList({ devices = [], loading = false }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);

  const filtered = devices.filter((d) =>
    !query || (d.name || "").toLowerCase().includes(query.toLowerCase()) ||
    (d.hostname || "").toLowerCase().includes(query.toLowerCase())
  );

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
            { key: "name", label: "Name", render: (d) => <Text as="span" variant="body">{d.name}</Text> },
            { key: "hostname", label: "Host", render: (d) => <Text as="span" variant="mono" color="secondary">{d.hostname}</Text> },
            { key: "status", label: "Status", render: (d) => <Badge tone={STATUS_TONE[d.status] || "neutral"}>{d.status}</Badge> },
            { key: "lastSeen", label: "Last seen", render: (d) => <Text as="span" variant="caption">{d.lastSeen}</Text> },
          ]}
          rows={filtered}
          emptyMessage={loading ? "Loading devices" : "No devices connected"}
          onRowClick={setSelected}
        />
      </Card>

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name || "Device"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
            <Link to={`/devices/${selected?.id}`} className="btn btn--primary btn--sm">Open</Link>
          </>
        }
      >
        {selected && (
          <div className="grid grid--2">
            <Text as="span" variant="label">Hostname</Text>
            <Text as="span" variant="mono">{selected.hostname}</Text>
            <Text as="span" variant="label">Status</Text>
            <Badge tone={STATUS_TONE[selected.status] || "neutral"}>{selected.status}</Badge>
            <Text as="span" variant="label">OS</Text>
            <Text as="span" variant="body">{selected.os || "—"}</Text>
          </div>
        )}
      </Modal>
    </>
  );
}
