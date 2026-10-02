import httpx
import pytest
import respx

from alice_api.providers import (
    MockModelProvider,
    OllamaModelProvider,
    ProviderOutputError,
    ProviderUnavailable,
)
from alice_api.schemas import AssistantRequest, ExpressionStyle, UserPreferences


@pytest.mark.asyncio
async def test_expression_style_changes_only_wording() -> None:
    provider = MockModelProvider()
    outputs = []
    for style in ExpressionStyle:
        outputs.append(
            await provider.respond(
                AssistantRequest(
                    message="明天下午三点安排一个小时学习 AIGC",
                    timezone="Asia/Shanghai",
                    client_now="2026-07-17T10:00:00+08:00",
                    preferences=UserPreferences(expression_style=style),
                )
            )
        )

    baseline = outputs[0]
    assert len({output.reply for output in outputs}) == 4
    assert all(output.proposals == baseline.proposals for output in outputs)
    assert all(output.confidence == baseline.confidence for output in outputs)
    assert all(output.explanation == baseline.explanation for output in outputs)


@pytest.mark.asyncio
@respx.mock
async def test_ollama_timeout_is_recoverable() -> None:
    route = respx.post("http://ollama.test/api/chat")
    route.mock(side_effect=httpx.ReadTimeout("timeout"))
    provider = OllamaModelProvider("http://ollama.test", "qwen3:4b", timeout_seconds=0.01)

    with pytest.raises(ProviderUnavailable):
        await provider.respond(AssistantRequest(message="明天下午安排学习"))


@pytest.mark.asyncio
@respx.mock
async def test_ollama_invalid_output_is_rejected() -> None:
    respx.post("http://ollama.test/api/chat").mock(
        return_value=httpx.Response(200, json={"message": {"content": "not-json"}})
    )
    provider = OllamaModelProvider("http://ollama.test", "qwen3:4b")

    with pytest.raises(ProviderOutputError):
        await provider.respond(AssistantRequest(message="明天下午安排学习"))
