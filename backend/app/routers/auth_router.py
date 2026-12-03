from fastapi import APIRouter, Depends, HTTPException, status
from psycopg.rows import dict_row
from pydantic import BaseModel
from app.auth import create_access_token, get_current_user, verify_password
from app.db import get_db

router = APIRouter(prefix="/auth", tags=["Auth"])


class LoginRequest(BaseModel):
    username: str
    password: str


def _normalize_permissions(raw_perms) -> list[str]:
    if isinstance(raw_perms, str):
        import json
        raw_perms = json.loads(raw_perms)
    return list(raw_perms or [])


@router.post("/login")
def login(payload: LoginRequest):
    username = payload.username.strip().lower()
    if not username or not payload.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username and password are required",
        )

    with get_db() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT user_id, username, password_hash, full_name, account_type, primary_station, permissions, is_active
                FROM users
                WHERE LOWER(username) = %s
                """,
                (username,),
            )
            user = cur.fetchone()

    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    if not user.get("is_active"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated",
        )

    perms = _normalize_permissions(user.get("permissions"))
    token = create_access_token(
        user_id=user["user_id"],
        username=user["username"],
        account_type=user["account_type"],
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "user_id": user["user_id"],
            "username": user["username"],
            "full_name": user["full_name"],
            "account_type": user["account_type"],
            "primary_station": user.get("primary_station"),
            "permissions": perms,
        },
    }


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    return {"user": current_user}