from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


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


class UserPreferences(StrictModel):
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
    status: Literal["planned", "in_progress", "completed", "cancelled"]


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


ActionProposal = Annotated[
    CreateScheduleProposal | RescheduleProposal | CancelProposal,
    Field(discriminator="kind"),
]


class AssistantRequest(StrictModel):
    message: str = Field(min_length=1, max_length=4000)
    timezone: str = Field(default="Asia/Shanghai", min_length=1, max_length=100)
    client_now: datetime | None = None
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    recent_messages: list[RecentMessage] = Field(default_factory=list, max_length=8)
    schedule_summary: list[ScheduleSummary] = Field(default_factory=list, max_length=20)


class ModelOutput(StrictModel):
    reply: str = Field(min_length=1, max_length=4000)
    confidence: float = Field(ge=0, le=1)
    explanation: str = Field(min_length=1, max_length=1000)
    proposals: list[ActionProposal] = Field(default_factory=list, max_length=5)


class AssistantResponse(ModelOutput):
    provider: str


class HealthResponse(StrictModel):
    status: Literal["ok"] = "ok"
    provider: str
    model: str

