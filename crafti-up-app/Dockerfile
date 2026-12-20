FROM python:3.11-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends     iproute2     procps     && rm -rf /var/lib/apt/lists/*

COPY crafti-up-app/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Set working directory to the subfolder containing app_and_demo
WORKDIR /app/crafti-up-app

# Expose default port
EXPOSE 8080

# Command to launch the verified production application from within the subfolder
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen('http://localhost:%s/health'%os.environ.get('PORT','8080'))" || exit 1
CMD ["sh", "-c", "uvicorn app_and_demo:app --host 0.0.0.0 --port ${PORT:-8080}"]
