"""Private account and snapshot storage for the small self-hosted Alice service.

The snapshot is intentionally readable by the server. Each account owns one
versioned backup; a stale writer cannot silently overwrite another device.
"""

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import sys
import time
import uuid
from pathlib import Path
from typing import Any


class AccountError(Exception):
    pass


class AuthenticationError(AccountError):
    pass


class RevisionConflict(AccountError):
    pass


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024 * 1024
    )
    return (
        f"scrypt$32768$8$3${base64.b64encode(salt).decode()}${base64.b64encode(derived).decode()}"
    )


def _verify_password(password: str, encoded: str) -> bool:
    try:
        name, n, r, p, salt, expected = encoded.split("$")
        if name != "scrypt":
            return False
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=base64.b64decode(salt),
            n=int(n),
            r=int(r),
            p=int(p),
            maxmem=64 * 1024 * 1024,
        )
        return hmac.compare_digest(derived, base64.b64decode(expected))
    except (ValueError, TypeError):
        return False


class AccountStore:
    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.executescript("""
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
                    failed_count INTEGER NOT NULL DEFAULT 0,
                    locked_until INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS invites (
                    code_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL,
                    used_at INTEGER
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
                    token_hash TEXT UNIQUE NOT NULL, device_name TEXT NOT NULL,
                    created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL,
                    expires_at INTEGER NOT NULL, revoked_at INTEGER
                );
                CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
                CREATE TABLE IF NOT EXISTS snapshots (
                    user_id TEXT PRIMARY KEY REFERENCES users(id),
                    revision INTEGER NOT NULL, backup_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                );
            """)

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")
        return connection

    def issue_invite(self) -> str:
        code = secrets.token_urlsafe(24)
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO invites(code_hash, created_at) VALUES(?, ?)",
                (_digest(code), int(time.time())),
            )
        return code

    def backup_to(self, destination: str | Path) -> None:
        target = Path(destination)
        if target.exists():
            raise AccountError("备份文件已存在；请选择新文件名，避免覆盖旧备份。")
        target.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as source, sqlite3.connect(target) as backup:
            source.backup(backup)
        os.chmod(target, 0o600)

    def register(
        self, username: str, password: str, invite: str, device_name: str
    ) -> tuple[str, str]:
        normalized = username.strip().casefold()
        if (
            not (3 <= len(normalized) <= 40)
            or not normalized.isascii()
            or not all(char.isalnum() or char in "-_" for char in normalized)
        ):
            raise AccountError("用户名需为 3–40 位英文字母、数字、- 或 _。")
        if not (12 <= len(password) <= 128):
            raise AccountError("密码需为 12–128 个字符。")
        now = int(time.time())
        user_id = str(uuid.uuid4())
        encoded = _password_hash(password)
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            invitation = connection.execute(
                "SELECT used_at FROM invites WHERE code_hash=?", (_digest(invite),)
            ).fetchone()
            if invitation is None or invitation["used_at"] is not None:
                raise AccountError("邀请码无效或已使用。")
            try:
                connection.execute(
                    "INSERT INTO users(id, username, password_hash, created_at) VALUES(?,?,?,?)",
                    (user_id, normalized, encoded, now),
                )
            except sqlite3.IntegrityError as exc:
                raise AccountError("用户名已存在。") from exc
            connection.execute(
                "UPDATE invites SET used_at=? WHERE code_hash=?", (now, _digest(invite))
            )
            token = self._create_session(connection, user_id, device_name, now)
        return user_id, token

    def _create_session(
        self, connection: sqlite3.Connection, user_id: str, device_name: str, now: int
    ) -> str:
        token = secrets.token_urlsafe(32)
        connection.execute(
            "INSERT INTO sessions("
            "id,user_id,token_hash,device_name,created_at,last_seen,expires_at) "
            "VALUES(?,?,?,?,?,?,?)",
            (
                str(uuid.uuid4()),
                user_id,
                _digest(token),
                device_name[:80],
                now,
                now,
                now + 30 * 86400,
            ),
        )
        return token

    def login(self, username: str, password: str, device_name: str) -> tuple[str, str]:
        normalized = username.strip().casefold()
        now = int(time.time())
        denied = False
        authenticated: tuple[str, str] | None = None
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            user = connection.execute(
                "SELECT * FROM users WHERE username=?", (normalized,)
            ).fetchone()
            if user is None or user["locked_until"] > now:
                raise AuthenticationError("账号或密码不正确，或登录暂时受限。")
            if not _verify_password(password, user["password_hash"]):
                failures = user["failed_count"] + 1
                connection.execute(
                    "UPDATE users SET failed_count=?, locked_until=? WHERE id=?",
                    (failures, now + 900 if failures >= 5 else 0, user["id"]),
                )
                denied = True
            else:
                connection.execute(
                    "UPDATE users SET failed_count=0, locked_until=0 WHERE id=?", (user["id"],)
                )
                authenticated = (
                    user["id"],
                    self._create_session(connection, user["id"], device_name, now),
                )
        if denied or authenticated is None:
            raise AuthenticationError("账号或密码不正确，或登录暂时受限。")
        return authenticated

    def authenticate(self, token: str) -> dict[str, str]:
        if not token:
            raise AuthenticationError("请先登录。")
        now = int(time.time())
        with self._connect() as connection:
            row = connection.execute(
                "SELECT sessions.id AS session_id, users.id AS user_id, users.username "
                "FROM sessions JOIN users ON users.id=sessions.user_id "
                "WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?",
                (_digest(token), now),
            ).fetchone()
            if row is None:
                raise AuthenticationError("登录已失效，请重新登录。")
            connection.execute(
                "UPDATE sessions SET last_seen=? WHERE id=?", (now, row["session_id"])
            )
            return {
                "id": row["user_id"],
                "username": row["username"],
                "session_id": row["session_id"],
            }

    def list_devices(self, user_id: str) -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id,device_name,created_at,last_seen,expires_at FROM sessions "
                "WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC",
                (user_id, int(time.time())),
            ).fetchall()
            return [dict(row) for row in rows]

    def revoke(self, user_id: str, session_id: str) -> bool:
        with self._connect() as connection:
            result = connection.execute(
                "UPDATE sessions SET revoked_at=? WHERE user_id=? AND id=? AND revoked_at IS NULL",
                (int(time.time()), user_id, session_id),
            )
            return result.rowcount > 0

    def get_snapshot(self, user_id: str) -> tuple[int, dict[str, Any] | None]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT revision,backup_json FROM snapshots WHERE user_id=?", (user_id,)
            ).fetchone()
            return (row["revision"], json.loads(row["backup_json"])) if row else (0, None)

    def put_snapshot(self, user_id: str, expected_revision: int, backup: dict[str, Any]) -> int:
        encoded = json.dumps(backup, ensure_ascii=False, separators=(",", ":"))
        if len(encoded.encode("utf-8")) > 10 * 1024 * 1024:
            raise AccountError("同步数据超过 10 MB，请先联系管理员扩容。")
        if backup.get("schemaVersion") != 9 or any(
            not isinstance(backup.get(key), list)
            for key in (
                "tasks",
                "calendarBlocks",
                "executionRecords",
                "messages",
                "proposals",
                "notes",
                "reminderReceipts",
                "recurrencePlans",
                "preferences",
            )
        ):
            raise AccountError("同步数据格式不受支持。")
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT revision FROM snapshots WHERE user_id=?", (user_id,)
            ).fetchone()
            current = row["revision"] if row else 0
            if current != expected_revision:
                raise RevisionConflict("云端数据已由另一台设备更新，请重新合并。")
            revision = current + 1
            connection.execute(
                "INSERT INTO snapshots(user_id,revision,backup_json,updated_at) VALUES(?,?,?,?) "
                "ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,"
                "backup_json=excluded.backup_json,updated_at=excluded.updated_at",
                (user_id, revision, encoded, int(time.time())),
            )
            return revision


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == "invite":
        print(AccountStore(sys.argv[2]).issue_invite())
    elif len(sys.argv) == 4 and sys.argv[1] == "backup":
        AccountStore(sys.argv[2]).backup_to(sys.argv[3])
        print("备份已创建。请将其加密并保存在服务器外，再验证恢复。")
    else:
        raise SystemExit(
            "Usage: python -m alice_api.accounts invite DB_PATH | "
            "backup DB_PATH NEW_BACKUP_PATH"
        )


if __name__ == "__main__":
    main()
