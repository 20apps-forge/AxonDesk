export type AuthMode = "demo" | "production";
export type UserRole = "admin" | "user";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface EnvLike {
  DEV?: boolean;
  PROD?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function resolveAuthMode(env?: EnvLike): AuthMode {
  if (env?.PROD === true && env?.DEV !== true) {
    return "production";
  }
  if (env?.DEV === true) {
    return "demo";
  }
  return "production";
}

export function normalizeEmail(email: string): string {
  return String(email || "").trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  const clean = normalizeEmail(email);
  if (!clean) return "Email is required.";
  if (clean.length > 254 || !EMAIL_RE.test(clean)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePassword(password: string, minLength = 8): string | null {
  const value = String(password || "");
  if (!value) return "Password is required.";
  if (value.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  if (value.length > 128) {
    return "Password must be at most 128 characters.";
  }
  return null;
}

export function validateName(name: string): string | null {
  const clean = String(name || "").trim();
  if (!clean) return "Name is required.";
  if (clean.length < 2 || clean.length > 80) {
    return "Name must be between 2 and 80 characters.";
  }
  return null;
}

export function validateLoginInput(input: { email: string; password: string }): string | null {
  const emailErr = validateEmail(input.email);
  if (emailErr) return emailErr;
  if (!String(input.password || "")) return "Password is required.";
  return null;
}

export function validateRegisterInput(input: {
  name: string;
  email: string;
  password: string;
}): string | null {
  const nameErr = validateName(input.name);
  if (nameErr) return nameErr;
  const emailErr = validateEmail(input.email);
  if (emailErr) return emailErr;
  return validatePassword(input.password, 8);
}

export function canManageUsers(user: AuthUser | null | undefined): boolean {
  return Boolean(user && user.role === "admin" && user.active !== false);
}

export function canModifyTargetUser(
  actor: AuthUser | null | undefined,
  target: AuthUser | null | undefined,
  action: "disable" | "demote" | "delete" | "enable" | "promote",
  activeAdminCount: number
): { ok: boolean; message?: string } {
  if (!canManageUsers(actor)) {
    return { ok: false, message: "Admin privileges required." };
  }
  if (!target) {
    return { ok: false, message: "Target user not found." };
  }
  const isSelf = actor!.id === target.id;
  if (isSelf && (action === "disable" || action === "delete" || action === "demote")) {
    return { ok: false, message: `You cannot ${action} your own active admin account.` };
  }
  if (
    target.role === "admin" &&
    target.active !== false &&
    (action === "disable" || action === "delete" || action === "demote") &&
    activeAdminCount <= 1
  ) {
    return { ok: false, message: "At least one active admin account must remain." };
  }
  return { ok: true };
}
