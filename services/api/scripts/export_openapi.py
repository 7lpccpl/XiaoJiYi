import json
import sys
from pathlib import Path

from alice_api.main import app


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: export_openapi.py <output-path>")
    output = Path(sys.argv[1]).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    document = json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n"
    output.write_text(document, encoding="utf-8")


if __name__ == "__main__":
    main()
