from typing import Protocol

from alice_api.schemas import AnalysisOutput, AnalysisRequest, AssistantRequest, ModelOutput


class ProviderUnavailable(RuntimeError):
    """Raised when the configured model provider cannot be reached."""


class ProviderOutputError(RuntimeError):
    """Raised when a provider returns output that fails the contract."""


class ProviderConfigurationError(RuntimeError):
    """Raised when a selected provider is missing required settings."""


class ModelProvider(Protocol):
    name: str
    model_name: str

    async def text(self, system: str, messages: list[dict[str, str]]) -> str:
        """Return plain prose without a model-output JSON schema or tool execution."""
        ...

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        """Return a validated response without mutating user data."""
        ...

    async def analyze(self, request: AnalysisRequest) -> AnalysisOutput:
        """Discuss execution evidence without proposing or changing schedules."""
        ...

    async def suggest_note_title(self, content: str, prompt: str | None = None) -> str:
        """Return a concise title without retaining the note."""
        ...
