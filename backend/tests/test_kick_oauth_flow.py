from urllib.parse import parse_qs, urlparse

from app.integrations.kick import oauth as kick_oauth


def test_kick_authorization_url_uses_oauth_host_and_pkce(monkeypatch):
    monkeypatch.setattr(kick_oauth.settings, "kick_client_id", "kick-client-id")
    monkeypatch.setattr(
        kick_oauth,
        "resolve_kick_redirect_uri",
        lambda: "https://anti-bots-api.vercel.app/api/v1/integrations/kick/callback",
    )

    authorization_url, state, verifier = kick_oauth.KickOAuth().build_authorize_payload()
    parsed = urlparse(authorization_url)
    params = parse_qs(parsed.query)

    assert parsed.scheme == "https"
    assert parsed.netloc == "id.kick.com"
    assert parsed.path == "/oauth/authorize"
    assert params["client_id"] == ["kick-client-id"]
    assert params["response_type"] == ["code"]
    assert params["redirect_uri"] == [
        "https://anti-bots-api.vercel.app/api/v1/integrations/kick/callback"
    ]
    assert params["state"] == [state]
    assert len(state) >= 32
    assert params["code_challenge_method"] == ["S256"]
    assert len(params["code_challenge"][0]) == 43
    assert verifier
    assert "api.kick.com/oauth/authorize" not in authorization_url
