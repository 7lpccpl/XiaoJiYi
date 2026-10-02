from alice_api.config import Settings
from alice_api.providers import MockModelProvider, ModelProvider, OllamaModelProvider
from alice_api.schemas import AssistantRequest, AssistantResponse


def build_provider(settings: Settings) -> ModelProvider:
    if settings.alice_model_provider.lower() == "ollama":
        return OllamaModelProvider(
            base_url=settings.ollama_base_url,
            model_name=settings.ollama_model,
            timeout_seconds=settings.model_timeout_seconds,
        )
    return MockModelProvider()


class AssistantService:
    def __init__(self, provider: ModelProvider) -> None:
        self.provider = provider

    async def respond(self, request: AssistantRequest) -> AssistantResponse:
        output = await self.provider.respond(request)
        return AssistantResponse(**output.model_dump(), provider=self.provider.name)

