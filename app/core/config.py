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
    semantic_embedding_enabled: bool = False
    semantic_embedding_provider: str = "dashscope"
    semantic_embedding_api_key: str = ""
    semantic_embedding_endpoint: str = "https://ap-southeast-1.maas.qwencloudapi.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding"
    semantic_embedding_model: str = "tongyi-embedding-vision-plus"
    semantic_embedding_dimension: int = 1152
    semantic_embedding_timeout: float = 45.0
    reranker_enabled: bool = False
    reranker_provider: str = "http_json"
    reranker_endpoint: str = ""\n    reranker_api_key: str = ""
    reranker_model: str = "Qwen/Qwen3-VL-Reranker-2B"
    reranker_timeout: float = 60.0
    reranker_max_candidates: int = 50
    reranker_instruction: str = "Retrieve images relevant to the user's query."


@lru_cache
def get_settings() -> Settings:
    return Settings()
