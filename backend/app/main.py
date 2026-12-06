import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, ORJSONResponse
from prometheus_client import Counter, Histogram, generate_latest
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.responses import Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1 import (
    auth,
    attacks,
    ai_insights,
    assistant,
    detection,
    ai_intel,
    enterprise,
    soc,
    events_pipeline,
    incident_management,
    mfa,
    security,
    streams,
    threat_intel,
    streaming_intelligence,
    live_intelligence,
    powerbi_analytics,
    twitchbots_soc,
    bot_registry,
    streaming_defense,
    platform_health,
    viewer_flow,
    operations_research,
    twitch_integration,
    twitch_chat_bot,
    kick_integration,
    kick_bot,
    youtube_integration,
    tiktok_integration,
    users,
    webhooks,
    widget,
    weka_ml,
)
from app.api.websocket import routes as ws_routes
from app.core.config import get_settings, invalidate_settings_cache
from app.core.exceptions import StreamShieldError
from app.core.background_tasks import BackgroundTaskRegistry
from app.core.logging import setup_logging, get_logger
from app.core.startup import run_startup_checks
from app.infrastructure.cache.redis_client import close_redis
from app.infrastructure.database.init_db import init_database
from app.infrastructure.database.session import dispose_database, engine
from app.infrastructure.security.csrf import CSRFMiddleware
from app.infrastructure.security.gateway import SecurityGatewayMiddleware
from app.infrastructure.security.middleware import (
    RequestTimingMiddleware,
    SecurityHeadersMiddleware,
)
from starlette.middleware.trustedhost import TrustedHostMiddleware

settings = get_settings()
setup_logging(settings.app_debug)
logger = get_logger(__name__)

REQUEST_COUNT = Counter("http_requests_total", "Total HTTP requests", ["method", "endpoint", "status"])
REQUEST_LATENCY = Histogram("http_request_duration_seconds", "HTTP request latency", ["method", "endpoint"])


async def _run_embedded_arq_worker(settings) -> None:
    """Run the queue worker beside the API on Render's single free web instance."""
    from arq.worker import Worker
    from app.workers.arq_worker import WorkerSettings

    worker = Worker(
        functions=WorkerSettings.functions,
        queue_name=WorkerSettings.queue_name,
        cron_jobs=WorkerSettings.cron_jobs,
        redis_settings=WorkerSettings.redis_settings,
        on_startup=WorkerSettings.on_startup,
        on_shutdown=WorkerSettings.on_shutdown,
        max_jobs=min(settings.event_queue_max_jobs, 2),
        job_timeout=settings.event_queue_job_timeout_seconds,
        max_tries=settings.event_queue_max_tries,
        keep_result=60,
        handle_signals=False,
        ctx={"shared_api_process": True},
    )
    try:
        await worker.async_run()
    finally:
        await worker.close()


async def _sync_twitchinsights_registry_background() -> None:
    """Persist the public Twitch Insights list after the SQL schema is ready."""
    from app.api.v1.bot_registry import persist_twitchinsights_registry
    from app.infrastructure.database.session import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            count = await persist_twitchinsights_registry(db)
        logger.info("known_bot_registry_twitch_sync_completed", count=count)
    except Exception as exc:
        logger.warning(
            "known_bot_registry_twitch_sync_failed",
            error_type=type(exc).__name__,
        )


async def _background_channel_monitor() -> None:
    """Monitorea canales en vivo (IRC + picos de viewers) de forma rotativa."""
    from sqlalchemy import select

    from app.infrastructure.database.models import Stream
    from app.infrastructure.database.session import AsyncSessionLocal
    from app.services.monitoring.channel_monitor import ChannelMonitorService
    from app.services.streams.helpers import stream_monitor_mode

    from app.core.config import get_settings as _gs

    cfg = _gs()
    idx = 0
    scan_every = max(cfg.background_attack_scan_interval, 2)
    while True:
        try:
            async with AsyncSessionLocal() as db:
                result = await db.execute(select(Stream))
                streams = [
                    s for s in result.scalars().all()
                    if (
                        stream_monitor_mode(s)
                        or s.oauth_token_encrypted
                        or s.platform.value in ("kick", "youtube", "tiktok")
                    )
                ]
                if streams:
                    stream = streams[idx % len(streams)]
                    idx += 1
                    monitor = ChannelMonitorService(db)
                    if stream.platform.value in ("kick", "youtube", "tiktok"):
                        from app.services.platforms.sync_service import PlatformSyncService
                        from app.services.streams.helpers import sync_stream_live_status

                        stream = await sync_stream_live_status(db, stream)
                        if stream.is_live:
                            await PlatformSyncService(db).sync_viewers(stream)
                    elif idx % scan_every == 0:
                        await monitor.run_cycle(stream, stream.tenant_id, irc_duration=45.0)
                    else:
                        await monitor.run_quick_sync(stream, stream.tenant_id)
                    await db.commit()
        except Exception as exc:
            logger.warning("background_monitor_error", error=str(exc))
        await asyncio.sleep(55)


async def _retry_database_startup(app: FastAPI) -> None:
    from app.infrastructure.database.migrations import run_startup_migrations

    while True:
        await asyncio.sleep(60)
        try:
            await init_database(engine, max_attempts=1)
            await run_startup_migrations(engine)
        except Exception as exc:
            logger.warning(
                "database_startup_retry_failed",
                error_type=type(exc).__name__,
                retry_seconds=60,
            )
            continue
        app.state.database_ready = True
        logger.info("database_startup_recovered")
        return


@asynccontextmanager
async def lifespan(app: FastAPI):
    import os

    invalidate_settings_cache()
    _is_vercel = os.getenv("VERCEL", "").lower() in ("1", "true")
    run_startup_checks()
    logger.info(
        "starting_application",
        env=get_settings().app_env,
        platform="vercel" if _is_vercel else "self_hosted",
    )
    background_tasks = BackgroundTaskRegistry(logger)
    app.state.background_tasks = background_tasks
    app.state.database_ready = False
    _cfg = get_settings()
    try:
        from app.infrastructure.database.migrations import run_startup_migrations

        # Vercel Functions are request-driven: initialize the existing Neon
        # database, but never start persistent workers or infinite background loops.
        if _is_vercel:
            if _cfg.database_url.startswith("sqlite") or "localhost" in _cfg.database_url:
                raise RuntimeError("DATABASE_URL must point to the existing Neon PostgreSQL database")
            from app.infrastructure.database import models as _database_models  # noqa: F401

            await init_database(engine)
            await run_startup_migrations(engine)
            async with engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
            app.state.database_ready = True
            yield
            from app.services.ai.openai_engine import close_openai_client
            await close_openai_client()
            await close_redis()
            await dispose_database()
            logger.info("vercel_function_shutdown")
            return

        try:
            await init_database(engine)
            await run_startup_migrations(engine)
            app.state.database_ready = True
        except Exception as exc:
            if not _cfg.is_production:
                raise
            logger.error(
                "database_startup_degraded",
                error_type=type(exc).__name__,
                retry_seconds=60,
            )
            background_tasks.create(
                _retry_database_startup(app), name="database_startup_retry"
            )

        if _cfg.mongodb_uri:
            from app.infrastructure.mongodb.startup import ensure_all_mongo_indexes_safe

            await ensure_all_mongo_indexes_safe()
        if (
            app.state.database_ready
            and _cfg.twitchbots_info_enabled
            and _cfg.twitchbots_info_cache_warm_on_startup
        ):
            from app.services.twitchbots.verification_service import (
                get_twitchbots_verification_service,
            )

            try:
                warmed = await get_twitchbots_verification_service().warm_cache_sample()
                logger.info("twitchbots_info_cache_warmed", count=warmed)
            except Exception as exc:
                logger.warning("twitchbots_info_warm_failed", error=str(exc)[:120])
        if app.state.database_ready and _cfg.twitch_insights_enabled:
            background_tasks.create(
                _sync_twitchinsights_registry_background(),
                name="twitch_insights_registry_sync",
            )
        if (
            _cfg.weka_j48_enabled
            and _cfg.weka_python_enabled
            and _cfg.weka_jvm_eager_start
        ):
            from app.ml.weka_j48.runtime import warm_weka_jvm

            background_tasks.create(
                asyncio.to_thread(
                    warm_weka_jvm,
                    java_home=_cfg.weka_java_home or "",
                    max_heap=_cfg.weka_jvm_max_heap,
                ),
                name="weka_jvm_warmup",
            )
        if _cfg.background_channel_monitor_enabled:
            background_tasks.create(
                _background_channel_monitor(), name="background_channel_monitor"
            )
        else:
            logger.info("background_channel_monitor_disabled")
        from app.core.config import get_settings as _gs2

        cfg_mon = _gs2()
        if (
            cfg_mon.platform_monitor_enabled
            and cfg_mon.platform_monitor_run_in_api
            and not cfg_mon.platform_monitor_worker_mode_resolved
        ):
            from app.services.monitoring.orchestrator import get_platform_monitor_orchestrator

            background_tasks.create(
                get_platform_monitor_orchestrator().start(),
                name="platform_monitor_orchestrator_start",
            )
            logger.info("platform_monitors_in_api_process")
        elif cfg_mon.platform_monitor_worker_mode_resolved:
            logger.info("platform_monitor_worker_mode_skip_api_orchestrator")
        if cfg_mon.platform_health_enabled:
            from app.services.platform_health.engine import get_platform_health_engine

            _ph = get_platform_health_engine()
            _ph.set_process_label("api")
            background_tasks.create(_ph.start(), name="platform_health_engine_start")
            logger.info("platform_health_engine_in_api")
        if _cfg.viewer_flow_enabled:
            from app.viewer_flow import get_viewer_flow_engine

            background_tasks.create(
                get_viewer_flow_engine().start(), name="viewer_flow_engine_start"
            )
            logger.info("viewer_flow_engine_in_api")
        if _cfg.event_consumers_in_api:
            from app.workers.pipeline_consumer import start_pipeline_consumer
            from app.workers.realtime_subscriber import start_realtime_subscriber

            await start_pipeline_consumer()
            await start_realtime_subscriber()
            logger.info("event_consumers_started_in_api")
        else:
            logger.info("event_consumers_delegated_to_worker")
        if _cfg.event_queue_enabled and _cfg.event_queue_worker_in_api:
            from app.infrastructure.cache.redis_client import redis_is_configured

            if redis_is_configured():
                background_tasks.create(
                    _run_embedded_arq_worker(_cfg),
                    name="arq_worker_in_api",
                )
                logger.info("arq_worker_running_in_api_process", max_jobs=min(_cfg.event_queue_max_jobs, 2))
            else:
                logger.warning("arq_worker_in_api_skipped", reason="redis_not_configured")
        if _cfg.prometheus_enabled:
            from app.events.metrics import event_pipeline_metrics_loop

            background_tasks.create(
                event_pipeline_metrics_loop(_cfg.event_metrics_refresh_seconds),
                name="event_pipeline_metrics",
            )
        live_intel_task = None
        if _cfg.live_intel_enabled and not _cfg.platform_monitor_worker_mode_resolved:
            from app.live_intel import get_live_intel_engine

            await get_live_intel_engine().start()
            logger.info("live_intel_sampler_in_api_process")
    except Exception as exc:
        logger.error(
            "database_startup_failed",
            error=str(exc),
            hint="Check DATABASE_URL in Render Environment (Neon pooler + sslmode=require)",
        )
        raise
    yield
    await background_tasks.close()
    if _cfg.platform_health_enabled:
        from app.services.platform_health.engine import get_platform_health_engine

        await get_platform_health_engine().stop()
    from app.services.monitoring.orchestrator import get_platform_monitor_orchestrator

    await get_platform_monitor_orchestrator().stop()
    if _cfg.live_intel_enabled:
        from app.live_intel import get_live_intel_engine

        await get_live_intel_engine().stop()
    from app.workers.pipeline_consumer import stop_pipeline_consumer
    from app.workers.realtime_subscriber import stop_realtime_subscriber

    await stop_pipeline_consumer()
    await stop_realtime_subscriber()
    from app.services.ai.openai_engine import close_openai_client

    await close_openai_client()
    await close_redis()
    await dispose_database()
    logger.info("application_shutdown")


app = FastAPI(
    title=settings.app_name,
    description="Enterprise Anti-Bot Security Platform for Streamers",
    version="1.0.0",
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None if settings.is_production else "/redoc",
    openapi_url=None if settings.is_production else "/openapi.json",
    default_response_class=ORJSONResponse,
    lifespan=lifespan,
)

if settings.is_production:
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=settings.trusted_hosts_list,
    )

app.add_middleware(CSRFMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(SecurityGatewayMiddleware)
app.add_middleware(RequestTimingMiddleware)

API_PREFIX = f"/api/{settings.app_api_version}"


@app.middleware("http")
async def reject_api_requests_while_database_unavailable(request: Request, call_next):
    if (
        request.url.path.startswith(API_PREFIX)
        and request.url.path != f"{API_PREFIX}/auth/csrf"
        and not getattr(request.app.state, "database_ready", True)
    ):
        return JSONResponse(
            status_code=503,
            content={
                "error": "DATABASE_UNAVAILABLE",
                "message": "La base de datos no está disponible temporalmente.",
            },
            headers={"Retry-After": "60"},
        )
    return await call_next(request)


app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(mfa.router, prefix=API_PREFIX)
app.include_router(twitch_integration.router, prefix=API_PREFIX)
app.include_router(twitch_chat_bot.router, prefix=API_PREFIX)
app.include_router(kick_integration.router, prefix=API_PREFIX)
app.include_router(kick_bot.router, prefix=API_PREFIX)
app.include_router(youtube_integration.router, prefix=API_PREFIX)
app.include_router(tiktok_integration.router, prefix=API_PREFIX)
app.include_router(users.router, prefix=API_PREFIX)
app.include_router(streams.router, prefix=API_PREFIX)
app.include_router(widget.router, prefix=API_PREFIX)
app.include_router(attacks.router, prefix=API_PREFIX)
app.include_router(detection.router, prefix=API_PREFIX)
app.include_router(security.router, prefix=API_PREFIX)
app.include_router(enterprise.router, prefix=API_PREFIX)
app.include_router(soc.router, prefix=API_PREFIX)
app.include_router(incident_management.router, prefix=API_PREFIX)
app.include_router(ai_intel.router, prefix=API_PREFIX)
app.include_router(weka_ml.router, prefix=API_PREFIX)
app.include_router(threat_intel.router, prefix=API_PREFIX)
app.include_router(streaming_intelligence.router, prefix=API_PREFIX)
app.include_router(live_intelligence.router, prefix=API_PREFIX)
app.include_router(powerbi_analytics.router, prefix=API_PREFIX)
app.include_router(twitchbots_soc.router, prefix=API_PREFIX)
app.include_router(bot_registry.router, prefix=API_PREFIX)
app.include_router(streaming_defense.router, prefix=API_PREFIX)
app.include_router(platform_health.router, prefix=API_PREFIX)
app.include_router(viewer_flow.router, prefix=API_PREFIX)
app.include_router(operations_research.router, prefix=API_PREFIX)
app.include_router(events_pipeline.router, prefix=API_PREFIX)
app.include_router(ai_insights.router, prefix=API_PREFIX)
app.include_router(assistant.router, prefix=API_PREFIX)
app.include_router(webhooks.router, prefix=API_PREFIX)
app.include_router(webhooks.legacy_kick_router, prefix=API_PREFIX)
app.include_router(ws_routes.router)


@app.exception_handler(StreamShieldError)
async def streamshield_exception_handler(request: Request, exc: StreamShieldError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.code, "message": exc.message},
    )


@app.exception_handler(RequestValidationError)
async def request_validation_exception_handler(request: Request, exc: RequestValidationError):
    # Never echo submitted values: validation input may contain credentials or tokens.
    details = [
        {
            "loc": list(error.get("loc", ())),
            "msg": "Invalid value",
            "type": error.get("type", "value_error"),
        }
        for error in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "error": "VALIDATION_ERROR",
            "message": "Request validation failed",
            "detail": details,
        },
    )


@app.exception_handler(SQLAlchemyError)
async def database_exception_handler(request: Request, exc: SQLAlchemyError):
    logger.error(
        "database_request_failed",
        path=request.url.path,
        error_type=type(exc).__name__,
    )
    return JSONResponse(
        status_code=503,
        content={
            "error": "DATABASE_UNAVAILABLE",
            "message": "El servicio de base de datos no está disponible temporalmente.",
        },
        headers={"Retry-After": "5"},
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    message = detail if isinstance(detail, str) else "Request failed"
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": "HTTP_ERROR", "message": message, "detail": detail},
        headers=exc.headers,
    )


@app.get("/health")
async def health():
    return {"status": "healthy", "service": settings.app_name, "version": "1.0.0"}


@app.get("/readyz")
async def readiness(request: Request):
    """Database readiness; Redis is optional and has a local rate-limit fallback."""
    if not getattr(request.app.state, "database_ready", True):
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "dependency": "database"},
            headers={"Retry-After": "60"},
        )
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception:
        logger.warning("readiness_check_failed", dependency="database")
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "dependency": "database"},
        )
    return {"status": "ready"}


@app.get("/metrics")
async def metrics():
    if not settings.prometheus_enabled:
        return Response(status_code=404)
    return Response(content=generate_latest(), media_type="text/plain")


@app.get("/")
async def root():
    return {
        "service": settings.app_name,
        "version": "1.0.0",
        "docs": "/docs",
        "api": API_PREFIX,
    }


# CORS rodea la aplicación completa para que también se aplique a respuestas
# de error generadas por el middleware de excepciones de Starlette.
app = CORSMiddleware(
    app=app,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Stream-Key"],
    expose_headers=[
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-Response-Time",
        "Retry-After",
    ],
    max_age=3600,
)
