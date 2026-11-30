import { useState } from "react";
import { Badge, Button, Card, Form, Icon, Input, Modal, Select, Table, Text } from "../ui";
import { toast } from "../../lib/toast";

export function AdminUsersTable({
  users = [],
  currentUserId = "",
  loading = false,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
}) {
  const [editing, setEditing] = useState(null);
  const [quota, setQuota] = useState("5");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("user");
  const [newQuota, setNewQuota] = useState("5");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busyId, setBusyId] = useState("");

  const handleCreate = async () => {
    if (!onCreateUser) return;
    setCreating(true);
    try {
      const res = await onCreateUser({
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
        max_devices: Number(newQuota),
      });
      toast.report({
        action: "admin.user.create",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "User created.",
      });
      if (res?.ok !== false) {
        setCreateOpen(false);
        setNewName("");
        setNewEmail("");
        setNewPassword("");
        setNewRole("user");
        setNewQuota("5");
      }
    } finally {
      setCreating(false);
    }
  };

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

  const toggleRole = async (u) => {
    if (!onUpdateUser) return;
    const nextRole = u.role === "admin" ? "user" : "admin";
    setBusyId(u.id);
    try {
      const res = await onUpdateUser(u.id, { role: nextRole });
      toast.report({
        action: `admin.user.role.${nextRole}`,
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "User role updated.",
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

  const executeDelete = async () => {
    if (!confirmDelete || !onDeleteUser) return;
    setBusyId(confirmDelete.id);
    try {
      const res = await onDeleteUser(confirmDelete.id);
      toast.report({
        action: "admin.user.delete",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "User deleted.",
      });
      if (res?.ok !== false) setConfirmDelete(null);
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <Card
        title="Users"
        padding="sm"
        actions={
          onCreateUser && (
            <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
              <Icon name="plus" size={12} /> Create user
            </Button>
          )
        }
      >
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
              render: (u) => {
                const isSelf = Boolean(currentUserId && u.id === currentUserId);
                return (
                  <div className="table-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyId === u.id}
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
                      variant="secondary"
                      disabled={isSelf || busyId === u.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRole(u);
                      }}
                    >
                      {u.role === "admin" ? "Set user" : "Set admin"}
                    </Button>
                    <Button
                      size="sm"
                      variant={u.status === "suspended" ? "primary" : "danger"}
                      loading={busyId === u.id}
                      disabled={isSelf && u.status === "active"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleStatus(u);
                      }}
                    >
                      {u.status === "suspended" ? "Activate" : "Suspend"}
                    </Button>
                    {onDeleteUser && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isSelf || busyId === u.id}
                        aria-label={`Delete ${u.email}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDelete(u);
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                );
              },
            },
          ]}
          rows={users}
          emptyMessage={loading ? "Loading users" : "No users registered"}
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create user">
        <Form onSubmit={handleCreate}>
          <Input
            label="Name"
            size="sm"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Jane Operator"
            required
          />
          <Input
            label="Email"
            size="sm"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="operator@example.com"
            required
          />
          <Input
            label="Password"
            size="sm"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            required
          />
          <Form.Row>
            <Select
              label="Role"
              size="sm"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              options={[
                { value: "user", label: "User" },
                { value: "admin", label: "Admin" },
              ]}
            />
            <Input
              label="Max devices"
              size="sm"
              type="number"
              min={0}
              max={500}
              value={newQuota}
              onChange={(e) => setNewQuota(e.target.value)}
              required
            />
          </Form.Row>
          <Form.Actions>
            <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" loading={creating}>
              Create
            </Button>
          </Form.Actions>
        </Form>
      </Modal>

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

      <Modal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={`Delete user: ${confirmDelete?.email || ""}`}
        footer={
          <div className="table-actions">
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busyId === confirmDelete?.id}
              onClick={executeDelete}
            >
              Delete user
            </Button>
          </div>
        }
      >
        <Text as="p" variant="body" color="secondary">
          This removes the user account, active sessions, and registered devices.
        </Text>
      </Modal>
    </>
  );
}
