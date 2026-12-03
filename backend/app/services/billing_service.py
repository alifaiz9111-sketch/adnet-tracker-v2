import csv
from decimal import Decimal, ROUND_HALF_UP
import io
import json
from fastapi import HTTPException, status
from psycopg.rows import dict_row

VALID_BILLING_TYPES = {"NON-GST", "GST"}
WEST_BENGAL_POS = "19"


def _log_audit(conn, user_id: int | None, action: str, details: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO audit_logs (user_id, action, details) VALUES (%s, %s, %s)",
            (user_id, action, details),
        )


def _quantize_inr(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def compute_gst_breakdown(
    base_amount: Decimal | float | int,
    place_of_supply: str | None = "19 - West Bengal",
    gst_rate_pct: Decimal | float | int = Decimal("18.00"),
) -> dict:
    taxable = _quantize_inr(Decimal(str(base_amount)))
    rate = Decimal(str(gst_rate_pct))
    total_tax = _quantize_inr((taxable * rate) / Decimal("100"))

    pos_str = (place_of_supply or "").strip()
    is_intra_state = pos_str.startswith(f"{WEST_BENGAL_POS} ") or pos_str == WEST_BENGAL_POS or "west bengal" in pos_str.lower()

    if is_intra_state:
        half_rate = rate / Decimal("2")
        cgst = _quantize_inr((taxable * half_rate) / Decimal("100"))
        sgst = _quantize_inr(total_tax - cgst)
        igst = Decimal("0.00")
    else:
        cgst = Decimal("0.00")
        sgst = Decimal("0.00")
        igst = total_tax

    grand_total = _quantize_inr(taxable + cgst + sgst + igst)
    return {
        "taxable_amount": taxable,
        "gst_rate_pct": rate,
        "is_intra_state": is_intra_state,
        "cgst": cgst,
        "sgst": sgst,
        "igst": igst,
        "total_tax": cgst + sgst + igst,
        "grand_total": grand_total,
    }


def list_billing_jobs(
    conn,
    bucket: str,
    search: str | None = None,
    limit: int = 25,
    offset: int = 0,
    gst_rate_pct: Decimal = Decimal("18.00"),
) -> dict:
    norm_bucket = (bucket or "").strip().upper()
    if norm_bucket not in {"UNSETTLED", "NON-GST", "GST"}:
        raise HTTPException(status_code=400, detail="Invalid billing bucket")

    safe_limit = max(1, min(int(limit), 100))
    safe_offset = max(0, int(offset))

    where_clauses: list[str] = []
    params: list = []

    if norm_bucket == "UNSETTLED":
        where_clauses.append("is_billed = FALSE AND current_stage IN ('BILLING_REVIEW', 'DISPATCH', 'QC', 'CA_AUDIT')")
    elif norm_bucket == "NON-GST":
        where_clauses.append("is_billed = TRUE AND billing_type = 'NON-GST'")
    elif norm_bucket == "GST":
        where_clauses.append("is_billed = TRUE AND billing_type = 'GST'")

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        where_clauses.append(
            "(job_no ILIKE %s OR client_name ILIKE %s OR COALESCE(gstin, '') ILIKE %s OR COALESCE(challan_no, '') ILIKE %s)"
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""
            SELECT
                COUNT(*) AS total,
                COALESCE(SUM(total_amount), 0.00) AS total_base_amount
            FROM jobs
            {where_sql};
            """,
            params,
        )
        agg = cur.fetchone() or {"total": 0, "total_base_amount": Decimal("0.00")}

        cur.execute(
            f"""
            SELECT
                job_id,
                job_no,
                client_name,
                contact_person,
                contact_phone,
                gstin,
                place_of_supply,
                current_stage,
                billing_type,
                is_billed,
                invoice_file_url,
                invoice_uploaded_by,
                challan_no,
                due_date,
                total_amount,
                created_at
            FROM jobs
            {where_sql}
            ORDER BY job_id DESC
            LIMIT %s OFFSET %s;
            """,
            [*params, safe_limit, safe_offset],
        )
        rows = cur.fetchall() or []

    enriched_rows = []
    for r in rows:
        item = dict(r)
        if norm_bucket == "GST":
            item["gst_breakdown"] = compute_gst_breakdown(
                base_amount=Decimal(str(item.get("total_amount") or "0.00")),
                place_of_supply=item.get("place_of_supply"),
                gst_rate_pct=gst_rate_pct,
            )
        enriched_rows.append(item)

    return {
        "bucket": norm_bucket,
        "jobs": enriched_rows,
        "total": int(agg["total"]),
        "total_base_amount": _quantize_inr(Decimal(str(agg["total_base_amount"] or "0.00"))),
        "limit": safe_limit,
        "offset": safe_offset,
    }


def finalize_or_assign_billing(
    conn,
    actor_id: int,
    actor_username: str,
    job_ids: list[int],
    billing_type: str,
    mark_settled: bool = True,
    invoice_file_url: str | None = None,
) -> dict:
    norm_type = (billing_type or "").strip().upper()
    if norm_type not in VALID_BILLING_TYPES:
        raise HTTPException(status_code=400, detail="billing_type must be 'NON-GST' or 'GST'")
    if not job_ids:
        raise HTTPException(status_code=400, detail="At least one job_id is required")

    target_stage = "SETTLED" if mark_settled else ("CA_AUDIT" if norm_type == "GST" else "BILLING_REVIEW")

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            UPDATE jobs
            SET
                billing_type = %s,
                is_billed = %s,
                current_stage = %s,
                invoice_file_url = COALESCE(%s, invoice_file_url),
                invoice_uploaded_by = CASE
                    WHEN %s IS NOT NULL THEN %s
                    ELSE invoice_uploaded_by
                END
            WHERE job_id = ANY(%s)
            RETURNING job_id, job_no, billing_type, is_billed, current_stage, total_amount;
            """,
            (
                norm_type,
                mark_settled,
                target_stage,
                invoice_file_url.strip() if invoice_file_url else None,
                invoice_file_url.strip() if invoice_file_url else None,
                actor_username,
                job_ids,
            ),
        )
        updated = cur.fetchall() or []
        if not updated:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No matching jobs found")

        _log_audit(
            conn,
            actor_id,
            "BILLING_ASSIGNED",
            json.dumps(
                {
                    "job_ids": [int(r["job_id"]) for r in updated],
                    "billing_type": norm_type,
                    "is_billed": mark_settled,
                    "current_stage": target_stage,
                }
            ),
        )

    return {"updated_count": len(updated), "jobs": updated}


def transfer_billing_type(
    conn,
    actor_id: int,
    job_id: int,
    target_billing_type: str,
    keep_settled: bool = True,
) -> dict:
    norm_type = (target_billing_type or "").strip().upper()
    if norm_type not in VALID_BILLING_TYPES:
        raise HTTPException(status_code=400, detail="target_billing_type must be 'NON-GST' or 'GST'")

    next_stage = "SETTLED" if keep_settled else ("CA_AUDIT" if norm_type == "GST" else "BILLING_REVIEW")

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            UPDATE jobs
            SET
                billing_type = %s,
                is_billed = %s,
                current_stage = %s
            WHERE job_id = %s
            RETURNING job_id, job_no, billing_type, is_billed, current_stage, total_amount;
            """,
            (norm_type, keep_settled, next_stage, job_id),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

        _log_audit(
            conn,
            actor_id,
            "BILLING_TRANSFERRED",
            json.dumps(
                {
                    "job_id": job_id,
                    "job_no": row["job_no"],
                    "billing_type": norm_type,
                    "current_stage": next_stage,
                }
            ),
        )

    return row


def return_to_unsettled(conn, actor_id: int, job_id: int, reason: str | None = None) -> dict:
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            UPDATE jobs
            SET
                is_billed = FALSE,
                billing_type = NULL,
                current_stage = 'BILLING_REVIEW',
                return_reason = COALESCE(%s, return_reason)
            WHERE job_id = %s
            RETURNING job_id, job_no, billing_type, is_billed, current_stage, total_amount;
            """,
            (reason.strip() if reason else None, job_id),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

        _log_audit(
            conn,
            actor_id,
            "BILLING_RETURNED_UNSETTLED",
            json.dumps({"job_id": job_id, "job_no": row["job_no"], "reason": reason}),
        )

    return row


def export_gst_csv(conn, gst_rate_pct: Decimal = Decimal("18.00")) -> str:
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT
                job_id,
                job_no,
                client_name,
                gstin,
                place_of_supply,
                challan_no,
                current_stage,
                total_amount,
                created_at
            FROM jobs
            WHERE is_billed = TRUE AND billing_type = 'GST'
            ORDER BY job_id ASC;
            """
        )
        rows = cur.fetchall() or []

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Job ID",
            "Job No",
            "Client Name",
            "GSTIN",
            "Place of Supply",
            "Challan No",
            "Stage",
            "Taxable Amount (INR)",
            "GST Rate (%)",
            "CGST (INR)",
            "SGST (INR)",
            "IGST (INR)",
            "Grand Total (INR)",
            "Created At",
        ]
    )

    for r in rows:
        b = compute_gst_breakdown(
            base_amount=Decimal(str(r.get("total_amount") or "0.00")),
            place_of_supply=r.get("place_of_supply"),
            gst_rate_pct=gst_rate_pct,
        )
        writer.writerow(
            [
                r["job_id"],
                r["job_no"],
                r["client_name"],
                r.get("gstin") or "",
                r.get("place_of_supply") or "",
                r.get("challan_no") or "",
                r["current_stage"],
                f"{b['taxable_amount']:.2f}",
                f"{b['gst_rate_pct']:.2f}",
                f"{b['cgst']:.2f}",
                f"{b['sgst']:.2f}",
                f"{b['igst']:.2f}",
                f"{b['grand_total']:.2f}",
                str(r["created_at"]),
            ]
        )

    return output.getvalue()