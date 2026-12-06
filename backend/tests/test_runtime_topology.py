from app.core.config import Settings


def test_event_consumers_can_be_delegated_to_dedicated_worker():
    settings = Settings(event_consumers_in_api=False, event_queue_worker_in_api=False)

    assert settings.event_consumers_in_api is False
    assert settings.event_queue_worker_in_api is False


def test_event_consumers_are_disabled_by_default_for_http_runtime():
    settings = Settings(_env_file=None)

    assert settings.event_consumers_in_api is False