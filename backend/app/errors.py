from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.orm.exc import StaleDataError
from starlette.exceptions import HTTPException

DEFAULTS: dict[str, tuple[int, str]] = {
    "not_signed_in": (401, "Sign in to see candidates."),
    "wrong_login": (401, "The email or password is not right."),
    "bad_request_origin": (403, "Reload the page and try again."),
    "not_found": (404, "This was not found. It may have been deleted."),
    "stale_version": (409, "Someone else changed this. Reload to see it."),
    "call_in_progress": (409, "A call is in progress. Try again when it ends."),
    "opening_closed": (409, "This opening is closed. Reopen it first."),
    "do_not_call": (409, "This number is on Do not call."),
    "not_allowed": (409, "That cannot be done for this candidate now."),
    "too_large": (413, "That is too large to send."),
    "invalid": (422, "Check the marked fields."),
    "too_many_attempts": (429, "Too many tries. Wait 15 minutes and try again."),
    "server_error": (500, "That did not work. Try again."),
}


class ApiError(Exception):
    def __init__(self, code: str, message: str | None = None, fields: dict[str, str] | None = None):
        self.status, default = DEFAULTS[code]
        self.code = code
        self.message = message or default
        self.fields = fields or {}


def body(error: ApiError) -> JSONResponse:
    return JSONResponse(
        {"error": {"code": error.code, "message": error.message, "fields": error.fields}},
        status_code=error.status,
        headers={"Cache-Control": "no-store"},
    )


def _plain(problem: dict) -> str:
    kind, ctx = problem["type"], problem.get("ctx") or {}
    if kind == "missing":
        return "Fill this in."
    if kind == "string_too_short":
        return "Fill this in."
    if kind == "string_too_long":
        return f"Use {ctx.get('max_length')} characters or fewer."
    if kind == "too_short":
        return f"Add at least {ctx.get('min_length')}."
    if kind == "too_long":
        return f"Use {ctx.get('max_length')} or fewer."
    if kind == "value_error":
        return str(ctx.get("error", "Check this value."))
    return "Check this value."


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError):
        return body(exc)

    @app.exception_handler(StaleDataError)
    async def stale(_: Request, exc: StaleDataError):
        return body(ApiError("stale_version"))

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError):
        fields = {}
        for problem in exc.errors():
            path = ".".join(str(p) for p in problem["loc"][1:])
            fields.setdefault(path, _plain(problem))
        return body(ApiError("invalid", fields=fields))

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException):
        code = {404: "not_found", 405: "not_found", 413: "too_large"}.get(exc.status_code, "invalid")
        return body(ApiError(code))
