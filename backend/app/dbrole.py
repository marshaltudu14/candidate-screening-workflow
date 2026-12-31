"""Creates the role the running services connect as: rows only, never a superuser and never the schema.
Run by `migrate`, as the owner, after every schema change; safe to run again."""
from psycopg import sql
from sqlalchemy import create_engine

from app.settings import get_settings

ROLE = "app_service"
GRANTS = (
    "GRANT USAGE ON SCHEMA public TO {role}",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}",
    "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {role}",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO {role}",
)


def ensure(database_url: str, password: str, role: str = ROLE) -> None:
    if len(password) < 8 or password.startswith("change-this"):
        raise SystemExit("Set DB_SERVICE_PASSWORD: 8 or more characters of your own")
    engine = create_engine(database_url, hide_parameters=True)
    try:
        with engine.begin() as connection:
            cursor = connection.connection.cursor()
            cursor.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,))
            verb = "ALTER" if cursor.fetchone() else "CREATE"
            name = sql.Identifier(role)
            # A password cannot be a bound value here; psycopg quotes it.
            cursor.execute(sql.SQL(
                verb + " ROLE {} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD {}"
            ).format(name, sql.Literal(password)))
            for grant in GRANTS:
                cursor.execute(sql.SQL(grant).format(role=name))
    finally:
        engine.dispose()


if __name__ == "__main__":
    settings = get_settings()
    ensure(settings.database_url, settings.db_service_password)
    print("service database role ready")
