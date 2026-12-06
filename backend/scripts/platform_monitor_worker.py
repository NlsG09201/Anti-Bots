#!/usr/bin/env python3
"""
Dedicated background worker for platform monitoring and queued events.
It waits and retries when Neon is temporarily unavailable instead of crash-looping.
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


async def _wait_for_database() -> None:
    """Retry database startup at a low rate during Neon quota or availability incidents."""
    while not _shutdown.is_set():
        try:
            await init_database(engine, max_attempts=1)
            await run_startup_migrations(engine)
            logger.info("worker_database_ready")
            return
        except Exception as exc:
            logger.warning(
                "worker_database_unavailable_retrying",
                error_type=type(exc).__name__,
                retry_seconds=60,
            )
            try:
                await dispose_database()
            except Exception:
                pass
            try:
                await asyncio.wait_for(_shutdown.wait(), timeout=60)
            except asyncio.TimeoutError:
                continue
    raise asyncio.CancelledError


async def run_worker() -> None:
    invalidate_settings_cache()
    settings = get_settings()
    setup_logging(settings.app_debug)
    run_startup_checks()

    logger.info(
        "platform_monitor_worker_starting",
        max_streams=settings.platform_monitor_max_streams,
    )

    await _wait_for_database()

    if settings.mongodb_uri:
        from app.infrastructure.mongodb.startup import ensure_all_mongo_indexes_safe

        await ensure_all_mongo_indexes_safe()

    orch = get_platform_monitor_orchestrator()
    await orch.start()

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


def main() -> None:
    if sys.platform != "win32":
        loop = asyncio.new_event_loop()
        for sig in (signal.SIGTERM, signal.SIGINT):
            try:
                loop.add_signal_handler(sig, _handle_signal)
            except NotImplementedError:
                pass
    try:
        asyncio.run(run_worker())
    except KeyboardInterrupt:
        pass
    except asyncio.CancelledError:
        pass


if __name__ == "__main__":
    main()
