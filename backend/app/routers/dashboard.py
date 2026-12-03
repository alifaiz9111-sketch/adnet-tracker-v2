import csv
from datetime import date
from decimal import Decimal
import io
import json
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from psycopg.rows import dict_row
from pydantic import BaseModel
from app.auth import require_permission
from app.db import get_db

router = APIRouter(prefix="/dashboard", tags=["Executive Dashboard"])


class DeletionDecisionPayload(BaseModel):
    approve: bool
    note: str | None = None


def _log_audit(conn, user_id: int | None, action: str, details: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO audit_logs (user_id, action, details) VALUES (%s, %s, %s)",
            (user_id, action, details),
        )


@router.get("/summary")
def get_executive_summary(
    _: dict = Depends(require_permission("EXEC_VIEW")),
):
    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            # Single aggregated SQL scan for core KPIs
            cur.execute(
                """
                SELECT
                    COALESCE(SUM(total_amount) FILTER (
                        WHERE is_billed = TRUE
                          AND DATE_TRUNC('month', created_at AT TIME ZONE 'Asia/Kolkata')
                              = DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Kolkata')
                    ), 0.00) AS monthly_billed_revenue,
                    COALESCE(SUM(total_amount) FILTER (
                        WHERE current_stage <> 'SETTLED'
                    ), 0.00) AS pipeline_value,
                    COUNT(*) FILTER (WHERE current_stage <> 'SETTLED') AS active_jobs_count,
                    COUNT(*) FILTER (
                        WHERE current_stage <> 'SETTLED'
                          AND due_date IS NOT NULL
                          AND due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                    ) AS overdue_jobs_count,
                    COUNT(*) FILTER (
                        WHERE current_stage <> 'SETTLED'
                          AND due_date IS NOT NULL
                          AND due_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                          AND due_date <= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date + INTERVAL '2 days')
                    ) AS due_soon_jobs_count,
                    COUNT(*) FILTER (
                        WHERE is_billed = FALSE
                          AND current_stage IN ('BILLING_REVIEW', 'DISPATCH', 'QC', 'CA_AUDIT')
                    ) AS unsettled_bills_count
                FROM jobs;
                """
            )
            kpis = cur.fetchone() or {}

            # Stage-wise breakdown
            cur.execute(
                """
                SELECT
                    current_stage,
                    COUNT(*) AS job_count,
                    COALESCE(SUM(total_amount), 0.00) AS total_value
                FROM jobs
                WHERE current_stage <> 'SETTLED'
                GROUP BY current_stage
                ORDER BY job_count DESC;
                """
            )
            stage_breakdown = cur.fetchall() or []

            # At-risk / overdue jobs list (top 20)
            cur.execute(
                """
                SELECT
                    job_id,
                    job_no,
                    client_name,
                    current_stage,
                    due_date,
                    total_amount
                FROM jobs
                WHERE current_stage <> 'SETTLED'
                  AND due_date IS NOT NULL
                  AND due_date <= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date + INTERVAL '2 days')
                ORDER BY due_date ASC, job_id DESC
                LIMIT 20;
                """
            )
            at_risk_jobs = cur.fetchall() or []

    return {
        "kpis": {
            "monthly_billed_revenue": Decimal(str(kpis.get("monthly_billed_revenue") or "0.00")),
            "pipeline_value": Decimal(str(kpis.get("pipeline_value") or "0.00")),
            "active_jobs_count": int(kpis.get("active_jobs_count") or 0),
            "overdue_jobs_count": int(kpis.get("overdue_jobs_count") or 0),
            "due_soon_jobs_count": int(kpis.get("due_soon_jobs_count") or 0),
            "unsettled_bills_count": int(kpis.get("unsettled_bills_count") or 0),
        },
        "stage_breakdown": stage_breakdown,
        "at_risk_jobs": at_risk_jobs,
    }


@router.get("/export.csv")
def export_executive_jobs_csv(
    stage: str | None = Query(default=None),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    _: dict = Depends(require_permission("EXEC_VIEW")),
):
    where_clauses: list[str] = []
    params: list = []

    if stage and stage.strip().upper() != "ALL":
        where_clauses.append("current_stage = %s")
        params.append(stage.strip().upper())

    if from_date:
        where_clauses.append("(created_at AT TIME ZONE 'Asia/Kolkata')::date >= %s")
        params.append(from_date)

    if to_date:
        where_clauses.append("(created_at AT TIME ZONE 'Asia/Kolkata')::date <= %s")
        params.append(to_date)

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                f"""
                SELECT
                    job_id,
                    job_no,
                    client_name,
                    contact_person,
                    contact_phone,
                    gstin,
                    current_stage,
                    billing_type,
                    is_billed,
                    challan_no,
                    due_date,
                    total_amount,
                    created_at
                FROM jobs
                {where_sql}
                ORDER BY job_id DESC;
                """,
                params,
            )
            rows = cur.fetchall() or []

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Job ID",
            "Job No",
            "Client Name",
            "Contact Person",
            "Contact Phone",
            "GSTIN",
            "Stage",
            "Billing Type",
            "Is Billed",
            "Challan No",
            "Due Date",
            "Total Amount (INR)",
            "Created At",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r["job_id"],
                r["job_no"],
                r["client_name"],
                r.get("contact_person") or "",
                r.get("contact_phone") or "",
                r.get("gstin") or "",
                r["current_stage"],
                r.get("billing_type") or "",
                "Yes" if r.get("is_billed") else "No",
                r.get("challan_no") or "",
                str(r["due_date"]) if r.get("due_date") else "",
                f"{Decimal(str(r.get('total_amount') or '0.00')):.2f}",
                str(r["created_at"]),
            ]
        )

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="adnet_executive_jobs.csv"'},
    )


@router.delete("/jobs/{job_id}")
def approve_and_delete_job(
    job_id: int,
    payload: DeletionDecisionPayload | None = None,
    current_user: dict = Depends(require_permission("EXEC_VIEW")),
):
    role = (current_user.get("account_type") or "").upper()
    if role not in {"SUPER_ADMIN", "CEO", "ADMIN"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only CEO or Super Admin can permanently delete a jobsheet",
        )

    if payload and not payload.approve:
        with get_db() as conn:
            _log_audit(
                conn,
                current_user["user_id"],
                "JOB_DELETE_REJECTED",
                json.dumps({"job_id": job_id, "note": payload.note}),
            )
        return {"deleted": False, "job_id": job_id, "status": "rejected"}

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            # job_items rows cascade automatically via ON DELETE CASCADE
            cur.execute(
                "DELETE FROM jobs WHERE job_id = %s RETURNING job_id, job_no, client_name;",
                (job_id,),
            )
            deleted = cur.fetchone()
            if not deleted:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

            _log_audit(
                conn,
                current_user["user_id"],
                "JOB_DELETED",
                json.dumps(
                    {
                        "job_id": job_id,
                        "job_no": deleted["job_no"],
                        "client_name": deleted["client_name"],
                        "note": payload.note if payload else None,
                    }
                ),
            )

    return {"deleted": True, "job_id": job_id, "job_no": deleted["job_no"]}