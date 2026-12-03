from fastapi import APIRouter, Depends, HTTPException, status
from psycopg.rows import dict_row
from pydantic import BaseModel, Field
from app.auth import hash_password, require_permission
from app.db import get_db

router = APIRouter(prefix="/admin/users", tags=["Staff & RBAC"])

ALLOWED_ROLES = {"SUPER_ADMIN", "CEO", "MANAGER", "STAFF"}


class CreateUserRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=60)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(..., min_length=2, max_length=120)
    account_type: str = Field(default="STAFF")
    primary_station: str | None = None
    permissions: list[str] = Field(default_factory=list)
    is_active: bool = True


class UpdateUserRequest(BaseModel):
    full_name: str | None = None
    account_type: str | None = None
    primary_station: str | None = None
    permissions: list[str] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)


def _clean_perms(perms: list[str] | None) -> list[str]:
    if not perms:
        return []
    return sorted({p.strip().upper() for p in perms if p and p.strip()})


def _log_audit(conn, actor_id: int, action: str, details: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO audit_logs (user_id, action, details) VALUES (%s, %s, %s)",
            (actor_id, action, details),
        )


@router.get("")
def list_users(_: dict = Depends(require_permission("STAFF_MANAGE"))):
    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT user_id, username, full_name, account_type, primary_station, permissions, is_active, created_at
                FROM users
                ORDER BY user_id ASC
                """
            )
            rows = cur.fetchall() or []

    for r in rows:
        perms = r.get("permissions")
        if isinstance(perms, str):
            import json
            perms = json.loads(perms)
        r["permissions"] = perms or []
    return {"users": rows}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_user(
    payload: CreateUserRequest,
    current_user: dict = Depends(require_permission("STAFF_MANAGE")),
):
    role = payload.account_type.strip().upper()
    if role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid role: {role}")

    username = payload.username.strip().lower()
    clean_perms = _clean_perms(payload.permissions)
    pw_hash = hash_password(payload.password)

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT user_id FROM users WHERE LOWER(username) = %s", (username,))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail="Username already exists")

            cur.execute(
                """
                INSERT INTO users (username, password_hash, full_name, account_type, primary_station, permissions, is_active)
                VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                RETURNING user_id, username, full_name, account_type, primary_station, permissions, is_active, created_at
                """,
                (
                    username,
                    pw_hash,
                    payload.full_name.strip(),
                    role,
                    payload.primary_station.strip() if payload.primary_station else None,
                    __import__("json").dumps(clean_perms),
                    payload.is_active,
                ),
            )
            created = cur.fetchone()
            _log_audit(conn, current_user["user_id"], "USER_CREATED", f"Created user '{username}' ({role})")

    return {"user": created}


@router.patch("/{user_id}")
def update_user(
    user_id: int,
    payload: UpdateUserRequest,
    current_user: dict = Depends(require_permission("STAFF_MANAGE")),
):
    updates = []
    params = []

    if payload.full_name is not None:
        updates.append("full_name = %s")
        params.append(payload.full_name.strip())

    if payload.account_type is not None:
        role = payload.account_type.strip().upper()
        if role not in ALLOWED_ROLES:
            raise HTTPException(status_code=400, detail=f"Invalid role: {role}")
        updates.append("account_type = %s")
        params.append(role)

    if payload.primary_station is not None:
        updates.append("primary_station = %s")
        params.append(payload.primary_station.strip() or None)

    if payload.permissions is not None:
        updates.append("permissions = %s::jsonb")
        params.append(__import__("json").dumps(_clean_perms(payload.permissions)))

    if payload.is_active is not None:
        updates.append("is_active = %s")
        params.append(payload.is_active)

    if payload.password is not None:
        updates.append("password_hash = %s")
        params.append(hash_password(payload.password))

    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update")

    params.append(user_id)

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                f"""
                UPDATE users
                SET {", ".join(updates)}
                WHERE user_id = %s
                RETURNING user_id, username, full_name, account_type, primary_station, permissions, is_active, created_at
                """,
                params,
            )
            updated = cur.fetchone()
            if not updated:
                raise HTTPException(status_code=404, detail="User not found")
            _log_audit(conn, current_user["user_id"], "USER_UPDATED", f"Updated user_id={user_id}")

    return {"user": updated}


@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    current_user: dict = Depends(require_permission("STAFF_MANAGE")),
):
    if current_user["user_id"] == user_id:
        raise HTTPException(status_code=400, detail="Cannot delete your own active account")

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("DELETE FROM users WHERE user_id = %s RETURNING user_id, username", (user_id,))
            deleted = cur.fetchone()
            if not deleted:
                raise HTTPException(status_code=404, detail="User not found")
            _log_audit(conn, current_user["user_id"], "USER_DELETED", f"Deleted user '{deleted['username']}' (id={user_id})")

    return {"deleted": True, "user_id": user_id}