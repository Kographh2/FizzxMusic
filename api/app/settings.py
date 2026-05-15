from functools import lru_cache
from pathlib import Path
import os

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


API_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = API_DIR.parent
# Satu sumber env yang fix: root project .env.
ROOT_ENV_FILE = PROJECT_DIR / ".env"


class Settings(BaseSettings):
    # Root .env adalah satu-satunya sumber konfigurasi untuk local, Vercel, Next.js, dan Python.
    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "KOMUSIC API"
    allowed_origins: str = Field(default="http://localhost:3000,http://127.0.0.1:3000", alias="KOMUSIC_ALLOWED_ORIGINS")
    secret_key: str = Field(default="change-this-long-random-secret", alias="KOMUSIC_SECRET_KEY")
    require_client_token: bool = Field(default=False, alias="KOMUSIC_REQUIRE_CLIENT_TOKEN")
    client_token: str = Field(default="optional-client-token", alias="KOMUSIC_CLIENT_TOKEN")
    cache_ttl: int = Field(default=1800, alias="KOMUSIC_CACHE_TTL")
    rate_limit_per_minute: int = Field(default=90, alias="KOMUSIC_RATE_LIMIT_PER_MINUTE")

    telegram_bot_token: str = Field(default="", alias="TELEGRAM_BOT_TOKEN")
    telegram_owner_id: str = Field(default="", alias="TELEGRAM_OWNER_ID")
    ban_enabled: bool = Field(default=True, alias="KOMUSIC_BAN_ENABLED")
    ban_private_ips: bool = Field(default=False, alias="KOMUSIC_BAN_PRIVATE_IPS")
    ban_minutes: int = Field(default=1440, alias="KOMUSIC_BAN_MINUTES")
    admin_secret: str = Field(default="change-this-admin-secret", alias="KOMUSIC_ADMIN_SECRET")
    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_service_role_key: str = Field(default="", alias="SUPABASE_SERVICE_ROLE_KEY")

    @property
    def origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]

    @property
    def supabase_effective_url(self) -> str:
        return self.supabase_url.strip() or os.getenv("NEXT_PUBLIC_SUPABASE_URL", "").strip()

    @property
    def supabase_admin_ready(self) -> bool:
        return bool(self.supabase_effective_url and self.supabase_service_role_key.strip())

    @property
    def telegram_ready(self) -> bool:
        return bool(self.telegram_bot_token.strip() and self.telegram_owner_id.strip())

    @property
    def masked_telegram_token(self) -> str:
        token = self.telegram_bot_token.strip()
        if not token:
            return "not-set"
        if len(token) <= 12:
            return "***"
        return f"{token[:8]}...{token[-4:]}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
