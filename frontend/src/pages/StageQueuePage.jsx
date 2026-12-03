import { useCallback, useEffect, useState } from "react";
import { jobsApi } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import JobDetailModal from "../components/JobDetailModal";
import QueueTable from "../components/QueueTable";

const STAGES = [
  "ALL",
  "INTAKE",
  "DESIGN",
  "PAYMENT",
  "PRODUCTION",
  "QC",
  "DISPATCH",
  "BILLING_REVIEW",
  "CA_AUDIT",
  "SETTLED",
];

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function StageQueuePage() {
  const { hasPermission } = useAuth();
  const canCreateJob = hasPermission("MOD_A");

  const [stage, setStage] = useState("ALL");
  const [search, setSearch] = useState("");
  const [limit] = useState(25);
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [activeJobId, setActiveJobId] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create Job Form State
  const [jobNo, setJobNo] = useState("");
  const [clientName, setClientName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("19 - West Bengal");
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState([
    { item_name: "", specifications: "", quantity: 1, unit: "Pcs", amount: 0 },
  ]);
  const [savingJob, setSavingJob] = useState(false);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await jobsApi.list({ stage, search, limit, offset });
      setRows(data.jobs || []);
      setTotal(data.total || 0);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load jobs");
    } finally {
      setLoading(false);
    }
  }, [stage, search, limit, offset]);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  function handleStageFilter(nextStage) {
    setStage(nextStage);
    setOffset(0);
  }

  function handleSearchChange(val) {
    setSearch(val);
    setOffset(0);
  }

  async function handleMoveStage(jobId, nextStage) {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await jobsApi.transitionStage(jobId, { next_stage: nextStage });
      setSuccessMsg(`Job #${jobId} moved to ${nextStage}.`);
      fetchJobs();
    } catch (err) {
      setErrorMsg(err.message || "Stage update failed");
    }
  }

  function updateItemRow(idx, field, value) {
    setItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  }

  function addItemRow() {
    setItems((prev) => [
      ...prev,
      { item_name: "", specifications: "", quantity: 1, unit: "Pcs", amount: 0 },
    ]);
  }

  function removeItemRow(idx) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  async function handleCreateJob(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setSavingJob(true);
    try {
      await jobsApi.create({
        job_no: jobNo,
        client_name: clientName,
        contact_person: contactPerson || null,
        contact_phone: contactPhone || null,
        billing_address: billingAddress || null,
        gstin: gstin || null,
        place_of_supply: placeOfSupply || "19 - West Bengal",
        due_date: dueDate || null,
        items: items.map((it) => ({
          item_name: it.item_name,
          specifications: it.specifications || null,
          quantity: Number(it.quantity || 1),
          unit: it.unit || "Pcs",
          amount: Number(it.amount || 0),
        })),
      });
      setShowCreateModal(false);
      setJobNo("");
      setClientName("");
      setContactPerson("");
      setContactPhone("");
      setBillingAddress("");
      setGstin("");
      setDueDate("");
      setItems([{ item_name: "", specifications: "", quantity: 1, unit: "Pcs", amount: 0 }]);
      setSuccessMsg("New jobsheet created.");
      setOffset(0);
      fetchJobs();
    } catch (err) {
      setErrorMsg(err.message || "Failed to create job");
    } finally {
      setSavingJob(false);
    }
  }

  const columns = [
    { key: "job_no", label: "Job No" },
    { key: "client_name", label: "Client" },
    { key: "current_stage", label: "Stage" },
    {
      key: "due_date",
      label: "Due Date",
      render: (row) => row.due_date || "—",
    },
    {
      key: "total_amount",
      label: "Amount",
      render: (row) => formatInr(row.total_amount),
    },
    {
      key: "actions",
      label: "Move Stage",
      render: (row) => (
        <div onClick={(e) => e.stopPropagation()}>
          <select
            className="ali-select"
            value={row.current_stage}
            onChange={(e) => handleMoveStage(row.job_id, e.target.value)}
            style={{ minWidth: "160px", padding: "6px 12px" }}
          >
            {STAGES.filter((s) => s !== "ALL").map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      ),
    },
  ];

  return (
    <div style={{ display: "grid", gap: "16px" }}>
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
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <select
            className="ali-select"
            value={stage}
            onChange={(e) => handleStageFilter(e.target.value)}
            style={{ width: "200px" }}
          >
            {STAGES.map((st) => (
              <option key={st} value={st}>
                {st === "ALL" ? "All Stages" : st}
              </option>
            ))}
          </select>

          <input
            type="text"
            className="ali-input"
            placeholder="Search job no, client, phone..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            style={{ width: "260px" }}
          />
        </div>

        {canCreateJob ? (
          <button type="button" className="ali-btn" onClick={() => setShowCreateModal(true)}>
            New Jobsheet
          </button>
        ) : null}
      </div>

      {errorMsg ? <div className="ali-error-box">{errorMsg}</div> : null}
      {successMsg ? <div className="ali-success-box">{successMsg}</div> : null}

      <QueueTable
        columns={columns}
        rows={rows}
        loading={loading}
        emptyText="No jobs match the current filter."
        onRowClick={(row) => setActiveJobId(row.job_id)}
        total={total}
        limit={limit}
        offset={offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />

      <JobDetailModal jobId={activeJobId} onClose={() => setActiveJobId(null)} />

      {showCreateModal ? (
        <div className="ali-modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="ali-modal" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "16px",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>Create Jobsheet</h2>
              <button
                type="button"
                className="ali-btn ali-btn-secondary"
                onClick={() => setShowCreateModal(false)}
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateJob} style={{ display: "grid", gap: "14px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>Job No *</label>
                  <input
                    className="ali-input"
                    value={jobNo}
                    onChange={(e) => setJobNo(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>Client Name *</label>
                  <input
                    className="ali-input"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>Contact Person</label>
                  <input
                    className="ali-input"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>Contact Phone</label>
                  <input
                    className="ali-input"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>GSTIN</label>
                  <input
                    className="ali-input"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: "block", marginBottom: "6px" }}>Due Date</label>
                  <input
                    type="date"
                    className="ali-input"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "6px" }}>Place of Supply</label>
                <input
                  className="ali-input"
                  value={placeOfSupply}
                  onChange={(e) => setPlaceOfSupply(e.target.value)}
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "6px" }}>Billing Address (Optional)</label>
                <input
                  className="ali-input"
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                />
              </div>

              <div className="ali-panel" style={{ display: "grid", gap: "10px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>Line Items</strong>
                  <button type="button" className="ali-btn ali-btn-secondary" onClick={addItemRow}>
                    Add Item
                  </button>
                </div>

                {items.map((it, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "2fr 2fr 1fr 1fr 1.2fr auto",
                      gap: "8px",
                      alignItems: "center",
                    }}
                  >
                    <input
                      className="ali-input"
                      placeholder="Item name *"
                      value={it.item_name}
                      onChange={(e) => updateItemRow(idx, "item_name", e.target.value)}
                      required
                    />
                    <input
                      className="ali-input"
                      placeholder="Specs"
                      value={it.specifications}
                      onChange={(e) => updateItemRow(idx, "specifications", e.target.value)}
                    />
                    <input
                      type="number"
                      step="any"
                      className="ali-input"
                      placeholder="Qty"
                      value={it.quantity}
                      onChange={(e) => updateItemRow(idx, "quantity", e.target.value)}
                      required
                    />
                    <input
                      className="ali-input"
                      placeholder="Unit"
                      value={it.unit}
                      onChange={(e) => updateItemRow(idx, "unit", e.target.value)}
                    />
                    <input
                      type="number"
                      step="0.01"
                      className="ali-input"
                      placeholder="Amount"
                      value={it.amount}
                      onChange={(e) => updateItemRow(idx, "amount", e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="ali-btn ali-btn-secondary"
                      onClick={() => removeItemRow(idx)}
                      disabled={items.length <= 1}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  className="ali-btn ali-btn-secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ali-btn" disabled={savingJob}>
                  {savingJob ? "Saving..." : "Save Jobsheet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}