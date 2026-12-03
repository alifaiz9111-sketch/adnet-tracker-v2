import { useState } from "react";
import { useAuth } from "../auth/AuthContext";

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err) {
      setErrorMsg(err.message || "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        backgroundColor: "var(--bg-main)",
      }}
    >
      <div className="ali-card" style={{ width: "100%", maxWidth: "420px" }}>
        <h1 style={{ margin: "0 0 6px 0", fontSize: "20px", fontWeight: 700 }}>
          AdNet Tracker V2
        </h1>
        <p style={{ margin: "0 0 20px 0", color: "var(--text-muted)", fontSize: "14px" }}>
          Sign in to access floor queues, billing, and executive views.
        </p>

        {errorMsg ? (
          <div className="ali-error-box" style={{ marginBottom: "16px" }}>
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "14px" }}>
          <div>
            <label htmlFor="login-username" style={{ display: "block", marginBottom: "6px", fontWeight: 500 }}>
              Username
            </label>
            <input
              id="login-username"
              type="text"
              className="ali-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div>
            <label htmlFor="login-password" style={{ display: "block", marginBottom: "6px", fontWeight: 500 }}>
              Password
            </label>
            <input
              id="login-password"
              type="password"
              className="ali-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <button type="submit" className="ali-btn" disabled={submitting} style={{ marginTop: "6px" }}>
            {submitting ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}