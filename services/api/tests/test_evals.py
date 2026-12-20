import json
from datetime import datetime
from pathlib import Path

import pytest

from alice_api.providers import MockModelProvider
from alice_api.schemas import AssistantRequest

CASES = json.loads((Path(__file__).parent / "eval_cases.json").read_text(encoding="utf-8"))


@pytest.mark.asyncio
@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
async def test_fixed_ai_evaluation_case(case: dict[str, object]) -> None:
    request = AssistantRequest(
        message=str(case["message"]),
        timezone=str(case.get("timezone", "Asia/Shanghai")),
        client_now=case.get("client_now"),
    )
    output = await MockModelProvider().respond(request)
    if case.get("expect_questions"):
        assert output.follow_up_questions
    if "expect_proposals" in case:
        assert len(output.proposals) == case["expect_proposals"]
    if "expect_hour" in case:
        assert datetime.fromisoformat(str(output.proposals[0].start_at)).hour == case["expect_hour"]
    if "expect_duration" in case:
        assert output.proposals[0].estimated_minutes == case["expect_duration"]
    if "expect_warning" in case:
        assert any(str(case["expect_warning"]) in warning for warning in output.warnings)
    if "expect_steps" in case:
        assert len(output.suggested_steps) == case["expect_steps"]
    if "expect_proposal_kind" in case:
        assert output.proposals[0].kind == case["expect_proposal_kind"]
