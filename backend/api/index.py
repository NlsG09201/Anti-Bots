"""Vercel Python Functions entrypoint for the StreamShield FastAPI app."""

from app.main import app


class StripVercelEntrypointPrefix:
    """Restore the original FastAPI path after Vercel's internal rewrite."""

    def __init__(self, application):
        self.application = application

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            prefix = "/api/index"
            path = scope.get("path", "")
            if path == prefix or path.startswith(prefix + "/"):
                rewritten = path[len(prefix):] or "/"
                scope = dict(scope)
                scope["path"] = rewritten
                raw_path = scope.get("raw_path")
                if raw_path and raw_path.startswith(prefix.encode("ascii")):
                    raw_path = raw_path[len(prefix):] or b"/"
                    scope["raw_path"] = raw_path
        await self.application(scope, receive, send)


# Vercel rewrites /<original-path> to /api/index/<original-path>.
# Strip only the internal function prefix so FastAPI sees /, /health, /api/v1/..., and /ws/live.
app.add_middleware(StripVercelEntrypointPrefix)
