"""Fetches the pinned models into MODELS_DIR at image build time. Run time is offline."""
import json
import os
from pathlib import Path

from huggingface_hub import snapshot_download

ROOT = Path(os.environ.get("MODELS_DIR", "/models"))

MODELS = {
    "gliner": (
        "urchade/gliner_small-v2.1", "4e091416cf7c3481db542c2a3d26156916f3a47f",
        ["gliner_config.json", "pytorch_model.bin"],
    ),
    "deberta": (
        "microsoft/deberta-v3-small", "a36c739020e01763fe789b4b85e2df55d6180012",
        ["config.json", "spm.model", "tokenizer_config.json"],
    ),
    "bge": (
        "BAAI/bge-small-en-v1.5", "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a",
        ["config.json", "model.safetensors", "tokenizer*.json", "vocab.txt", "special_tokens_map.json"],
    ),
}


def main() -> None:
    for folder, (repo, revision, files) in MODELS.items():
        snapshot_download(repo, revision=revision, local_dir=ROOT / folder, allow_patterns=files)
    # GLiNER loads its backbone tokenizer and config by name: point it at the pinned local copy.
    config_path = ROOT / "gliner" / "gliner_config.json"
    config = json.loads(config_path.read_text())
    config["model_name"] = str(ROOT / "deberta")
    config_path.write_text(json.dumps(config))


if __name__ == "__main__":
    main()
