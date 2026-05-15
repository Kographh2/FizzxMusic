from pydantic import BaseModel, Field, HttpUrl
from typing import Any


class Track(BaseModel):
    videoId: str
    title: str
    artist: str = "Unknown Artist"
    thumbnail: str = ""
    album: str | None = None
    duration: str | None = None
    audioUrl: str | None = None
    youtubeUrl: str | None = None
    embedUrl: str | None = None
    playbackSource: str | None = None
    isAd: bool | None = None
    sponsor: str | None = None
    backsound_url: str | None = None
    adDuration: int | None = None
    vibe: str | None = None
    bpm: int | None = None


class ApiResponse(BaseModel):
    status: str
    data: Any | None = None
    message: str | None = None


class ScanRequest(BaseModel):
    urls: list[str] = Field(default_factory=list, max_length=100)
    html: str | None = Field(default=None, max_length=200_000)


class ScanFinding(BaseModel):
    value: str
    reason: str
    severity: str = "medium"


class ScanResponse(BaseModel):
    status: str
    blocked: bool
    findings: list[ScanFinding]
