import json

import httpx
import respx
from fastapi.testclient import TestClient

from alice_api.main import app


def _request() -> dict[str, object]:
    return {
        "mode": "summary",
        "message": "帮我看看最近的执行情况",
        "client_now": "2026-10-18T20:00:00+08:00",
        "tasks": [
            {
                "title": "阅读训练",
                "status": "completed",
                "scheduled_at": "2026-10-17T20:00:00+08:00",
                "scheduled_end_at": "2026-10-17T20:30:00+08:00",
                "started_at": "2026-10-17T20:12:00+08:00",
                "completed_at": "2026-10-17T20:57:00+08:00",
                "estimated_minutes": 30,
                "actual_minutes": 45,
                "start_offset_minutes": 12,
                "completion_offset_minutes": 27,
                "postponed_count": 0,
            },
            {"title": "锻炼", "status": "missed", "postponed_count": 1},
        ],
    }


def test_mock_analysis_uses_execution_evidence_without_proposals() -> None:
    with TestClient(app) as client:
        response = client.post("/api/v1/analysis/respond", json=_request())
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "mock"
    assert "完成 1 项，错过 1 项" in body["evidence"][0]
    assert any("阅读训练" in item and "晚 12 分钟开始" in item for item in body["evidence"])
    assert any("锻炼" in item for item in body["evidence"])
    assert "我看见" in body["reply"]
    assert "原因" in body["reply"]
    assert "proposals" not in body


@respx.mock
def test_analysis_uses_selected_relay_and_separate_supportive_prompt() -> None:
    route = respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
            "headline": "阅读已完成，锻炼可以再找合适时段。",
            "evidence": ["阅读训练已完成，实际 45 分钟。"],
            "suggestion": "如果愿意，可以把锻炼缩短为 10 分钟。",
            "reply": "你完成了阅读训练；锻炼没开始，我们可以一起看原因。",
        }, ensure_ascii=False)}}]}),
    )
    payload = _request() | {
        "model_provider": "openai_compatible",
        "model": "test-model",
        "relay_base_url": "https://relay.example/v1",
        "preferences": {"persona_id": "whale_girl", "emoji_enabled": False},
    }
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/analysis/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json=payload,
        )
    assert response.status_code == 200
    assert response.json()["provider"] == "openai_compatible"
    assert any("锻炼" in item for item in response.json()["evidence"])
    outgoing = json.loads(route.calls.last.request.content)
    assert outgoing["model"] == "test-model"
    assert "不创建、不修改日程" in outgoing["messages"][0]["content"]
    assert "阅读训练" in outgoing["messages"][0]["content"]
    assert "未开始、仍在进行中、未来任务不参与分析" in outgoing["messages"][0]["content"]
    assert "本轮模式：summary" in outgoing["messages"][0]["content"]
    assert "start_offset_minutes" in outgoing["messages"][0]["content"]
    assert "贪吃又嘴硬" in outgoing["messages"][0]["content"]
    assert "损友式吐槽" in outgoing["messages"][0]["content"]
    assert "禁止使用 emoji" in outgoing["messages"][0]["content"]


def test_unstarted_and_in_progress_are_not_accepted_as_analysis_results() -> None:
    with TestClient(app) as client:
        for status in ("planned", "in_progress", "inbox"):
            request = _request() | {"tasks": [{"title": "尚未形成结果", "status": status}]}
            response = client.post("/api/v1/analysis/respond", json=request)
            assert response.status_code == 422


def test_mock_chat_about_missed_task_responds_to_the_question() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/analysis/respond",
            json=_request() | {"mode": "chat", "message": "为什么锻炼没完成？"},
        )
    assert response.status_code == 200
    reply = response.json()["reply"]
    assert "锻炼" in reply
    assert "没完成" in reply
    assert "关于“" not in reply


def test_mock_analysis_considers_completion_time_and_duration() -> None:
    request = _request()
    tasks = request["tasks"]
    assert isinstance(tasks, list)
    assert isinstance(tasks[0], dict)
    request["tasks"] = [{**tasks[0], "start_offset_minutes": 0}]
    with TestClient(app) as client:
        response = client.post("/api/v1/analysis/respond", json=request)
    assert response.status_code == 200
    body = response.json()
    assert "时间可能偏紧" in body["headline"]
    assert any("晚 27 分钟完成" in item for item in body["evidence"])
    assert any("预计 30 分钟、实际 45 分钟" in item for item in body["evidence"])


@respx.mock
def test_analysis_rejects_schedule_actions_in_model_output() -> None:
    respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
            "headline": "看见记录",
            "evidence": [],
            "suggestion": "可以讨论下一步。",
            "reply": "先聊聊过程。",
            "proposals": [{"kind": "create_schedule"}],
        }, ensure_ascii=False)}}]}),
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/analysis/respond",
            headers={"X-Alice-Relay-Key": "test-secret"},
            json=_request() | {
                "model_provider": "openai_compatible",
                "model": "test-model",
                "relay_base_url": "https://relay.example/v1",
            },
        )
    assert response.status_code == 502
