import { CommandLogs } from "../components/sections/CommandLogs";
import { Text } from "../components/ui";

export function LogsPage({ logs = [], onCommand, running = false }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Command logs</Text>
      </div>
      <CommandLogs logs={logs} onCommand={onCommand} running={running} />
    </div>
  );
}
