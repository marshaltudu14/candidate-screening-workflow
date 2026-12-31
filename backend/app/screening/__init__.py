import struct
from functools import lru_cache

from app.settings import get_settings


@lru_cache
def get_screener():
    """Imports stay here so the fake backend needs no model libraries."""
    if get_settings().screening_backend == "fake":
        from app.screening.fake import FakeScreener

        return FakeScreener()
    from app.screening.embed import ModelScreener

    return ModelScreener()


def pack(vectors: list[list[float]]) -> bytes:
    return b"".join(struct.pack(f"<{len(v)}f", *v) for v in vectors)


def unpack(data: bytes | None, count: int) -> list[list[float]]:
    if not data or not count:
        return []
    size = len(data) // count
    return [list(struct.unpack(f"<{size // 4}f", data[i : i + size])) for i in range(0, len(data), size)]
