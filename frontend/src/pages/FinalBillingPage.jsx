import { useCallback, useEffect, useMemo, useState } from "react";
import { billingApi } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import JobDetailModal from "../components/JobDetailModal";
import KpiCard from "../components/KpiCard";
import QueueTable from "../components/QueueTable";

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function FinalBillingPage() {
  const { hasPermission } = useAuth();
  const canNonGst = hasPermission("BILL_NONGST_TAB");
  const canGstCa = hasPermission("BILL_GST_CA_TAB");

  const availableBuckets = useMemo(() => {
    const tabs = [{ key: "UNSETTLED", label: "Unsettled Bills" }];
    if (canNonGst) tabs.push({ key: "NON-GST", label: "NON-GST Bills" });
    if (canGstCa) tabs.push({ key: "GST", label: "GST / CA Bills" });
    return tabs;
  }, [canNonGst, canGstCa]);

  const [bucket, setBucket] = useState("UNSETTLED");
  const [search, setSearch] = useState("");
  const [limit] = useState(25);
  const [offset, setOffset] = useState(0);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalBaseAmount, setTotalBaseAmount] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [activeJobId, setActiveJobId] = useState(null);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await billingApi.list({ bucket, search, limit, offset });
      setRows(data.jobs || []);
      setTotal(data.total || 0);
      setTotalBaseAmount(data.total_base_amount || 0);
      setSelectedIds([]);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load billing queue");
    } finally {
      setLoading(false);
    }
  }, [bucket, search, limit, offset]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  function switchBucket(nextBucket) {
    setBucket(nextBucket);
    setOffset(0);
    setSelectedIds([]);
    setErrorMsg("");
    setSuccessMsg("");
  }

  function toggleSelect(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAll(checked) {
    if (!checked) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds(rows.map((r) => r.job_id));
  }

  async function handleBulkAssign(targetType) {
    if (selectedIds.length === 0) return;
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await billingApi.assign({
        job_ids: selectedIds,
        billing_type: targetType,
        mark_settled: true,
      });
      setSuccessMsg(`Assigned ${selectedIds.length} job(s) to ${targetType}.`);
      loadBilling();
    } catch (err) {
      setErrorMsg(err.message || "Failed to assign billing type");
    }
  }

  async function handleTransfer(jobId, targetBillingType) {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await billingApi.transfer(jobId, { target_billing_type: targetBillingType, keep_settled: true });
      setSuccessMsg(`Transferred job #${jobId} to ${targetBillingType}.`);
      loadBilling();
    } catch (err) {
      setErrorMsg(err.message || "Transfer failed");
    }
  }

  async function handleReturnUnsettled(jobId) {
    setErrorMsg("");
    setSuccessMsg("");
    try {
      await billingApi.returnUnsettled(jobId, {});
      setSuccessMsg(`Returned job #${jobId} to Unsettled.`);
      loadBilling();
    } catch (err) {
      setErrorMsg(err.message || "Failed to return job");
    }
  }

  async function handleDownloadGstCsv() {
    setErrorMsg("");
    try {
      const blob = await billingApi.downloadGstCsv(18);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "adnet_gst_ca_report.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err.message || "CSV download failed");
    }
  }

  const columns = useMemo(() => {
    const base = [
      { key: "job_no", label: "Job No" },
      { key: "client_name", label: "Client" },
      { key: "challan_no", label: "Challan", render: (r) => r.challan_no || "—" },
      { key: "total_amount", label: "Taxable Amount", render: (r) => formatInr(r.total_amount) },
    ];

    if (bucket === "GST") {
      base.push(
        {
          key: "gstin",
          label: "GSTIN",
          render: (r) => r.gstin || "Unregistered",
        },
        {
          key: "grand_total",
          label: "Grand Total (Incl. GST)",
          render: (r) => formatInr(r.gst_breakdown?.grand_total ?? r.total_amount),
        }
      );
    }

    base.push({
      key: "actions",
      label: "Actions",
      render: (r) => (
        <div
          style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}
          onClick={(e) => e.stopPropagation()}
        >
          {bucket === "UNSETTLED" && canNonGst ? (
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              onClick={() =>
                billingApi
                  .assign({ job_ids: [r.job_id], billing_type: "NON-GST", mark_settled: true })
                  .then(() => {
                    setSuccessMsg(`Settled ${r.job_no} as NON-GST.`);
                    loadBilling();
                  })
                  .catch((err) => setErrorMsg(err.message))
              }
            >
              Settle NON-GST
            </button>
          ) : null}

          {bucket === "UNSETTLED" && canGstCa ? (
            <button
              type="button"
              className="ali-btn"
              onClick={() =>
                billingApi
                  .assign({ job_ids: [r.job_id], billing_type: "GST", mark_settled: true })
                  .then(() => {
                    setSuccessMsg(`Settled ${r.job_no} as GST.`);
                    loadBilling();
                  })
                  .catch((err) => setErrorMsg(err.message))
              }
            >
              Settle GST
            </button>
          ) : null}

          {bucket === "NON-GST" && canGstCa ? (
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              onClick={() => handleTransfer(r.job_id, "GST")}
            >
              Move to GST
            </button>
          ) : null}

          {bucket === "GST" && canNonGst ? (
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              onClick={() => handleTransfer(r.job_id, "NON-GST")}
            >
              Move to NON-GST
            </button>
          ) : null}

          {bucket !== "UNSETTLED" ? (
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              onClick={() => handleReturnUnsettled(r.job_id)}
            >
              Unsettle
            </button>
          ) : null}
        </div>
      ),
    });

    return base;
  }, [bucket, canNonGst, canGstCa, loadBilling]);

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
        <KpiCard label="Current Tab" value={bucket} />
        <KpiCard label="Records in Bucket" value={String(total)} />
        <KpiCard label="Bucket Base Total" value={formatInr(totalBaseAmount)} />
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
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {availableBuckets.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={bucket === tab.key ? "ali-btn" : "ali-btn ali-btn-secondary"}
              onClick={() => switchBucket(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            className="ali-input"
            placeholder="Search job, client, GSTIN..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
            style={{ width: "240px" }}
          />

          {bucket === "UNSETTLED" && selectedIds.length > 0 && canNonGst ? (
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              onClick={() => handleBulkAssign("NON-GST")}
            >
              Assign NON-GST ({selectedIds.length})
            </button>
          ) : null}

          {bucket === "UNSETTLED" && selectedIds.length > 0 && canGstCa ? (
            <button
              type="button"
              className="ali-btn"
              onClick={() => handleBulkAssign("GST")}
            >
              Assign GST ({selectedIds.length})
            </button>
          ) : null}

          {bucket === "GST" && canGstCa ? (
            <button type="button" className="ali-btn" onClick={handleDownloadGstCsv}>
              Download GST CSV
            </button>
          ) : null}
        </div>
      </div>

      {errorMsg ? <div className="ali-error-box">{errorMsg}</div> : null}
      {successMsg ? <div className="ali-success-box">{successMsg}</div> : null}

      <QueueTable
        columns={columns}
        rows={rows}
        loading={loading}
        emptyText="No billing records in this tab."
        onRowClick={(row) => setActiveJobId(row.job_id)}
        selectable={bucket === "UNSETTLED"}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        total={total}
        limit={limit}
        offset={offset}
        onPageChange={(nextOffset) => setOffset(nextOffset)}
      />

      <JobDetailModal jobId={activeJobId} onClose={() => setActiveJobId(null)} />
    </div>
  );
}