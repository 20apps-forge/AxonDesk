import { useState } from "react";
import { Button, Card, Form, Icon, Input, Select, Text } from "../ui";
import { toast } from "../../lib/toast";

const TOOLS = [
  { value: "get_system_info", label: "get_system_info" },
  { value: "execute_command", label: "execute_command" },
  { value: "list_directory", label: "list_directory" },
  { value: "read_file", label: "read_file" },
  { value: "write_file", label: "write_file" },
  { value: "delete_path", label: "delete_path" },
];

export function UnifiedMcpCard({
  mcpUrl = "",
  loading = false,
  rotating = false,
  onRotate,
}) {
  const copyUrl = async () => {
    if (!mcpUrl) return;
    try {
      await navigator.clipboard.writeText(mcpUrl);
      toast.success("Unified MCP URL copied.");
    } catch {
      toast.info(mcpUrl);
    }
  };

  const handleRotate = async () => {
    if (!onRotate || rotating) return;
    const res = await onRotate();
    toast.report({
      action: "mcp.hub.rotate",
      status: res?.ok === false ? "error" : "ok",
      message: res?.message ?? (res?.ok === false ? "Failed to rotate token." : "Unified MCP hub token rotated."),
    });
  };

  return (
    <Card
      title="Unified Multi-Device MCP URL"
      padding="sm"
      actions={
        <div className="table-actions">
          <Button
            size="sm"
            variant="secondary"
            disabled={!mcpUrl || loading}
            onClick={copyUrl}
          >
            <Icon name="copy" size={12} /> Copy URL
          </Button>
          {onRotate && (
            <Button
              size="sm"
              variant="secondary"
              loading={rotating}
              disabled={loading || rotating}
              onClick={handleRotate}
            >
              <Icon name="refresh" size={12} /> Rotate Token
            </Button>
          )}
        </div>
      }
    >
      <pre className="mono-pre">
        {loading ? "Loading MCP hub URL..." : mcpUrl || "Unavailable"}
      </pre>
    </Card>
  );
}

export function McpEndpoints({ onInvoke }) {
  const [tool, setTool] = useState(TOOLS[0].value);
  const [payload, setPayload] = useState("{}");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const invoke = async () => {
    setBusy(true);
    try {
      let parsed;
      try {
        parsed = JSON.parse(payload || "{}");
      } catch {
        toast.error("Payload is not valid JSON.");
        return;
      }
      const res = await onInvoke?.({ tool, args: parsed });
      setResult(res ?? null);
      toast.report({
        action: `mcp.${tool}`,
        status: res && res.ok === false ? "error" : "ok",
        message: res?.message ?? JSON.stringify(res ?? {}),
      });
    } catch (err) {
      toast.error(err?.message ?? String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="MCP tools" padding="sm">
      <Form onSubmit={invoke}>
        <Form.Row>
          <Select
            label="Tool"
            size="sm"
            value={tool}
            onChange={(e) => setTool(e.target.value)}
            options={TOOLS}
          />
          <Button variant="primary" type="submit" loading={busy}>
            Invoke
          </Button>
        </Form.Row>
        <Input
          label="Arguments (JSON)"
          size="sm"
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
        />
      </Form>

      {result && (
        <div className="grid">
          <Text as="span" variant="label">Result</Text>
          <pre className="mono-pre">{JSON.stringify(result, null, 2)}</pre>
        </div>
      )}
    </Card>
  );
}
