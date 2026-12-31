"""The door every request passes: origin header, size limits, upload sign-in, NUL, and crashes.

Plain ASGI, so that a body is counted as it arrives and nothing raised inside reaches the server's log."""
import logging
import re

from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.requests import Request

from app import errors
from app.auth import sessions
from app.db import session_factory

log = logging.getLogger("app")

SAFE = ("GET", "HEAD", "OPTIONS")
MAX_JSON = 1024 * 1024
MAX_UPLOAD = 205 * 1024 * 1024
# A \u0000 written in JSON, not the text "\u0000" whose backslash is itself escaped.
ESCAPED_NUL = re.compile(rb"(?<!\\)(?:\\\\)*\\u0000")


def _signed_in(token: str | None) -> bool:
    with session_factory()() as db:
        try:
            sessions.current_user(token, db)
        except errors.ApiError:
            return False
    return True


class Gate:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def reply(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            await send(message)

        try:
            receive = await self._admit(scope, receive)
            await self.app(scope, receive, reply)
        except errors.ApiError as refused:
            await errors.body(refused)(scope, receive, reply)
        except Exception as error:
            # Type only: messages and tracebacks can carry resume text or numbers.
            log.error("request failed: %s", type(error).__name__)
            if not started:
                await errors.body(errors.ApiError("server_error"))(scope, receive, reply)

    async def _admit(self, scope, receive):
        """Refuses the request, or returns where the app reads its body from."""
        if b"%00" in scope.get("query_string", b"") or "\x00" in scope["path"]:
            raise errors.ApiError("invalid")
        if scope["method"] in SAFE:
            return receive
        path, headers = scope["path"], Headers(scope=scope)
        if not path.startswith("/api/webhooks/") and headers.get("x-requested-with") != "web":
            raise errors.ApiError("bad_request_origin")
        upload = path.startswith("/api/uploads/")
        if upload:
            token = Request(scope).cookies.get(sessions.COOKIE)
            if not await run_in_threadpool(_signed_in, token):
                raise errors.ApiError("not_signed_in")
        limit = MAX_UPLOAD if upload else MAX_JSON
        length = headers.get("content-length", "")
        if length.isdigit() and int(length) > limit:
            raise errors.ApiError("too_large")
        return self._counted(receive, limit) if upload else await self._whole(receive, limit)

    @staticmethod
    def _counted(receive, limit: int):
        """For files, which are not held in memory: the app's own reading stops at the limit."""
        size = 0

        async def counted():
            nonlocal size
            message = await receive()
            size += len(message.get("body", b""))
            if size > limit:
                raise HTTPException(413)  # the body parser lets this one through
            return message

        return counted

    @staticmethod
    async def _whole(receive, limit: int):
        """A small body is read here, checked, and handed on."""
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] != "http.request":
                break
            body += message.get("body", b"")
            if len(body) > limit:
                raise errors.ApiError("too_large")
            if not message.get("more_body"):
                break
        if b"\x00" in body or ESCAPED_NUL.search(body):
            raise errors.ApiError("invalid")
        waiting = [{"type": "http.request", "body": bytes(body), "more_body": False}]

        async def replay():
            return waiting.pop() if waiting else await receive()

        return replay
