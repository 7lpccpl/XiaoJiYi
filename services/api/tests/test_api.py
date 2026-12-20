import json
from datetime import datetime

import httpx
import respx
from fastapi.testclient import TestClient

from alice_api.main import app
from alice_api.versioning import source_revision


def test_health_reports_mock_provider() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "provider": "mock",
        "model": "deterministic-zh-scheduler",
        "source_revision": source_revision(),
    }


def test_mock_suggests_short_note_title() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/notes/suggest-title",
            json={"content": "整理项目汇报需要的截图、数据和演示顺序。\n明天继续补充。"},
        )
    assert response.status_code == 200
    assert response.json() == {"title": "整理项目汇报需要的截图、数据和演", "provider": "mock"}


@respx.mock
def test_note_title_reuses_selected_openai_compatible_connection() -> None:
    route = respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"title":"项目汇报材料"}'}}]},
        )
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/notes/suggest-title",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={
                "content": "整理项目汇报需要的截图、数据和演示顺序。",
                "model_provider": "openai_compatible",
                "model": "relay-model",
                "relay_base_url": "https://relay.example/v1",
            },
        )
    assert response.status_code == 200
    assert response.json() == {"title": "项目汇报材料", "provider": "openai_compatible"}
    outgoing = route.calls.last.request
    assert outgoing.headers["Authorization"] == "Bearer test-secret"
    payload = json.loads(outgoing.content)
    assert payload["model"] == "relay-model"
    assert payload["messages"][-1] == {
        "role": "user",
        "content": "整理项目汇报需要的截图、数据和演示顺序。",
    }
    assert "便签生成简洁中文标题" in payload["messages"][0]["content"]


def test_mock_returns_confirmable_schedule_proposal() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={
                "message": "Alice，明天下午三点安排一个小时学习结构化输出",
                "timezone": "Asia/Shanghai",
                "client_now": "2026-07-17T10:00:00+08:00",
                "calendar_context": {
                    "current_date": "2026-07-17",
                    "year": 2026,
                    "month": 7,
                    "day": 17,
                    "weekday": 5,
                    "current_time": "10:00",
                    "hour": 10,
                    "minute": 0,
                },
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


def test_mock_resolves_day_after_tomorrow() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={
                "message": "后天下午三点安排30分钟复习笔记",
                "timezone": "Asia/Shanghai",
                "client_now": "2026-07-17T10:00:00+08:00",
                "calendar_context": {
                    "current_date": "2026-07-17",
                    "year": 2026,
                    "month": 7,
                    "day": 17,
                    "weekday": 5,
                    "current_time": "10:00",
                    "hour": 10,
                    "minute": 0,
                },
            },
        )
    assert response.status_code == 200
    assert response.json()["proposals"][0]["start_at"].startswith("2026-07-19T15:00:00")


def test_mock_resolves_minutes_from_current_time() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={
                "message": "五分钟后安排30分钟整理笔记",
                "timezone": "Asia/Shanghai",
                "client_now": "2026-07-17T10:26:41+08:00",
                "calendar_context": {
                    "current_date": "2026-07-17",
                    "year": 2026,
                    "month": 7,
                    "day": 17,
                    "weekday": 5,
                    "current_time": "10:26",
                    "hour": 10,
                    "minute": 26,
                },
            },
        )
    assert response.status_code == 200
    proposal = response.json()["proposals"][0]
    assert proposal["start_at"].startswith("2026-07-17T10:31:00")
    assert proposal["estimated_minutes"] == 30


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


def test_settings_exposes_capabilities_without_user_data() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/settings")
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "mock"
    assert body["stateless"] is False
    assert "private_account_sync" in body["capabilities"]
    assert "structured_schedule_proposals" in body["capabilities"]
    assert body["available_providers"] == ["mock", "ollama", "openai_compatible"]
    assert "qwen3:4b" in body["available_models"]["ollama"]
    assert body["available_models"]["openai_compatible"] == []


@respx.mock
def test_openai_compatible_relay_uses_header_key_and_validates_output() -> None:
    route = respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "reply": "需要补充时间。",
                                    "confidence": 0.8,
                                    "explanation": "信息不足",
                                    "proposals": [],
                                    "follow_up_questions": ["想安排在什么时候？"],
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ]
            },
        )
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={
                "message": "安排学习",
                "calendar_context": {
                    "current_date": "2026-07-17",
                    "year": 2026,
                    "month": 7,
                    "day": 17,
                    "weekday": 5,
                    "current_time": "10:00",
                    "hour": 10,
                    "minute": 0,
                },
                "model_provider": "openai_compatible",
                "model": "relay-model",
                "relay_base_url": "https://relay.example/v1",
            },
        )
    assert response.status_code == 200
    assert response.json()["provider"] == "openai_compatible"
    assert route.called
    outgoing = route.calls.last.request
    assert outgoing.headers["Authorization"] == "Bearer test-secret"
    assert json.loads(outgoing.content)["model"] == "relay-model"
    assert '"current_date": "2026-07-17"' in json.loads(outgoing.content)["messages"][0]["content"]
    assert '"current_time": "10:00"' in json.loads(outgoing.content)["messages"][0]["content"]
    assert b"test-secret" not in outgoing.content
    assert "test-secret" not in response.text


@respx.mock
def test_openai_compatible_relay_accepts_deepseek_style_root_url() -> None:
    respx.post("https://api.deepseek.com/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "reply": "需要补充时间。",
                                    "confidence": 0.8,
                                    "explanation": "信息不足",
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ]
            },
        )
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={
                "message": "安排学习",
                "model_provider": "openai_compatible",
                "model": "deepseek-chat",
                "relay_base_url": "https://api.deepseek.com",
            },
        )
    assert response.status_code == 200


def test_openai_compatible_relay_requires_key_and_https() -> None:
    request = {
        "message": "安排学习",
        "model_provider": "openai_compatible",
        "model": "relay-model",
        "relay_base_url": "https://relay.example/v1",
    }
    with TestClient(app) as client:
        missing_key = client.post("/api/v1/assistant/respond", json=request)
        invalid_url = client.post(
            "/api/v1/assistant/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={**request, "relay_base_url": "http://relay.example/v1"},
        )
    assert missing_key.status_code == 400
    assert invalid_url.status_code == 400
    assert "test-secret" not in invalid_url.text


@respx.mock
def test_relay_models_reads_ids_without_exposing_key() -> None:
    route = respx.get("https://relay.example/v1/models").mock(
        return_value=httpx.Response(
            200,
            json={
                "data": [
                    {"id": "deepseek-chat"},
                    {"id": "deepseek-reasoner"},
                    {"id": "deepseek-chat"},
                ]
            },
        )
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/relay/models",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={"relay_base_url": "https://relay.example/v1"},
        )
    assert response.status_code == 200
    assert response.json() == {"models": ["deepseek-chat", "deepseek-reasoner"]}
    assert route.calls.last.request.headers["Authorization"] == "Bearer test-secret"
    assert "test-secret" not in response.text


@respx.mock
def test_relay_models_accepts_deepseek_style_root_url() -> None:
    respx.get("https://api.deepseek.com/models").mock(
        return_value=httpx.Response(200, json={"data": [{"id": "deepseek-chat"}]})
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/relay/models",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={"relay_base_url": "https://api.deepseek.com"},
        )
    assert response.status_code == 200
    assert response.json() == {"models": ["deepseek-chat"]}


@respx.mock
def test_openai_compatible_relay_rejects_invalid_model_output() -> None:
    respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(
            200, json={"choices": [{"message": {"content": "not JSON"}}]}
        )
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={
                "message": "安排学习",
                "model_provider": "openai_compatible",
                "model": "relay-model",
                "relay_base_url": "https://relay.example/v1",
            },
        )
    assert response.status_code == 502
    assert response.json()["detail"]["recoverable"] is True
    assert "test-secret" not in response.text


@respx.mock
def test_openai_compatible_relay_handles_timeout() -> None:
    respx.post("https://relay.example/v1/chat/completions").mock(
        side_effect=httpx.ReadTimeout("relay timed out")
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json={
                "message": "安排学习",
                "model_provider": "openai_compatible",
                "model": "relay-model",
                "relay_base_url": "https://relay.example/v1",
            },
        )
    assert response.status_code == 503
    assert response.json()["detail"]["recoverable"] is True
    assert "test-secret" not in response.text


def test_developer_info_exposes_prompt_contract_without_user_data() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/developer/info")
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "mock"
    assert "proposals" in body["base_system_prompt"]
    assert set(body["expression_style_prompts"]) == {"minimal", "rational", "warm", "enthusiastic"}
    assert set(body["supervision_prompts"]) == {"gentle", "standard", "strict"}
    assert set(body["persona_prompts"]) == {"alice", "whale_girl"}
    assert body["request_context_fields"]
