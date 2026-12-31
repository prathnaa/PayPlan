/*
 * PAYPLAN - account calls to YOUR backend (http://localhost:5001)
 *
 * Used by the Login/Register page (Auth.jsx) and Account Settings
 * (ProfileSettings.jsx) on your PC version. The Claude-hosted version
 * passes its own service with the same functions instead.
 *
 *   register(name, email, password) -> { message, user }
 *   login(email, password)          -> user  (also saves the login token)
 *   getProfile()                    -> { id, name, email, created_at }
 *   updateProfile(name, email)      -> { message, user }
 *   changePassword(current, next)   -> { message }
 */

const API_URL = "http://localhost:5001";

async function call(path, { method = "GET", body, withLogin = true } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (withLogin) headers.Authorization = `Bearer ${localStorage.getItem("decivio-token")}`;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error("Can't reach the PayPlan server. Start it with npm run server, then try again.");
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(data.message || "Something went wrong.");
  }
  return data;
}

export const backendAccountService = {
  register(name, email, password) {
    return call("/api/auth/register", { method: "POST", body: { name, email, password }, withLogin: false });
  },

  async login(email, password) {
    const data = await call("/api/auth/login", { method: "POST", body: { email, password }, withLogin: false });
    localStorage.setItem("decivio-token", data.token);
    localStorage.setItem("decivio-user", JSON.stringify(data.user));
    return data.user;
  },

  async getProfile() {
    const data = await call("/api/auth/profile");
    return data.user;
  },

  async updateProfile(name, email) {
    const data = await call("/api/auth/profile", { method: "PUT", body: { name, email } });
    localStorage.setItem("decivio-user", JSON.stringify(data.user));
    return data;
  },

  changePassword(currentPassword, newPassword) {
    return call("/api/auth/change-password", { method: "PUT", body: { currentPassword, newPassword } });
  }
};
