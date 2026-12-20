import pytest

from alice_api.analysis_prompt import build_analysis_prompt
from alice_api.personas import DAFEIYU_PERSONA, decorate_mock_reply
from alice_api.prompts import build_system_prompt
from alice_api.providers import MockModelProvider
from alice_api.schemas import (
    AnalysisRequest,
    AssistantRequest,
    ExpressionStyle,
    PersonaId,
    PromptOverrides,
    UserPreferences,
)


def fish(**changes: object) -> UserPreferences:
    return UserPreferences.model_validate({"persona_id": "whale_girl", **changes})


def test_persona_contains_distinctive_voice_and_explicit_work_boundaries() -> None:
    prompt = build_system_prompt(AssistantRequest(message="规划明天", preferences=fish()))
    for anchor in (
        "贪吃又嘴硬",
        "损友式吐槽",
        "用户已允许",
        "先听懂对方这一句话",
        "本鱼",
        "不是真实思维链",
    ):
        assert anchor in prompt
    assert "日程写操作只能作为 proposals 草案返回" in prompt
    assert "不能改变结构化事实和操作" in prompt
    assert "不改变事实、权限、置信度、时间或操作" in prompt
    alice = build_system_prompt(AssistantRequest(message="规划明天"))
    assert DAFEIYU_PERSONA not in alice
    assert "用户已允许本模式轻度吐槽" not in alice


def test_analysis_uses_selected_persona_overrides_style_and_emoji_controls() -> None:
    request = AnalysisRequest(
        mode="chat",
        message="看看执行情况",
        client_now="2026-10-25T20:00:00+08:00",
        preferences=fish(emoji_enabled=False),
    )
    prompt = build_analysis_prompt(request)
    assert DAFEIYU_PERSONA in prompt
    assert "禁止使用 emoji" in prompt
    assert "未开始、仍在进行中、未来任务不参与分析" in prompt
    overridden = build_analysis_prompt(
        request.model_copy(
            update={
                "prompt_overrides": PromptOverrides(
                    persona_prompts={"whale_girl": "自定义大肥鱼语气"}
                )
            }
        )
    )
    assert "自定义大肥鱼语气" in overridden
    assert DAFEIYU_PERSONA not in overridden
    assert "不创建、不修改日程" in overridden


def test_mock_banter_is_opt_in_and_yields_to_distress_minimal_and_stop_requests() -> None:
    original = "草案仍需确认。🎉"
    assert decorate_mock_reply(original, UserPreferences(), "我又刷手机了") == original
    assert "摸鱼搭子" in decorate_mock_reply(original, fish(), "我又刷手机了")
    assert decorate_mock_reply(original, fish(emoji_enabled=False), "正经点") == "草案仍需确认。"
    assert (
        decorate_mock_reply("待确认。", fish(expression_style="minimal"), "安排任务") == "待确认。"
    )
    for message in ("头昏，睡不着，真的难受", "我是不是废物，没救了", "不要再骂我"):
        assert decorate_mock_reply("先看记录。", fish(), message) == "先看记录。"
    assert (
        decorate_mock_reply("待确认。", fish(), "继续安排", recent_user_messages=("别骂了",))
        == "待确认。"
    )
    assert "大肥鱼" in decorate_mock_reply(
        "待确认。", fish(), "继续安排", recent_user_messages=("别骂了", "恢复大肥鱼")
    )


@pytest.mark.asyncio
async def test_mock_voice_never_changes_proposals_or_analysis_evidence() -> None:
    provider = MockModelProvider()
    request = AssistantRequest(
        message="每天晚上八点运动三十分钟",
        client_now="2026-10-25T10:00:00+08:00",
    )
    alice = await provider.respond(request)
    whale = await provider.respond(request.model_copy(update={"preferences": fish()}))
    assert whale.reply != alice.reply
    assert whale.model_dump(exclude={"reply"}) == alice.model_dump(exclude={"reply"})
    for style in ExpressionStyle:
        current = await provider.respond(
            request.model_copy(update={"preferences": fish(expression_style=style)})
        )
        assert current.proposals == alice.proposals

    analysis = AnalysisRequest(
        mode="summary",
        message="看看记录",
        client_now="2026-10-25T20:00:00+08:00",
        tasks=[{"title": "阅读", "status": "completed"}, {"title": "运动", "status": "missed"}],
    )
    normal = await provider.analyze(analysis)
    friendly = await provider.analyze(analysis.model_copy(update={"preferences": fish()}))
    assert "大肥鱼" in friendly.reply
    assert friendly.model_dump(exclude={"reply"}) == normal.model_dump(exclude={"reply"})
    assert friendly.evidence == normal.evidence
    assert fish().persona_id is PersonaId.WHALE_GIRL
