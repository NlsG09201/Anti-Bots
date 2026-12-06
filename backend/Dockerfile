FROM python:3.11-slim AS build-deps

WORKDIR /build

# Keep Python's bundled packaging tools patched in both build and runtime layers.
RUN python -m pip install --no-cache-dir --upgrade pip setuptools wheel "jaraco.context>=6.1.0"

# Compilers and headers are only needed when pip builds a wheel.
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --prefix=/install -r requirements.txt
# Do not copy the build-time setuptools metadata into the runtime layer.
RUN find /install -type d -name 'setuptools-*.dist-info' -prune -exec rm -rf {} +

FROM python:3.11-slim AS runtime

WORKDIR /app

RUN python -m pip install --no-cache-dir --upgrade pip setuptools wheel "jaraco.context>=6.1.0"

# Weka requires a JVM. Keep only runtime libraries in the production image.
ENV JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
ENV PATH="${JAVA_HOME}/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl libgomp1 libpq5 openjdk-21-jre-headless \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build-deps /install/ /usr/local/
# The copied dependency prefix can contain older packaging metadata; re-assert patched tools last.
RUN python -m pip install --no-cache-dir --upgrade pip setuptools wheel "jaraco.context>=6.1.0" \
    && python -c 'import glob, importlib.metadata, os, shutil; keep="setuptools-"+importlib.metadata.version("setuptools")+".dist-info"; [shutil.rmtree(path) for path in glob.glob("/usr/local/lib/python3.11/site-packages/setuptools-*.dist-info") if os.path.basename(path) != keep]'
COPY . .

RUN adduser --disabled-password --gecos '' appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

CMD ["sh", "-c", "python scripts/render_check_env.py && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --timeout-graceful-shutdown 25"]
