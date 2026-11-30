import { FileTransfer } from "../../components/sections/FileTransfer";
import { Text } from "../../components/ui";

export function UserFilesPage({ devices = [], loading = false, onSend, sending = false }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">File transfer</Text>
      </div>
      <FileTransfer devices={devices} loading={loading} onSend={onSend} sending={sending} />
    </div>
  );
}
