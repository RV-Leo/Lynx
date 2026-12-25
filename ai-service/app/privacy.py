"""Utilidades para ocultar datos personales (PII) en registros, trazas y respuestas públicas."""

from __future__ import annotations

import re
from typing import Any

EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
PHONE_RE = re.compile(r"(?<!\d)(\+?\d{1,3}[\s-]?)?(\d{2,3})[\s-]?(\d{3})[\s-]?(\d{2,4})(?!\d)")
DNI_RE = re.compile(r"\b(\d{4})\d{3,4}(\d)\b")


def mask_email(value: str) -> str:
    return EMAIL_RE.sub(lambda m: f"{m.group(1)}***@{m.group(2)}", value)


def mask_phone(value: str) -> str:
    def _replace(match: re.Match[str]) -> str:
        raw = match.group(0)
        digits = re.sub(r"\D", "", raw)
        if len(digits) < 7 or len(digits) > 13:
            return raw
        prefix = "+** " if raw.strip().startswith("+") else ""
        return f"{prefix}*** *** {digits[-2:]}"

    return PHONE_RE.sub(_replace, value)


def mask_pii_text(text: str) -> str:
    """Enmascara correos electrónicos, teléfonos y secuencias numéricas tipo documento."""
    if not text:
        return text
    masked = mask_email(text)
    masked = mask_phone(masked)
    masked = DNI_RE.sub(lambda m: f"****{m.group(2)}", masked)
    return masked


def mask_pii_dict(data: dict[str, Any]) -> dict[str, Any]:
    """Enmascara valores PII dentro de un diccionario antes de guardarlo en logs."""
    sensitive_keys = {"email", "correo", "phone", "telefono", "teléfono", "dni", "documento", "contact", "contacto"}
    sanitized: dict[str, Any] = {}
    for key, value in data.items():
        if isinstance(value, str):
            if key.lower() in sensitive_keys:
                sanitized[key] = mask_pii_text(value) if ("@" in value or re.search(r"\d{6,}", value)) else "***"
            else:
                sanitized[key] = mask_pii_text(value)
        elif isinstance(value, dict):
            sanitized[key] = mask_pii_dict(value)
        elif isinstance(value, list):
            sanitized[key] = [
                mask_pii_dict(item) if isinstance(item, dict) else (mask_pii_text(item) if isinstance(item, str) else item)
                for item in value
            ]
        else:
            sanitized[key] = value
    return sanitized
