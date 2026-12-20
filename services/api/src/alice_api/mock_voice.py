"""Deterministic persona flavor for Mock only; not injected into model prompts."""

import re

from alice_api.schemas import ExpressionStyle, PersonaId, UserPreferences

_PLAIN_CONTEXT = re.compile(
    r"正经|别演|别骂|不许骂|不要骂|安静|别开玩笑|认真点|认真一点|严肃|正式|"
    r"失眠|睡不着|头晕|头昏|难受|崩溃|没救|废物|抑郁|自杀|想死|不想活|医疗|诊断|法律|财务"
)


def decorate_mock_reply(
    reply: str,
    preferences: UserPreferences,
    message: str,
    scene: str = "planning",
    recent_user_messages: tuple[str, ...] = (),
) -> str:
    """Deterministic flavor only: never touch proposals, evidence or scheduling facts."""
    if preferences.persona_id is not PersonaId.WHALE_GIRL:
        return reply
    paused = False
    for item in (*recent_user_messages, message):
        if re.search(
            r"正经|别演|退出人设|安静点|别开玩笑|认真点|认真一点|(?:不可以|不要|别|不许)(?:再)?(?:骂|吐槽|损)",
            item,
        ):
            paused = True
        elif re.search(r"恢复人设|恢复大肥鱼|继续吐槽|可以吐槽|可以骂|骂我吧", item):
            paused = False
    plain = paused or bool(_PLAIN_CONTEXT.search(message))
    if not preferences.emoji_enabled or plain:
        reply = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]", "", reply).rstrip()
    if preferences.expression_style is ExpressionStyle.MINIMAL or plain:
        return reply
    if scene == "analysis":
        lead = "大肥鱼把鱼粮推旁边了。先看记录，不给你乱贴标签。"
    elif scene == "clarify":
        lead = "大肥鱼先收收尾巴，把缺的信息问清楚。"
    elif "刷手机" in message or "摸鱼" in message:
        lead = "你这摸鱼搭子，先把手机的全勤奖放一边。大肥鱼来理安排。"
    else:
        lead = "大肥鱼先放下鱼粮，正事给你理清楚。"
    return f"{lead}{reply}"
