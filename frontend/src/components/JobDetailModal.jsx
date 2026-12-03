import { useEffect, useState } from "react";
import { jobsApi } from "../api/client";

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function JobDetailModal({ jobId, onClose }) {
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    setLoading(true);
    setErrorMsg("");

    jobsApi
      .detail(jobId)
      .then((data) => {
        if (active) setJob(data);
      })
      .catch((err) => {
        if (active) setErrorMsg(err.message || "Failed to load job details");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [jobId]);

  if (!jobId) return null;

  return (
    <div className="ali-modal-backdrop" onClick={onClose}>
      <div className="ali-modal" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "16px",
            paddingBottom: "12px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
            {job ? `Job ${job.job_no} — ${job.client_name}` : `Job #${jobId}`}
          </h2>
          <button type="button" className="ali-btn ali-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {loading ? (
          <div style={{ padding: "24px 0", color: "var(--text-muted)" }}>Loading job details...</div>
        ) : errorMsg ? (
          <div className="ali-error-box">{errorMsg}</div>
        ) : job ? (
          <div style={{ display: "grid", gap: "16px" }}>
            <div
              className="ali-panel"
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}
            >
              <div>
                <div style={{ color: "var(--text-muted)" }}>Stage</div>
                <div style={{ fontWeight: 600 }}>{job.current_stage}</div>
              </div>
              <div>
                <div style={{ color: "var(--text-muted)" }}>Total Amount</div>
                <div style={{ fontWeight: 600 }}>{formatInr(job.total_amount)}</div>
              </div>
              <div>
                <div style={{ color: "var(--text-muted)" }}>Billing Status</div>
                <div style={{ fontWeight: 600 }}>
                  {job.is_billed ? `Billed (${job.billing_type || "FINAL"})` : "Unsettled"}
                </div>
              </div>
              <div>
                <div style={{ color: "var(--text-muted)" }}>Due Date</div>
                <div style={{ fontWeight: 600 }}>{job.due_date || "Not set"}</div>
              </div>
              <div>
                <div style={{ color: "var(--text-muted)" }}>Contact</div>
                <div style={{ fontWeight: 600 }}>
                  {[job.contact_person, job.contact_phone].filter(Boolean).join(" • ") || "—"}
                </div>
              </div>
              <div>
                <div style={{ color: "var(--text-muted)" }}>GSTIN / Place of Supply</div>
                <div style={{ fontWeight: 600 }}>
                  {[job.gstin, job.place_of_supply].filter(Boolean).join(" • ") || "—"}
                </div>
              </div>
            </div>

            {job.return_reason ? (
              <div className="ali-error-box">
                Return / Hold Reason: {job.return_reason}
              </div>
            ) : null}

            <div>
              <h3 style={{ margin: "0 0 10px 0", fontSize: "16px", fontWeight: 600 }}>
                Line Items ({(job.items || []).length})
              </h3>
              <div className="ali-table-wrap">
                <table className="ali-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Specifications</th>
                      <th>Qty</th>
                      <th>Unit</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(job.items || []).map((item) => (
                      <tr key={item.item_id}>
                        <td>{item.item_name}</td>
                        <td>{item.specifications || "—"}</td>
                        <td>{item.quantity}</td>
                        <td>{item.unit}</td>
                        <td>{formatInr(item.amount)}</td>
                      </tr>
                    ))}
                    {(!job.items || job.items.length === 0) ? (
                      <tr>
                        <td colSpan={5} style={{ color: "var(--text-muted)", textAlign: "center" }}>
                          No line items recorded.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}