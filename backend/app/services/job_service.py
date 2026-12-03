from datetime import date
from decimal import Decimal
import json
from fastapi import HTTPException, status
from psycopg.rows import dict_row

ALLOWED_STAGES = {
    "INTAKE",
    "DESIGN",
    "PAYMENT",
    "PRODUCTION",
    "QC",
    "DISPATCH",
    "BILLING_REVIEW",
    "CA_AUDIT",
    "SETTLED",
}


class JobItemInput:
    def __init__(
        self,
        item_name: str,
        specifications: str | None = None,
        quantity: Decimal | float | int = Decimal("1"),
        unit: str = "Pcs",
        amount: Decimal | float | int = Decimal("0.00"),
    ):
        self.item_name = item_name.strip()
        self.specifications = specifications.strip() if specifications else None
        self.quantity = Decimal(str(quantity))
        self.unit = unit.strip() or "Pcs"
        self.amount = Decimal(str(amount))


def _log_audit(conn, user_id: int | None, action: str, details: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO audit_logs (user_id, action, details) VALUES (%s, %s, %s)",
            (user_id, action, details),
        )


def list_jobs(
    conn,
    stage: str | None = None,
    search: str | None = None,
    limit: int = 25,
    offset: int = 0,
) -> dict:
    safe_limit = max(1, min(int(limit), 100))
    safe_offset = max(0, int(offset))

    where_clauses: list[str] = []
    params: list = []

    if stage and stage.strip().upper() != "ALL":
        norm_stage = stage.strip().upper()
        if norm_stage not in ALLOWED_STAGES:
            raise HTTPException(status_code=400, detail=f"Invalid stage: {norm_stage}")
        where_clauses.append("current_stage = %s")
        params.append(norm_stage)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        where_clauses.append(
            "(job_no ILIKE %s OR client_name ILIKE %s OR COALESCE(contact_person, '') ILIKE %s OR COALESCE(contact_phone, '') ILIKE %s)"
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(f"SELECT COUNT(*) AS total FROM jobs {where_sql};", params)
        total_row = cur.fetchone() or {"total": 0}
        total_count = int(total_row["total"])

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
                challan_no,
                return_reason,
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

    return {
        "jobs": rows,
        "total": total_count,
        "limit": safe_limit,
        "offset": safe_offset,
    }


def get_job_detail(conn, job_id: int) -> dict:
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT
                job_id,
                job_no,
                client_name,
                contact_person,
                contact_phone,
                billing_address,
                gstin,
                place_of_supply,
                current_stage,
                billing_type,
                is_billed,
                invoice_file_url,
                invoice_uploaded_by,
                challan_no,
                return_reason,
                due_date,
                total_amount,
                created_at
            FROM jobs
            WHERE job_id = %s;
            """,
            (job_id,),
        )
        job = cur.fetchone()
        if not job:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

        cur.execute(
            """
            SELECT item_id, job_id, item_name, specifications, quantity, unit, amount, created_at
            FROM job_items
            WHERE job_id = %s
            ORDER BY item_id ASC;
            """,
            (job_id,),
        )
        items = cur.fetchall() or []

    job["items"] = items
    return job


def create_job(
    conn,
    actor_id: int,
    job_no: str,
    client_name: str,
    items: list[JobItemInput],
    contact_person: str | None = None,
    contact_phone: str | None = None,
    billing_address: str | None = None,
    gstin: str | None = None,
    place_of_supply: str | None = "19 - West Bengal",
    due_date: date | None = None,
    initial_stage: str = "INTAKE",
) -> dict:
    clean_job_no = job_no.strip()
    clean_client = client_name.strip()
    stage = initial_stage.strip().upper()

    if not clean_job_no or not clean_client:
        raise HTTPException(status_code=400, detail="Job number and client name are required")
    if stage not in ALLOWED_STAGES:
        raise HTTPException(status_code=400, detail=f"Invalid stage: {stage}")
    if not items:
        raise HTTPException(status_code=400, detail="At least one line item is required")

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            INSERT INTO jobs (
                job_no, client_name, contact_person, contact_phone,
                billing_address, gstin, place_of_supply, due_date, current_stage
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING job_id;
            """,
            (
                clean_job_no,
                clean_client,
                contact_person.strip() if contact_person else None,
                contact_phone.strip() if contact_phone else None,
                billing_address.strip() if billing_address else None,
                gstin.strip().upper() if gstin else None,
                (place_of_supply or "19 - West Bengal").strip(),
                due_date,
                stage,
            ),
        )
        created_row = cur.fetchone()
        job_id = int(created_row["job_id"])

        for it in items:
            if not it.item_name:
                raise HTTPException(status_code=400, detail="Line item name cannot be empty")
            cur.execute(
                """
                INSERT INTO job_items (job_id, item_name, specifications, quantity, unit, amount)
                VALUES (%s, %s, %s, %s, %s, %s);
                """,
                (job_id, it.item_name, it.specifications, it.quantity, it.unit, it.amount),
            )

        # Trigger trg_sync_job_total_amount updates jobs.total_amount automatically;
        # read back the synced job + items cleanly.
        _log_audit(
            conn,
            actor_id,
            "JOB_CREATED",
            f"Created job_no={clean_job_no} (job_id={job_id}) with {len(items)} item(s)",
        )

    return get_job_detail(conn, job_id)


def transition_job_stage(
    conn,
    actor_id: int,
    job_id: int,
    next_stage: str,
    challan_no: str | None = None,
    return_reason: str | None = None,
) -> dict:
    target_stage = next_stage.strip().upper()
    if target_stage not in ALLOWED_STAGES:
        raise HTTPException(status_code=400, detail=f"Invalid target stage: {target_stage}")

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            UPDATE jobs
            SET
                current_stage = %s,
                challan_no = COALESCE(%s, challan_no),
                return_reason = %s
            WHERE job_id = %s
            RETURNING job_id, job_no, current_stage, total_amount;
            """,
            (
                target_stage,
                challan_no.strip() if challan_no else None,
                return_reason.strip() if return_reason else None,
                job_id,
            ),
        )
        updated = cur.fetchone()
        if not updated:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

        _log_audit(
            conn,
            actor_id,
            "JOB_STAGE_CHANGED",
            json.dumps(
                {
                    "job_id": job_id,
                    "job_no": updated["job_no"],
                    "new_stage": target_stage,
                    "return_reason": return_reason,
                }
            ),
        )

    return updated