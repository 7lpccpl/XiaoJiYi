import json
from typing import Any

import httpx
from pydantic import ValidationError

from alice_api.providers.base import ProviderOutputError, ProviderUnavailable
from alice_api.schemas import AssistantRequest, ModelOutput


class OllamaModelProvider:
    name = "ollama"

    def __init__(self, base_url: str, model_name: str, timeout_seconds: float = 30.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.model_name = model_name
        self.timeout_seconds = timeout_seconds

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        payload = {
            "model": self.model_name,
            "stream": False,
            "format": ModelOutput.model_json_schema(),
            "messages": [
                {"role": "system", "content": self._system_prompt(request)},
                *[message.model_dump() for message in request.recent_messages],
                {"role": "user", "content": request.message},
            ],
            "options": {"temperature": 0},
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
        except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPStatusError) as exc:
            raise ProviderUnavailable("Ollama 暂时不可用，请检查服务和模型配置。") from exc

        try:
            body: dict[str, Any] = response.json()
            content = body["message"]["content"]
            decoded = json.loads(content) if isinstance(content, str) else content
            return ModelOutput.model_validate(decoded)
        except (KeyError, TypeError, json.JSONDecodeError, ValidationError) as exc:
            raise ProviderOutputError("Ollama 返回内容未通过 Alice 结构校验。") from exc

    @staticmethod
    def _system_prompt(request: AssistantRequest) -> str:
        schedules = [item.model_dump(mode="json") for item in request.schedule_summary]
        return (
            "你是 Alice，一个克制、可信的个人执行助手。只根据用户提供的信息回复。"
            "日程写操作只能作为 proposals 草案返回，绝不能声称已经执行。"
            "不确定时应澄清，不能编造日程或统计数字。"
            f"用户时区：{request.timezone}。表达风格：{request.preferences.expression_style.value}。"
            f"监督强度：{request.preferences.supervision_level.value}。"
            f"当前最小日程摘要：{json.dumps(schedules, ensure_ascii=False)}"
        )

