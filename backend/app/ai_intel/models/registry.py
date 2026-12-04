"""Model registry — load/save sklearn models with safe serverless storage."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, Optional

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)
settings = get_settings()

MODEL_FILES = {
    "anomaly": "anomaly_iforest.joblib",
    "bot_classifier": "bot_classifier.joblib",
    "raid_predictor": "raid_predictor.joblib",
    "viewbot_predictor": "viewbot_predictor.joblib",
    "automation_detector": "automation_detector.joblib",
}


class ModelRegistry:
    _instance: Optional["ModelRegistry"] = None
    _tenant_instances: Dict[str, "ModelRegistry"] = {}
    _models: Dict[str, Any]

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self._models = {}
        # Vercel's deployment filesystem is read-only. Use its writable /tmp
        # directory for best-effort per-instance training artifacts; production
        # inference must continue with heuristics when no persisted model exists.
        if model_path is not None:
            self._path = Path(model_path)
        elif os.getenv("VERCEL", "").lower() in {"1", "true"}:
            self._path = Path(os.getenv("TMPDIR", "/tmp")) / "streamshield" / "ai_models"
        else:
            self._path = Path(settings.ai_model_path)
        self._version = self._load_version()

    @classmethod
    def get(cls) -> "ModelRegistry":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    @classmethod
    def get_for_tenant(cls, tenant_id: str) -> "ModelRegistry":
        """Return an isolated model store for one tenant."""
        normalized = str(tenant_id).strip()
        if not normalized or len(normalized) > 128:
            raise ValueError("A valid tenant identifier is required")
        cache_key = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        if cache_key not in cls._tenant_instances:
            base = cls().model_path
            cls._tenant_instances[cache_key] = cls(base / "tenants" / cache_key)
        return cls._tenant_instances[cache_key]

    def _load_version(self) -> str:
        meta = self._path / "metadata.json"
        if meta.is_file():
            try:
                return json.loads(meta.read_text(encoding="utf-8")).get("version", "1.0.0")
            except (OSError, ValueError, TypeError):
                logger.warning("model_metadata_load_failed")
        return "1.0.0"

    def get_model(self, name: str) -> Optional[Any]:
        if name in self._models:
            return self._models[name]
        fname = MODEL_FILES.get(name)
        if not fname:
            return None
        fpath = self._path / fname
        if not fpath.is_file():
            return None
        try:
            import joblib

            model = joblib.load(fpath)
            self._models[name] = model
            return model
        except Exception as exc:
            # Never expose model file contents or filesystem paths in logs.
            logger.warning("model_load_failed", name=name, error_type=type(exc).__name__)
            return None

    def save_model(self, name: str, model: Any, version: Optional[str] = None) -> None:
        fname = MODEL_FILES.get(name)
        if not fname:
            raise ValueError("Unknown model name")
        import joblib

        self._path.mkdir(parents=True, exist_ok=True)
        destination = self._path / fname
        temporary = destination.with_suffix(destination.suffix + ".tmp")
        try:
            joblib.dump(model, temporary)
            os.replace(temporary, destination)
            self._models[name] = model
            if version:
                self._version = version
                metadata_tmp = self._path / "metadata.json.tmp"
                metadata_tmp.write_text(
                    json.dumps({"version": version, "models": sorted(MODEL_FILES)}),
                    encoding="utf-8",
                )
                os.replace(metadata_tmp, self._path / "metadata.json")
        finally:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass

    @property
    def version(self) -> str:
        return self._version

    @property
    def model_path(self) -> Path:
        return self._path
