from datetime import datetime

from fastapi.testclient import TestClient

from alice_api.main import app


def test_health_reports_mock_provider() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "provider": "mock",
        "model": "deterministic-zh-scheduler",
    }


def test_mock_returns_confirmable_schedule_proposal() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={
                "message": "Alice，明天下午三点安排一个小时学习结构化输出",
                "timezone": "Asia/Shanghai",
                "client_now": "2026-07-17T10:00:00+08:00",
                "preferences": {"expression_style": "warm"},
            },
        )
    assert response.status_code == 200
    body = response.json()
    proposal = body["proposals"][0]
    assert proposal["kind"] == "create_schedule"
    assert proposal["estimated_minutes"] == 60
    assert datetime.fromisoformat(proposal["start_at"]).hour == 15
    assert body["provider"] == "mock"


def test_request_rejects_unapproved_private_fields() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={
                "message": "明天下午安排学习",
                "api_key": "must-not-be-accepted",
            },
        )
    assert response.status_code == 422

