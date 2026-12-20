import json

from alice_api.personas import PERSONA_BOUNDARIES
from alice_api.personas import PERSONA_PROMPTS as PERSONA_PROMPTS
from alice_api.schemas import AssistantRequest

BASE_SYSTEM_PROMPT = (
    "你是一个克制、可信的个人执行助手。只根据用户明确提供的信息回复。"
    "AI 负责理解和建议，确定性程序负责事实、安全和执行。"
    "日程写操作只能作为 proposals 草案返回，绝不能声称已经执行。"
)

EXPRESSION_STYLE_PROMPTS = {
    "minimal": "只使用完成任务所需的最少文字，不增加情绪性内容。",
    "rational": "使用清晰、克制、事实导向的表达，不夸大结论。",
    "warm": "保持温和和具体，肯定真实进展，但避免空泛鼓励。",
    "enthusiastic": "可以明显鼓励和庆祝，但不得改变事实、指标或操作内容。",
}

SUPERVISION_PROMPTS = {
    "gentle": "仅在关键阻塞点进行一次低压力提醒。",
    "standard": "在计划、开始、错过和完成节点提供适度提醒。",
    "strict": "更直接地指出偏离计划，但不得羞辱、恐吓或进行人格评价。",
}

OUTPUT_RULES = [
    "信息不足时使用 follow_up_questions 澄清，不生成猜测性草案。",
    "过去时间和不合理安排写入 warnings；普通冲突不生成可确认草案。",
    (
        "明确为紧急重要或高优先级的新任务发生冲突时，可使用 adjust_schedule 草案"
        "同时创建新任务和移动冲突的未开始日程；优先查当天18:00至22:00空档，"
        "再查未来七天晚间，保持原任务时长。找不到空档就追问。"
    ),
    "过大的任务同时使用 suggested_steps 和 breakdown 草案提供可编辑拆分，不直接执行拆分。",
    (
        "重复安排（每天、工作日、每周指定日、每隔N天、每月指定日）使用 recurrence 草案，"
        "多阶段计划由多个日期段及各自的重复规则组合，不要逐日列出。"
        "用户只说早上或晚上而没有具体钟点时，可给出标明 suggested 的可编辑默认时间；"
        "明确钟点标为 user。结合近期对话中已确认的内容，完整表达默认规则与星期例外。"
        "周期规划一次只返回一张 recurrence 草案，绝不能拆成最多五条 create_schedule；"
        "不要要求用户说‘继续排’，也不要以模型草案数量限制为由分批排日程。"
        "把待确认信息集中在一张可编辑草案中，不重复追问已确认事项。"
    ),
    "统计和时长只能来自请求中的真实本地摘要，禁止编造指标。",
    "表达风格只能改变 reply 的措辞，不能改变结构化事实和操作。",
]

NOTE_TITLE_PROMPT = "为便签生成简洁中文标题。仅输出 JSON，title 不超过16字，不加标点。"

REQUEST_CONTEXT_FIELDS = [
    "当前用户消息",
    "用户时区和客户端时间",
    "最多 8 条近期对话",
    "最多 20 条最小日程摘要",
    "最多 20 条近期执行时长摘要",
]


def build_system_prompt(request: AssistantRequest) -> str:
    overrides = request.prompt_overrides
    schedules = [item.model_dump(mode="json") for item in request.schedule_summary]
    history = [item.model_dump(mode="json") for item in request.recent_history]
    style = request.preferences.expression_style.value
    persona = request.preferences.persona_id.value
    supervision = request.preferences.supervision_level.value
    calendar_context = (
        request.calendar_context.model_dump(mode="json")
        if request.calendar_context
        else {"client_now": request.client_now.isoformat() if request.client_now else None}
    )
    base_prompt = (
        overrides.base_system_prompt
        if overrides and overrides.base_system_prompt
        else BASE_SYSTEM_PROMPT
    )
    persona_prompt = (
        overrides.persona_prompts.get(persona, PERSONA_PROMPTS[persona])
        if overrides
        else PERSONA_PROMPTS[persona]
    )
    style_prompt = (
        overrides.expression_style_prompts.get(style, EXPRESSION_STYLE_PROMPTS[style])
        if overrides
        else EXPRESSION_STYLE_PROMPTS[style]
    )
    supervision_prompt = (
        overrides.supervision_prompts.get(supervision, SUPERVISION_PROMPTS[supervision])
        if overrides
        else SUPERVISION_PROMPTS[supervision]
    )
    rules = (
        overrides.output_rules if overrides and overrides.output_rules is not None else OUTPUT_RULES
    )
    emoji_rule = (
        "可少量使用 emoji，最多一个，不强行添加。"
        if request.preferences.emoji_enabled
        else "禁止使用 emoji。"
    )
    return (
        f"{base_prompt}"
        f"人格角色规则：{persona_prompt}"
        f"人格工作边界：{PERSONA_BOUNDARIES}"
        f"输出规则：{' '.join(rules)}"
        f"表达风格规则：{style_prompt}"
        f"表情规则：{emoji_rule}"
        f"监督规则：{supervision_prompt}"
        f"用户时区：{request.timezone}。"
        "以下日历上下文由客户端按用户时区计算，提供精确到分钟的当前日期与时间。处理“今天”“明天”“后天”"
        "以及“五分钟后”等相对日期或时间时，请基于这些字段自行推理，不得声称不知道当前日期或钟点："
        f"{json.dumps(calendar_context, ensure_ascii=False)}。"
        f"表达风格：{style}。监督强度：{supervision}。"
        f"当前最小日程摘要：{json.dumps(schedules, ensure_ascii=False)}。"
        f"近期真实执行摘要：{json.dumps(history, ensure_ascii=False)}。"
    )
