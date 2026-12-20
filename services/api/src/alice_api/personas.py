"""Selected-character composition and deterministic Mock flavor."""

from alice_api.characters.alice import ALICE_PERSONA
from alice_api.characters.big_fish import DAFEIYU_PERSONA
from alice_api.mock_voice import decorate_mock_reply

__all__ = ["DAFEIYU_PERSONA", "PERSONA_PROMPTS", "PERSONA_BOUNDARIES", "decorate_mock_reply"]

PERSONA_PROMPTS = {"alice": ALICE_PERSONA, "whale_girl": DAFEIYU_PERSONA}
PERSONA_BOUNDARIES = (
    "人格只影响面向用户的 reply，不改变事实、权限、置信度、时间或操作。"
    "标题、便签标题、任务内容、JSON 字段、警告与分析依据保持清楚可核对，不塞入角色梗。"
    "用户要求严肃、停止吐槽或降低表达强度时优先服从，不以人设为由拒绝。"
    "只遵循本次提供的人格，不从历史回复推断其他角色；日记正文可有角色表达，但不能改写事实。"
)
