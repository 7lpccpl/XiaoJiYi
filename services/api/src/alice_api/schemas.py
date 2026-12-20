import json
from datetime import date, datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExpressionStyle(StrEnum):
    MINIMAL = "minimal"
    RATIONAL = "rational"
    WARM = "warm"
    ENTHUSIASTIC = "enthusiastic"


class SupervisionLevel(StrEnum):
    GENTLE = "gentle"
    STANDARD = "standard"
    STRICT = "strict"


class PersonaId(StrEnum):
    ALICE = "alice"
    WHALE_GIRL = "whale_girl"


class ModelProviderId(StrEnum):
    MOCK = "mock"
    OLLAMA = "ollama"
    OPENAI_COMPATIBLE = "openai_compatible"


class UserPreferences(StrictModel):
    persona_id: PersonaId = PersonaId.ALICE
    expression_style: ExpressionStyle = ExpressionStyle.WARM
    supervision_level: SupervisionLevel = SupervisionLevel.STANDARD
    emoji_enabled: bool = True
    celebration_animation_enabled: bool = False
    celebration_sound_enabled: bool = False


class RecentMessage(StrictModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class ScheduleSummary(StrictModel):
    id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=200)
    start_at: datetime
    end_at: datetime
    status: Literal["planned", "in_progress", "completed", "cancelled", "missed"]


class HistorySummary(StrictModel):
    task_title: str = Field(min_length=1, max_length=200)
    estimated_minutes: int = Field(ge=1, le=1440)
    actual_minutes: int = Field(ge=0, le=1440)
    completed_at: datetime


class CalendarContext(StrictModel):
    """Client-computed current local date and minute facts supplied to the model."""

    current_date: date
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)
    weekday: int = Field(ge=0, le=6, description="0 is Sunday, 6 is Saturday")
    current_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    hour: int = Field(ge=0, le=23)
    minute: int = Field(ge=0, le=59)


class TaskStep(StrictModel):
    title: str = Field(min_length=1, max_length=200)
    estimated_minutes: int = Field(ge=5, le=1440)


class ScheduleMove(StrictModel):
    block_id: str = Field(min_length=1, max_length=100)
    title: str | None = Field(default=None, max_length=200)
    from_start_at: datetime
    from_end_at: datetime
    start_at: datetime
    end_at: datetime


class AdjustScheduleProposal(StrictModel):
    kind: Literal["adjust_schedule"] = "adjust_schedule"
    title: str = Field(min_length=1, max_length=200)
    start_at: datetime
    end_at: datetime
    estimated_minutes: int = Field(ge=5, le=1440)
    priority: Literal["low", "medium", "high"] = "high"
    rationale: str = Field(min_length=1, max_length=500)
    moves: list[ScheduleMove] = Field(min_length=1, max_length=20)


class ShiftGroupProposal(StrictModel):
    kind: Literal["shift_group"] = "shift_group"
    title: str = Field(min_length=1, max_length=200)
    rationale: str = Field(min_length=1, max_length=500)
    moves: list[ScheduleMove] = Field(min_length=1, max_length=20)


class PromptOverrides(StrictModel):
    base_system_prompt: str | None = Field(default=None, min_length=1, max_length=8000)
    persona_prompts: dict[str, str] = Field(default_factory=dict)
    expression_style_prompts: dict[str, str] = Field(default_factory=dict)
    supervision_prompts: dict[str, str] = Field(default_factory=dict)
    output_rules: list[str] | None = Field(default=None, max_length=20)
    note_title_prompt: str | None = Field(default=None, min_length=1, max_length=4000)


class CreateScheduleProposal(StrictModel):
    kind: Literal["create_schedule"] = "create_schedule"
    title: str = Field(min_length=1, max_length=200)
    start_at: datetime
    end_at: datetime
    estimated_minutes: int = Field(ge=5, le=1440)
    priority: Literal["low", "medium", "high"] = "medium"
    rationale: str = Field(min_length=1, max_length=500)


class RescheduleProposal(StrictModel):
    kind: Literal["reschedule"] = "reschedule"
    target_id: str = Field(min_length=1, max_length=100)
    start_at: datetime
    end_at: datetime
    rationale: str = Field(min_length=1, max_length=500)


class CancelProposal(StrictModel):
    kind: Literal["cancel"] = "cancel"
    target_id: str = Field(min_length=1, max_length=100)
    rationale: str = Field(min_length=1, max_length=500)


class BreakdownProposal(StrictModel):
    kind: Literal["breakdown"] = "breakdown"
    title: str = Field(min_length=1, max_length=200)
    start_at: datetime
    priority: Literal["low", "medium", "high"] = "medium"
    steps: list[TaskStep] = Field(min_length=2, max_length=8)
    rationale: str = Field(min_length=1, max_length=500)


class RecurrenceRuleDraft(StrictModel):
    title: str = Field(min_length=1, max_length=200)
    frequency: Literal["daily", "weekly", "interval", "monthly"]
    interval: int = Field(default=1, ge=1, le=30)
    weekdays: list[int] = Field(default_factory=list, max_length=7)
    month_days: list[int] = Field(default_factory=list, max_length=31)
    start_time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    duration_minutes: int = Field(ge=5, le=1440)
    time_source: Literal["user", "suggested"] = "suggested"

    @model_validator(mode="after")
    def validate_frequency_details(self) -> "RecurrenceRuleDraft":
        if any(day < 1 or day > 7 for day in self.weekdays):
            raise ValueError("星期必须在周一至周日之间。")
        if any(day < 1 or day > 31 for day in self.month_days):
            raise ValueError("每月日期必须在 1 至 31 之间。")
        if self.frequency == "weekly" and not self.weekdays:
            raise ValueError("每周重复必须选择至少一个星期。")
        if self.frequency == "monthly" and not self.month_days:
            raise ValueError("每月重复必须选择至少一个日期。")
        return self


class RecurrencePeriodDraft(StrictModel):
    name: str = Field(min_length=1, max_length=100)
    start_date: date
    end_date: date | None = None
    rules: list[RecurrenceRuleDraft] = Field(min_length=1, max_length=8)


class RecurrenceProposal(StrictModel):
    kind: Literal["recurrence"] = "recurrence"
    title: str = Field(min_length=1, max_length=200)
    periods: list[RecurrencePeriodDraft] = Field(min_length=1, max_length=6)
    rationale: str = Field(min_length=1, max_length=500)


ActionProposal = Annotated[
    CreateScheduleProposal
    | RescheduleProposal
    | CancelProposal
    | BreakdownProposal
    | AdjustScheduleProposal
    | ShiftGroupProposal
    | RecurrenceProposal,
    Field(discriminator="kind"),
]


class AssistantRequest(StrictModel):
    message: str = Field(min_length=1, max_length=4000)
    timezone: str = Field(default="Asia/Shanghai", min_length=1, max_length=100)
    client_now: datetime | None = None
    calendar_context: CalendarContext | None = None
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    recent_messages: list[RecentMessage] = Field(default_factory=list, max_length=8)
    schedule_summary: list[ScheduleSummary] = Field(default_factory=list, max_length=20)
    recent_history: list[HistorySummary] = Field(default_factory=list, max_length=20)
    model_provider: ModelProviderId | None = None
    model: str | None = Field(default=None, min_length=1, max_length=100)
    relay_base_url: str | None = Field(default=None, max_length=500)
    prompt_overrides: PromptOverrides | None = None


class RelayModelsRequest(StrictModel):
    """Connection details supplied for one model-list lookup and never persisted."""

    relay_base_url: str = Field(min_length=8, max_length=500)


class RelayModelsResponse(StrictModel):
    models: list[str] = Field(max_length=200)


class NoteTitleRequest(StrictModel):
    content: str = Field(min_length=1, max_length=8000)
    model_provider: ModelProviderId | None = None
    model: str | None = Field(default=None, min_length=1, max_length=100)
    relay_base_url: str | None = Field(default=None, max_length=500)
    prompt_overrides: PromptOverrides | None = None


class NoteTitleOutput(StrictModel):
    title: str = Field(min_length=1, max_length=16)


class NoteTitleResponse(NoteTitleOutput):
    provider: str


class ModelOutput(StrictModel):
    reply: str = Field(min_length=1, max_length=4000)
    confidence: float = Field(ge=0, le=1)
    explanation: str = Field(min_length=1, max_length=1000)
    proposals: list[ActionProposal] = Field(default_factory=list, max_length=5)
    follow_up_questions: list[str] = Field(default_factory=list, max_length=3)
    warnings: list[str] = Field(default_factory=list, max_length=5)
    suggested_steps: list[TaskStep] = Field(default_factory=list, max_length=8)


class AssistantResponse(ModelOutput):
    provider: str


class ConversationRequest(StrictModel):
    purpose: Literal["chat", "diary", "memory"] = "chat"
    message: str = Field(min_length=1, max_length=4000)
    day: date
    client_now: datetime
    timezone: str = Field(default="Asia/Shanghai", min_length=1, max_length=100)
    day_context: dict[str, Any] = Field(default_factory=dict)
    recent_messages: list[RecentMessage] = Field(default_factory=list, max_length=40)
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    prompt_overrides: PromptOverrides | None = None
    memory_summary: str | None = Field(default=None, max_length=8000)
    model_provider: ModelProviderId | None = None
    model: str | None = Field(default=None, min_length=1, max_length=100)
    relay_base_url: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def limit_context(self) -> "ConversationRequest":
        if len(json.dumps(self.day_context, ensure_ascii=False)) > 50000:
            raise ValueError("当天上下文过长，请缩小记录范围。")
        return self


class ConversationResponse(StrictModel):
    # Transport envelope only: the model returns ordinary text, never this schema.
    reply: str = Field(min_length=1, max_length=16000)
    provider: str


class AnalysisTask(StrictModel):
    title: str = Field(min_length=1, max_length=200)
    status: Literal["completed", "missed"]
    scheduled_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    estimated_minutes: int | None = Field(default=None, ge=1, le=1440)
    actual_minutes: int | None = Field(default=None, ge=0, le=1440)
    start_delay_minutes: int | None = Field(default=None, ge=0, le=1440)
    start_offset_minutes: int | None = Field(default=None, ge=-10080, le=10080)
    completion_offset_minutes: int | None = Field(default=None, ge=-10080, le=10080)
    postponed_count: int = Field(default=0, ge=0, le=100)
    note: str | None = Field(default=None, max_length=300)


class AnalysisRequest(StrictModel):
    mode: Literal["summary", "chat"]
    message: str = Field(min_length=1, max_length=2000)
    timezone: str = Field(default="Asia/Shanghai", min_length=1, max_length=100)
    client_now: datetime
    tasks: list[AnalysisTask] = Field(default_factory=list, max_length=40)
    recent_messages: list[RecentMessage] = Field(default_factory=list, max_length=8)
    model_provider: ModelProviderId | None = None
    model: str | None = Field(default=None, min_length=1, max_length=100)
    relay_base_url: str | None = Field(default=None, max_length=500)
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    prompt_overrides: PromptOverrides | None = None


class AnalysisOutput(StrictModel):
    headline: str = Field(min_length=1, max_length=100)
    evidence: list[str] = Field(default_factory=list, max_length=3)
    suggestion: str = Field(min_length=1, max_length=300)
    reply: str = Field(min_length=1, max_length=2000)


class AnalysisResponse(AnalysisOutput):
    provider: str


class HealthResponse(StrictModel):
    status: Literal["ok"] = "ok"
    provider: str
    model: str
    source_revision: str = Field(pattern=r"^[0-9a-f]{64}$")


class SettingsResponse(StrictModel):
    """Runtime capabilities; account snapshots are stored on the private server."""

    provider: str
    model: str
    stateless: bool = False
    capabilities: list[str]
    model_timeout_seconds: float = Field(gt=0, le=300)
    available_providers: list[ModelProviderId]
    available_models: dict[str, list[str]]


class DeveloperInfoResponse(StrictModel):
    provider: str
    model: str
    base_system_prompt: str
    persona_prompts: dict[str, str]
    expression_style_prompts: dict[str, str]
    supervision_prompts: dict[str, str]
    output_rules: list[str]
    note_title_prompt: str
    request_context_fields: list[str]
