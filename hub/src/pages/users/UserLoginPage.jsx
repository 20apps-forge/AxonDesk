import { useState } from "react";
import { Link, useLocation, useNavigate } from "../../router/AppRouter";
import { useAuth } from "../../lib/auth";
import { sanitizePostLoginRedirect } from "../../lib/mcpClients";
import { Badge, Button, Card, Form, Icon, Input, Text } from "../../components/ui";
import { toast } from "../../lib/toast";

export function UserLoginPage() {
  const { loginUser } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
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

  const submitCredentials = async (creds) => {
    setErrorMsg("");
    setBusy(true);
    try {
      const res = await loginUser(creds);
      if (res?.ok) {
        toast.success(res.message || "Signed in.");
        const nextRaw =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("next")
            : null;
        const safeNext = sanitizePostLoginRedirect(nextRaw);
        if (safeNext) {
          if (safeNext.startsWith("/api/oauth/authorize")) {
            window.location.assign(safeNext);
            return;
          }
          navigate(safeNext, { replace: true });
          return;
        }
        if (pathname === "/users/login") {
          navigate("/users/dashboard", { replace: true });
        }
      } else {
        const msg = res?.message || "Sign in failed.";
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
    await submitCredentials({ email, password });
  };

  const fillAndSignInDemo = async () => {
    if (!import.meta.env.DEV) return;
    const demoCreds = { email: "user@axondesk.local", password: "UserDemo#2026" };
    setEmail(demoCreds.email);
    setPassword(demoCreds.password);
    await submitCredentials(demoCreds);
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-card__top">
          <Link to="/" className="auth-card__brand">
            <Icon name="monitor" size={16} />
            <Text as="span" variant="h3">AxonDesk</Text>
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

        <Card title="User login" padding="sm">
          <Form onSubmit={handleSubmit}>
            <Input
              label="Email"
              size="sm"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@domain.com"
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
            {errorMsg && (
              <Text as="span" variant="caption" color="error">
                {errorMsg}
              </Text>
            )}
            <Form.Actions>
              <Link to="/users/register" className="btn btn--ghost btn--sm">
                Register
              </Link>
              <Button variant="primary" size="sm" type="submit" loading={busy}>
                Sign in
              </Button>
            </Form.Actions>
          </Form>

          {import.meta.env.DEV && (
            <div className="auth-demo-bar">
              <Text as="span" variant="caption">user@axondesk.local</Text>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                loading={busy}
                onClick={fillAndSignInDemo}
              >
                Use demo user
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
