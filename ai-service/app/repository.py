"""Fachada de compatibilidad: reexporta los repositorios modulares de app.repositories."""

from .repositories import (
    DataRepository,
    DatabaseUnavailableError,
    InMemoryRepository,
    PostgresRepository,
    _format_vector_literal,
    _hybrid_score,
)

__all__ = [
    "DataRepository",
    "DatabaseUnavailableError",
    "InMemoryRepository",
    "PostgresRepository",
    "_format_vector_literal",
    "_hybrid_score",
]
