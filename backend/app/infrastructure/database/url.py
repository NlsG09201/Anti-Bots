import re
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse


def prepare_asyncpg_url(database_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize PostgreSQL URLs for SQLAlchemy's asyncpg driver.

    Vercel's serverless backend uses create_async_engine, so sync dialects
    such as psycopg2 must never be selected from DATABASE_URL.
    """
    normalized_url = database_url.strip()
    if normalized_url.startswith("postgres://"):
        normalized_url = "postgresql+asyncpg://" + normalized_url[len("postgres://"):]
    elif normalized_url.startswith("postgresql://"):
        normalized_url = "postgresql+asyncpg://" + normalized_url[len("postgresql://"):]
    elif normalized_url.startswith("postgresql+psycopg2://"):
        normalized_url = "postgresql+asyncpg://" + normalized_url[len("postgresql+psycopg2://"):]
    elif normalized_url.startswith("postgresql+psycopg://"):
        normalized_url = "postgresql+asyncpg://" + normalized_url[len("postgresql+psycopg://"):]

    if not normalized_url.startswith("postgresql+asyncpg://"):
        return normalized_url, {}

    parsed = urlparse(normalized_url)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    connect_args: dict[str, Any] = {}

    sslmode = query.pop("sslmode", None)
    if sslmode in ("require", "verify-full", "verify-ca"):
        connect_args["ssl"] = True
    query.pop("channel_binding", None)

    clean_query = urlencode(query)
    clean_url = urlunparse(parsed._replace(query=clean_query))
    clean_url = re.sub(r"\\?$", "", clean_url)

    return clean_url, connect_args
