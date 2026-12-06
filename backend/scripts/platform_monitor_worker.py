#!/usr/bin/env python3
"""
Worker dedicado: monitores Kick / YouTube / TikTok (Render background worker).

No expone HTTP. Menor RAM que el API (sin Weka JVM ni IRC Twitch).
"""
from __future__ import annotations

import asyncio
import signal
import sys

from app.core.config import get_settings, invalidate_settings_cache
from app.core.logging import setup_logging, get_logger
from app.core.startup import run_startup_checks
from app.infrastructure.database.init_db import init_database
from app.infrastructure.database.migrations import run_startup_migrations
from app.infrastructure.database.session import dispose_database, engine
from app.infrastructure.cache.redis_client import (
    close_redis,
    create_arq_pool,
    redis_is_configured,
)
from app.services.monitoring.orchestrator import get_platform_monitor_orchestrator

logger = get_logger(__name__)
_shutdown = asyncio.Event()


def _handle_signal(*_args) -> None:
    _shutdown.set()


async def run_worker() -> None:
    invalidate_settings_cache()
    settings = get_settings()
    setup_logging(settings.app_debug)
    run_startup_checks()

    logger.info(
        "platform_monitor_worker_starting",
        max_streams=settings.platform_monitor_max_streams,
    )

    await init_database(engine)
    await run_startup_migrations(engine)

    if settings.mongodb_uri:
        from app.infrastructure.mongodb.startup import ensure_all_mongo_indexes_safe

        await ensure_all_mongo_indexes_safe()

    orch = get_platform_monitor_orchestrator()
    await orch.start()

    # Durable Redis Streams and pub/sub consumers run only in this persistent worker.
    from app.workers.pipeline_consumer import start_pipeline_consumer, stop_pipeline_consumer
    from app.workers.realtime_subscriber import start_realtime_subscriber, stop_realtime_subscriber

    await start_pipeline_consumer()
    await start_realtime_subscriber()
    logger.info("event_consumers_started_in_worker")

    if settings.platform_health_enabled:
        from app.services.platform_health.engine import get_platform_health_engine

        he = get_platform_health_engine()
        he.set_process_label("worker")
        await he.start()
        logger.info("platform_health_engine_in_worker")
    if settings.viewer_flow_enabled:
        from app.viewer_flow import get_viewer_flow_engine

        await get_viewer_flow_engine().start()
        logger.info("viewer_flow_engine_in_worker")

    if settings.live_intel_enabled:
        from app.live_intel import get_live_intel_engine

        await get_live_intel_engine().start()
        logger.info("live_intel_sampler_in_worker")

    # ARQ uses the native Redis protocol; Upstash REST credentials only cover
    # RedisCache operations and cannot be used as an ARQ connection URL.
    arq_task = None
    arq_worker = None
    if redis_is_configured():
        from arq.worker import create_worker
        from app.workers.arq_worker import WorkerSettings

        redis_pool = await create_arq_pool()
        arq_worker = create_worker(WorkerSettings, redis_pool=redis_pool)
        arq_task = asyncio.create_task(arq_worker.main())
        logger.info("arq_worker_started_in_background")
    else:
        logger.warning("arq_worker_not_started", reason="native REDIS_URL is not configured")

    await _shutdown.wait()

    logger.info("platform_monitor_worker_shutting_down")
    await stop_pipeline_consumer()
    await stop_realtime_subscriber()
    # Cancel arq task
    if arq_task:
        arq_task.cancel()
        try:
            await arq_task
        except asyncio.CancelledError:
            pass
    if arq_worker:
        await arq_worker.close()
    if settings.platform_health_enabled:
        from app.services.platform_health.engine import get_platform_health_engine

        await get_platform_health_engine().stop()
    if settings.viewer_flow_enabled:
        from app.viewer_flow import get_viewer_flow_engine

        await get_viewer_flow_engine().stop()
    await orch.stop()
    if settings.live_intel_enabled:
        from app.live_intel import get_live_intel_engine

        await get_live_intel_engine().stop()
    await close_redis()
    await dispose_database()


async def _run_with_signal_handlers() -> None:
    # Register handlers on the same event loop that runs the worker. Registering
    # them on a separate loop before asyncio.run() leaves SIGTERM unhandled.
    if sys.platform != "win32":
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGTERM, signal.SIGINT):
            try:
                loop.add_signal_handler(sig, _handle_signal)
            except (NotImplementedError, RuntimeError):
                pass
    await run_worker()


def main() -> None:
    try:
        asyncio.run(_run_with_signal_handlers())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
