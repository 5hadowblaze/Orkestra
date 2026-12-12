"""Explicit, standalone lookup. No desk, workflow or handbook inputs."""
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, StrictStr

from orkestra.regulations import discover
from . import runtime

router = APIRouter()


class Lookup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    jurisdiction: StrictStr | None = None


@router.post("/api/regulations")
def regulations(request: Request, body: Lookup | None = None):
    if request.query_params:
        return {"status": "unsupported", "sources": []}
    if not body or not body.jurisdiction:
        return {"status": "needs_jurisdiction", "sources": []}
    if body.jurisdiction != "GB":
        return {"status": "unsupported", "sources": []}
    if runtime.PREVIEW:
        return {"status": "preview", "sources": []}
    return discover()
