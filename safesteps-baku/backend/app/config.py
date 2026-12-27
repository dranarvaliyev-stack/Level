"""Settings from the environment. Every key is optional except the database: a missing one switches its feature off."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql://safesteps:safesteps@localhost:5432/safesteps"
    allowed_origins: str = "http://localhost:3000"
    photo_dir: Path = ROOT / "backend" / "photos"
    shared_dir: Path = ROOT / "shared"
    model_dir: Path = ROOT / "backend" / "models"

    # comma-separated name:key pairs, for example "aysel:long-random-string"
    moderator_keys: str = Field(default="", repr=False)
    supabase_jwt_secret: str = Field(default="", repr=False)

    anthropic_api_key: str = Field(default="", repr=False)
    assistant_daily_limit: int = 400  # requests per day for the whole site
    openaq_api_key: str = Field(default="", repr=False)

    # the proxy in front of the app sets X-Forwarded-For: trust it only when you run behind one
    trust_proxy: bool = False

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def settings() -> Settings:
    return Settings()
