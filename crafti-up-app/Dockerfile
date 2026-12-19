FROM python:3.11-slim

WORKDIR /app

# Install system dependencies for SQLite WAL and networks
RUN apt-get update && apt-get install -y --no-install-recommends \
    iproute2 \
    procps \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Expose default port
EXPOSE 8080

# Command to launch the verified production application
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen('http://localhost:%s/health'%os.environ.get('PORT','8080'))" || exit 1
CMD ["sh", "-c", "uvicorn app_and_demo:app --host 0.0.0.0 --port ${PORT:-8080}"]
