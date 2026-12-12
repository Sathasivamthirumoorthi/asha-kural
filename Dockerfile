FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATA_DIR=/data \
    PORT=8000

WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend/app backend/app
COPY frontend frontend
# Dev-only pages, tests and local model copies are not part of the image (also in .dockerignore).
# Offline models come from Hugging Face, or from a folder mounted at /app/frontend/models (compose MODELS_DIR).
RUN rm -rf frontend/dev frontend/tests frontend/src/gemma.js frontend/models

RUN useradd --create-home --uid 1000 app && mkdir -p /data && chown app:app /data
USER app

WORKDIR /app/backend
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '8000') + '/api/health', timeout=4)"

# Hosts like Render set PORT (Render: 10000); locally it is 8000.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips '*'"]
