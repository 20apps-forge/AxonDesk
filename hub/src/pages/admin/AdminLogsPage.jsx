import { useState } from "react";
import { Badge, Button, Card, Icon, Modal, Table, Text } from "../../components/ui";

const LOG_TONE = {
  ok: "success",
  error: "error",
  timeout: "warning",
  rejected: "warning",
};

export function AdminLogsPage({ logs = [], loading = false, onRefresh }) {
  const [detail, setDetail] = useState(null);

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Global audit logs</Text>
        <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
          <Icon name="refresh" size={12} /> Refresh
        </Button>
      </div>

      <Card title="Audit trail" padding="sm">
        <Table
          columns={[
            {
              key: "time",
              label: "Time",
              render: (l) => <Text as="span" variant="mono" color="secondary">{l.time || l.created_at}</Text>,
            },
            {
              key: "owner",
              label: "Owner",
              render: (l) => <Text as="span" variant="caption">{l.owner_email || l.user_id || "—"}</Text>,
            },
            {
              key: "device",
              label: "Device",
              render: (l) => (
                <Text as="span" variant="body">
                  {l.device_nickname || l.deviceId || l.device_id}
                </Text>
              ),
            },
            {
              key: "command",
              label: "Action",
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
          emptyMessage={loading ? "Loading audit logs" : "No audit logs recorded"}
          onRowClick={setDetail}
        />
      </Card>

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.command || detail?.tool_name || "Audit record"}
      >
        {detail && (
          <pre className="mono-pre">
            {detail.output || detail.error_message || detail.message || "—"}
          </pre>
        )}
      </Modal>
    </div>
  );
}
