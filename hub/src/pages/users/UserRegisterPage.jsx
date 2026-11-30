import { useState } from "react";
import { Link, useNavigate } from "../../router/AppRouter";
import { useAuth } from "../../lib/auth";
import { Badge, Button, Card, Form, Icon, Input, Text } from "../../components/ui";
import { toast } from "../../lib/toast";

export function UserRegisterPage() {
  const { registerUser } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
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

  const handleSubmit = async () => {
    setErrorMsg("");
    setBusy(true);
    try {
      const res = await registerUser({ name, email, password });
      if (res?.ok) {
        toast.success(res.message || "Account created.");
        navigate("/users/dashboard", { replace: true });
      } else {
        const msg = res?.message || "Registration failed.";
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

        <Card title="Create user account" padding="sm">
          <Form onSubmit={handleSubmit}>
            <Input
              label="Name"
              size="sm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Operator name"
              required
            />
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
              placeholder="Minimum 8 characters"
              required
            />
            {errorMsg && (
              <Text as="span" variant="caption" color="error">
                {errorMsg}
              </Text>
            )}
            <Form.Actions>
              <Link to="/users/login" className="btn btn--ghost btn--sm">
                Login
              </Link>
              <Button variant="primary" size="sm" type="submit" loading={busy}>
                Register
              </Button>
            </Form.Actions>
          </Form>
        </Card>
      </div>
    </div>
  );
}
