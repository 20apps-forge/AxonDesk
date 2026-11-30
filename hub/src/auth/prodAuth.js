export function createProdAuthAdapter() {
  // Held strictly in JS memory (never localStorage or sessionStorage).
  let accessToken = null;

  async function request(path, { method = "GET", body } = {}) {
    const headers = {
      "X-Requested-With": "AxonDesk",
    };
    if (accessToken) {
      headers["Authorization"] = `Bearer ${accessToken}`;
    }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(`/api/auth${path}`, {
      method,
      headers,
      credentials: "include",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const data = await res.json().catch(() => ({
      ok: false,
      message: `Unexpected server response (${res.status}).`,
    }));

    if (!res.ok && data.ok !== false) {
      return { ok: false, message: data.message || `Request failed (${res.status}).` };
    }
    return data;
  }

  return {
    async getStatus() {
      return request("/status");
    },

    async getSession() {
      const res = await request("/status");
      if (!res.ok || !res.authenticated || !res.user) {
        accessToken = null;
        return { ok: false, user: null };
      }
      return { ok: true, user: res.user };
    },

    async login({ email, password }) {
      const res = await request("/login", { method: "POST", body: { email, password } });
      if (res.ok && res.token) {
        accessToken = res.token;
      }
      return res;
    },

    async register({ name, email, password }) {
      const res = await request("/register", { method: "POST", body: { name, email, password } });
      if (res.ok && res.token) {
        accessToken = res.token;
      }
      return res;
    },

    async bootstrap({ name, email, password, adminKey }) {
      const res = await request("/bootstrap", {
        method: "POST",
        body: { name, email, password, adminKey },
      });
      if (res.ok && res.token) {
        accessToken = res.token;
      }
      return res;
    },

    async logout() {
      const res = await request("/logout", { method: "POST" });
      accessToken = null;
      return res;
    },

    async changePassword({ currentPassword, newPassword }) {
      return request("/password", {
        method: "POST",
        body: { currentPassword, newPassword },
      });
    },

    async listUsers() {
      return request("/users");
    },

    async createUser({ name, email, password, role }) {
      return request("/users", {
        method: "POST",
        body: { name, email, password, role },
      });
    },

    async updateUser(id, patch) {
      return request(`/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: patch,
      });
    },

    async deleteUser(id) {
      return request(`/users/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
  };
}
