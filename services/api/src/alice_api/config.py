from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="", extra="ignore")

    alice_model_provider: str = "mock"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen3:4b"
    # Capacitor Android serves the bundled app from http://localhost.
    alice_cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174,http://localhost,https://localhost,capacitor://localhost"
    model_timeout_seconds: float = 30.0
    alice_cloud_db_path: str = ".alice-data/alice.sqlite3"
    alice_require_account: bool = False
    alice_lan_root_sync: bool = False

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.alice_cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
