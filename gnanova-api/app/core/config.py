from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(_ENV_FILE), env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    app_name: str = "Gnanova Agentic Business OS API"
    api_v1_prefix: str = "/api/v1"
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    frontend_base_url: str = "http://localhost:5173"
    rate_limit_per_minute: int = 120
    auth_rate_limit_per_minute: int = 20

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    # Real LangGraph / LangChain LLM Configuration (no rule-based fallback)
    llm_provider: str = ""  # Optional override: "anthropic", "google", or "openai"
    llm_model: str = ""     # Optional override, e.g. "claude-sonnet-5-5" or "gemini-2.5-flash"
    llm_base_url: str = ""  # Optional OpenAI-compatible base URL (Ollama, Groq, OpenRouter, etc.)
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    google_api_key: str = ""
    openai_api_key: str = ""

    # Resend Transactional Email Configuration
    resend_api_key: str = ""
    resend_from_email: str = "Gnanova Business OS <onboarding@resend.dev>"

    @property
    def cors_origins(self) -> list[str]:
        origins = [o.strip() for o in self.allowed_origins.split(",") if o.strip()]
        if self.app_env.lower() in {"production", "prod"}:
            origins = [
                origin
                for origin in origins
                if origin != "*" and "localhost" not in origin and "127.0.0.1" not in origin
            ]
        return origins

    @property
    def has_service_role(self) -> bool:
        key = self.supabase_service_role_key.strip()
        return bool(key and not key.startswith("your_"))

    @property
    def effective_anthropic_key(self) -> str:
        k = self.anthropic_api_key.strip()
        return k if k and not k.startswith("your_") else ""

    @property
    def effective_gemini_key(self) -> str:
        for raw in (self.gemini_api_key, self.google_api_key):
            k = raw.strip()
            if k and not k.startswith("your_"):
                return k
        return ""

    @property
    def effective_openai_key(self) -> str:
        k = self.openai_api_key.strip()
        return k if k and not k.startswith("your_") else ""

    @property
    def effective_llm_provider(self) -> str | None:
        forced = self.llm_provider.strip().lower()
        if forced in {"anthropic", "claude"} and self.effective_anthropic_key:
            return "anthropic"
        if forced in {"google", "gemini"} and self.effective_gemini_key:
            return "google"
        if forced == "openai" and (self.effective_openai_key or self.llm_base_url.strip()):
            return "openai"
        if self.effective_anthropic_key:
            return "anthropic"
        if self.effective_gemini_key:
            return "google"
        if self.effective_openai_key or self.llm_base_url.strip():
            return "openai"
        return None

    @property
    def effective_llm_model(self) -> str | None:
        provider = self.effective_llm_provider
        if not provider:
            return None
        if self.llm_model.strip():
            return self.llm_model.strip()
        if provider == "anthropic":
            return "claude-sonnet-5-5"
        if provider == "google":
            return "gemini-2.5-flash"
        return "gpt-4o-mini"

    @property
    def llm_configured(self) -> bool:
        return self.effective_llm_provider is not None

    @property
    def effective_resend_key(self) -> str:
        k = self.resend_api_key.strip()
        return k if k and not k.startswith("your_") else ""

    @property
    def email_configured(self) -> bool:
        return bool(self.effective_resend_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
