from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware

from alice_api import __version__
from alice_api.account_api import require_cloud_account
from alice_api.account_api import router as account_router
from alice_api.accounts import AccountStore
from alice_api.config import get_settings
from alice_api.local_sync_api import router as local_sync_router
from alice_api.prompts import (
    BASE_SYSTEM_PROMPT,
    EXPRESSION_STYLE_PROMPTS,
    NOTE_TITLE_PROMPT,
    OUTPUT_RULES,
    PERSONA_PROMPTS,
    REQUEST_CONTEXT_FIELDS,
    SUPERVISION_PROMPTS,
)
from alice_api.providers import (
    ProviderConfigurationError,
    ProviderOutputError,
    ProviderUnavailable,
    fetch_available_models,
)
from alice_api.schemas import (
    AnalysisRequest,
    AnalysisResponse,
    AssistantRequest,
    AssistantResponse,
    ConversationRequest,
    ConversationResponse,
    DeveloperInfoResponse,
    HealthResponse,
    ModelProviderId,
    NoteTitleRequest,
    NoteTitleResponse,
    RelayModelsRequest,
    RelayModelsResponse,
    SettingsResponse,
)
from alice_api.service import AssistantService, build_provider
from alice_api.versioning import source_revision

PrivateAccess = Annotated[None, Depends(require_cloud_account)]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.assistant_service = AssistantService(build_provider(settings), settings)
    app.state.source_revision = source_revision()
    app.state.account_store = AccountStore(settings.alice_cloud_db_path)
    yield


app = FastAPI(
    title="小记忆 API",
    description="小记忆模型推理、私有账号与同步服务",
    version=__version__,
    lifespan=lifespan,
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_private_network=settings.alice_lan_root_sync,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "X-Alice-Relay-Key", "Authorization"],
)
app.include_router(account_router)
app.include_router(local_sync_router)


@app.get("/api/v1/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    service: AssistantService = request.app.state.assistant_service
    return HealthResponse(
        provider=service.provider.name,
        model=service.provider.model_name,
        source_revision=request.app.state.source_revision,
    )


@app.get("/api/v1/settings", response_model=SettingsResponse)
async def settings_info(request: Request) -> SettingsResponse:
    """Expose provider capabilities without persisting or returning user data."""
    service: AssistantService = request.app.state.assistant_service
    runtime_settings = get_settings()
    return SettingsResponse(
        provider=service.provider.name,
        model=service.provider.model_name,
        capabilities=[
            "structured_schedule_proposals",
            "expression_styles",
            "persona_roles",
            "stateless_inference",
            "clarifying_questions",
            "schedule_warnings",
            "breakdown_suggestions",
            "editable_breakdown_proposals",
            "editable_recurrence_proposals",
            "history_aware_duration",
            "developer_prompt_inspector",
            "private_account_sync",
        ],
        model_timeout_seconds=runtime_settings.model_timeout_seconds,
        available_providers=[
            ModelProviderId.MOCK,
            ModelProviderId.OLLAMA,
            ModelProviderId.OPENAI_COMPATIBLE,
        ],
        available_models={
            "mock": ["deterministic-zh-scheduler"],
            "ollama": sorted(
                {runtime_settings.ollama_model, "qwen3:4b", "qwen3:8b", "deepseek-r1:7b"}
            ),
            "openai_compatible": [],
        },
    )


@app.get("/api/v1/developer/info", response_model=DeveloperInfoResponse)
async def developer_info(request: Request, _account: PrivateAccess) -> DeveloperInfoResponse:
    service: AssistantService = request.app.state.assistant_service
    return DeveloperInfoResponse(
        provider=service.provider.name,
        model=service.provider.model_name,
        base_system_prompt=BASE_SYSTEM_PROMPT,
        persona_prompts=PERSONA_PROMPTS,
        expression_style_prompts=EXPRESSION_STYLE_PROMPTS,
        supervision_prompts=SUPERVISION_PROMPTS,
        output_rules=OUTPUT_RULES,
        note_title_prompt=NOTE_TITLE_PROMPT,
        request_context_fields=REQUEST_CONTEXT_FIELDS,
    )


@app.post("/api/v1/relay/models", response_model=RelayModelsResponse)
async def relay_models(
    payload: RelayModelsRequest,
    request: Request,
    _account: PrivateAccess,
    relay_key: str | None = Header(default=None, alias="X-Alice-Relay-Key"),
) -> RelayModelsResponse:
    """Proxy a compatible model-list request without retaining its credential."""
    runtime_settings = get_settings()
    try:
        models = await fetch_available_models(
            payload.relay_base_url,
            relay_key or "",
            timeout_seconds=runtime_settings.model_timeout_seconds,
        )
        return RelayModelsResponse(models=models)
    except ProviderConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "invalid_provider_configuration",
                "message": str(exc),
                "recoverable": True,
            },
        ) from exc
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


@app.post("/api/v1/notes/suggest-title", response_model=NoteTitleResponse)
async def suggest_note_title(
    payload: NoteTitleRequest,
    request: Request,
    _account: PrivateAccess,
    relay_key: str | None = Header(default=None, alias="X-Alice-Relay-Key"),
) -> NoteTitleResponse:
    service: AssistantService = request.app.state.assistant_service
    try:
        return await service.suggest_note_title(payload, relay_key=relay_key)
    except ProviderConfigurationError as exc:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "invalid_provider_configuration",
                "message": str(exc),
                "recoverable": True,
            },
        ) from exc
    except (ProviderUnavailable, ProviderOutputError) as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "provider_unavailable",
                "message": str(exc),
                "recoverable": True,
            },
        ) from exc


@app.post("/api/v1/assistant/respond", response_model=AssistantResponse)
async def assistant_respond(
    payload: AssistantRequest,
    request: Request,
    _account: PrivateAccess,
    relay_key: str | None = Header(default=None, alias="X-Alice-Relay-Key"),
) -> AssistantResponse:
    service: AssistantService = request.app.state.assistant_service
    try:
        return await service.respond(payload, relay_key=relay_key)
    except ProviderConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "invalid_provider_configuration",
                "message": str(exc),
                "recoverable": True,
            },
        ) from exc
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


@app.post("/api/v1/conversation/respond", response_model=ConversationResponse)
async def conversation_respond(
    payload: ConversationRequest,
    request: Request,
    _account: PrivateAccess,
    relay_key: str | None = Header(default=None, alias="X-Alice-Relay-Key"),
) -> ConversationResponse:
    service: AssistantService = request.app.state.assistant_service
    try:
        return await service.converse(payload, relay_key=relay_key)
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc)}) from exc
    except ProviderUnavailable as exc:
        raise HTTPException(status_code=503, detail={"message": str(exc)}) from exc
    except ProviderOutputError as exc:
        raise HTTPException(status_code=502, detail={"message": str(exc)}) from exc


@app.post("/api/v1/analysis/respond", response_model=AnalysisResponse)
async def analysis_respond(
    payload: AnalysisRequest,
    request: Request,
    _account: PrivateAccess,
    relay_key: str | None = Header(default=None, alias="X-Alice-Relay-Key"),
) -> AnalysisResponse:
    service: AssistantService = request.app.state.assistant_service
    try:
        return await service.analyze(payload, relay_key=relay_key)
    except ProviderConfigurationError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc)}) from exc
    except ProviderUnavailable as exc:
        raise HTTPException(status_code=503, detail={"message": str(exc)}) from exc
    except ProviderOutputError as exc:
        raise HTTPException(status_code=502, detail={"message": str(exc)}) from exc
