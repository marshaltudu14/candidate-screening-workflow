"""The shipped screener: local embedding and entity models on CPU. Model libraries load on first use."""
from functools import lru_cache
from pathlib import Path

from app.screening import ner
from app.screening.profile import find_email, find_phone, find_years, guess_name
from app.screening.redact import chunks, redact
from app.screening.score import remember_terms, score
from app.screening.types import Analysis, Criteria, Profile, Verdict
from app.settings import get_settings


@lru_cache
def _bert(models_dir: str):
    from transformers import AutoModel, AutoTokenizer

    path = str(Path(models_dir) / "bge")
    tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True)
    return tokenizer, AutoModel.from_pretrained(path, local_files_only=True).eval()


class ModelScreener:
    version = "bge-small-en-v1.5+gliner-small-v2.1"

    def __init__(self):
        self._terms = remember_terms(lambda texts: self.embed(texts))

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        import torch

        tokenizer, model = _bert(get_settings().models_dir)
        out: list[list[float]] = []
        for start in range(0, len(texts), 32):
            batch = tokenizer(
                texts[start : start + 32], padding=True, truncation=True, max_length=512, return_tensors="pt"
            )
            with torch.no_grad():
                first = model(**batch).last_hidden_state[:, 0]
            out.extend(torch.nn.functional.normalize(first, dim=1).tolist())
        return out

    def analyse(self, text: str) -> Analysis:
        s = get_settings()
        found = ner.entities(text, s.models_dir)
        name = guess_name(text) or found.get("person name")
        parts = chunks(redact(text, name))
        profile = Profile(
            name=name[:120] if name else None,
            phone=find_phone(text, s.simulated),
            email=find_email(text),
            years=find_years(text),
            location=found.get("location"),
            education=found.get("degree"),
        )
        return Analysis(profile, parts, self.embed(parts))

    def score(self, analysis: Analysis, criteria: Criteria) -> Verdict:
        s = get_settings()
        return score(analysis, criteria, self._terms, s.t_met, s.t_partial)
