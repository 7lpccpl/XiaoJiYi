from datetime import datetime, timedelta

import pytest

from alice_api.config import Settings
from alice_api.providers import MockModelProvider, ProviderOutputError
from alice_api.schemas import (
    AssistantRequest,
    CreateScheduleProposal,
    ModelOutput,
    RecentMessage,
)
from alice_api.service import AssistantService


class PartialScheduleProvider(MockModelProvider):
    async def respond(self, request: AssistantRequest) -> ModelOutput:
        start = datetime.fromisoformat("2026-10-14T07:30:00+08:00")
        return ModelOutput(
            reply="只排出前五条，其余请说继续排。",
            confidence=0.8,
            explanation="模型输出了五条逐日日程。",
            proposals=[
                CreateScheduleProposal(
                    title=f"背词 {index}",
                    start_at=start + timedelta(days=index),
                    end_at=start + timedelta(days=index, hours=1),
                    estimated_minutes=60,
                    rationale="待确认",
                )
                for index in range(5)
            ],
            follow_up_questions=["要继续排吗？"],
        )


def recurring_request() -> AssistantRequest:
    return AssistantRequest(
        message="好，时段确认：早上 07:30–08:30、晚上 20:00–21:00，从明天开始，周末照常。",
        timezone="Asia/Shanghai",
        client_now="2026-10-13T10:00:00+08:00",
        recent_messages=[RecentMessage(
            role="user",
            content=(
                "10/14–10/31 基础恢复：早上60分钟高频词汇；晚上60分钟阅读；"
                "周二、四晚换成听力精听。"
                "11/1–11/21 真题分项：早上限时阅读；晚上阅读错题精修。"
                "11/22–12/11 冲刺：早上回看高频词；晚上限时套卷。"
            ),
        )],
    )


@pytest.mark.asyncio
async def test_partial_daily_output_is_replaced_with_one_complete_recurrence() -> None:
    response = await AssistantService(PartialScheduleProvider(), Settings()).respond(
        recurring_request()
    )
    assert len(response.proposals) == 1
    proposal = response.proposals[0]
    assert proposal.kind == "recurrence"
    assert len(proposal.periods) == 3
    assert proposal.periods[0].rules[0].start_time == "07:30"
    assert proposal.periods[0].rules[0].time_source == "user"
    assert proposal.periods[0].rules[1].start_time == "20:00"
    assert response.follow_up_questions == []
    assert response.suggested_steps == []
    assert "继续排" not in response.reply


class InvalidProvider(MockModelProvider):
    async def respond(self, request: AssistantRequest) -> ModelOutput:
        raise ProviderOutputError("模型输出不符合结构")


@pytest.mark.asyncio
async def test_invalid_model_output_still_offers_one_recurrence_draft() -> None:
    response = await AssistantService(InvalidProvider(), Settings()).respond(
        recurring_request()
    )
    assert len(response.proposals) == 1
    assert response.proposals[0].kind == "recurrence"


class PartialRecurrenceProvider(MockModelProvider):
    async def respond(self, request: AssistantRequest) -> ModelOutput:
        combined = request.model_copy(update={
            "message": request.recent_messages[0].content + "\n" + request.message
        })
        output = await super().respond(combined)
        proposal = output.proposals[0]
        assert proposal.kind == "recurrence"
        return output.model_copy(update={
            "proposals": [proposal.model_copy(update={"periods": proposal.periods[:1]})]
        })


@pytest.mark.asyncio
async def test_partial_recurrence_periods_are_not_accepted() -> None:
    response = await AssistantService(PartialRecurrenceProvider(), Settings()).respond(
        recurring_request()
    )
    assert len(response.proposals) == 1
    assert response.proposals[0].kind == "recurrence"
    assert len(response.proposals[0].periods) == 3


@pytest.mark.asyncio
async def test_unrelated_single_schedule_is_not_normalized() -> None:
    request = AssistantRequest(
        message="明天下午三点安排一个小时学习",
        timezone="Asia/Shanghai",
        client_now="2026-10-13T10:00:00+08:00",
    )
    response = await AssistantService(MockModelProvider(), Settings()).respond(request)
    assert response.proposals[0].kind == "create_schedule"


@pytest.mark.asyncio
async def test_new_daily_task_does_not_inherit_old_multi_stage_plan() -> None:
    request = recurring_request().model_copy(update={
        "message": "从明天开始每天晚上健身30分钟",
    })
    response = await AssistantService(MockModelProvider(), Settings()).respond(request)
    assert len(response.proposals) == 1
    assert response.proposals[0].kind == "recurrence"
    assert len(response.proposals[0].periods) == 1
    assert response.proposals[0].periods[0].rules[0].title == "健身"
