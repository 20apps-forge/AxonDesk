import { Button, Icon, Text } from "../../components/ui";
import { McpClientsManager } from "../../components/sections/McpClientsManager";

export function UserMcpSettingsPage({
  clients = [],
  loading = false,
  onRefresh,
  onCreate,
  onToggleStatus,
  onRotate,
  onDelete,
}) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">
          MCP Settings
        </Text>
        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={onRefresh}
        >
          <Icon name="refresh" size={14} />
          Refresh
        </Button>
      </div>

      <McpClientsManager
        clients={clients}
        loading={loading}
        onCreate={onCreate}
        onToggleStatus={onToggleStatus}
        onRotate={onRotate}
        onDelete={onDelete}
      />
    </div>
  );
}
