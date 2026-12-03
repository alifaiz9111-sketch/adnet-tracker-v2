import { useMemo, useState } from "react";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import ExecutiveDashboard from "./pages/ExecutiveDashboard";
import FinalBillingPage from "./pages/FinalBillingPage";
import LoginPage from "./pages/LoginPage";
import StaffRbacPage from "./pages/StaffRbacPage";
import StageQueuePage from "./pages/StageQueuePage";

function WorkspaceShell() {
  const { user, loading, isAuthenticated, logout, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState("QUEUE");

  const tabs = useMemo(() => {
    const list = [{ key: "QUEUE", label: "Operations Queue" }];
    if (hasPermission("BILL_NONGST_TAB") || hasPermission("BILL_GST_CA_TAB")) {
      list.push({ key: "BILLING", label: "Final Billing" });
    }
    if (hasPermission("EXEC_VIEW")) {
      list.push({ key: "EXECUTIVE", label: "Executive Dashboard" });
    }
    if (hasPermission("STAFF_MANAGE")) {
      list.push({ key: "STAFF", label: "Staff & RBAC" });
    }
    return list;
  }, [hasPermission]);

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "var(--bg-main)",
          color: "var(--text-muted)",
        }}
      >
        Loading session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const currentTab = tabs.some((t) => t.key === activeTab) ? activeTab : "QUEUE";

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--bg-main)", padding: "20px" }}>
      <div style={{ maxWidth: "1360px", margin: "0 auto", display: "grid", gap: "18px" }}>
        <header
          className="ali-card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "14px",
            padding: "16px 22px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "18px", fontWeight: 700 }}>AdNet Tracker V2</span>
            <nav style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={currentTab === t.key ? "ali-btn" : "ali-btn ali-btn-secondary"}
                  onClick={() => setActiveTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </nav>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ color: "var(--text-muted)" }}>
              {user?.full_name || user?.username} ({user?.account_type})
            </span>
            <button type="button" className="ali-btn ali-btn-secondary" onClick={logout}>
              Sign Out
            </button>
          </div>
        </header>

        <main>
          {currentTab === "QUEUE" ? <StageQueuePage /> : null}
          {currentTab === "BILLING" ? <FinalBillingPage /> : null}
          {currentTab === "EXECUTIVE" ? <ExecutiveDashboard /> : null}
          {currentTab === "STAFF" ? <StaffRbacPage /> : null}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceShell />
    </AuthProvider>
  );
}