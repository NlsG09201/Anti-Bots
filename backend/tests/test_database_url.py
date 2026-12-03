from app.infrastructure.database.url import prepare_asyncpg_url


def test_plain_postgresql_url_uses_asyncpg_and_maps_sslmode():
    url, connect_args = prepare_asyncpg_url(
        "postgresql://user:pass@host/db?sslmode=require&channel_binding=require"
    )

    assert url == "postgresql+asyncpg://user:pass@host/db"
    assert connect_args == {"ssl": True}


def test_psycopg2_url_is_normalized_to_asyncpg():
    url, connect_args = prepare_asyncpg_url(
        "postgresql+psycopg2://user:pass@host/db"
    )

    assert url == "postgresql+asyncpg://user:pass@host/db"
    assert connect_args == {}


def test_postgres_legacy_scheme_is_normalized_to_asyncpg():
    url, connect_args = prepare_asyncpg_url("postgres://user:pass@host/db")

    assert url == "postgresql+asyncpg://user:pass@host/db"
    assert connect_args == {}


def test_non_postgresql_url_is_unchanged():
    url, connect_args = prepare_asyncpg_url("sqlite+aiosqlite:///./test.db")

    assert url == "sqlite+aiosqlite:///./test.db"
    assert connect_args == {}
