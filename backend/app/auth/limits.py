"""Wrong passwords, counted per address and email together. Unknown emails count like known ones, and one
address cannot lock a person out from another. Held in the api's memory: one api process."""
from time import monotonic

from app.errors import ApiError

TRIES = 5
LOCK_SECONDS = 15 * 60
MOST = 10_000
_tries: dict[tuple[str, str], tuple[int, float]] = {}  # (address, email): count, when the last lock runs from


def _count(key: tuple[str, str]) -> tuple[int, float]:
    count, since = _tries.get(key, (0, monotonic()))
    return (0, monotonic()) if monotonic() - since >= LOCK_SECONDS else (count, since)


def check(address: str, email: str) -> None:
    if _count((address, email))[0] >= TRIES:
        raise ApiError("too_many_attempts")


def failed(address: str, email: str) -> bool:
    """Records one wrong password; True when this one locks."""
    key = (address, email)
    count = _count(key)[0] + 1
    if len(_tries) >= MOST:
        del _tries[next(iter(_tries))]  # the oldest; the others keep their counts
    _tries[key] = (count, monotonic())
    return count >= TRIES


def passed(address: str, email: str) -> None:
    _tries.pop((address, email), None)


def clear() -> None:
    _tries.clear()
