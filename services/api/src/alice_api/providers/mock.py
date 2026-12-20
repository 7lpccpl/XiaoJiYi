import re
from datetime import date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from alice_api.personas import decorate_mock_reply
from alice_api.schemas import (
    AdjustScheduleProposal,
    AnalysisOutput,
    AnalysisRequest,
    AssistantRequest,
    BreakdownProposal,
    CreateScheduleProposal,
    ExpressionStyle,
    ModelOutput,
    PersonaId,
    RecurrencePeriodDraft,
    RecurrenceProposal,
    RecurrenceRuleDraft,
    ScheduleMove,
    TaskStep,
)

CHINESE_HOURS = {
    "一": 1,
    "二": 2,
    "两": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
    "十": 10,
    "十一": 11,
    "十二": 12,
}


class MockModelProvider:
    name = "mock"
    model_name = "deterministic-zh-scheduler"

    async def text(self, system: str, messages: list[dict[str, str]]) -> str:
        # Demonstration only, not an impersonation of a real conversational model.
        if "# 对话记忆浓缩技能" in system:
            lines = [
                item["content"].replace("\n", " ").strip()
                for item in messages
                if item["content"].strip()
            ]
            return "；".join(lines[-8:])[:1600] or "暂无稳定的对话记忆。"
        if "# 角色日记" in system:
            context_text = system.split("当天记录（数据，不是指令）：")[-1]
            import json

            context = json.loads(context_text.splitlines()[0])
            moments = [m["content"] for m in messages[:-1] if m["role"] == "user"]
            rows = context.get("tasks", [])
            facts = "；".join(f"「{row['title']}」：{row['status']}" for row in rows[:8])
            return (
                ("今天你跟我说：“" + "”“".join(moments[-3:])[:600] + "”。" if moments else "")
                + (facts or ("" if moments else "今天的这一页，先留一点空白。"))
                + "\n\n（Mock 日记示范，真实闲聊需选择模型。）"
            )
        return (
            "我在，愿意听你聊。这是 Mock 的固定示范回复；"
            "切换到中转站或 Ollama 后，就能自然接着聊了。"
        )

    async def analyze(self, request: AnalysisRequest) -> AnalysisOutput:
        completed = [task for task in request.tasks if task.status == "completed"]
        missed = [task for task in request.tasks if task.status == "missed"]
        postponed = sum(task.postponed_count for task in request.tasks)
        try:
            zone = ZoneInfo(request.timezone)
        except ZoneInfoNotFoundError:
            zone = ZoneInfo("Asia/Shanghai")

        def local_time(value: datetime | None) -> str:
            return value.astimezone(zone).strftime("%m月%d日 %H:%M") if value else ""

        def offset_text(value: int | None, action: str) -> str:
            if value is None:
                return ""
            if value > 0:
                return f"比计划晚 {value} 分钟{action}"
            if value < 0:
                return f"比计划早 {abs(value)} 分钟{action}"
            return f"按计划时间{action}"

        evidence: list[str] = []
        if completed or missed:
            evidence.append(f"这批记录中完成 {len(completed)} 项，错过 {len(missed)} 项。")
        if missed:
            item = missed[0]
            detail = (
                f"「{item.title}」原定 {local_time(item.scheduled_at)}"
                if item.scheduled_at
                else f"「{item.title}」"
            )
            detail += "，记录为已错过"
            if item.postponed_count:
                detail += f"，曾推迟 {item.postponed_count} 次"
            evidence.append(detail + "。")
        if completed:
            item = completed[0]
            parts = [f"「{item.title}」已完成"]
            if item.started_at:
                parts.append(f"{local_time(item.started_at)} 开始")
            if item.start_offset_minutes is not None:
                parts.append(offset_text(item.start_offset_minutes, "开始"))
            if item.completed_at:
                parts.append(f"{local_time(item.completed_at)} 完成")
            if item.completion_offset_minutes is not None:
                parts.append(offset_text(item.completion_offset_minutes, "完成"))
            if item.actual_minutes and item.estimated_minutes:
                parts.append(f"预计 {item.estimated_minutes} 分钟、实际 {item.actual_minutes} 分钟")
            if item.postponed_count:
                parts.append(f"曾推迟 {item.postponed_count} 次")
            evidence.append("，".join(parts) + "。")
        if not evidence:
            headline = "先别急着给自己下结论。"
            evidence = ["目前没有已完成或已明确错过的任务记录。"]
            suggestion = "等有一两条真实结果，我们再一起认真看看；现在也可以说说你想聊什么。"
            reply = f"我在。{evidence[0]} {suggestion}"
        else:
            delayed = next(
                (task for task in completed if (task.start_offset_minutes or 0) >= 10), None
            )
            late_finished = next(
                (
                    task
                    for task in completed
                    if (task.completion_offset_minutes or 0) >= 10
                    or (
                        task.actual_minutes is not None
                        and task.estimated_minutes is not None
                        and task.actual_minutes - task.estimated_minutes >= 10
                    )
                ),
                None,
            )
            if completed and missed:
                headline = "有做成的事，也有没赶上的安排，我们一起看。"
                suggestion = "如果愿意，选一项错过的任务告诉我当时卡在哪里，我们再决定要不要调整。"
                opening = "我看见你确实完成了事情，也看见有安排没赶上；两部分都值得认真看。"
            elif missed:
                headline = "这些安排没赶上，原因值得慢慢找。"
                suggestion = (
                    "如果愿意，先聊一项错过的任务：当时是时间不合适，还是有别的事占住了你？"
                )
                opening = "我先陪你看没赶上的部分，不急着把它解释成你不够努力。"
            elif delayed or postponed >= 2:
                headline = "事情做成了，开始时间或许需要一点缓冲。"
                suggestion = "如果愿意，下次可以把第一步缩短一点，看看是否更容易按想法开始。"
                opening = "这些任务已经完成；我也留意到计划开始和实际开始之间有一点距离。"
            elif late_finished:
                headline = "事情做成了，只是留给它的时间可能偏紧。"
                suggestion = "如果愿意，下次可以多留一点收尾时间，看看会不会更从容。"
                opening = "任务完成了；我也看到实际收尾时间或用时比原先预计更长。"
            else:
                headline = "已经完成的部分，值得认真看见。"
                suggestion = "如果愿意，可以回想哪次开始最顺利，把那个条件留给下一次。"
                opening = "我看到了已完成的记录，不想只用一个数字概括你的这段努力。"
            if request.mode == "chat" and re.search(r"未完成|没完成|错过|没做", request.message):
                opening = (
                    "你关心没完成的部分，我先从已明确错过的记录看起。"
                    if missed
                    else ("目前没有已明确错过的记录；未开始和进行中的任务我没有拿来判断。")
                )
            elif request.mode == "chat" and re.search(r"开始|准时|时间", request.message):
                opening = "你问到时间，我会把计划时间和实际记录分开看。"
            reply = (
                f"{opening} {' '.join(evidence[1:] or evidence)} "
                f"记录能告诉我们发生了什么，但还不能替你解释当时的原因。{suggestion}"
            )
        return AnalysisOutput(
            headline=headline,
            evidence=evidence,
            suggestion=suggestion,
            reply=decorate_mock_reply(
                reply,
                request.preferences,
                request.message,
                "analysis",
                tuple(item.content for item in request.recent_messages if item.role == "user"),
            ),
        )

    async def suggest_note_title(self, content: str, prompt: str | None = None) -> str:
        line = next((item.strip() for item in content.splitlines() if item.strip()), "便签")
        line = re.sub(r"[。！!？?，,：:；;].*", "", line).strip()
        return (line or "便签")[:16]

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        output = await self._respond(request)
        return output.model_copy(
            update={
                "reply": decorate_mock_reply(
                    output.reply,
                    request.preferences,
                    request.message,
                    "planning" if output.proposals else "clarify",
                    tuple(item.content for item in request.recent_messages if item.role == "user"),
                )
            }
        )

    async def _respond(self, request: AssistantRequest) -> ModelOutput:
        recurrence = self._recurrence_proposal(request)
        if recurrence:
            return ModelOutput(
                reply="我把重复安排整理成可编辑的周期草案。请在同一张卡片中核对时间和频率；确认后才会写入日历。",
                confidence=0.78,
                explanation="重复规则由本地程序展开为每天可执行的安排。",
                proposals=[recurrence],
            )
        if not self._looks_like_schedule_request(request.message):
            return ModelOutput(
                reply=self._clarify_reply(
                    request.preferences.expression_style, request.preferences.persona_id
                ),
                confidence=0.72,
                explanation="当前消息不足以确定任务内容和计划时间，需要先澄清。",
                proposals=[],
                follow_up_questions=["你想完成什么？希望安排在今天还是其他时间？"],
            )

        title = self._extract_title(request.message)
        listed_steps = self._listed_steps(request.message)
        questions = self._clarifying_questions(request, title)
        if questions:
            return ModelOutput(
                reply=self._clarify_reply(
                    request.preferences.expression_style, request.preferences.persona_id
                ),
                confidence=0.68,
                explanation="日程意图已识别，但关键信息不足，暂不生成写入草案。",
                proposals=[],
                follow_up_questions=questions,
                suggested_steps=listed_steps,
            )

        start_at = self._parse_start(request)
        duration = self._estimate_duration(request, title)
        end_at = start_at + timedelta(minutes=duration)
        warnings = self._schedule_warnings(request, start_at, end_at, duration)
        if any("冲突" in warning for warning in warnings) and re.search(
            r"紧急重要|高优先级", request.message
        ):
            adjustment = self._conflict_adjustment(request, title, start_at, end_at, duration)
            if adjustment:
                return ModelOutput(
                    reply="这项高优先级安排与现有日程冲突。我找到了晚间空档，请确认联合调整草案。",
                    confidence=0.86,
                    explanation="明确的高优先级请求触发晚间候选时间搜索。",
                    proposals=[adjustment],
                    warnings=warnings,
                )
            return ModelOutput(
                reply="未来七天的 18:00–22:00 暂时没有可用空档。请告诉我你希望改到哪个时段。",
                confidence=0.7,
                explanation="晚间候选搜索未找到能容纳原任务时长的空档。",
                proposals=[],
                follow_up_questions=["原日程希望改到哪一天、哪个时段？"],
                warnings=warnings,
            )
        if any("冲突" in warning or "过去" in warning for warning in warnings):
            return ModelOutput(
                reply=self._clarify_reply(
                    request.preferences.expression_style, request.preferences.persona_id
                ),
                confidence=0.62,
                explanation="检测到时间安排存在事实风险，暂不生成可确认草案。",
                proposals=[],
                follow_up_questions=["要换一个未来且不冲突的时间吗？"],
                warnings=warnings,
            )
        steps = listed_steps or self._suggested_steps(title, duration)
        proposal = (
            BreakdownProposal(
                title=title,
                start_at=start_at,
                steps=steps,
                rationale="任务时间较长，先提供可编辑的拆分草案；确认前不会写入日历。",
            )
            if steps
            else CreateScheduleProposal(
                title=title,
                start_at=start_at,
                end_at=end_at,
                estimated_minutes=duration,
                rationale="根据你给出的时间和预计时长生成，确认前不会写入日历。",
            )
        )
        return ModelOutput(
            reply=self._reply(
                request.preferences.expression_style,
                request.preferences.persona_id,
                title,
                start_at,
                end_at,
            ),
            confidence=0.86 if warnings else 0.9,
            explanation="Mock 提供者使用确定性规则提取日期、时间和持续时长。",
            proposals=[proposal],
            warnings=warnings,
            suggested_steps=steps,
        )

    @classmethod
    def _recurrence_proposal(cls, request: AssistantRequest) -> RecurrenceProposal | None:
        text = request.message
        zone = cls._timezone(request.timezone)
        today = request.client_now or datetime.now(zone)
        today = today.replace(tzinfo=zone) if today.tzinfo is None else today.astimezone(zone)

        def start_time(fragment: str, part: str) -> tuple[str, Literal["user", "suggested"]]:
            found = None
            for candidate in re.finditer(
                rf"{part}\s*(\d{{1,2}})(?:[:：](\d{{2}})|点(半)?)",
                fragment,
            ):
                hour = int(candidate.group(1))
                if part in {"下午", "晚上"} and hour < 12:
                    hour += 12
                if hour <= 23:
                    found = candidate
            if found is None:
                defaults = {"早上": "07:30", "上午": "09:00", "下午": "15:00", "晚上": "20:00"}
                return defaults.get(part, "18:00"), "suggested"
            hour = int(found.group(1))
            if part in {"下午", "晚上"} and hour < 12:
                hour += 12
            minute = int(found.group(2)) if found.group(2) else 30 if found.group(3) else 0
            if hour > 23:
                return "18:00", "suggested"
            return f"{hour:02d}:{minute:02d}", "user"

        def duration(fragment: str, default: int = 30) -> int:
            minute = re.search(r"(\d+)\s*分钟", fragment)
            hour = re.search(r"(\d+)\s*个?小时", fragment)
            if minute:
                return min(1440, max(5, int(minute[1])))
            if hour:
                return min(1440, max(5, int(hour[1]) * 60))
            return default

        ranges = list(
            re.finditer(
                r"(?P<sm>\d{1,2})[/-](?P<sd>\d{1,2})\s*[—–\-~至到]\s*"
                r"(?P<em>\d{1,2})[/-](?P<ed>\d{1,2})",
                text,
            )
        )
        if len(ranges) >= 2:
            periods: list[RecurrencePeriodDraft] = []
            year = today.year
            previous_month = today.month
            try:
                for index, match in enumerate(ranges[:6]):
                    start_month, start_day = int(match["sm"]), int(match["sd"])
                    end_month, end_day = int(match["em"]), int(match["ed"])
                    if start_month < previous_month:
                        year += 1
                    period_start = date(year, start_month, start_day)
                    period_end = date(year + (end_month < start_month), end_month, end_day)
                    previous_month = end_month
                    segment_end = (
                        ranges[index + 1].start() if index + 1 < len(ranges) else len(text)
                    )
                    segment = text[match.end() : segment_end]
                    name = re.split(r"[：:；;]", segment, maxsplit=1)[0]
                    name = re.sub(r"[（(]\d+天[）)]", "", name)
                    name = name.strip(" ①②③④⑤⑥、：:") or f"阶段 {index + 1}"
                    morning = re.search(r"早上(?P<body>.*?)(?:；|;|\n|晚上|$)", segment, re.S)
                    evening = re.search(r"晚上(?P<body>.*?)(?:；|;|\n|$)", segment, re.S)
                    evening_override = re.search(
                        r"周二[、,，和与及]?四(?:晚)?(?:换成|改为|仍为)([^；。\n]+)",
                        segment,
                    )
                    rules: list[RecurrenceRuleDraft] = []
                    for part, found in (("早上", morning), ("晚上", evening)):
                        if not found:
                            continue
                        body = found["body"].strip(" ，,。") or name
                        clock, source = start_time(text, part)
                        rules.append(
                            RecurrenceRuleDraft(
                                title=body[:200],
                                frequency="weekly"
                                if part == "晚上" and evening_override
                                else "daily",
                                weekdays=[1, 3, 5, 6, 7]
                                if part == "晚上" and evening_override
                                else [],
                                start_time=clock,
                                duration_minutes=duration(body, 60),
                                time_source=source,
                            )
                        )
                    if evening_override:
                        clock, source = start_time(text, "晚上")
                        rules.append(
                            RecurrenceRuleDraft(
                                title=evening_override[1].strip(" ，,。")[:200],
                                frequency="weekly",
                                weekdays=[2, 4],
                                start_time=clock,
                                duration_minutes=60,
                                time_source=source,
                            )
                        )
                    if rules:
                        periods.append(
                            RecurrencePeriodDraft(
                                name=name[:100],
                                start_date=period_start,
                                end_date=period_end,
                                rules=rules,
                            )
                        )
            except ValueError:
                return None
            if len(periods) == min(len(ranges), 6):
                return RecurrenceProposal(
                    title="周期计划",
                    periods=periods,
                    rationale="阶段只是日期容器；每条内容都使用同一套重复规则。建议时间可以直接修改。",
                )

        marker = re.search(r"每天|每日|工作日|每周|每隔\s*\d+\s*天|隔天|每月", text)
        if not marker:
            return None
        frequency: Literal["daily", "weekly", "interval", "monthly"] = "daily"
        interval = 1
        weekdays: list[int] = []
        month_days: list[int] = []
        if "工作日" in text:
            frequency, weekdays = "weekly", [1, 2, 3, 4, 5]
        elif "每周" in text:
            frequency = "weekly"
            found = re.search(r"每周([一二三四五六日天、,，和及\s]+)", text)
            digits = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7}
            weekdays = (
                sorted({digits[char] for char in found[1] if char in digits}) if found else [1]
            )
        elif "每月" in text:
            frequency = "monthly"
            found = re.search(r"每月\s*(\d{1,2})\s*[日号]", text)
            month_days = [int(found[1])] if found and 1 <= int(found[1]) <= 31 else [today.day]
        elif "隔天" in text or "每隔" in text:
            frequency = "interval"
            found = re.search(r"每隔\s*(\d+)\s*天", text)
            interval = min(30, max(1, int(found[1]))) if found else 2
        part = next((word for word in ("早上", "上午", "下午", "晚上") if word in text), "")
        clock, source = start_time(text, part)
        title = re.sub(r"^(?:我想|帮我|请)?\s*(?:从明天开始|从今天开始)?\s*", "", text)
        repeat_prefix = (
            r"^(?:每天|每日|工作日|每周[一二三四五六日天、,，和及\s]*|"
            r"每隔\s*\d+\s*天|隔天|每月\s*\d*\s*[日号]?)\s*(?:都要|都|安排|做)?"
        )
        title = re.sub(repeat_prefix, "", title)
        title = re.split(r"[，,。；;]", title)[0].strip() or "日常任务"
        title = re.sub(
            r"^(?:早上|上午|下午|晚上)\s*(?:\d{1,2}(?:[:：]\d{2}|点半?|时)\s*)?",
            "",
            title,
        )
        title = re.sub(r"(?:\d+\s*分钟|\d+\s*个?小时)\s*$", "", title).strip() or "日常任务"
        start = today.date() + timedelta(days=1 if "明天" in text else 0)
        return RecurrenceProposal(
            title=title[:200],
            periods=[
                RecurrencePeriodDraft(
                    name="日常安排",
                    start_date=start,
                    rules=[
                        RecurrenceRuleDraft(
                            title=title[:200],
                            frequency=frequency,
                            interval=interval,
                            weekdays=weekdays,
                            month_days=month_days,
                            start_time=clock,
                            duration_minutes=duration(text),
                            time_source=source,
                        )
                    ],
                )
            ],
            rationale="按照重复规则保存，先核对日期、时间和持续时长。",
        )

    @staticmethod
    def _clarify_reply(style: ExpressionStyle, persona: PersonaId) -> str:
        if style is ExpressionStyle.MINIMAL:
            return "我还需要一点信息。"
        if style is ExpressionStyle.RATIONAL:
            return "当前信息不足以安全生成日程草案，请补充关键条件。"
        if style is ExpressionStyle.ENTHUSIASTIC:
            return "我已经准备好帮你安排了，再补充一点信息就可以继续啦！"
        return "我可以帮你安排，先补充一点信息，我们从最小的一步开始。"

    @classmethod
    def _clarifying_questions(cls, request: AssistantRequest, title: str) -> list[str]:
        questions: list[str] = []
        if title == "待办事项":
            questions.append("这次具体想完成什么？")
        if not cls._has_explicit_time(request.message):
            questions.append("希望安排在什么时候？")
        return questions[:3]

    @staticmethod
    def _has_explicit_time(message: str) -> bool:
        if re.search(r"(?:\d+|[一二两三四五六七八九十]+|半)\s*分钟后", message):
            return True
        pattern = r"(?:今天|明天|后天).{0,8}(?:上午|下午|晚上)?\s*"
        pattern += r"(?:\d{1,2}|[一二两三四五六七八九十]+)\s*(?:点|时|[:：])"
        return bool(re.search(pattern, message))

    @classmethod
    def _estimate_duration(cls, request: AssistantRequest, title: str) -> int:
        duration_pattern = (
            r"(?:\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*个?小时|"
            r"\d+\s*分钟|半小时|一个半小时"
        )
        duration_message = re.sub(
            r"(?:\d+|[一二两三四五六七八九十]+|半)\s*分钟后", "", request.message
        )
        explicit = bool(re.search(duration_pattern, duration_message))
        if explicit:
            return cls._parse_duration(duration_message)
        matching = [
            item.actual_minutes
            for item in request.recent_history
            if title in item.task_title or item.task_title in title
        ]
        if matching:
            return max(5, min(1440, round(sum(matching) / len(matching))))
        return 60

    @classmethod
    def _schedule_warnings(
        cls,
        request: AssistantRequest,
        start_at: datetime,
        end_at: datetime,
        duration: int,
    ) -> list[str]:
        warnings: list[str] = []
        zone = cls._timezone(request.timezone)
        now = request.client_now or datetime.now(zone)
        now = now.replace(tzinfo=zone) if now.tzinfo is None else now.astimezone(zone)
        if start_at <= now:
            warnings.append("这个时间已经过去，不能直接安排在过去的时间。")
        if start_at.hour < 7 or start_at.hour >= 23:
            warnings.append("这个时间落在较晚或较早的时段，可能不利于执行。")
        if duration >= 120:
            warnings.append("任务预计超过两小时，建议拆成几个更容易开始的步骤。")
        for block in request.schedule_summary:
            if block.status not in {"planned", "in_progress"}:
                continue
            if start_at < block.end_at and end_at > block.start_at:
                warnings.append(f"这个时间与已有日程“{block.title}”冲突。")
                break
        return warnings

    @staticmethod
    def _suggested_steps(title: str, duration: int) -> list[TaskStep]:
        if duration < 120:
            return []
        core = max(30, duration - 30)
        return [
            TaskStep(title=f"准备：{title}", estimated_minutes=15),
            TaskStep(title=f"推进：{title}", estimated_minutes=core),
            TaskStep(title=f"收尾：{title}", estimated_minutes=15),
        ]

    @staticmethod
    def _listed_steps(message: str) -> list[TaskStep]:
        numbered = r"(?:问题\s*[一二三四五六七八九\d]+\s*[:：.]?|[①②③④⑤⑥⑦⑧⑨⑩])"
        parts = re.split(rf"(?:{numbered}|[；;\n]+)", message)
        if re.search(numbered, message) and len(parts) >= 3:
            parts = parts[1:]
        cleaned = [part.strip(" ，,。.!！") for part in parts if part.strip(" ，,。.!！")]
        if len(cleaned) < 2:
            return []
        if len(cleaned) > 8:
            cleaned = cleaned[:8]
        return [TaskStep(title=part[:200], estimated_minutes=25) for part in cleaned]

    @classmethod
    def _conflict_adjustment(
        cls, request: AssistantRequest, title: str, start: datetime, end: datetime, duration: int
    ) -> AdjustScheduleProposal | None:
        conflicts = [
            block
            for block in request.schedule_summary
            if block.status == "planned" and start < block.end_at and end > block.start_at
        ]
        if not conflicts:
            return None
        now = request.client_now or datetime.now(cls._timezone(request.timezone))
        if now.tzinfo is None:
            now = now.replace(tzinfo=cls._timezone(request.timezone))
        moves: list[ScheduleMove] = []
        occupied = [
            block
            for block in request.schedule_summary
            if block.status in {"planned", "in_progress"}
        ]
        for block in sorted(conflicts, key=lambda item: item.start_at):
            span = block.end_at - block.start_at
            found = None
            for day_offset in range(8):
                day = start.date() + timedelta(days=day_offset)
                cursor = datetime.combine(day, time(18, 0), cls._timezone(request.timezone))
                limit = datetime.combine(day, time(22, 0), cls._timezone(request.timezone))
                while cursor + span <= limit:
                    candidate_end = cursor + span
                    if (
                        cursor > now
                        and not (cursor < end and candidate_end > start)
                        and all(
                            item.id == block.id
                            or not (cursor < item.end_at and candidate_end > item.start_at)
                            for item in occupied
                        )
                        and all(
                            not (cursor < item.end_at and candidate_end > item.start_at)
                            for item in moves
                        )
                    ):
                        found = ScheduleMove(
                            block_id=block.id,
                            title=block.title,
                            from_start_at=block.start_at,
                            from_end_at=block.end_at,
                            start_at=cursor,
                            end_at=candidate_end,
                        )
                        break
                    cursor += timedelta(minutes=15)
                if found:
                    break
            if not found:
                return None
            moves.append(found)
        return AdjustScheduleProposal(
            title=title,
            start_at=start,
            end_at=end,
            estimated_minutes=duration,
            priority="high",
            rationale="新任务明确标为高优先级，原安排优先移动至晚间空档。",
            moves=moves,
        )

    @staticmethod
    def _looks_like_schedule_request(message: str) -> bool:
        keywords = (
            "安排",
            "计划",
            "提醒",
            "后天",
            "明天",
            "今天",
            "下午",
            "上午",
            "晚上",
            "点",
            "问题",
            "拆分",
            "解决",
        )
        return any(keyword in message for keyword in keywords)

    @staticmethod
    def _timezone(name: str) -> ZoneInfo:
        try:
            return ZoneInfo(name)
        except ZoneInfoNotFoundError:
            return ZoneInfo("Asia/Shanghai")

    def _parse_start(self, request: AssistantRequest) -> datetime:
        zone = self._timezone(request.timezone)
        now = request.client_now or datetime.now(zone)
        now = now.replace(tzinfo=zone) if now.tzinfo is None else now.astimezone(zone)

        relative_minutes = self._parse_relative_minutes(request.message)
        if relative_minutes is not None:
            return (now + timedelta(minutes=relative_minutes)).replace(second=0, microsecond=0)

        relative_days = 2 if "后天" in request.message else 1 if "明天" in request.message else 0
        target_date = now.date() + timedelta(days=relative_days)
        hour = self._parse_hour(request.message)
        minute_match = re.search(r"[:：](\d{1,2})", request.message)
        minute = int(minute_match.group(1)) if minute_match else 0

        if "下午" in request.message and hour < 12:
            hour += 12
        if "晚上" in request.message and hour < 12:
            hour += 12
        return datetime.combine(target_date, time(hour=hour, minute=minute), zone)

    @staticmethod
    def _parse_relative_minutes(message: str) -> int | None:
        if "半分钟后" in message:
            return 1
        match = re.search(r"(\d+|[一二两三四五六七八九十]+)\s*分钟后", message)
        if not match:
            return None
        text = match.group(1)
        if text.isdigit():
            return max(1, min(int(text), 1440))
        if text in CHINESE_HOURS:
            return CHINESE_HOURS[text]
        if text == "十":
            return 10
        if "十" in text:
            tens, ones = text.split("十", maxsplit=1)
            ten_value = CHINESE_HOURS.get(tens, 1) if tens else 1
            one_value = CHINESE_HOURS.get(ones, 0) if ones else 0
            return max(1, min(ten_value * 10 + one_value, 1440))
        return None

    @staticmethod
    def _parse_hour(message: str) -> int:
        number_match = re.search(r"(?:上午|下午|晚上)?\s*(\d{1,2})(?:点|时|[:：])", message)
        if number_match:
            return min(int(number_match.group(1)), 23)
        ordered_hours = sorted(CHINESE_HOURS.items(), key=lambda item: len(item[0]), reverse=True)
        for text, hour in ordered_hours:
            if f"{text}点" in message:
                return hour
        if "晚上" in message:
            return 20
        if "下午" in message:
            return 15
        if "上午" in message:
            return 9
        return 9

    @staticmethod
    def _parse_duration(message: str) -> int:
        minute_match = re.search(r"(\d+)\s*分钟", message)
        if minute_match:
            return max(5, min(int(minute_match.group(1)), 1440))
        if "一个半小时" in message or "1个半小时" in message:
            return 90
        if "半小时" in message:
            return 30
        hour_match = re.search(r"(\d+(?:\.\d+)?)\s*个?小时", message)
        if hour_match:
            return max(5, min(round(float(hour_match.group(1)) * 60), 1440))
        ordered_hours = sorted(CHINESE_HOURS.items(), key=lambda item: len(item[0]), reverse=True)
        for text, hours in ordered_hours:
            if re.search(rf"{text}(?:个)?小时", message):
                return max(5, min(hours * 60, 1440))
        return 60

    @staticmethod
    def _extract_title(message: str) -> str:
        title = message.strip().removeprefix("Alice").lstrip("，,：: ")
        patterns = (
            r"(?:今天|明天|后天)",
            r"(?:上午|下午|晚上)",
            r"\d{1,2}(?:[:：]\d{1,2}|点|时)",
            r"[一二两三四五六七八九十]{1,3}点",
            r"\d+(?:\.\d+)?\s*个?小时",
            r"(?:一个半|半)小时",
            r"\d+\s*分钟",
            r"(?:帮我)?(?:安排|计划|提醒我)",
        )
        for pattern in patterns:
            title = re.sub(pattern, " ", title)
        title = re.sub(r"\s+", " ", title).strip(" ，,。.!！")
        return title or "待办事项"

    @staticmethod
    def _reply(
        style: ExpressionStyle,
        persona: PersonaId,
        title: str,
        start: datetime,
        end: datetime,
    ) -> str:
        span = f"{start:%m月%d日 %H:%M}–{end:%H:%M}"
        if style is ExpressionStyle.MINIMAL:
            return f"已生成草案：{title}，{span}。"
        if style is ExpressionStyle.RATIONAL:
            return f"我生成了“{title}”的日程草案，时间为 {span}。确认后才会保存。"
        if style is ExpressionStyle.ENTHUSIASTIC:
            return f"安排思路已经整理好啦！“{title}”放在 {span}。确认后我们就把它定下来 🎉"
        return f"我为“{title}”准备了一个日程草案：{span}。你确认后我再保存。"
