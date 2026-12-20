"""Serve the built Alice web app from the same origin as the account API."""

from pathlib import Path

from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.types import Scope


class AliceWebFiles(StaticFiles):
    def __init__(self, directory: str) -> None:
        root = Path(directory).resolve()
        if not (root / "index.html").is_file():
            raise RuntimeError(f"Alice web build is missing: {root / 'index.html'}")
        super().__init__(directory=str(root), html=True)

    async def get_response(self, path: str, scope: Scope) -> Response:
        route = path.lstrip("/\\").replace("\\", "/")
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            # Client-side routes such as /today and /notes/<id> need the app shell.
            # Missing assets and API paths must remain real 404s.
            if exc.status_code != 404 or "." in Path(route).name or route.startswith("api/"):
                raise
            return await super().get_response("index.html", scope)
