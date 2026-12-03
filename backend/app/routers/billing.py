from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from app.auth import get_current_user, has_permission, require_permission
from app.db import get_db
from app.services.billing_service import (
    export_gst_csv,
    finalize_or_assign_billing,
    list_billing_jobs,
    return_to_unsettled,
    transfer_billing_type,
)

router = APIRouter(prefix="/billing", tags=["Final Billing"])


class AssignBillingPayload(BaseModel):
    job_ids: list[int] = Field(..., min_length=1)
    billing_type: str
    mark_settled: bool = True
    invoice_file_url: str | None = None


class TransferBillingPayload(BaseModel):
    target_billing_type: str
    keep_settled: bool = True


class ReturnUnsettledPayload(BaseModel):
    reason: str | None = None


def _ensure_billing_bucket_access(user: dict, bucket: str) -> None:
    norm = bucket.strip().upper()
    if norm == "NON-GST" and not has_permission(user, "BILL_NONGST_TAB"):
        raise HTTPException(status_code=403, detail="Missing BILL_NONGST_TAB permission")
    if norm == "GST" and not has_permission(user, "BILL_GST_CA_TAB"):
        raise HTTPException(status_code=403, detail="Missing BILL_GST_CA_TAB permission")


@router.get("/jobs")
def get_billing_queue(
    bucket: str = Query(..., description="UNSETTLED | NON-GST | GST"),
    search: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    gst_rate_pct: Decimal = Query(default=Decimal("18.00"), ge=Decimal("0"), le=Decimal("28")),
    current_user: dict = Depends(get_current_user),
):
    _ensure_billing_bucket_access(current_user, bucket)
    with get_db() as conn:
        return list_billing_jobs(
            conn=conn,
            bucket=bucket,
            search=search,
            limit=limit,
            offset=offset,
            gst_rate_pct=gst_rate_pct,
        )


@router.post("/assign")
def assign_billing(
    payload: AssignBillingPayload,
    current_user: dict = Depends(get_current_user),
):
    _ensure_billing_bucket_access(current_user, payload.billing_type)
    with get_db() as conn:
        return finalize_or_assign_billing(
            conn=conn,
            actor_id=current_user["user_id"],
            actor_username=current_user["username"],
            job_ids=payload.job_ids,
            billing_type=payload.billing_type,
            mark_settled=payload.mark_settled,
            invoice_file_url=payload.invoice_file_url,
        )


@router.patch("/{job_id}/transfer")
def transfer_bill(
    job_id: int,
    payload: TransferBillingPayload,
    current_user: dict = Depends(get_current_user),
):
    if not (
        has_permission(current_user, "BILL_NONGST_TAB")
        and has_permission(current_user, "BILL_GST_CA_TAB")
    ):
        raise HTTPException(
            status_code=403,
            detail="Both BILL_NONGST_TAB and BILL_GST_CA_TAB permissions are required to transfer bills between NON-GST and GST",
        )
    with get_db() as conn:
        updated = transfer_billing_type(
            conn=conn,
            actor_id=current_user["user_id"],
            job_id=job_id,
            target_billing_type=payload.target_billing_type,
            keep_settled=payload.keep_settled,
        )
    return {"job": updated}


@router.patch("/{job_id}/return-unsettled")
def move_back_to_unsettled(
    job_id: int,
    payload: ReturnUnsettledPayload | None = None,
    current_user: dict = Depends(get_current_user),
):
    if not (
        has_permission(current_user, "BILL_NONGST_TAB")
        or has_permission(current_user, "BILL_GST_CA_TAB")
    ):
        raise HTTPException(status_code=403, detail="Missing billing tab permission")
    with get_db() as conn:
        updated = return_to_unsettled(
            conn=conn,
            actor_id=current_user["user_id"],
            job_id=job_id,
            reason=payload.reason if payload else None,
        )
    return {"job": updated}


@router.get("/gst/export.csv")
def download_gst_csv(
    gst_rate_pct: Decimal = Query(default=Decimal("18.00"), ge=Decimal("0"), le=Decimal("28")),
    _: dict = Depends(require_permission("BILL_GST_CA_TAB")),
):
    with get_db() as conn:
        csv_text = export_gst_csv(conn=conn, gst_rate_pct=gst_rate_pct)

    return StreamingResponse(
        iter([csv_text]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="adnet_gst_ca_report.csv"'},
    )