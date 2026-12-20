"""A source fingerprint used by the local desktop launcher.

This is intentionally computed at process startup, not for every health request:
editing the files must make an already-running API report its original version.
"""

from hashlib import sha256
from pathlib import Path


def source_revision() -> str:
    source_root = Path(__file__).resolve().parent
    rows = [
        f"{path.relative_to(source_root).as_posix()}\t{sha256(path.read_bytes()).hexdigest()}\n"
        for path in source_root.rglob("*.py")
    ]
    return sha256("".join(sorted(rows)).encode("utf-8")).hexdigest()
