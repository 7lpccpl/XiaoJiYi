import re
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from alice_api.schemas import (
    AssistantRequest,
    CreateScheduleProposal,
    ExpressionStyle,
    ModelOutput,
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

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        if not self._looks_like_schedule_request(request.message):
            return ModelOutput(
                reply="我可以帮你把计划安排成明确的时间块。告诉我准备做什么和大概时间即可。",
                confidence=0.72,
                explanation="当前消息没有包含足够明确的日程安排意图。",
                proposals=[],
            )

        start_at = self._parse_start(request)
        duration = self._parse_duration(request.message)
        end_at = start_at + timedelta(minutes=duration)
        title = self._extract_title(request.message)
        proposal = CreateScheduleProposal(
            title=title,
            start_at=start_at,
            end_at=end_at,
            estimated_minutes=duration,
            rationale="根据你给出的时间和预计时长生成，确认前不会写入日历。",
        )
        return ModelOutput(
            reply=self._reply(request.preferences.expression_style, title, start_at, end_at),
            confidence=0.9,
            explanation="Mock 提供者使用确定性规则提取日期、时间和持续时长。",
            proposals=[proposal],
        )

    @staticmethod
    def _looks_like_schedule_request(message: str) -> bool:
        keywords = ("安排", "计划", "提醒", "明天", "今天", "下午", "上午", "晚上", "点")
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

        target_date = now.date() + timedelta(days=1 if "明天" in request.message else 0)
        hour = self._parse_hour(request.message)
        minute_match = re.search(r"[:：](\d{1,2})", request.message)
        minute = int(minute_match.group(1)) if minute_match else 0

        if "下午" in request.message and hour < 12:
            hour += 12
        if "晚上" in request.message and hour < 12:
            hour += 12
        return datetime.combine(target_date, time(hour=hour, minute=minute), zone)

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
        hour_match = re.search(r"(\d+(?:\.\d+)?)\s*个?小时", message)
        if hour_match:
            return max(5, min(round(float(hour_match.group(1)) * 60), 1440))
        if "一个半小时" in message or "1个半小时" in message:
            return 90
        if "半小时" in message:
            return 30
        return 60

    @staticmethod
    def _extract_title(message: str) -> str:
        title = message.strip().removeprefix("Alice").lstrip("，,：: ")
        patterns = (
            r"(?:今天|明天)",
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
    def _reply(style: ExpressionStyle, title: str, start: datetime, end: datetime) -> str:
        span = f"{start:%m月%d日 %H:%M}–{end:%H:%M}"
        if style is ExpressionStyle.MINIMAL:
            return f"已生成草案：{title}，{span}。"
        if style is ExpressionStyle.RATIONAL:
            return f"我生成了“{title}”的日程草案，时间为 {span}。确认后才会保存。"
        if style is ExpressionStyle.ENTHUSIASTIC:
            return f"安排思路已经整理好啦！“{title}”放在 {span}。确认后我们就把它定下来 🎉"
        return f"我为“{title}”准备了一个日程草案：{span}。你确认后我再保存。"
