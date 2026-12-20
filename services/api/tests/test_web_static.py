from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from alice_api.web_static import AliceWebFiles


def test_web_files_support_spa_routes_but_not_missing_assets(tmp_path: Path) -> None:
    (tmp_path / "index.html").write_text("Alice local HTTPS", encoding="utf-8")
    (tmp_path / "app.js").write_text("console.log('Alice')", encoding="utf-8")
    app = FastAPI()
    app.mount("/", AliceWebFiles(str(tmp_path)))

    with TestClient(app) as client:
        assert client.get("/").text == "Alice local HTTPS"
        assert client.get("/today").text == "Alice local HTTPS"
        assert client.get("/notes/example").text == "Alice local HTTPS"
        assert client.get("/app.js").text == "console.log('Alice')"
        assert client.get("/missing.js").status_code == 404
        assert client.get("/api/v1/not-found").status_code == 404
