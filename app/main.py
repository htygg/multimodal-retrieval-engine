from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.assets import router as assets_router
from app.api.routes import router
from app.core.config import get_settings
from app.storage.lancedb_store import LanceDBStore


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    app.state.store = LanceDBStore(settings.lancedb_uri)
    yield
    app.state.store.close()


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="Multimodal retrieval service powered by LanceDB.",
        lifespan=lifespan,
    )
    application.include_router(router, prefix=settings.api_v1_prefix)
    application.include_router(assets_router, prefix=settings.api_v1_prefix)
    return application


app = create_app()
