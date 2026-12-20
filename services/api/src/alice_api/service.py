import re

from alice_api.config import Settings
from alice_api.conversation import build_conversation_prompt
from alice_api.prompts import NOTE_TITLE_PROMPT
from alice_api.providers import (
    MockModelProvider,
    ModelProvider,
    OllamaModelProvider,
    OpenAICompatibleModelProvider,
    ProviderConfigurationError,
    ProviderOutputError,
)
from alice_api.schemas import (
    AnalysisOutput,
    AnalysisRequest,
    AnalysisResponse,
    AssistantRequest,
    AssistantResponse,
    ConversationRequest,
    ConversationResponse,
    ModelOutput,
    ModelProviderId,
    NoteTitleRequest,
    NoteTitleResponse,
    RecurrenceProposal,
)


def _recurrence_context(request: AssistantRequest) -> str | None:
    current = request.message
    range_pattern = r"\d{1,2}[/-]\d{1,2}\s*[—–\-~至到]\s*\d{1,2}[/-]\d{1,2}"
    direct = bool(
        re.search(
            r"每天|每日|每周|每隔\s*\d+\s*天|隔天|工作日|每月|周期|周末照常",
            current,
        )
    )
    ranges = re.findall(range_pattern, current)
    prior = [
        item.content
        for item in request.recent_messages
        if item.role == "user" and item.content != current
    ]
    continuation = bool(re.search(r"^(?:好|确认|继续|按这个|从明天|时段确认)", current))
    prior_recurrence = any(
        re.search(
            r"每天|每日|每周|周期|阶段|\d{1,2}[/-]\d{1,2}\s*[—–\-~至到]",
            item,
        )
        for item in prior
    )
    if not (direct or len(ranges) >= 2 or (continuation and prior_recurrence)):
        return None
    independent = bool(
        re.search(
            r"每天|每日|每周|每隔\s*\d+\s*天|隔天|工作日|每月",
            current,
        )
    ) and not bool(re.match(r"^(?:好|确认|继续|按这个|时段确认)", current))
    if independent:
        return current
    if len(ranges) >= 2 or not continuation or not prior_recurrence:
        return current
    source = next(
        (item for item in reversed(prior) if len(re.findall(range_pattern, item)) >= 2),
        None,
    )
    if source is None:
        source = next(
            (
                item
                for item in reversed(prior)
                if re.search(
                    r"每天|每日|每周|周期|阶段",
                    item,
                )
            ),
            None,
        )
    return "\n".join([source, current])[-8000:] if source else current


def _normalized_recurrence_output(
    request: AssistantRequest, output: ModelOutput | None, context: str
) -> ModelOutput:
    proposed = (
        next(
            (item for item in output.proposals if isinstance(item, RecurrenceProposal)),
            None,
        )
        if output
        else None
    )
    ranges = re.findall(
        r"(\d{1,2})[/-](\d{1,2})\s*[—–\-~至到]\s*"
        r"(\d{1,2})[/-](\d{1,2})",
        context,
    )
    if proposed and len(ranges) >= 2:
        expected = ranges[:6]
        if len(proposed.periods) != len(expected) or any(
            (
                period.start_date.month,
                period.start_date.day,
                period.end_date.month if period.end_date else None,
                period.end_date.day if period.end_date else None,
            )
            != tuple(map(int, expected[index]))
            for index, period in enumerate(proposed.periods)
        ):
            proposed = None
    used_fallback = proposed is None
    if proposed is None:
        combined = request.model_copy(update={"message": context})
        proposed = MockModelProvider._recurrence_proposal(combined)
    if proposed is None:
        return ModelOutput(
            reply="这是一项周期计划，但目前还不能可靠地还原完整的重复规则。请把原计划的日期段、星期例外和早晚内容放在同一条消息中，我会整理成一张可编辑草案。",
            confidence=0.5,
            explanation="没有得到可验证的周期规则，拒绝把部分逐日日程当成完整计划。",
            follow_up_questions=["请一次补充完整周期规则；已确认的时间可以直接写在同一条消息中。"],
        )
    return ModelOutput(
        reply=(
            "模型未给出可用的完整周期结构；我已按你提供的文字整理成周期规则草案。"
            "请重点核对日期段、星期例外和时间，确认前不会写入日历。"
            if used_fallback
            else "我已把周期安排整理成一张可编辑草案。请核对日期段、重复方式和时间；"
            "确认后由本地程序生成每天的安排。"
        ),
        confidence=output.confidence if output and not used_fallback else 0.72,
        explanation=(
            "模型未给出完整周期结构，使用本地规则归纳；用户应核对例外。"
            if used_fallback or output is None
            else output.explanation
        ),
        proposals=[proposed],
        warnings=["本地兜底归纳可能遗漏周末等特殊安排，请在草案中核对。"] if used_fallback else [],
    )


def build_provider(settings: Settings) -> ModelProvider:
    if settings.alice_model_provider.lower() == "ollama":
        return OllamaModelProvider(
            base_url=settings.ollama_base_url,
            model_name=settings.ollama_model,
            timeout_seconds=settings.model_timeout_seconds,
        )
    return MockModelProvider()


class AssistantService:
    def __init__(self, provider: ModelProvider, settings: Settings) -> None:
        self.provider = provider
        self.settings = settings

    def _resolve_request_provider(
        self,
        model_provider: ModelProviderId | None,
        model: str | None,
        relay_base_url: str | None,
        relay_key: str | None,
    ) -> ModelProvider:
        """Use exactly the same selected model connection for every AI feature."""
        provider = self.provider
        if model_provider == ModelProviderId.OPENAI_COMPATIBLE:
            if not relay_base_url:
                raise ProviderConfigurationError("请填写中转站 API 地址。")
            return OpenAICompatibleModelProvider(
                base_url=relay_base_url,
                model_name=model or "",
                api_key=relay_key or "",
                timeout_seconds=self.settings.model_timeout_seconds,
            )
        if model_provider or model:
            provider_settings = self.settings.model_copy(
                update={
                    "alice_model_provider": (
                        model_provider.value if model_provider else provider.name
                    ),
                    "ollama_model": model or self.settings.ollama_model,
                }
            )
            return build_provider(provider_settings)
        return provider

    async def converse(
        self,
        request: ConversationRequest,
        relay_key: str | None = None,
    ) -> ConversationResponse:
        provider = self._resolve_request_provider(
            request.model_provider,
            request.model,
            request.relay_base_url,
            relay_key,
        )
        messages = [message.model_dump() for message in request.recent_messages]
        messages.append({"role": "user", "content": request.message})
        text = await provider.text(build_conversation_prompt(request), messages)
        if request.purpose == "diary" and len(text) > 8000:
            raise ProviderOutputError("日记过长，未保存，请重试。")
        if request.purpose == "memory" and len(text) > 4000:
            raise ProviderOutputError("记忆摘要过长，未保存，请重试。")
        return ConversationResponse(reply=text, provider=provider.name)

    async def respond(
        self, request: AssistantRequest, relay_key: str | None = None
    ) -> AssistantResponse:
        provider = self._resolve_request_provider(
            request.model_provider, request.model, request.relay_base_url, relay_key
        )
        recurrence_context = _recurrence_context(request)
        try:
            output = await provider.respond(request)
        except ProviderOutputError:
            if not recurrence_context:
                raise
            output = None
        if recurrence_context:
            output = _normalized_recurrence_output(request, output, recurrence_context)
        if output is None:
            raise ProviderOutputError("模型没有返回可用内容。")
        return AssistantResponse(**output.model_dump(), provider=provider.name)

    async def analyze(
        self, request: AnalysisRequest, relay_key: str | None = None
    ) -> AnalysisResponse:
        provider = self._resolve_request_provider(
            request.model_provider, request.model, request.relay_base_url, relay_key
        )
        output = await provider.analyze(request)
        if request.mode == "summary":
            required_evidence = []
            for status, label in (("completed", "已完成"), ("missed", "已错过")):
                example = next((item for item in request.tasks if item.status == status), None)
                if example and not any(example.title in line for line in output.evidence):
                    required_evidence.append(f"「{example.title}」记录为{label}。")
            if required_evidence:
                output = AnalysisOutput(
                    headline=output.headline,
                    evidence=(required_evidence + output.evidence)[:3],
                    suggestion=output.suggestion,
                    reply=output.reply,
                )
        return AnalysisResponse(**output.model_dump(), provider=provider.name)

    async def suggest_note_title(
        self, request: NoteTitleRequest, relay_key: str | None = None
    ) -> NoteTitleResponse:
        provider = self._resolve_request_provider(
            request.model_provider, request.model, request.relay_base_url, relay_key
        )
        title = await provider.suggest_note_title(
            request.content,
            request.prompt_overrides.note_title_prompt
            if request.prompt_overrides and request.prompt_overrides.note_title_prompt
            else NOTE_TITLE_PROMPT,
        )
        return NoteTitleResponse(title=title, provider=provider.name)
