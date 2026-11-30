import { AdminUsersTable } from "../../components/sections/AdminUsersTable";
import { Button, Icon, Text } from "../../components/ui";

export function AdminUsersPage({ users = [], loading = false, onRefresh, onUpdateUser }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">User management</Text>
        <Button size="sm" variant="secondary" loading={loading} onClick={onRefresh}>
          <Icon name="refresh" size={12} /> Refresh
        </Button>
      </div>
      <AdminUsersTable users={users} loading={loading} onUpdateUser={onUpdateUser} />
    </div>
  );
}
