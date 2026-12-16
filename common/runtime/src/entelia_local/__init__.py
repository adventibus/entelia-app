"""The desktop app's local runtime (docs/plans/desktop-production.md §2)."""

from .runtime import Runtime, SettingsError, model_settings

__all__ = ["Runtime", "SettingsError", "model_settings"]
