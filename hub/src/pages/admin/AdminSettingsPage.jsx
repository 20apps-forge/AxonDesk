import { AdminSettingsForm } from "../../components/sections/AdminSettingsForm";
import { Text } from "../../components/ui";

export function AdminSettingsPage({ settings, onSave }) {
  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">System settings</Text>
      </div>
      <AdminSettingsForm settings={settings} onSave={onSave} />
    </div>
  );
}
