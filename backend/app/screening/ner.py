"""Name, location and degree from a resume (GLiNER, loaded from the image, never downloaded here)."""
from functools import lru_cache
from pathlib import Path

LABELS = ["person name", "location", "degree"]


@lru_cache
def _model(models_dir: str):
    from gliner import GLiNER

    return GLiNER.from_pretrained(str(Path(models_dir) / "gliner"), local_files_only=True)


def entities(text: str, models_dir: str) -> dict[str, str]:
    """Best match per label over the first pieces of the text."""
    best: dict[str, tuple[float, str]] = {}
    for start in range(0, min(len(text), 4800), 1200):
        for found in _model(models_dir).predict_entities(text[start : start + 1200], LABELS, threshold=0.4):
            label = found["label"]
            if label not in best or found["score"] > best[label][0]:
                best[label] = (found["score"], found["text"].strip())
    return {label: value for label, (_, value) in best.items()}
