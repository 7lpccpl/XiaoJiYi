from pathlib import Path
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pytest import MonkeyPatch

import alice_api.local_sync_api as local_sync_api


def valid_backup() -> dict[str, object]:
    return {
        "schemaVersion": 9,
        "exportedAt": "2026-10-18T00:00:00Z",
        "tasks": [], "calendarBlocks": [], "executionRecords": [], "messages": [],
        "proposals": [], "notes": [], "reminderReceipts": [],
        "recurrencePlans": [], "preferences": [],
    }


def client_for(path: Path, monkeypatch: MonkeyPatch, enabled: bool = True) -> TestClient:
    monkeypatch.setattr(
        local_sync_api,
        "get_settings",
        lambda: SimpleNamespace(alice_lan_root_sync=enabled, alice_cloud_db_path=str(path)),
    )
    app = FastAPI()
    app.include_router(local_sync_api.router)
    return TestClient(app)


def test_shared_snapshot_requires_explicit_lan_mode(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    with client_for(tmp_path / "shared.sqlite3", monkeypatch, enabled=False) as client:
        assert client.get("/api/v1/lan-sync/snapshot").status_code == 404


def test_shared_snapshot_is_single_revisioned_workspace(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    with client_for(tmp_path / "shared.sqlite3", monkeypatch) as client:
        assert client.get("/api/v1/lan-sync/snapshot").json() == {
            "revision": 0, "backup": None,
        }
        saved = client.put("/api/v1/lan-sync/snapshot", json={
            "expected_revision": 0, "backup": valid_backup(),
        })
        assert saved.status_code == 200
        assert saved.json() == {"revision": 1}
        assert client.get("/api/v1/lan-sync/snapshot").json()["revision"] == 1
        stale = client.put("/api/v1/lan-sync/snapshot", json={
            "expected_revision": 0, "backup": valid_backup(),
        })
        assert stale.status_code == 409


def test_shared_snapshot_rejects_unsupported_or_oversize_backups(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    with client_for(tmp_path / "shared.sqlite3", monkeypatch) as client:
        assert client.put("/api/v1/lan-sync/snapshot", json={
            "expected_revision": 0, "backup": {"schemaVersion": 8},
        }).status_code == 400
        oversized = valid_backup()
        oversized["messages"] = ["x" * (10 * 1024 * 1024)]
        assert client.put("/api/v1/lan-sync/snapshot", json={
            "expected_revision": 0, "backup": oversized,
        }).status_code == 413
