import { FileTransfer } from "../components/sections/FileTransfer";
import { Text } from "../components/ui";

export function FilesPage({ devices = [], onSend, sending = false }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Files</Text>
      </div>
      <FileTransfer devices={devices} onSend={onSend} sending={sending} />
    </div>
  );
}
