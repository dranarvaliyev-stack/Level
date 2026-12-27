"""Connection pool and a small, ordered migration runner."""
from __future__ import annotations

from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import settings

pool: AsyncConnectionPool | None = None
MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


async def open_pool() -> AsyncConnectionPool:
    global pool
    if pool is None:
        pool = AsyncConnectionPool(settings().database_url, min_size=1, max_size=10, open=False, kwargs={"row_factory": dict_row})
        await pool.open(wait=True, timeout=15)
    return pool


async def close_pool() -> None:
    global pool
    if pool is not None:
        await pool.close()
        pool = None


async def migrate() -> list[str]:
    p = await open_pool()
    done: list[str] = []
    async with p.connection() as c:
        await c.execute("SELECT pg_advisory_xact_lock(727401)")  # two workers must not migrate at once
        await c.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())")
        have = {r["name"] for r in await (await c.execute("SELECT name FROM schema_migrations")).fetchall()}
        for f in sorted(MIGRATIONS.glob("*.sql")):
            if f.name not in have:
                await c.execute(f.read_text(encoding="utf-8"))
                await c.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
                done.append(f.name)
    return done


async def rows(sql: str, args: tuple | dict = ()) -> list[dict]:
    p = await open_pool()
    async with p.connection() as c:
        return await (await c.execute(sql, args)).fetchall()


async def row(sql: str, args: tuple | dict = ()) -> dict | None:
    r = await rows(sql, args)
    return r[0] if r else None
