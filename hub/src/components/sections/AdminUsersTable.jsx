import { useState } from "react";
import { Badge, Button, Card, Form, Input, Modal, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

export function AdminUsersTable({ users = [], loading = false, onUpdateUser }) {
  const [editing, setEditing] = useState(null);
  const [quota, setQuota] = useState("5");
  const [busyId, setBusyId] = useState("");

  const toggleStatus = async (u) => {
    if (!onUpdateUser) return;
    const nextStatus = u.status === "suspended" ? "active" : "suspended";
    setBusyId(u.id);
    try {
      const res = await onUpdateUser(u.id, { status: nextStatus });
      toast.report({
        action: `admin.user.${nextStatus}`,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "User updated.",
      });
    } finally {
      setBusyId("");
    }
  };

  const saveQuota = async () => {
    if (!editing || !onUpdateUser) return;
    setBusyId(editing.id);
    try {
      const res = await onUpdateUser(editing.id, { max_devices: Number(quota) });
      toast.report({
        action: "admin.user.quota",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Quota updated.",
      });
      if (res?.ok !== false) setEditing(null);
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <Card title="Users" padding="sm">
        <Table
          columns={[
            { key: "email", label: "Email", render: (u) => <Text as="span" variant="body">{u.email}</Text> },
            {
              key: "role",
              label: "Role",
              render: (u) => (
                <div>
                  <Badge tone={u.role === "admin" ? "primary" : "neutral"}>{u.role}</Badge>
                </div>
              ),
            },
            {
              key: "status",
              label: "Status",
              render: (u) => (
                <div>
                  <Badge tone={u.status === "active" ? "success" : "error"}>{u.status}</Badge>
                </div>
              ),
            },
            {
              key: "quota",
              label: "Devices / Quota",
              render: (u) => (
                <Text as="span" variant="mono">
                  {u.device_count ?? 0} / {u.max_devices ?? 5}
                </Text>
              ),
            },
            {
              key: "actions",
              label: "Actions",
              render: (u) => (
                <div className="table-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(u);
                      setQuota(String(u.max_devices ?? 5));
                    }}
                  >
                    Quota
                  </Button>
                  <Button
                    size="sm"
                    variant={u.status === "suspended" ? "primary" : "danger"}
                    loading={busyId === u.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleStatus(u);
                    }}
                  >
                    {u.status === "suspended" ? "Activate" : "Suspend"}
                  </Button>
                </div>
              ),
            },
          ]}
          rows={users}
          emptyMessage={loading ? "Loading users" : "No users registered"}
        />
      </Card>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={`Device quota: ${editing?.email || ""}`}
      >
        <Form onSubmit={saveQuota}>
          <Input
            label="Max devices"
            size="sm"
            type="number"
            min={0}
            max={500}
            value={quota}
            onChange={(e) => setQuota(e.target.value)}
            required
          />
          <Form.Actions>
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={busyId === editing?.id}>
              Save
            </Button>
          </Form.Actions>
        </Form>
      </Modal>
    </>
  );
}
