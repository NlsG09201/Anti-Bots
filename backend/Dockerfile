FROM python:3.11-slim-bookworm AS build-deps

WORKDIR /build

# Build tooling is isolated in this stage and is not copied into the runtime image.
RUN python -m pip install --no-cache-dir --upgrade pip setuptools wheel "jaraco.context>=6.1.0"

RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --prefix=/install -r requirements.txt

FROM python:3.11-slim-bookworm AS runtime

WORKDIR /app

ENV JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
ENV PATH="${JAVA_HOME}/bin:${PATH}"

RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    curl libgomp1 libpq5 openjdk-21-jre-headless \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build-deps /install/ /usr/local/

# The Python base image may retain vulnerable ensurepip metadata; upgrade the
# runtime distributions too (the build stage is not the shipped environment).
RUN python -m pip install --no-cache-dir --upgrade --force-reinstall --no-deps \
      "wheel>=0.46.2" "jaraco.context>=6.1.0" \
    && python -c 'import importlib.metadata as m; assert m.version("wheel") >= "0.46.2"; assert m.version("jaraco.context") >= "6.1.0"; print("Verified wheel and jaraco.context runtime versions")'

# Replace every setuptools copy that may have come from the base image or
# dependency prefix, then verify the installed distribution before shipping.
RUN find /usr/local/lib/python3.11/site-packages -maxdepth 1 \
      \( -type d -name 'setuptools' -o -type d -name 'setuptools-*.dist-info' -o -type d -name 'setuptools*.egg-info' \) \
      -prune -exec rm -rf {} + \
    && python -m pip install --no-cache-dir --no-deps --force-reinstall "setuptools==84.2.1" \
    && python -c 'import importlib.metadata as m; v=m.version("setuptools"); assert v == "84.2.1", f"unexpected setuptools version: {v}"; print(f"Verified setuptools {v}")'

COPY . .

RUN adduser --disabled-password --gecos '' appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

CMD ["sh", "-c", "python scripts/render_check_env.py && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --timeout-graceful-shutdown 25"]
