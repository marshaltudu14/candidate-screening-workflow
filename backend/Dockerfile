FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 MODELS_DIR=/models HF_HOME=/models/hf
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# CPU torch first, from its own index, so that the model libraries do not pull a GPU build.
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu
RUN pip install "gliner==0.2.31" huggingface_hub protobuf
COPY scripts/download_models.py /tmp/download_models.py
RUN python /tmp/download_models.py

COPY pyproject.toml alembic.ini ./
COPY app ./app
COPY migrations ./migrations
RUN pip install -e ".[ml]"

RUN useradd --uid 10001 --create-home app && mkdir -p /data/files && chown -R app /data
USER app
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
# No access log: the webhook address carries its secret.
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
