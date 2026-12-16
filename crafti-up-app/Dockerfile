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
EXPOSE 8000

# Command to launch the verified production application
CMD ["uvicorn", "app_and_demo:app", "--host", "0.0.0.0", "--port", "8000"]
