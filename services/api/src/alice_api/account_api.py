"""Account, device, and whole-backup sync endpoints.

The cloud accepts only a user's own snapshot and uses optimistic revisions.
It never accepts a user id from the client for data access.
"""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field

from alice_api.accounts import AccountError, AccountStore, AuthenticationError, RevisionConflict
from alice_api.config import get_settings

router = APIRouter(prefix="/api/v1/account", tags=["account"])


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=12, max_length=128)
    device_name: str = Field(default="小记忆设备", min_length=1, max_length=80)
    client: Literal["web", "android"] = "web"
    invite: str | None = None


class SnapshotWrite(BaseModel):
    expected_revision: int = Field(ge=0)
    backup: dict[str, Any]


def _store(request: Request) -> AccountStore:
    return request.app.state.account_store  # type: ignore[no-any-return]


def _error(exc: AccountError) -> HTTPException:
    if isinstance(exc, AuthenticationError):
        return HTTPException(status_code=401, detail=str(exc))
    if isinstance(exc, RevisionConflict):
        return HTTPException(status_code=409, detail=str(exc))
    return HTTPException(status_code=400, detail=str(exc))


def _set_session_cookie(request: Request, response: Response, token: str) -> None:
    # The only HTTP exception is loopback development. Public deployments need HTTPS.
    loopback = request.url.hostname in {"localhost", "127.0.0.1"}
    response.set_cookie(
        "__Host-alice-session" if not loopback else "alice-dev-session",
        token,
        max_age=30 * 86400,
        secure=not loopback,
        httponly=True,
        samesite="strict",
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie("__Host-alice-session", path="/")
    response.delete_cookie("alice-dev-session", path="/")


def _check_origin(request: Request) -> None:
    origin = request.headers.get("origin", "")
    if origin not in get_settings().cors_origins and origin != str(request.base_url).rstrip("/"):
        raise HTTPException(status_code=403, detail="请求来源未获准。")


def current_user(
    request: Request, authorization: str | None = Header(default=None)
) -> dict[str, str]:
    token = ""
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:]
    else:
        token = request.cookies.get("__Host-alice-session") or request.cookies.get(
            "alice-dev-session", ""
        )
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            _check_origin(request)
    try:
        return _store(request).authenticate(token)
    except AccountError as exc:
        raise _error(exc) from exc


def require_cloud_account(
    request: Request, authorization: str | None = Header(default=None)
) -> None:
    if get_settings().alice_require_account:
        current_user(request, authorization)


CurrentUser = Annotated[dict[str, str], Depends(current_user)]


@router.post("/register")
def register(payload: Credentials, request: Request, response: Response) -> dict[str, str]:
    if payload.client == "web":
        _check_origin(request)
    if not payload.invite:
        raise HTTPException(status_code=400, detail="需要一次性邀请码。")
    try:
        user_id, token = _store(request).register(
            payload.username, payload.password, payload.invite, payload.device_name
        )
    except AccountError as exc:
        raise _error(exc) from exc
    if payload.client == "web":
        _set_session_cookie(request, response, token)
    return {
        "user_id": user_id,
        "username": payload.username.strip().casefold(),
        "token": token if payload.client == "android" else "",
    }


@router.post("/login")
def login(payload: Credentials, request: Request, response: Response) -> dict[str, str]:
    if payload.client == "web":
        _check_origin(request)
    try:
        user_id, token = _store(request).login(
            payload.username, payload.password, payload.device_name
        )
    except AccountError as exc:
        raise _error(exc) from exc
    if payload.client == "web":
        _set_session_cookie(request, response, token)
    return {
        "user_id": user_id,
        "username": payload.username.strip().casefold(),
        "token": token if payload.client == "android" else "",
    }


@router.get("/me")
def me(user: CurrentUser) -> dict[str, str]:
    return {"user_id": user["id"], "username": user["username"], "session_id": user["session_id"]}


@router.post("/logout")
def logout(request: Request, response: Response, user: CurrentUser) -> dict[str, bool]:
    _store(request).revoke(user["id"], user["session_id"])
    _clear_session_cookie(response)
    return {"ok": True}


@router.get("/devices")
def devices(request: Request, user: CurrentUser) -> dict[str, Any]:
    return {
        "current_session_id": user["session_id"],
        "devices": _store(request).list_devices(user["id"]),
    }


@router.delete("/devices/{session_id}")
def revoke_device(
    session_id: str,
    request: Request,
    response: Response,
    user: CurrentUser,
) -> dict[str, bool]:
    if not _store(request).revoke(user["id"], session_id):
        raise HTTPException(status_code=404, detail="设备不存在。")
    if session_id == user["session_id"]:
        _clear_session_cookie(response)
    return {"ok": True}


@router.get("/snapshot")
def snapshot(request: Request, user: CurrentUser) -> dict[str, Any]:
    revision, backup = _store(request).get_snapshot(user["id"])
    return {"revision": revision, "backup": backup}


@router.put("/snapshot")
def write_snapshot(payload: SnapshotWrite, request: Request, user: CurrentUser) -> dict[str, int]:
    try:
        revision = _store(request).put_snapshot(
            user["id"], payload.expected_revision, payload.backup
        )
    except AccountError as exc:
        raise _error(exc) from exc
    return {"revision": revision}
