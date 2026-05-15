import hashlib
import hmac
import time
from collections import defaultdict, deque
from typing import Callable

from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .adblock import detect_url
from .guard import client_ip, is_banned
from .settings import get_settings


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-site",
}

CSP = (
    "default-src 'self'; "
    "base-uri 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'self'; "
    "img-src 'self' data: blob: https://i.ytimg.com https://*.ytimg.com https://lh3.googleusercontent.com https://*.googleusercontent.com https://yt3.ggpht.com https://*.ggpht.com https://images.unsplash.com; "
    "media-src 'self' blob: data: https: https://*.googlevideo.com https://*.youtube.com; "
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; "
    "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; "
    "style-src 'self' 'unsafe-inline'; "
    "connect-src 'self' http://localhost:3000 http://localhost:8000 http://127.0.0.1:8000 https://www.youtube.com https://s.ytimg.com https://i.ytimg.com https://*.ytimg.com https://lh3.googleusercontent.com https://*.googleusercontent.com https://yt3.ggpht.com https://*.ggpht.com https://*.supabase.co wss://*.supabase.co; "
    "worker-src 'self' blob:; "
    "manifest-src 'self';"
)


def sign_payload(raw: bytes) -> str:
    settings = get_settings()
    return hmac.new(settings.secret_key.encode("utf-8"), raw, hashlib.sha256).hexdigest()


def require_client_token(request: Request) -> None:
    settings = get_settings()
    if not settings.require_client_token:
        return
    provided = request.headers.get("X-KOMUSIC-TOKEN", "") or request.headers.get("X-KOMUSIC-CLIENT-TOKEN", "")
    if not hmac.compare_digest(provided, settings.client_token):
        raise HTTPException(status_code=401, detail="Invalid KOMUSIC client token")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable):
        ip = client_ip(request)
        if is_banned(ip):
            raise HTTPException(status_code=403, detail='KOMUSIC guard blocked this IP')
        settings = get_settings()
        path = request.url.path
        token_exempt = path in {"/api/health", "/api/telegram/webhook"} or path.startswith("/api/admin")
        if settings.require_client_token and path.startswith("/api/") and not token_exempt:
            provided = request.headers.get("X-KOMUSIC-TOKEN", "") or request.headers.get("X-KOMUSIC-CLIENT-TOKEN", "")
            if not hmac.compare_digest(provided, settings.client_token):
                return JSONResponse({"status": "error", "message": "Invalid KOMUSIC client token"}, status_code=401)

        # Block obvious ad/tracker URL passed into backend query params.
        for _, value in request.query_params.multi_items():
            if isinstance(value, str) and ("http://" in value or "https://" in value):
                finding = detect_url(value)
                if finding:
                    raise HTTPException(status_code=403, detail=f"Blocked suspicious URL: {finding.reason}")

        response: Response = await call_next(request)
        for key, value in SECURITY_HEADERS.items():
            response.headers.setdefault(key, value)
        response.headers.setdefault("Content-Security-Policy", CSP)
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_requests: int = 90, window_seconds: int = 60):
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next: Callable):
        ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown").split(",")[0].strip()
        now = time.time()
        bucket = self.hits[ip]
        while bucket and now - bucket[0] > self.window_seconds:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            raise HTTPException(status_code=429, detail="Rate limit exceeded")
        bucket.append(now)
        return await call_next(request)
