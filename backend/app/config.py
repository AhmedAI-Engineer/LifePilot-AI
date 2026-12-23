from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", env_ignore_empty=True)

    database_url: str = "postgresql+psycopg://lifepilot:lifepilot@localhost:5432/lifepilot"
    redis_url: str = ""  # optional: instant cross-process push
    secret_key: str = "dev-only-change-me-0123456789abcdef0123456789"
    cookie_secure: bool = False
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-5-6"
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    run_worker_in_api: bool = True

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


settings = Settings()
if settings.cookie_secure and settings.secret_key.startswith("dev-only"):
    raise RuntimeError("Set SECRET_KEY before running in production")
