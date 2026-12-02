# Reproducible environment for judges: `docker build -t misread . && docker run -p 8000:8000 misread`
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 UV_LINK_MODE=copy
RUN pip install --no-cache-dir uv==0.9.28
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
COPY src ./src
RUN uv sync --frozen --no-dev
COPY . .
RUN uv sync --frozen --no-dev
EXPOSE 8000
# Serves the committed task set + results. Regenerate with: docker run misread uv run misread generate --n 24 --out /tmp/x
# PORT is set by hosts such as Render / Hugging Face Spaces; defaults to 8000 locally.
ENV PORT=8000
CMD ["sh", "-c", "uv run --no-dev misread serve --host 0.0.0.0 --port ${PORT}"]
