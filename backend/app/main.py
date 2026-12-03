from contextlib import asynccontextmanager
import time
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.db import close_pool, open_pool, ping_db
from app.routers import auth_router, billing, dashboard, jobs, users_rbac

@asynccontextmanager
async def lifespan(_: FastAPI):
    open_pool()
    try:
        yield
    finally:
        close_pool()


app = FastAPI(title=settings.app_name, lifespan=lifespan)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers right after `app` and middleware are initialized
app.include_router(auth_router.router)
app.include_router(users_rbac.router)
app.include_router(jobs.router)
app.include_router(billing.router)
app.include_router(dashboard.router)


@app.get("/health")
def health_check():
    start = time.perf_counter()
    db_ok = ping_db()
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    if not db_ok:
        raise HTTPException(status_code=503, detail="Database unreachable")
    return {"status": "ok", "db": "connected", "db_latency_ms": elapsed_ms}