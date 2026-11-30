import { useState } from "react";
import { useAuth } from "../../lib/auth";
import { Button, Card, Form, Input, Section, Text } from "../../components/ui";
import { getHubSettings, saveHubSettings } from "../../lib/api";
import { toast } from "../../lib/toast";

export function UserSettingsPage({ onSettingsSaved }) {
  const { user, updateProfile } = useAuth();
  const initialHub = getHubSettings();

  const [name, setName] = useState(user?.name || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [hubUrl, setHubUrl] = useState(initialHub.hubUrl);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingHub, setSavingHub] = useState(false);

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      const res = await updateProfile({
        name: name.trim(),
        ...(newPassword ? { currentPassword, newPassword } : {}),
      });
      toast.report({
        action: "user.profile.save",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Profile updated.",
      });
      if (res?.ok !== false) {
        setCurrentPassword("");
        setNewPassword("");
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveHub = async () => {
    setSavingHub(true);
    try {
      saveHubSettings({ hubUrl });
      const res = await onSettingsSaved?.();
      toast.report({
        action: "user.hub.save",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message || "Hub connection settings saved.",
      });
    } finally {
      setSavingHub(false);
    }
  };

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Settings</Text>
      </div>

      <Section title="Profile & security">
        {user?.id === "admin-key" ? (
          <Card padding="sm">
            <Text as="span" variant="body" color="secondary">
              Signed in with break-glass ADMIN_KEY; profile updates require a database user account.
            </Text>
          </Card>
        ) : (
          <Form onSubmit={handleSaveProfile}>
            <Form.Row>
              <Input
                label="Email"
                size="sm"
                value={user?.email || ""}
                disabled
              />
              <Input
                label="Name"
                size="sm"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Form.Row>
            <Form.Row>
              <Input
                label="Current password"
                size="sm"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Required when changing password"
              />
              <Input
                label="New password"
                size="sm"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
              />
            </Form.Row>
            <Form.Actions>
              <Button variant="primary" size="sm" type="submit" loading={savingProfile}>
                Save profile
              </Button>
            </Form.Actions>
          </Form>
        )}
      </Section>

      <Section title="API / MCP endpoint">
        <Form onSubmit={handleSaveHub}>
          <Input
            label="Hub base URL override"
            size="sm"
            value={hubUrl}
            onChange={(e) => setHubUrl(e.target.value)}
            placeholder="Leave empty for same-origin Pages Functions"
          />
          <Form.Actions>
            <Button variant="secondary" size="sm" type="submit" loading={savingHub}>
              Save endpoint
            </Button>
          </Form.Actions>
        </Form>
      </Section>

      <Section title="Appearance">
        <Card padding="sm">
          <Text as="span" variant="body" color="secondary">
            Theme is toggled from the header.
          </Text>
        </Card>
      </Section>
    </div>
  );
}
