"""Single shared root workspace for trusted, private LAN installations."""

import json
import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from alice_api.config import get_settings


def require_lan_root_sync() -> None:
    if not get_settings().alice_lan_root_sync:
        raise HTTPException(status_code=404, detail="局域网共享空间未启用。")


router = APIRouter(
    prefix="/api/v1/lan-sync", tags=["lan-sync"], dependencies=[Depends(require_lan_root_sync)]
)


class SnapshotWrite(BaseModel):
    expected_revision: int = Field(ge=0)
    backup: dict[str, Any]


def _connect() -> sqlite3.Connection:
    connection = sqlite3.connect(get_settings().alice_cloud_db_path, timeout=10)
    connection.execute(
        "CREATE TABLE IF NOT EXISTS lan_snapshot ("
        "id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, backup_json TEXT NOT NULL)"
    )
    return connection


@router.get("/snapshot")
def get_snapshot() -> dict[str, Any]:
    with _connect() as connection:
        row = connection.execute(
            "SELECT revision,backup_json FROM lan_snapshot WHERE id=1"
        ).fetchone()
    return {"revision": row[0] if row else 0, "backup": json.loads(row[1]) if row else None}


@router.put("/snapshot")
def put_snapshot(payload: SnapshotWrite) -> dict[str, int]:
    backup = payload.backup
    expected_tables = (
        "tasks", "calendarBlocks", "executionRecords", "messages", "proposals",
        "notes", "reminderReceipts", "recurrencePlans", "preferences",
    )
    if backup.get("schemaVersion") != 9 or any(
        not isinstance(backup.get(table), list) for table in expected_tables
    ):
        raise HTTPException(status_code=400, detail="同步数据格式不受支持。")
    encoded = json.dumps(backup, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="同步数据超过 10 MB。")
    with _connect() as connection:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute(
            "SELECT revision FROM lan_snapshot WHERE id=1"
        ).fetchone()
        current = row[0] if row else 0
        if current != payload.expected_revision:
            raise HTTPException(status_code=409, detail="共享数据已被另一台设备更新，请重新同步。")
        revision = current + 1
        connection.execute(
            "INSERT INTO lan_snapshot(id,revision,backup_json) VALUES(1,?,?) "
            "ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,"
            "backup_json=excluded.backup_json",
            (revision, encoded),
        )
    return {"revision": revision}
