# ============================================================
# config.py — Configuración centralizada de la aplicación
# Lee variables desde el archivo .env usando pydantic-settings
# ============================================================

from pathlib import Path
from typing import Optional
from urllib.parse import quote_plus
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent


class Settings(BaseSettings):
    """
    Clase de configuración global.
    Carga variables desde el entorno o archivo .env.
    """

    # --- Servidor FastAPI ---
    DEBUG: bool = False
    APP_HOST: str = "127.0.0.1"
    APP_PORT: int = 8000

    # --- Base de Datos (SQLite por defecto, MySQL en Docker o PostgreSQL vía DATABASE_URL) ---
    DATABASE_URL: Optional[str] = None
    DB_HOST: str = "localhost"
    DB_PORT: int = 3306
    DB_USER: str = "root"
    DB_PASSWORD: str = ""
    DB_NAME: str = "finanzas_personales"

    # --- Seguridad y Tokens JWT ---
    SECRET_KEY: str = "9f8e7d6c5b4a39281726354859607182a1b2c3d4e5f60718293a4b5c6d7e8f90"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # --- Orígenes CORS permitidos ---
    CORS_ORIGINS: str = "*"

    @property
    def CORS_ORIGINS_LIST(self) -> list[str]:
        """Parsea CORS_ORIGINS (separado por comas) en una lista limpia de strings."""
        if not self.CORS_ORIGINS:
            return []
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def SQLALCHEMY_DATABASE_URL(self) -> str:
        """
        Resuelve dinámicamente la URL de conexión para SQLAlchemy:
        1. DATABASE_URL explícita (normalizando postgres:// -> postgresql://).
        2. MySQL con pymysql si DB_HOST está definido y es distinto de localhost.
        3. SQLite local por defecto.
        """
        if self.DATABASE_URL and self.DATABASE_URL.strip():
            url = self.DATABASE_URL.strip()
            if url.startswith("postgres://"):
                url = url.replace("postgres://", "postgresql://", 1)
            return url

        db_host = (self.DB_HOST or "").strip()
        if db_host and db_host.lower() != "localhost":
            user = quote_plus(self.DB_USER)
            if self.DB_PASSWORD:
                auth = f"{user}:{quote_plus(self.DB_PASSWORD)}"
            else:
                auth = user
            return f"mysql+pymysql://{auth}@{db_host}:{self.DB_PORT}/{self.DB_NAME}"

        return "sqlite:///./finanzas.db"

    # Directorio para almacenar modelos de Machine Learning (.joblib)
    @property
    def ML_MODELS_DIR(self) -> Path:
        models_dir = BASE_DIR / "ml_models"
        models_dir.mkdir(parents=True, exist_ok=True)
        return models_dir

    # Busca .env en directorio backend o en la raíz del proyecto
    model_config = SettingsConfigDict(
        env_file=[
            str(BASE_DIR / ".env"),
            str(PROJECT_ROOT / ".env"),
            ".env"
        ],
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore"
    )


# Instancia singleton accesible globalmente
settings = Settings()
