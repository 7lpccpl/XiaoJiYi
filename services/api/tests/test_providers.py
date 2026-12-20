import httpx
import pytest
import respx
from pydantic import ValidationError

from alice_api.providers import (
    MockModelProvider,
    OllamaModelProvider,
    ProviderOutputError,
    ProviderUnavailable,
)
from alice_api.schemas import (
    AssistantRequest,
    ExpressionStyle,
    HistorySummary,
    PersonaId,
    RecurrenceRuleDraft,
    ScheduleSummary,
    UserPreferences,
)


def test_weekly_recurrence_requires_a_weekday() -> None:
    with pytest.raises(ValidationError, match="每周重复必须选择至少一个星期"):
        RecurrenceRuleDraft(
            title="复习", frequency="weekly", weekdays=[],
            start_time="20:00", duration_minutes=60,
        )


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
async def test_persona_changes_wording_but_not_facts_or_operations() -> None:
    provider = MockModelProvider()
    alice = await provider.respond(
        AssistantRequest(
            message="明天下午三点安排一个小时学习 AIGC",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            preferences=UserPreferences(persona_id=PersonaId.ALICE),
        )
    )
    whale = await provider.respond(
        AssistantRequest(
            message="明天下午三点安排一个小时学习 AIGC",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            preferences=UserPreferences(persona_id=PersonaId.WHALE_GIRL),
        )
    )
    assert alice.reply != whale.reply
    assert "大肥鱼" in whale.reply
    assert "鲸鱼娘" not in whale.reply
    assert whale.proposals == alice.proposals
    assert whale.confidence == alice.confidence
    assert whale.explanation == alice.explanation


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


@pytest.mark.asyncio
async def test_ambiguous_intent_returns_questions_without_proposal() -> None:
    output = await MockModelProvider().respond(AssistantRequest(message="我想学习一下"))
    assert output.proposals == []
    assert output.follow_up_questions


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("message", "frequency", "weekdays", "interval"),
    [
        ("从明天开始每天晚上健身30分钟", "daily", [], 1),
        ("每周二、四晚上练听力30分钟", "weekly", [2, 4], 1),
        ("每隔2天晚上整理笔记30分钟", "interval", [], 2),
        ("工作日早上背单词30分钟", "weekly", [1, 2, 3, 4, 5], 1),
        ("每月15日晚上复盘30分钟", "monthly", [], 1),
    ],
)
async def test_common_recurrence_is_one_editable_proposal(
    message: str, frequency: str, weekdays: list[int], interval: int
) -> None:
    output = await MockModelProvider().respond(AssistantRequest(
        message=message, timezone="Asia/Shanghai", client_now="2026-10-13T10:00:00+08:00"
    ))
    assert not output.follow_up_questions
    assert len(output.proposals) == 1
    proposal = output.proposals[0]
    assert proposal.kind == "recurrence"
    rule = proposal.periods[0].rules[0]
    assert rule.frequency == frequency
    assert rule.weekdays == weekdays
    assert rule.interval == interval
    if "健身" in message:
        assert rule.title == "健身"


@pytest.mark.asyncio
async def test_multi_stage_plan_uses_same_recurrence_rules() -> None:
    output = await MockModelProvider().respond(AssistantRequest(
        message=(
            "10/14–10/31 基础：早上背词；晚上阅读；周二、四晚换成听力精听。"
            "11/1–11/21 真题：早上限时阅读；晚上复盘。"
        ),
        timezone="Asia/Shanghai", client_now="2026-10-13T10:00:00+08:00",
    ))
    assert output.proposals[0].kind == "recurrence"
    assert len(output.proposals[0].periods) == 2
    assert all(period.rules for period in output.proposals[0].periods)
    first_rules = output.proposals[0].periods[0].rules
    assert any(rule.weekdays == [2, 4] and rule.title == "听力精听" for rule in first_rules)
    assert any(rule.weekdays == [1, 3, 5, 6, 7] for rule in first_rules)


@pytest.mark.asyncio
async def test_long_task_gets_breakdown_suggestions() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(
            message="明天上午九点安排三个小时写报告",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
        )
    )
    proposal = output.proposals[0]
    assert proposal.kind == "breakdown"
    assert sum(step.estimated_minutes for step in proposal.steps) == 180
    assert len(output.suggested_steps) == 3
    assert any("超过两小时" in warning for warning in output.warnings)


@pytest.mark.asyncio
async def test_explicit_high_priority_conflict_offers_evening_adjustment() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(
            message="明天下午三点安排一小时紧急重要会议",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            schedule_summary=[ScheduleSummary(
                id="exercise", title="锻炼", start_at="2026-07-18T15:00:00+08:00",
                end_at="2026-07-18T16:00:00+08:00", status="planned",
            )],
        )
    )
    proposal = output.proposals[0]
    assert proposal.kind == "adjust_schedule"
    assert proposal.moves[0].block_id == "exercise"
    assert proposal.moves[0].start_at.hour == 18


@pytest.mark.asyncio
async def test_high_priority_conflict_asks_when_no_evening_slot_fits() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(
            message="明天下午三点安排一小时紧急重要会议",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            schedule_summary=[ScheduleSummary(
                id="long-task", title="长任务", start_at="2026-07-18T14:00:00+08:00",
                end_at="2026-07-18T19:00:00+08:00", status="planned",
            )],
        )
    )
    assert output.proposals == []
    assert output.follow_up_questions
    assert "没有可用空档" in output.reply


@pytest.mark.asyncio
async def test_list_of_problems_offers_steps_before_scheduling() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(message="帮我解决问题1：登录失败；问题2：数据丢失")
    )
    assert not output.proposals
    assert len(output.suggested_steps) >= 2
    assert output.follow_up_questions


@pytest.mark.asyncio
async def test_history_adjusts_implicit_duration() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(
            message="明天下午三点安排学习",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            recent_history=[
                HistorySummary(
                    task_title="学习 AIGC",
                    estimated_minutes=60,
                    actual_minutes=35,
                    completed_at="2026-07-16T08:00:00+08:00",
                )
            ],
        )
    )
    assert output.proposals[0].estimated_minutes == 35


@pytest.mark.asyncio
async def test_conflicting_schedule_is_warned_without_write_proposal() -> None:
    output = await MockModelProvider().respond(
        AssistantRequest(
            message="明天下午三点安排一个小时学习",
            timezone="Asia/Shanghai",
            client_now="2026-07-17T10:00:00+08:00",
            schedule_summary=[
                ScheduleSummary(
                    id="block-1",
                    title="已有会议",
                    start_at="2026-07-18T15:00:00+08:00",
                    end_at="2026-07-18T16:00:00+08:00",
                    status="planned",
                )
            ],
        )
    )
    assert output.proposals == []
    assert any("冲突" in warning for warning in output.warnings)
