from typing import Protocol

from alice_api.schemas import AssistantRequest, ModelOutput


class ProviderUnavailable(RuntimeError):
    """Raised when the configured model provider cannot be reached."""


class ProviderOutputError(RuntimeError):
    """Raised when a provider returns output that fails the contract."""


class ModelProvider(Protocol):
    name: str
    model_name: str

    async def respond(self, request: AssistantRequest) -> ModelOutput:
        """Return a validated response without mutating user data."""
        ...

