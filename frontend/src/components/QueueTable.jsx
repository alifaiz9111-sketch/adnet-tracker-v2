export default function QueueTable({
  columns,
  rows,
  rowKey = "job_id",
  loading = false,
  emptyText = "No records found.",
  onRowClick = null,
  selectable = false,
  selectedIds = [],
  onToggleSelect = null,
  onToggleSelectAll = null,
  total = 0,
  limit = 25,
  offset = 0,
  onPageChange = null,
}) {
  const allVisibleSelected =
    selectable && rows.length > 0 && rows.every((r) => selectedIds.includes(r[rowKey]));

  const currentPage = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      <div className="ali-table-wrap">
        <table className="ali-table">
          <thead>
            <tr>
              {selectable ? (
                <th style={{ width: "44px" }}>
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={(e) => onToggleSelectAll && onToggleSelectAll(e.target.checked)}
                    aria-label="Select all visible rows"
                  />
                </th>
              ) : null}
              {columns.map((col) => (
                <th key={col.key}>{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 1 : 0)}
                  style={{ color: "var(--text-muted)", textAlign: "center", padding: "24px" }}
                >
                  Loading records...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 1 : 0)}
                  style={{ color: "var(--text-muted)", textAlign: "center", padding: "24px" }}
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const id = row[rowKey];
                const isChecked = selectable && selectedIds.includes(id);
                return (
                  <tr
                    key={id}
                    className={onRowClick ? "ali-row-clickable" : ""}
                    onClick={() => onRowClick && onRowClick(row)}
                  >
                    {selectable ? (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => onToggleSelect && onToggleSelect(id)}
                          aria-label={`Select row ${id}`}
                        />
                      </td>
                    ) : null}
                    {columns.map((col) => (
                      <td key={col.key}>
                        {typeof col.render === "function" ? col.render(row) : row[col.key] ?? "—"}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {onPageChange ? (
        <div
          className="ali-panel"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            padding: "12px 18px",
          }}
        >
          <span style={{ color: "var(--text-muted)" }}>
            Showing {total === 0 ? 0 : offset + 1}–{Math.min(offset + rows.length, total)} of {total}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              disabled={offset <= 0 || loading}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
            >
              Previous
            </button>
            <span style={{ fontWeight: 500 }}>
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              className="ali-btn ali-btn-secondary"
              disabled={offset + limit >= total || loading}
              onClick={() => onPageChange(offset + limit)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}