import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Form,
  Icon,
  Input,
  Modal,
  Select,
  Table,
  Text,
} from "../ui";
import {
  AUTH_TYPE_OPTIONS,
  buildClientConfigSnippets,
  buildClientEndpointUrl,
  formatAuthModeLabel,
} from "../../lib/mcpClients";
import { getHubSettings } from "../../lib/api";
import { toast } from "../../lib/toast";

async function copyToClipboard(text, label) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied.`);
  } catch {
    toast.error(`Unable to copy ${label.toLowerCase()}.`);
  }
}

function formatTimestamp(iso) {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function authBadgeTone(authMode, authType) {
  if (authMode === "no_auth" || authType === "none") return "neutral";
  if (authType === "oauth2") return "primary";
  if (authType === "bearer") return "info";
  if (authType === "api_key") return "warning";
  return "neutral";
}

export function McpClientsManager({
  clients = [],
  loading = false,
  onCreate,
  onToggleStatus,
  onRotate,
  onDelete,
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [clientName, setClientName] = useState("");
  const [authMode, setAuthMode] = useState("no_auth");
  const [authType, setAuthType] = useState("bearer");
  const [redirectUris, setRedirectUris] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const [busyId, setBusyId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [credentialsModal, setCredentialsModal] = useState(null);
  const [configTab, setConfigTab] = useState("json");

  const resolvedHubUrl = getHubSettings().hubUrl;
  const origin = resolvedHubUrl
    ? resolvedHubUrl.replace(/\/+$/, "")
    : typeof window !== "undefined"
      ? window.location.origin
      : "https://hub.example.com";

  const unifiedEndpoint = `${origin}/mcp/hub`;

  const resetCreateForm = () => {
    setClientName("");
    setAuthMode("no_auth");
    setAuthType("bearer");
    setRedirectUris("");
    setFormError("");
  };

  const openCreateModal = () => {
    resetCreateForm();
    setCreateOpen(true);
  };

  const handleCreate = async () => {
    setFormError("");
    const trimmedName = clientName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 64) {
      setFormError("Client name must be between 2 and 64 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        auth_mode: authMode,
        auth_type: authMode === "no_auth" ? "none" : authType,
        ...(authMode === "auth" && authType === "oauth2" && redirectUris.trim()
          ? { redirect_uris: redirectUris.trim() }
          : {}),
      };
      const res = await onCreate?.(payload);
      if (res?.ok) {
        toast.success(res.message || `MCP client "${trimmedName}" created.`);
        setCreateOpen(false);
        resetCreateForm();
        if (res.client && res.rawSecret) {
          setConfigTab("json");
          setCredentialsModal({
            title: "MCP Client Credentials",
            client: res.client,
            rawSecret: res.rawSecret,
            endpointUrl:
              res.endpointUrl ||
              buildClientEndpointUrl({
                origin,
                clientId: res.client.id,
                authMode: res.client.auth_mode,
                authType: res.client.auth_type,
                rawSecret: res.rawSecret,
              }),
          });
        }
      } else {
        const msg = res?.message || "Failed to create MCP client.";
        setFormError(msg);
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotate = async (client) => {
    setBusyId(client.id);
    try {
      const res = await onRotate?.(client.id);
      if (res?.ok) {
        toast.success(res.message || `Secret rotated for "${client.name}".`);
        if (res.client && res.rawSecret) {
          setConfigTab("json");
          setCredentialsModal({
            title: "Rotated MCP Client Credentials",
            client: res.client,
            rawSecret: res.rawSecret,
            endpointUrl:
              res.endpointUrl ||
              buildClientEndpointUrl({
                origin,
                clientId: res.client.id,
                authMode: res.client.auth_mode,
                authType: res.client.auth_type,
                rawSecret: res.rawSecret,
              }),
          });
        }
      } else {
        toast.error(res?.message || "Failed to rotate secret.");
      }
    } finally {
      setBusyId("");
    }
  };

  const handleToggleStatus = async (client) => {
    setBusyId(client.id);
    try {
      const nextStatus = client.status === "active" ? "revoked" : "active";
      const res = await onToggleStatus?.(client.id, nextStatus);
      if (res?.ok) {
        toast.success(res.message || `Client status updated.`);
      } else {
        toast.error(res?.message || "Failed to update client status.");
      }
    } finally {
      setBusyId("");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await onDelete?.(deleteTarget.id);
      if (res?.ok) {
        toast.success(res.message || `MCP client "${deleteTarget.name}" deleted.`);
        setDeleteTarget(null);
      } else {
        toast.error(res?.message || "Failed to delete MCP client.");
      }
    } finally {
      setBusyId("");
    }
  };

  const snippets = useMemo(() => {
    if (!credentialsModal) return { mcpJson: "", chatgptText: "" };
    return buildClientConfigSnippets({
      origin,
      client: credentialsModal.client,
      rawSecret: credentialsModal.rawSecret,
      endpointUrl: credentialsModal.endpointUrl,
    });
  }, [credentialsModal, origin]);

  const activeConfigText = configTab === "chatgpt" ? snippets.chatgptText : snippets.mcpJson;

  const columns = [
    {
      key: "name",
      label: "Client Name",
      render: (row) => (
        <div className="stack-sm">
          <Text as="span" variant="label" color="primary">
            {row.name}
          </Text>
          {row.oauth_client_id && (
            <Text as="span" variant="mono" color="muted">
              {row.oauth_client_id}
            </Text>
          )}
        </div>
      ),
    },
    {
      key: "auth_mode",
      label: "Auth Mode",
      render: (row) => (
        <Badge tone={authBadgeTone(row.auth_mode, row.auth_type)}>
          {formatAuthModeLabel(row.auth_mode, row.auth_type)}
        </Badge>
      ),
    },
    {
      key: "endpoint",
      label: "Endpoint",
      render: (row) => {
        const displayUrl = buildClientEndpointUrl({
          origin,
          clientId: row.id,
          authMode: row.auth_mode,
          authType: row.auth_type,
          secretPrefix: row.secret_prefix,
        });
        return (
          <Text as="span" variant="mono" color="secondary" truncate>
            {displayUrl}
          </Text>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      render: (row) => (
        <Badge tone={row.status === "active" ? "success" : "error"}>
          {row.status === "active" ? "Active" : "Revoked"}
        </Badge>
      ),
    },
    {
      key: "last_used_at",
      label: "Last Used",
      render: (row) => (
        <Text as="span" variant="caption">
          {formatTimestamp(row.last_used_at)}
        </Text>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      render: (row) => {
        const isBusy = busyId === row.id;
        const isOneTimeSecretUrl =
          row.auth_mode === "no_auth" ||
          row.auth_type === "none" ||
          row.auth_type === "query_token";
        const baseRouteUrl =
          row.auth_mode === "no_auth" || row.auth_type === "none"
            ? `${origin}/mcp/c/${encodeURIComponent(row.id)}/`
            : unifiedEndpoint;
        return (
          <div className="table-actions">
            <Button
              size="sm"
              variant="secondary"
              disabled={isBusy}
              onClick={() => {
                if (!isOneTimeSecretUrl) {
                  copyToClipboard(unifiedEndpoint, "Endpoint URL");
                } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                  navigator.clipboard
                    .writeText(baseRouteUrl)
                    .then(() => {
                      toast.info(
                        "Base route copied. One-time secret URLs are shown once—click Rotate to issue a new full URL."
                      );
                    })
                    .catch(() => {
                      toast.info(
                        "One-time secret URLs are shown once on creation. Click Rotate to issue a new full URL."
                      );
                    });
                } else {
                  toast.info(
                    "One-time secret URLs are shown once on creation. Click Rotate to issue a new full URL."
                  );
                }
              }}
            >
              Copy URL
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={isBusy}
              onClick={() => handleRotate(row)}
            >
              Rotate
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={isBusy}
              onClick={() => handleToggleStatus(row)}
            >
              {row.status === "active" ? "Revoke" : "Enable"}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={isBusy}
              onClick={() => setDeleteTarget(row)}
            >
              Delete
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="stack-sm">
      <Card
        title="Unified MCP Endpoint"
        padding="sm"
        actions={
          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Icon name="plus" size={14} />
            Create MCP Client
          </Button>
        }
      >
        <div className="form__row form__row--action">
          <Input
            label="Base URL"
            size="sm"
            value={unifiedEndpoint}
            readOnly
            aria-label="Unified MCP Endpoint URL"
          />
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => copyToClipboard(unifiedEndpoint, "MCP URL")}
          >
            <Icon name="copy" size={14} />
            Copy
          </Button>
        </div>
      </Card>

      <Table
        columns={columns}
        rows={clients}
        emptyMessage={loading ? "Loading MCP clients..." : "No MCP clients configured"}
      />

      <Modal
        open={createOpen}
        onClose={() => !submitting && setCreateOpen(false)}
        title="Create MCP Client"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={submitting}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="button"
              loading={submitting}
              onClick={handleCreate}
            >
              Create Client
            </Button>
          </>
        }
      >
        <Form onSubmit={handleCreate}>
          <Input
            label="Client Name"
            size="sm"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="ChatGPT Work"
            required
          />

          <div className="field">
            <span className="field__label">Authentication Mode</span>
            <div className="auth-tabs">
              <Button
                type="button"
                size="sm"
                variant={authMode === "no_auth" ? "primary" : "secondary"}
                onClick={() => setAuthMode("no_auth")}
              >
                No Auth
              </Button>
              <Button
                type="button"
                size="sm"
                variant={authMode === "auth" ? "primary" : "secondary"}
                onClick={() => setAuthMode("auth")}
              >
                Auth
              </Button>
            </div>
          </div>

          {authMode === "auth" && (
            <Select
              label="Auth Type"
              size="sm"
              value={authType}
              onChange={(e) => setAuthType(e.target.value)}
              options={AUTH_TYPE_OPTIONS}
            />
          )}

          {authMode === "auth" && authType === "oauth2" && (
            <Input
              label="Redirect URIs"
              size="sm"
              value={redirectUris}
              onChange={(e) => setRedirectUris(e.target.value)}
              placeholder="https://chatgpt.com/connector_platform_oauth_redirect"
            />
          )}

          {formError && (
            <Text as="span" variant="caption" color="error">
              {formError}
            </Text>
          )}
        </Form>
      </Modal>

      <Modal
        open={Boolean(credentialsModal)}
        onClose={() => setCredentialsModal(null)}
        title={credentialsModal?.title || "MCP Client Credentials"}
        footer={
          <Button
            variant="primary"
            size="sm"
            type="button"
            onClick={() => setCredentialsModal(null)}
          >
            Done
          </Button>
        }
      >
        {credentialsModal && (
          <div className="stack-sm">
            <div className="pill-row">
              <Badge tone={authBadgeTone(credentialsModal.client.auth_mode, credentialsModal.client.auth_type)}>
                {formatAuthModeLabel(credentialsModal.client.auth_mode, credentialsModal.client.auth_type)}
              </Badge>
              <Text as="span" variant="label" color="primary">
                {credentialsModal.client.name}
              </Text>
            </div>

            <div className="form__row form__row--action">
              <Input
                label="Endpoint URL"
                size="sm"
                value={credentialsModal.endpointUrl}
                readOnly
              />
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => copyToClipboard(credentialsModal.endpointUrl, "Endpoint URL")}
              >
                Copy URL
              </Button>
            </div>

            {credentialsModal.client.auth_type === "bearer" && (
              <div className="form__row form__row--action">
                <Input
                  label="Authorization Header"
                  size="sm"
                  value={`Bearer ${credentialsModal.rawSecret}`}
                  readOnly
                />
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={() =>
                    copyToClipboard(`Bearer ${credentialsModal.rawSecret}`, "Bearer header")
                  }
                >
                  Copy
                </Button>
              </div>
            )}

            {credentialsModal.client.auth_type === "api_key" && (
              <div className="form__row form__row--action">
                <Input
                  label="X-API-Key Header"
                  size="sm"
                  value={credentialsModal.rawSecret}
                  readOnly
                />
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={() => copyToClipboard(credentialsModal.rawSecret, "API Key")}
                >
                  Copy
                </Button>
              </div>
            )}

            {credentialsModal.client.auth_type === "query_token" && (
              <div className="form__row form__row--action">
                <Input
                  label="Query Token"
                  size="sm"
                  value={credentialsModal.rawSecret}
                  readOnly
                />
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={() => copyToClipboard(credentialsModal.rawSecret, "Query token")}
                >
                  Copy
                </Button>
              </div>
            )}

            {credentialsModal.client.auth_type === "oauth2" && (
              <>
                <div className="form__row form__row--action">
                  <Input
                    label="Client ID"
                    size="sm"
                    value={credentialsModal.client.oauth_client_id || ""}
                    readOnly
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    onClick={() =>
                      copyToClipboard(credentialsModal.client.oauth_client_id || "", "Client ID")
                    }
                  >
                    Copy
                  </Button>
                </div>
                <div className="form__row form__row--action">
                  <Input
                    label="Client Secret"
                    size="sm"
                    value={credentialsModal.rawSecret}
                    readOnly
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    onClick={() => copyToClipboard(credentialsModal.rawSecret, "Client Secret")}
                  >
                    Copy
                  </Button>
                </div>
                <Input
                  label="Authorization URL"
                  size="sm"
                  value={`${origin}/api/oauth/authorize`}
                  readOnly
                />
                <Input
                  label="Token URL"
                  size="sm"
                  value={`${origin}/api/oauth/token`}
                  readOnly
                />
              </>
            )}

            <div className="stack-sm">
              <div className="page__header">
                <div className="pill-row">
                  <Button
                    type="button"
                    size="sm"
                    variant={configTab === "json" ? "primary" : "secondary"}
                    onClick={() => setConfigTab("json")}
                  >
                    Claude / Cursor / VS Code
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={configTab === "chatgpt" ? "primary" : "secondary"}
                    onClick={() => setConfigTab("chatgpt")}
                  >
                    ChatGPT
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => copyToClipboard(activeConfigText, "Config")}
                >
                  <Icon name="copy" size={14} />
                  Copy Config
                </Button>
              </div>
              <pre className="mono-pre">{activeConfigText}</pre>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !busyId && setDeleteTarget(null)}
        title="Delete MCP Client"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              type="button"
              loading={Boolean(busyId)}
              onClick={handleConfirmDelete}
            >
              Delete
            </Button>
          </>
        }
      >
        <Text as="p" variant="body">
          Delete "{deleteTarget?.name}"?
        </Text>
      </Modal>
    </div>
  );
}
