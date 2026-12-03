from datetime import date
from decimal import Decimal
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from app.auth import get_current_user, require_permission
from app.db import get_db
from app.services.job_service import (
    JobItemInput,
    create_job,
    get_job_detail,
    list_jobs,
    transition_job_stage,
)

router = APIRouter(prefix="/jobs", tags=["Jobs"])


class LineItemPayload(BaseModel):
    item_name: str = Field(..., min_length=1, max_length=200)
    specifications: str | None = None
    quantity: Decimal = Field(default=Decimal("1"), gt=Decimal("0"))
    unit: str = Field(default="Pcs", max_length=30)
    amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))


class CreateJobPayload(BaseModel):
    job_no: str = Field(..., min_length=1, max_length=60)
    client_name: str = Field(..., min_length=1, max_length=200)
    contact_person: str | None = None
    contact_phone: str | None = None
    billing_address: str | None = None
    gstin: str | None = None
    place_of_supply: str | None = "19 - West Bengal"
    due_date: date | None = None
    initial_stage: str = "INTAKE"
    items: list[LineItemPayload] = Field(..., min_length=1)


class StageTransitionPayload(BaseModel):
    next_stage: str
    challan_no: str | None = None
    return_reason: str | None = None


@router.get("")
def get_jobs_list(
    stage: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _: dict = Depends(get_current_user),
):
    with get_db() as conn:
        return list_jobs(conn, stage=stage, search=search, limit=limit, offset=offset)


@router.get("/{job_id}")
def get_single_job(
    job_id: int,
    _: dict = Depends(get_current_user),
):
    with get_db() as conn:
        return get_job_detail(conn, job_id)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_new_job(
    payload: CreateJobPayload,
    current_user: dict = Depends(require_permission("MOD_A")),
):
    mapped_items = [
        JobItemInput(
            item_name=item.item_name,
            specifications=item.specifications,
            quantity=item.quantity,
            unit=item.unit,
            amount=item.amount,
        )
        for item in payload.items
    ]
    with get_db() as conn:
        created = create_job(
            conn=conn,
            actor_id=current_user["user_id"],
            job_no=payload.job_no,
            client_name=payload.client_name,
            items=mapped_items,
            contact_person=payload.contact_person,
            contact_phone=payload.contact_phone,
            billing_address=payload.billing_address,
            gstin=payload.gstin,
            place_of_supply=payload.place_of_supply,
            due_date=payload.due_date,
            initial_stage=payload.initial_stage,
        )
    return {"job": created}


@router.patch("/{job_id}/stage")
def move_job_stage(
    job_id: int,
    payload: StageTransitionPayload,
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        updated = transition_job_stage(
            conn=conn,
            actor_id=current_user["user_id"],
            job_id=job_id,
            next_stage=payload.next_stage,
            challan_no=payload.challan_no,
            return_reason=payload.return_reason,
        )
    return {"job": updated}