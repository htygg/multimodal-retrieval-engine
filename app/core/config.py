from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Multimodal Retrieval Engine"
    app_env: str = "local"
    asset_root: str = "./data/assets"
    api_v1_prefix: str = "/api/v1"
    lancedb_uri: str = "./data/lancedb"
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
