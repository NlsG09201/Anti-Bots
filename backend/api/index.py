"""Vercel Python Functions entrypoint for the StreamShield FastAPI app."""

from app.main import app

# Vercel's Python runtime detects the ASGI application exported as `app`.
