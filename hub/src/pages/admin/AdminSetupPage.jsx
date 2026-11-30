import { useState } from "react";
import { useNavigate } from "../../router/AppRouter";
import { useAuth } from "../../lib/auth";
import { Button, Card, Form, Icon, Input, Text } from "../../components/ui";
import { toast } from "../../lib/toast";

export function AdminSetupPage() {
  const { completeSetup } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [theme, setTheme] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-theme") || "light"
      : "light"
  );

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    setTheme(next);
    try {
      localStorage.setItem("axondesk.theme", next);
    } catch {}
  };

  const handleSubmit = async () => {
    setErrorMsg("");
    setConfirmError("");

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "Enter a valid email address.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (password.length < 8) {
      const msg = "Password must be at least 8 characters.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (password !== confirmPassword) {
      const msg = "Passwords do not match.";
      setConfirmError(msg);
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setBusy(true);
    try {
      const res = await completeSetup({ email: cleanEmail, password });
      if (res?.ok) {
        toast.success(res.message || "Admin account created. System is now live.");
        navigate("/admin/dashboard", { replace: true });
      } else {
        const msg = res?.message || "Initial admin setup failed.";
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
          <div className="auth-card__brand">
            <Icon name="shield" size={16} />
            <Text as="h1" variant="h3">Initial Admin Setup</Text>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
        </div>

        <Card title="Administrator credentials" padding="sm">
          <Form onSubmit={handleSubmit}>
            <Input
              label="Admin Email"
              size="sm"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@domain.com"
              autoComplete="email"
              required
            />
            <Input
              label="Password"
              size="sm"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              autoComplete="new-password"
              minLength={8}
              required
            />
            <Input
              label="Confirm Password"
              size="sm"
              type="password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (confirmError) setConfirmError("");
              }}
              placeholder="Re-enter password"
              autoComplete="new-password"
              minLength={8}
              error={confirmError}
              required
            />

            {errorMsg && !confirmError && (
              <Text as="span" variant="caption" color="error">
                {errorMsg}
              </Text>
            )}

            <Form.Actions>
              <Button variant="primary" size="sm" type="submit" loading={busy}>
                Create Admin & Launch
              </Button>
            </Form.Actions>
          </Form>
        </Card>
      </div>
    </div>
  );
}
