const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const TOKEN_KEY = "adnet_v2_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, { method = "GET", body = null, responseType = "json" } = {}) {
  const token = getToken();
  const headers = {};

  if (body !== null && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body instanceof FormData ? body : body !== null ? JSON.stringify(body) : null,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.detail) {
        detail = typeof errData.detail === "string" ? errData.detail : JSON.stringify(errData.detail);
      }
    } catch {
      // Ignore non-JSON error body
    }
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }

  if (responseType === "blob") {
    return await res.blob();
  }
  return await res.json();
}

export const authApi = {
  login: (username, password) =>
    request("/auth/login", { method: "POST", body: { username, password } }),
  me: () => request("/auth/me"),
};

export const usersApi = {
  list: () => request("/admin/users"),
  create: (payload) => request("/admin/users", { method: "POST", body: payload }),
  update: (userId, payload) => request(`/admin/users/${userId}`, { method: "PATCH", body: payload }),
  remove: (userId) => request(`/admin/users/${userId}`, { method: "DELETE" }),
};

export const jobsApi = {
  list: ({ stage = "ALL", search = "", limit = 25, offset = 0 } = {}) => {
    const params = new URLSearchParams({
      stage,
      search,
      limit: String(limit),
      offset: String(offset),
    });
    return request(`/jobs?${params.toString()}`);
  },
  detail: (jobId) => request(`/jobs/${jobId}`),
  create: (payload) => request("/jobs", { method: "POST", body: payload }),
  transitionStage: (jobId, payload) =>
    request(`/jobs/${jobId}/stage`, { method: "PATCH", body: payload }),
};

export const billingApi = {
  list: ({ bucket, search = "", limit = 25, offset = 0, gstRatePct = 18 } = {}) => {
    const params = new URLSearchParams({
      bucket,
      search,
      limit: String(limit),
      offset: String(offset),
      gst_rate_pct: String(gstRatePct),
    });
    return request(`/billing/jobs?${params.toString()}`);
  },
  assign: (payload) => request("/billing/assign", { method: "POST", body: payload }),
  transfer: (jobId, payload) =>
    request(`/billing/${jobId}/transfer`, { method: "PATCH", body: payload }),
  returnUnsettled: (jobId, payload = {}) =>
    request(`/billing/${jobId}/return-unsettled`, { method: "PATCH", body: payload }),
  downloadGstCsv: (gstRatePct = 18) =>
    request(`/billing/gst/export.csv?gst_rate_pct=${encodeURIComponent(gstRatePct)}`, {
      responseType: "blob",
    }),
};

export const dashboardApi = {
  summary: () => request("/dashboard/summary"),
  exportJobsCsv: ({ stage = "ALL", fromDate = "", toDate = "" } = {}) => {
    const params = new URLSearchParams();
    if (stage && stage !== "ALL") params.set("stage", stage);
    if (fromDate) params.set("from_date", fromDate);
    if (toDate) params.set("to_date", toDate);
    const qs = params.toString();
    return request(`/dashboard/export.csv${qs ? `?${qs}` : ""}`, { responseType: "blob" });
  },
  deleteJob: (jobId, payload = { approve: true }) =>
    request(`/dashboard/jobs/${jobId}`, { method: "DELETE", body: payload }),
};