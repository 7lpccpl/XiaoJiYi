import ipaddress
import json
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

from alice_api.analysis_prompt import build_analysis_prompt
from alice_api.prompts import NOTE_TITLE_PROMPT, build_system_prompt
from alice_api.providers.base import (
    ProviderConfigurationError,
    ProviderOutputError,
    ProviderUnavailable,
)
from alice_api.schemas import (
    AnalysisOutput,
    AnalysisRequest,
    AssistantRequest,
    ModelOutput,
    NoteTitleOutput,
)


def _normalized_base_url(base_url: str) -> tuple[str, object]:
    value = base_url.strip().rstrip("/")
    parsed = urlsplit(value)
    host = parsed.hostname
    if (
        parsed.scheme != "https"
        or not host
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or host.lower() == "localhost"
        or host.lower().endswith(".local")
    ):
        raise ProviderConfigurationError("中转站地址必须是有效的 HTTPS API 地址。")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise ProviderConfigurationError("中转站地址请使用可信域名，不要使用 IP 地址。")

    return value, parsed


def chat_completions_url(base_url: str) -> str:
    value, _ = _normalized_base_url(base_url)

    if value.endswith("/chat/completions"):
        return value
    return f"{value}/chat/completions"


def models_url(base_url: str) -> str:
    value, _ = _normalized_base_url(base_url)
    if value.endswith("/chat/completions"):
        return f"{value.removesuffix('/chat/completions')}/models"
    return f"{value}/models"


class OpenAICompatibleModelProvider:
    name = "openai_compatible"

    def __init__(
        self,
        base_url: str,
        model_name: str,
        api_key: str,
        timeout_seconds: float = 30.0,
    ) -> None:
        self.url = chat_completions_url(base_url)
        self.model_name = model_name.strip()
        self.api_key = api_key.strip()
        self.timeout_seconds = timeout_seconds
        if not self.model_name:
            raise ProviderConfigurationError("请填写中转站模型名称。")
        if not self.api_key:
            raise ProviderConfigurationError("请在设置页填写本次会话的中转站密钥。")

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        prompt = (
            f"{build_system_prompt(request)}"
            "仅输出符合以下 JSON Schema 的 JSON 对象，不要 Markdown 或额外文字："
            f"{json.dumps(ModelOutput.model_json_schema(), ensure_ascii=False)}"
        )
        payload = {
            "model": self.model_name,
            "stream": False,
            "messages": [
                {"role": "system", "content": prompt},
                *[message.model_dump() for message in request.recent_messages],
                {"role": "user", "content": request.message},
            ],
        }
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds, follow_redirects=False
            ) as client:
                response = await client.post(
                    self.url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("无法连接中转站，请检查地址、网络和服务状态。") from exc

        if response.status_code in {401, 403}:
            raise ProviderUnavailable("中转站拒绝了密钥，请检查密钥和模型权限。")
        if response.status_code == 404:
            raise ProviderUnavailable("中转站接口或模型不存在，请检查 API 地址和模型名称。")
        if response.status_code == 429:
            raise ProviderUnavailable("中转站暂时限流或额度不足，请稍后再试。")
        if response.status_code >= 300:
            raise ProviderUnavailable("中转站返回错误，请检查配置和服务状态。")

        try:
            body = response.json()
            content = body["choices"][0]["message"]["content"]
            if not isinstance(content, str):
                raise TypeError("invalid content")
            return ModelOutput.model_validate(json.loads(content))
        except (KeyError, IndexError, TypeError, ValueError, ValidationError) as exc:
            raise ProviderOutputError("中转站模型输出未通过 Alice 结构校验。") from exc

    async def text(self, system: str, messages: list[dict[str, str]]) -> str:
        payload = {
            "model": self.model_name,
            "stream": False,
            "messages": [{"role": "system", "content": system}, *messages],
        }
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds,
                follow_redirects=False,
            ) as client:
                response = await client.post(
                    self.url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("无法连接中转站，请检查地址和网络。") from exc
        if response.status_code in {401, 403}:
            raise ProviderUnavailable("中转站拒绝了密钥，请检查密钥和模型权限。")
        if response.status_code >= 300:
            raise ProviderUnavailable(f"中转站返回错误（{response.status_code}）。")
        try:
            content = response.json()["choices"][0]["message"]["content"]
            if not isinstance(content, str) or not content.strip() or len(content) > 16000:
                raise ValueError("empty or overlong text")
            return content.strip()
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise ProviderOutputError("模型没有返回可用文字，请重试。") from exc

    async def analyze(self, request: AnalysisRequest) -> AnalysisOutput:
        payload = {
            "model": self.model_name,
            "stream": False,
            "messages": [
                {"role": "system", "content": build_analysis_prompt(request)},
                *[message.model_dump() for message in request.recent_messages],
                {"role": "user", "content": request.message},
            ],
        }
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds, follow_redirects=False
            ) as client:
                response = await client.post(
                    self.url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise ProviderUnavailable("无法连接中转站，请检查地址、网络和服务状态。") from exc
        if response.status_code in {401, 403}:
            raise ProviderUnavailable("中转站拒绝了密钥，请检查密钥和模型权限。")
        if response.status_code == 429:
            raise ProviderUnavailable("中转站暂时限流或额度不足，请稍后再试。")
        if response.status_code >= 300:
            raise ProviderUnavailable("中转站返回错误，请检查配置和服务状态。")
        try:
            content = response.json()["choices"][0]["message"]["content"]
            return AnalysisOutput.model_validate(json.loads(content))
        except (KeyError, IndexError, TypeError, ValueError, ValidationError) as exc:
            raise ProviderOutputError("分析内容未通过 Alice 结构校验。") from exc

    async def suggest_note_title(self, content: str, prompt: str | None = None) -> str:
        title_prompt = (
            (prompt or NOTE_TITLE_PROMPT)
            + " 仅输出符合 JSON Schema 的对象："
            + json.dumps(NoteTitleOutput.model_json_schema(), ensure_ascii=False)
        )
        payload = {
            "model": self.model_name,
            "stream": False,
            "messages": [
                {"role": "system", "content": title_prompt},
                {"role": "user", "content": content},
            ],
        }
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds, follow_redirects=False
            ) as client:
                response = await client.post(
                    self.url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json=payload,
                )
            if response.status_code >= 300:
                raise ProviderUnavailable("中转站暂时无法为便签命名，请检查配置和服务状态。")
            decoded = json.loads(response.json()["choices"][0]["message"]["content"])
            return NoteTitleOutput.model_validate(decoded).title
        except (
            httpx.HTTPError,
            KeyError,
            IndexError,
            TypeError,
            ValueError,
            ValidationError,
        ) as exc:
            raise ProviderUnavailable("中转站暂时无法为便签命名，请检查配置和服务状态。") from exc


async def fetch_available_models(
    base_url: str, api_key: str, timeout_seconds: float = 15.0
) -> list[str]:
    """Fetch public model ids from a compatible ``GET /models`` endpoint."""
    if not api_key.strip():
        raise ProviderConfigurationError("请在设置页填写本次会话的中转站密钥。")
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=False) as client:
            response = await client.get(
                models_url(base_url),
                headers={"Authorization": f"Bearer {api_key.strip()}"},
            )
    except httpx.HTTPError as exc:
        raise ProviderUnavailable("无法连接中转站，请检查地址、网络和服务状态。") from exc

    if response.status_code in {401, 403}:
        raise ProviderUnavailable("中转站拒绝了密钥，请检查密钥和模型权限。")
    if response.status_code == 404:
        raise ProviderUnavailable("中转站不提供模型列表接口，请手动填写模型名称。")
    if response.status_code >= 300:
        raise ProviderUnavailable("中转站返回错误，请检查配置和服务状态。")
    try:
        data = response.json()["data"]
        model_ids = [item["id"] for item in data if isinstance(item.get("id"), str)]
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        raise ProviderOutputError("中转站返回的模型列表格式无效。") from exc
    return sorted({model_id.strip() for model_id in model_ids if model_id.strip()})[:200]
