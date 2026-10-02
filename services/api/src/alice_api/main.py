from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware

from alice_api import __version__
from alice_api.config import get_settings
from alice_api.providers import ProviderOutputError, ProviderUnavailable
from alice_api.schemas import AssistantRequest, AssistantResponse, HealthResponse
from alice_api.service import AssistantService, build_provider


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.assistant_service = AssistantService(build_provider(settings))
    yield


app = FastAPI(
    title="Alice API",
    description="无状态的 Alice 模型推理和结构化草案服务",
    version=__version__,
    lifespan=lifespan,
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/api/v1/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    service: AssistantService = request.app.state.assistant_service
    return HealthResponse(provider=service.provider.name, model=service.provider.model_name)


@app.post("/api/v1/assistant/respond", response_model=AssistantResponse)
async def assistant_respond(payload: AssistantRequest, request: Request) -> AssistantResponse:
    service: AssistantService = request.app.state.assistant_service
    try:
        return await service.respond(payload)
    except ProviderUnavailable as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "provider_unavailable", "message": str(exc), "recoverable": True},
        ) from exc
    except ProviderOutputError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={"code": "invalid_provider_output", "message": str(exc), "recoverable": True},
        ) from exc

