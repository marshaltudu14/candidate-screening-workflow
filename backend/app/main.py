import logging

from fastapi import FastAPI

from app import errors
from app.auth import routes as auth
from app.auth import users
from app.calling import rules, webhook
from app.candidates import routes as candidates
from app.gate import Gate
from app.intake import routes as intake
from app.openings import routes as openings
from app.overview import routes as overview
from app.settings import get_settings


def create_app() -> FastAPI:
    get_settings().check_provider()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # it would log the webhook address
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    errors.install(app)
    app.add_middleware(Gate)

    for module in (auth, users, openings, intake, candidates, overview, rules, webhook):
        app.include_router(module.router)

    @app.get("/api/health")
    def health():
        return {"ok": True}

    return app
