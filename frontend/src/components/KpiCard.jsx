export default function KpiCard({ label, value, subtitle = "" }) {
  return (
    <div className="ali-card" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <span style={{ color: "var(--text-muted)", fontSize: "14px", fontWeight: 500 }}>
        {label}
      </span>
      <span style={{ color: "var(--text-primary)", fontSize: "24px", fontWeight: 700, lineHeight: 1.2 }}>
        {value}
      </span>
      {subtitle ? (
        <span style={{ color: "var(--text-muted)", fontSize: "14px" }}>
          {subtitle}
        </span>
      ) : null}
    </div>
  );
}