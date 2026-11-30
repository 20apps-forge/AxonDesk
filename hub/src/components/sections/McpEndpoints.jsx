import { useState } from "react";
import { Button, Card, Form, Input, Text } from "../ui";
import { toast } from "../../lib/toast";

const ENDPOINTS = [
  { id: "fs.list", label: "List directory", method: "fs.list" },
  { id: "fs.read", label: "Read file", method: "fs.read" },
  { id: "fs.write", label: "Write file", method: "fs.write" },
  { id: "sys.info", label: "System info", method: "sys.info" },
];

/** MCP endpoint tester skeleton — `onInvoke` injected by backend layer. */
export function McpEndpoints({ onInvoke }) {
  const [endpoint, setEndpoint] = useState(ENDPOINTS[0]);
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
      const res = await onInvoke?.({ method: endpoint.method, params: parsed });
      setResult(res ?? null);
      toast.report({
        action: `mcp.${endpoint.method}`,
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
    <Card title="MCP endpoints" padding="sm">
      <Form onSubmit={invoke}>
        <Form.Row>
          <Input
            label="Endpoint"
            size="sm"
            value={endpoint.method}
            onChange={(e) =>
              setEndpoint(ENDPOINTS.find((x) => x.method === e.target.value) || endpoint)
            }
            list="mcp-endpoints"
          />
          <datalist id="mcp-endpoints">
            {ENDPOINTS.map((e) => (
              <option key={e.id} value={e.method}>{e.label}</option>
            ))}
          </datalist>
          <Button variant="primary" type="submit" loading={busy}>Invoke</Button>
        </Form.Row>
        <Input
          label="Payload (JSON)"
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
