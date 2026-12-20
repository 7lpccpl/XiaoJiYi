import json
from typing import Any

import httpx
from pydantic import ValidationError

from alice_api.analysis_prompt import build_analysis_prompt
from alice_api.prompts import NOTE_TITLE_PROMPT, build_system_prompt
from alice_api.providers.base import ProviderOutputError, ProviderUnavailable
from alice_api.schemas import (
    AnalysisOutput,
    AnalysisRequest,
    AssistantRequest,
    ModelOutput,
    NoteTitleOutput,
)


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
                {"role": "system", "content": build_system_prompt(request)},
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

    async def text(self, system: str, messages: list[dict[str, str]]) -> str:
        payload = {
            "model": self.model_name,
            "stream": False,
            "messages": [{"role": "system", "content": system}, *messages],
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
            content = response.json()["message"]["content"]
            if not isinstance(content, str) or not content.strip() or len(content) > 16000:
                raise ValueError("empty or overlong text")
            return content.strip()
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("Ollama 暂时不可用，请检查服务和模型。") from exc
        except (KeyError, TypeError, ValueError) as exc:
            raise ProviderOutputError("模型没有返回可用文字，请重试。") from exc

    async def analyze(self, request: AnalysisRequest) -> AnalysisOutput:
        payload = {
            "model": self.model_name,
            "stream": False,
            "format": AnalysisOutput.model_json_schema(),
            "messages": [
                {"role": "system", "content": build_analysis_prompt(request)},
                *[message.model_dump() for message in request.recent_messages],
                {"role": "user", "content": request.message},
            ],
            "options": {"temperature": 0},
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("Ollama 暂时不可用，请检查服务和模型配置。") from exc
        try:
            content = response.json()["message"]["content"]
            return AnalysisOutput.model_validate(json.loads(content))
        except (KeyError, TypeError, ValueError, ValidationError) as exc:
            raise ProviderOutputError("Ollama 分析内容未通过 Alice 结构校验。") from exc

    async def suggest_note_title(self, content: str, prompt: str | None = None) -> str:
        payload = {
            "model": self.model_name,
            "stream": False,
            "format": NoteTitleOutput.model_json_schema(),
            "messages": [
                {
                    "role": "system",
                    "content": prompt or NOTE_TITLE_PROMPT,
                },
                {"role": "user", "content": content},
            ],
            "options": {"temperature": 0},
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(f"{self.base_url}/api/chat", json=payload)
                response.raise_for_status()
            decoded = json.loads(response.json()["message"]["content"])
            return NoteTitleOutput.model_validate(decoded).title
        except (
            httpx.HTTPError,
            KeyError,
            TypeError,
            json.JSONDecodeError,
            ValidationError,
        ) as exc:
            raise ProviderUnavailable("无法让 Ollama 为便签命名，请检查服务和模型配置。") from exc
