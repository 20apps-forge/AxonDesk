import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "../../router/AppRouter";
import { useAuth } from "../../lib/auth";
import { Badge, Button, Card, Form, Icon, Input, Text } from "../../components/ui";
import { toast } from "../../lib/toast";

export function AdminLoginPage() {
  const { user, adminKeyConfigured, loginAdmin, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [tab, setTab] = useState(() => (adminKeyConfigured === false ? "account" : "key"));
  const [userToggledTab, setUserToggledTab] = useState(false);
  const [adminKey, setAdminKey] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userToggledTab && adminKeyConfigured === false) {
      setTab("account");
    }
  }, [adminKeyConfigured, userToggledTab]);
  const [errorMsg, setErrorMsg] = useState("");
  const [theme, setTheme] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-theme") || "light"
      : "light"
  );

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    setTheme(next);
    try { localStorage.setItem("axondesk.theme", next); } catch {}
  };

  const submitCredentials = async (payload) => {
    setErrorMsg("");
    setBusy(true);
    try {
      const res = await loginAdmin(payload);
      if (res?.ok) {
        toast.success(res.message || "Admin session active.");
        if (pathname === "/admin/login") {
          navigate("/admin/dashboard", { replace: true });
        }
      } else {
        const msg = res?.message || "Admin authentication failed.";
        setErrorMsg(msg);
        toast.error(msg);
      }
    } catch (err) {
      const msg = err?.message ?? String(err);
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (tab === "key") {
      await submitCredentials({ adminKey });
    } else {
      await submitCredentials({ email, password });
    }
  };

  const fillAndSignInDemo = async () => {
    if (!import.meta.env.DEV) return;
    setTab("key");
    const demoKey = "axondesk-demo-admin";
    setAdminKey(demoKey);
    await submitCredentials({ adminKey: demoKey });
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-card__top">
          <Link to="/" className="auth-card__brand">
            <Icon name="shield" size={16} />
            <Text as="span" variant="h3">AxonDesk Admin</Text>
          </Link>
          <div className="table-actions">
            {import.meta.env.DEV && <Badge tone="warning">Demo</Badge>}
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label="Toggle theme"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
            </button>
          </div>
        </div>

        <Card title="Administrator sign in" padding="sm">
          {user && user.role !== "admin" && (
            <div className="auth-tabs">
              <Text as="span" variant="caption" color="warning">
                Signed in as {user.email} (user). Admin credentials required.
              </Text>
              <Button size="sm" variant="ghost" onClick={() => logout()}>
                Sign out
              </Button>
            </div>
          )}

          <div className="auth-tabs">
            <Button
              size="sm"
              variant={tab === "key" ? "primary" : "ghost"}
              onClick={() => {
                setUserToggledTab(true);
                setTab("key");
                setErrorMsg("");
              }}
            >
              Admin Key
            </Button>
            <Button
              size="sm"
              variant={tab === "account" ? "primary" : "ghost"}
              onClick={() => {
                setUserToggledTab(true);
                setTab("account");
                setErrorMsg("");
              }}
            >
              Admin Account
            </Button>
          </div>

          <Form onSubmit={handleSubmit}>
            {tab === "key" ? (
              <Input
                label="ADMIN_KEY"
                size="sm"
                type="password"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder="••••••••"
                required
              />
            ) : (
              <>
                <Input
                  label="Admin email"
                  size="sm"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@domain.com"
                  required
                />
                <Input
                  label="Password"
                  size="sm"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </>
            )}

            {errorMsg && (
              <Text as="span" variant="caption" color="error">
                {errorMsg}
              </Text>
            )}

            <Form.Actions>
              <Link to="/" className="btn btn--ghost btn--sm">
                Public
              </Link>
              <Button variant="primary" size="sm" type="submit" loading={busy}>
                Authenticate
              </Button>
            </Form.Actions>
          </Form>

          {import.meta.env.DEV && (
            <div className="auth-demo-bar">
              <Text as="span" variant="caption">Demo key</Text>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                loading={busy}
                onClick={fillAndSignInDemo}
              >
                Use demo admin
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
