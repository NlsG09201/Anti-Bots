"""AI Intelligence module tests."""

import pytest

from app.ai_intel.features.extractor import FeatureExtractor
from app.ai_intel.inference.engine import InferenceEngine
from app.ai_intel.models.base import ANOMALY_HEURISTIC
from app.ai_intel.schemas import ThreatClassification, ThreatLevel


def test_feature_extractor_viewbot_pattern():
    ext = FeatureExtractor()
    vec = ext.extract(
        event_type="viewer_join",
        metadata={
            "joins_per_minute": 250,
            "unique_ip_ratio": 0.2,
            "chat_participation_ratio": 0.02,
        },
        ip_intel={"is_proxy": True, "is_datacenter": True},
    )
    assert vec.joins_per_minute == 250
    assert vec.proxy_ratio >= 1.0
    assert len(vec.as_list()) == 16


def test_inference_engine_high_risk():
    ext = FeatureExtractor()
    vec = ext.extract(
        event_type="viewer_join",
        metadata={
            "joins_per_minute": 300,
            "viewer_growth_rate": 0.9,
            "silent_viewer_ratio": 0.8,
            "connection_sync_score": 0.75,
        },
        ip_intel={"is_proxy": True, "is_vpn": True, "is_datacenter": True},
    )
    engine = InferenceEngine()
    assessment = engine.infer(vec, coordination_score=0.6, reputation_penalty=0.2)
    assert assessment.risk_score >= 40
    assert assessment.attack_probability > 0.3
    assert assessment.classification in (
        ThreatClassification.VIEWBOT,
        ThreatClassification.COORDINATED,
        ThreatClassification.RAID,
        ThreatClassification.AUTOMATION,
    )


def test_heuristic_anomaly():
    feats = [200, 0.8, 5, 0.1, 0.7, 0.5, 0, 0.5, 0.3, 10, 0.2, 0.6, 30, 0, 0.2, 0.5]
    p = ANOMALY_HEURISTIC.predict_proba(feats)
    assert p > 0.2


@pytest.mark.asyncio
async def test_training_pipeline_bootstrap(tmp_path):
    from app.ai_intel.training.pipeline import TrainingPipeline
    from app.ai_intel.models.registry import MODEL_FILES, ModelRegistry

    registry = ModelRegistry(tmp_path / "models")
    result = await TrainingPipeline(model_registry=registry).run(tenant_id="tenant-test", min_samples=40)
    assert result["status"] == "ok"
    assert result["n_samples"] >= 40
    assert all((registry.model_path / filename).is_file() for filename in MODEL_FILES.values())



def test_model_registry_does_not_write_during_initialization(tmp_path):
    from app.ai_intel.models.registry import ModelRegistry

    model_path = tmp_path / "read-only-deployment-path"
    registry = ModelRegistry(model_path)
    assert registry.version == "1.0.0"
    assert registry.get_model("anomaly") is None
    assert not model_path.exists()


def test_model_registry_uses_tmp_on_vercel(monkeypatch, tmp_path):
    from app.ai_intel.models.registry import ModelRegistry

    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("TMPDIR", str(tmp_path))
    registry = ModelRegistry()
    assert registry.model_path == tmp_path / "streamshield" / "ai_models"



def test_model_registry_isolates_tenants(tmp_path, monkeypatch):
    from app.ai_intel.models.registry import ModelRegistry

    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setattr("app.ai_intel.models.registry.settings.ai_model_path", str(tmp_path / "models"))
    ModelRegistry._tenant_instances.clear()
    first = ModelRegistry.get_for_tenant("tenant-one")
    second = ModelRegistry.get_for_tenant("tenant-two")
    assert first.model_path != second.model_path
    assert first.model_path.parent == second.model_path.parent
    assert not first.model_path.exists()
    assert not second.model_path.exists()
