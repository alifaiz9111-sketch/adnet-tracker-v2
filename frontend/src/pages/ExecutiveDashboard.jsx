import { useCallback, useEffect, useState } from "react";
import { dashboardApi } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import JobDetailModal from "../components/JobDetailModal";
import KpiCard from "../components/KpiCard";
import QueueTable from "../components/QueueTable";

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ExecutiveDashboard() {
  const { user } = useAuth();
  const isExecutiveAdmin = ["SUPER_ADMIN", "CEO", "ADMIN"].includes(
    (user?.account_type || "").toUpperCase()
  );

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [activeJobId, setActiveJobId] = useState(null);

  const [exportStage, setExportStage] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [deleteJobIdInput, setDeleteJobIdInput] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await dashboardApi.summary();
      setSummary(data);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load executive summary");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  async function handleExportCsv() {
    setErrorMsg("");
    try {
      const blob = await dashboardApi.exportJobsCsv({
        stage: exportStage,
        fromDate,
        toDate,
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "adnet_executive_jobs.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err.message || "Failed to export CSV");
    }
  }

  async function handleApproveDelete(e) {
    e.preventDefault();
    const numericId = Number(deleteJobIdInput);
    if (!numericId) return;
    setErrorMsg("");
    setSuccessMsg("");
    setDeleting(true);
    try {
      const res = await dashboardApi.deleteJob(numericId, {
        approve: true,
        note: "Approved via Executive Dashboard",
      });
      setDeleteJobIdInput("");
      setSuccessMsg(`Deleted Job #${res.job_id} (${res.job_no}) and its line items.`);
      loadSummary();
    } catch (err) {
      setErrorMsg(err.message || "Job deletion failed");
    } finally {
      setDeleting(false);
    }
  }

  const kpis = summary?.kpis || {};
  const stageBreakdown = summary?.stage_breakdown || [];
  const atRiskJobs = summary?.at_risk_jobs || [];

  const stageColumns = [
    { key: "current_stage", label: "Stage" },
    { key: "job_count", label: "Active Jobs" },
    {
      key: "total_value",
      label: "Stage Value",
      render: (r) => formatInr(r.total_value),
    },
  ];

  const riskColumns = [
    { key: "job_no", label: "Job No" },
    { key: "client_name", label: "Client" },
    { key: "current_stage", label: "Stage" },
    { key: "due_date", label: "Due Date" },
    {
      key: "total_amount",
      label: "Amount",
      render: (r) => formatInr(r.total_amount),
    },
  ];

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {errorMsg ? <div className="ali-error-box">{errorMsg}</div> : null}
      {successMsg ? <div className="ali-success-box">{successMsg}</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px" }}>
        <KpiCard
          label="Monthly Billed Revenue"
          value={loading ? "..." : formatInr(kpis.monthly_billed_revenue)}
          subtitle="Current IST month"
        />
        <KpiCard
          label="Active Pipeline Value"
          value={loading ? "..." : formatInr(kpis.pipeline_value)}
          subtitle={`${kpis.active_jobs_count || 0} active jobs`}
        />
        <KpiCard
          label="Overdue Jobs"
          value={loading ? "..." : String(kpis.overdue_jobs_count || 0)}
          subtitle={`${kpis.due_soon_jobs_count || 0} due within 48h`}
        />
        <KpiCard
          label="Unsettled Bills"
          value={loading ? "..." : String(kpis.unsettled_bills_count || 0)}
          subtitle="Awaiting billing settlement"
        />
      </div>

      <div
        className="ali-panel"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="ali-select"
            value={exportStage}
            onChange={(e) => setExportStage(e.target.value)}
            style={{ width: "180px" }}
          >
            <option value="ALL">All Stages</option>
            <option value="INTAKE">INTAKE</option>
            <option value="DESIGN">DESIGN</option>
            <option value="PAYMENT">PAYMENT</option>
            <option value="PRODUCTION">PRODUCTION</option>
            <option value="QC">QC</option>
            <option value="DISPATCH">DISPATCH</option>
            <option value="BILLING_REVIEW">BILLING_REVIEW</option>
            <option value="CA_AUDIT">CA_AUDIT</option>
            <option value="SETTLED">SETTLED</option>
          </select>

          <input
            type="date"
            className="ali-input"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            style={{ width: "170px" }}
          />
          <input
            type="date"
            className="ali-input"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            style={{ width: "170px" }}
          />
        </div>

        <button type="button" className="ali-btn" onClick={handleExportCsv}>
          Export Jobs CSV
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        <div style={{ display: "grid", gap: "10px" }}>
          <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>Stage Breakdown</h2>
          <QueueTable
            columns={stageColumns}
            rows={stageBreakdown}
            rowKey="current_stage"
            loading={loading}
            emptyText="No active jobs by stage."
          />
        </div>

        <div style={{ display: "grid", gap: "10px" }}>
          <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>Overdue & Due Soon</h2>
          <QueueTable
            columns={riskColumns}
            rows={atRiskJobs}
            loading={loading}
            emptyText="No overdue or due-soon jobs."
            onRowClick={(r) => setActiveJobId(r.job_id)}
          />
        </div>
      </div>

      {isExecutiveAdmin ? (
        <div className="ali-card" style={{ display: "grid", gap: "12px" }}>
          <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
            Executive Deletion Approval
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            Permanently removes a jobsheet and its linked line items after executive approval.
          </p>
          <form
            onSubmit={handleApproveDelete}
            style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}
          >
            <input
              type="number"
              className="ali-input"
              placeholder="Enter numeric Job ID"
              value={deleteJobIdInput}
              onChange={(e) => setDeleteJobIdInput(e.target.value)}
              style={{ width: "220px" }}
              required
            />
            <button type="submit" className="ali-btn" disabled={deleting}>
              {deleting ? "Deleting..." : "Approve & Delete Job"}
            </button>
          </form>
        </div>
      ) : null}

      <JobDetailModal jobId={activeJobId} onClose={() => setActiveJobId(null)} />
    </div>
  );
}