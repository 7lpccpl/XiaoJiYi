import json

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from alice_api.conversation import build_conversation_prompt
from alice_api.main import app
from alice_api.personas import PERSONA_PROMPTS
from alice_api.schemas import ConversationRequest


def payload(persona: str = "alice", purpose: str = "chat") -> dict[str, object]:
    return {
        "message": "今天想聊聊，不用帮我安排。",
        "purpose": purpose,
        "day": "2026-10-26",
        "client_now": "2026-10-26T21:00:00+08:00",
        "preferences": {"persona_id": persona},
        "day_context": {"tasks": [{"title": "读书", "status": "已完成"}]},
        "model_provider": "openai_compatible",
        "model": "test-model",
        "relay_base_url": "https://relay.example/v1",
    }


@pytest.mark.parametrize("persona", ["alice", "whale_girl"])
@pytest.mark.parametrize("purpose", ["chat", "diary"])
@respx.mock
def test_plain_text_is_accepted_and_only_selected_character_is_injected(
    persona: str,
    purpose: str,
) -> None:
    route = respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": "今天读完了书，我们也可以聊点别的。\n[[sticker:happy]]",
                        }
                    }
                ]
            },
        ),
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/conversation/respond",
            json=payload(persona, purpose),
            headers={"X-Alice-Relay-Key": "fake-test-key"},
        )
    assert response.status_code == 200
    assert response.json()["reply"].startswith("今天读完了书")
    assert "proposals" not in response.json()
    outgoing = json.loads(route.calls.last.request.content)
    system = outgoing["messages"][0]["content"]
    assert PERSONA_PROMPTS[persona] in system
    other = "whale_girl" if persona == "alice" else "alice"
    assert PERSONA_PROMPTS[other] not in system
    assert "JSON Schema" not in system
    assert "response_format" not in outgoing
    assert "format" not in outgoing
    assert "读书" in system
    assert ("# 角色日记" in system) == (purpose == "diary")


def test_custom_character_and_emoji_switch_are_applied_to_diary() -> None:
    data = payload("whale_girl", "diary")
    data["preferences"] = {"persona_id": "whale_girl", "emoji_enabled": False}
    data["prompt_overrides"] = {"persona_prompts": {"whale_girl": "定制的单独人格"}}
    prompt = build_conversation_prompt(ConversationRequest.model_validate(data))
    assert "定制的单独人格" in prompt
    assert PERSONA_PROMPTS["whale_girl"] not in prompt
    assert "禁止使用 emoji 和表情包" in prompt
    assert "未开始和进行中" in prompt
    assert "2026-10-26" in prompt


def test_personality_remains_without_an_invented_life_story() -> None:
    fish = build_conversation_prompt(ConversationRequest.model_validate(payload("whale_girl")))
    alice = build_conversation_prompt(ConversationRequest.model_validate(payload("alice")))
    assert "晚潮" not in fish
    assert "守灯" not in fish
    assert "角色人生" not in fish
    assert "没有预设的角色身世" not in fish
    assert "贪吃又嘴硬" not in alice
    assert "闲聊默认只回一句短话" in fish
    assert "大米饭" in fish and "你喜欢主人" in fish
    assert "可自然主动问一个问题" in fish
    assert "没有合适问题就不问" in fish
    assert "长期记忆" in fish
    assert "[[sticker:meal]]" in fish
    # A full custom profile still replaces the default character voice.
    custom = payload("whale_girl")
    custom["prompt_overrides"] = {"persona_prompts": {"whale_girl": "另一个自定义角色"}}
    assert "贪吃又嘴硬" not in build_conversation_prompt(ConversationRequest.model_validate(custom))


def test_chat_turn_taking_does_not_shorten_the_diary_skill() -> None:
    chat = build_conversation_prompt(ConversationRequest.model_validate(payload()))
    diary = build_conversation_prompt(ConversationRequest.model_validate(payload(purpose="diary")))
    assert "闲聊默认一句短话接一句短话" in chat
    assert "不要每轮都问" in chat
    assert "闲聊默认一句短话接一句短话" not in diary
    assert "200–600" in diary


@respx.mock
def test_memory_purpose_is_plain_text_and_does_not_inject_stickers() -> None:
    route = respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(
            200, json={"choices": [{"message": {"content": "用户喜欢短句。"}}]}
        ),
    )
    data = payload("whale_girl", "memory")
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/conversation/respond",
            json=data,
            headers={"X-Alice-Relay-Key": "fake-test-key"},
        )
    assert response.status_code == 200
    assert response.json() == {"reply": "用户喜欢短句。", "provider": "openai_compatible"}
    system = json.loads(route.calls.last.request.content)["messages"][0]["content"]
    assert "# 对话记忆浓缩技能" in system
    assert "没有预设的童年、家庭或成长故事" in system
    assert "[[sticker:happy]]" not in system
    assert "JSON Schema" not in system


@respx.mock
def test_model_failure_cannot_be_mistaken_for_a_saved_diary() -> None:
    respx.post("https://relay.example/v1/chat/completions").mock(
        return_value=httpx.Response(401, json={"error": "bad key"}),
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/conversation/respond",
            json=payload(purpose="diary"),
            headers={"X-Alice-Relay-Key": "fake-test-key"},
        )
    assert response.status_code == 503
    assert "密钥" in response.json()["detail"]["message"]
