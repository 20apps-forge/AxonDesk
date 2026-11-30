import { useState } from "react";
import { Card, Form, Input, Section, Text } from "../components/ui";
import { toast } from "../lib/toast";

export function SettingsPage() {
  const [hubUrl, setHubUrl] = useState("");
  const [token, setToken] = useState("");

  const save = () => {
    try {
      if (hubUrl) localStorage.setItem("axondesk.hubUrl", hubUrl);
      if (token) localStorage.setItem("axondesk.token", token);
      toast.success("Settings saved.");
    } catch (err) {
      toast.error(err?.message ?? String(err));
    }
  };

  return (
    <div className="page">
      <div className="page__header">
        <Text as="h1" variant="h1">Settings</Text>
      </div>

      <Section title="Connection">
        <Form onSubmit={save}>
          <Input
            label="Hub URL"
            size="sm"
            value={hubUrl}
            onChange={(e) => setHubUrl(e.target.value)}
            placeholder="http://localhost:8080"
          />
          <Input
            label="Access token"
            size="sm"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="••••••••"
          />
          <div className="form__actions">
            <button type="submit" className="btn btn--primary btn--sm">Save</button>
          </div>
        </Form>
      </Section>

      <Section title="Appearance">
        <Card padding="sm">
          <Text as="span" variant="body" color="secondary">
            Theme is toggled from the header. Light and dark share identical layout.
          </Text>
        </Card>
      </Section>
    </div>
  );
}
