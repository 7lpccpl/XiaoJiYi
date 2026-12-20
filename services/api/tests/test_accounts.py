from pathlib import Path

from fastapi.testclient import TestClient
from pytest import MonkeyPatch

from alice_api.accounts import AccountStore, AuthenticationError
from alice_api.config import get_settings
from alice_api.main import app


def backup(title: str) -> dict[str, object]:
    return {
        "schemaVersion": 9,
        "exportedAt": "2026-10-14T00:00:00Z",
        "tasks": [{"id": "task-1", "title": title}],
        "calendarBlocks": [],
        "executionRecords": [],
        "messages": [],
        "proposals": [],
        "notes": [],
        "reminderReceipts": [],
        "recurrencePlans": [],
        "preferences": [],
    }


def register(client: TestClient, store: AccountStore, username: str) -> str:
    result = client.post(
        "/api/v1/account/register",
        json={
            "username": username,
            "password": "correct horse battery staple",
            "invite": store.issue_invite(),
            "device_name": "test phone",
            "client": "android",
        },
    )
    assert result.status_code == 200, result.text
    return str(result.json()["token"])


def test_invite_login_devices_and_revocation(tmp_path: Path) -> None:
    with TestClient(app) as client:
        store = AccountStore(tmp_path / "accounts.sqlite3")
        app.state.account_store = store
        invite = store.issue_invite()
        first = client.post(
            "/api/v1/account/register",
            json={
                "username": "Alice",
                "password": "correct horse battery staple",
                "invite": invite,
                "device_name": "desktop",
                "client": "android",
            },
        )
        assert first.status_code == 200
        assert (
            client.post(
                "/api/v1/account/register",
                json={
                    "username": "another",
                    "password": "correct horse battery staple",
                    "invite": invite,
                    "client": "android",
                },
            ).status_code
            == 400
        )
        token = first.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}
        me = client.get("/api/v1/account/me", headers=headers)
        assert me.json()["username"] == "alice"
        assert len(client.get("/api/v1/account/devices", headers=headers).json()["devices"]) == 1
        second = client.post(
            "/api/v1/account/login",
            json={
                "username": "alice",
                "password": "correct horse battery staple",
                "device_name": "phone",
                "client": "android",
            },
        )
        assert second.status_code == 200
        assert (
            client.delete(
                f"/api/v1/account/devices/{me.json()['session_id']}",
                headers={"Authorization": f"Bearer {second.json()['token']}"},
            ).status_code
            == 200
        )
        assert client.get("/api/v1/account/me", headers=headers).status_code == 401


def test_snapshot_is_account_scoped_and_revision_guarded(tmp_path: Path) -> None:
    with TestClient(app) as client:
        store = AccountStore(tmp_path / "accounts.sqlite3")
        app.state.account_store = store
        alice = {"Authorization": f"Bearer {register(client, store, 'alice')}"}
        bob = {"Authorization": f"Bearer {register(client, store, 'bob')}"}
        assert client.get("/api/v1/account/snapshot", headers=alice).json() == {
            "revision": 0,
            "backup": None,
        }
        first = client.put(
            "/api/v1/account/snapshot",
            headers=alice,
            json={
                "expected_revision": 0,
                "backup": backup("Alice 的任务"),
            },
        )
        assert first.status_code == 200
        assert first.json()["revision"] == 1
        assert client.get("/api/v1/account/snapshot", headers=bob).json()["backup"] is None
        assert (
            client.put(
                "/api/v1/account/snapshot",
                headers=alice,
                json={
                    "expected_revision": 0,
                    "backup": backup("覆盖"),
                },
            ).status_code
            == 409
        )
        assert (
            client.get("/api/v1/account/snapshot", headers=alice).json()["backup"]["tasks"][0][
                "title"
            ]
            == "Alice 的任务"
        )


def test_wrong_password_counts_and_locks(tmp_path: Path) -> None:
    store = AccountStore(tmp_path / "accounts.sqlite3")
    store.register("alice", "correct horse battery staple", store.issue_invite(), "desktop")
    for _ in range(5):
        try:
            store.login("alice", "not the right password", "phone")
        except AuthenticationError:
            pass
        else:
            raise AssertionError("wrong password was accepted")
    try:
        store.login("alice", "correct horse battery staple", "phone")
    except AuthenticationError:
        pass
    else:
        raise AssertionError("locked account was accepted")


def test_private_mode_protects_model_api_and_web_cookie(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    monkeypatch.setenv("ALICE_REQUIRE_ACCOUNT", "true")
    get_settings.cache_clear()
    try:
        with TestClient(app, base_url="http://127.0.0.1:8000") as client:
            store = AccountStore(tmp_path / "accounts.sqlite3")
            app.state.account_store = store
            message = {"message": "明天下午三点复习 30 分钟"}
            assert client.post("/api/v1/assistant/respond", json=message).status_code == 403
            registered = client.post(
                "/api/v1/account/register",
                headers={"Origin": "http://127.0.0.1:5173"},
                json={
                    "username": "alice", "password": "correct horse battery staple",
                    "invite": store.issue_invite(), "client": "web",
                },
            )
            assert registered.status_code == 200
            assert registered.json()["token"] == ""
            assert "HttpOnly" in registered.headers["set-cookie"]
            assert client.get("/api/v1/account/me").status_code == 200
            assert client.post(
                "/api/v1/assistant/respond", json=message,
                headers={"Origin": "http://127.0.0.1:5173"},
            ).status_code == 200
            assert client.post(
                "/api/v1/assistant/respond", json=message,
                headers={"Origin": "https://attacker.example"},
            ).status_code == 403
    finally:
        monkeypatch.delenv("ALICE_REQUIRE_ACCOUNT", raising=False)
        get_settings.cache_clear()


def test_database_backup_refuses_overwrite(tmp_path: Path) -> None:
    store = AccountStore(tmp_path / "accounts.sqlite3")
    store.register("alice", "correct horse battery staple", store.issue_invite(), "desktop")
    target = tmp_path / "backup.sqlite3"
    store.backup_to(target)
    assert AccountStore(target).get_snapshot("missing") == (0, None)
    try:
        store.backup_to(target)
    except Exception as exc:
        assert "已存在" in str(exc)
    else:
        raise AssertionError("existing backup was overwritten")
