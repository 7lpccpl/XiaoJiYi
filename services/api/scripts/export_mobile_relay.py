"""Bundle the server's public schemas and prompt defaults for offline Android validation."""

import json
from pathlib import Path

from alice_api.analysis_prompt import ANALYSIS_SYSTEM_PROMPT
from alice_api.conversation import CHAT_RULES, DIARY_SKILL, MEMORY_SKILL, STICKER_RULES
from alice_api.prompts import (
    BASE_SYSTEM_PROMPT,
    EXPRESSION_STYLE_PROMPTS,
    NOTE_TITLE_PROMPT,
    OUTPUT_RULES,
    PERSONA_BOUNDARIES,
    PERSONA_PROMPTS,
    SUPERVISION_PROMPTS,
)
from alice_api.schemas import AnalysisOutput, ModelOutput, NoteTitleOutput

target = Path(__file__).resolve().parents[3] / "apps/web/src/services/relay-contracts.json"
target.write_text(
    json.dumps(
        {
            "generated_by": "services/api/scripts/export_mobile_relay.py",
            "schemas": {
                "assistant": ModelOutput.model_json_schema(),
                "analysis": AnalysisOutput.model_json_schema(),
                "note": NoteTitleOutput.model_json_schema(),
            },
            "prompts": {
                "base": BASE_SYSTEM_PROMPT,
                "personas": PERSONA_PROMPTS,
                "persona_boundaries": PERSONA_BOUNDARIES,
                "styles": EXPRESSION_STYLE_PROMPTS,
                "supervision": SUPERVISION_PROMPTS,
                "rules": OUTPUT_RULES,
                "note": NOTE_TITLE_PROMPT,
                "analysis": ANALYSIS_SYSTEM_PROMPT,
                "chat": CHAT_RULES,
                "diary": DIARY_SKILL,
                "memory": MEMORY_SKILL,
                "stickers": STICKER_RULES,
            },
        },
        ensure_ascii=False,
        indent=2,
    )
    + "\n",
    encoding="utf-8",
)
print(f"Mobile relay contracts: {target}")
