import { useEffect, useState } from "react";
import { Button, Card, Form, Input, Select } from "../ui";
import { toast } from "../../lib/toast";

export function AdminSettingsForm({ settings, onSave }) {
  const [maxRam, setMaxRam] = useState(settings?.default_max_ram || "85");
  const [maxCpu, setMaxCpu] = useState(settings?.default_max_cpu || "90");
  const [timeoutSec, setTimeoutSec] = useState(settings?.default_timeout_sec || "15");
  const [regEnabled, setRegEnabled] = useState(
    settings?.registration_enabled === "false" ? "false" : "true"
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    if (settings.default_max_ram !== undefined) setMaxRam(String(settings.default_max_ram));
    if (settings.default_max_cpu !== undefined) setMaxCpu(String(settings.default_max_cpu));
    if (settings.default_timeout_sec !== undefined) setTimeoutSec(String(settings.default_timeout_sec));
    if (settings.registration_enabled !== undefined) {
      setRegEnabled(settings.registration_enabled === "false" ? "false" : "true");
    }
  }, [settings]);

  const handleSubmit = async () => {
    if (!onSave) return;
    setSaving(true);
    try {
      const res = await onSave({
        default_max_ram: Number(maxRam),
        default_max_cpu: Number(maxCpu),
        default_timeout_sec: Number(timeoutSec),
        registration_enabled: regEnabled === "true",
      });
      toast.report({
        action: "admin.settings.save",
        status: res?.ok === false ? "error" : "ok",
        message: res?.message ?? "Guardrail settings saved.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Hardware guardrails & registration" padding="sm">
      <Form onSubmit={handleSubmit}>
        <Form.Row>
          <Input
            label="Default max RAM (%)"
            size="sm"
            type="number"
            min={50}
            max={99}
            value={maxRam}
            onChange={(e) => setMaxRam(e.target.value)}
            required
          />
          <Input
            label="Default max CPU (%)"
            size="sm"
            type="number"
            min={50}
            max={99}
            value={maxCpu}
            onChange={(e) => setMaxCpu(e.target.value)}
            required
          />
        </Form.Row>
        <Form.Row>
          <Input
            label="Command timeout (sec)"
            size="sm"
            type="number"
            min={5}
            max={30}
            value={timeoutSec}
            onChange={(e) => setTimeoutSec(e.target.value)}
            required
          />
          <Select
            label="User registration"
            size="sm"
            value={regEnabled}
            onChange={(e) => setRegEnabled(e.target.value)}
            options={[
              { value: "true", label: "Open" },
              { value: "false", label: "Closed" },
            ]}
          />
        </Form.Row>
        <Form.Actions>
          <Button variant="primary" size="sm" type="submit" loading={saving}>
            Save guardrails
          </Button>
        </Form.Actions>
      </Form>
    </Card>
  );
}
