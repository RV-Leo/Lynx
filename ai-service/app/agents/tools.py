"""Herramientas tipadas del agente (function calling) con confirmación y auditoría sin PII."""

from __future__ import annotations

from time import perf_counter
from typing import Any, Optional
from uuid import uuid4

from ..models import (
    ChatHistoryMessage,
    ClaimRecord,
    OrderRecord,
    PendingActionConfirmation,
    ToolExecutionRecord,
)
from ..privacy import mask_pii_dict, mask_pii_text
from ..repository import DataRepository
from .orders_agent import STATUS_LABELS

TOOL_DECLARATIONS = [
    {
        "name": "consultar_pedido",
        "description": "Consulta el estado, línea de tiempo y artículos de un pedido por código (LYX-XXXX) sin exponer PII.",
        "parameters": {
            "type": "object",
            "properties": {
                "codigo": {"type": "string", "description": "Código de pedido, por ejemplo LYX-1001"}
            },
            "required": ["codigo"],
        },
    },
    {
        "name": "crear_reclamo",
        "description": "Crea un reclamo asociado a un pedido y devuelve un código de seguimiento. Requiere confirmación del cliente.",
        "parameters": {
            "type": "object",
            "properties": {
                "codigo": {"type": "string", "description": "Código de pedido (opcional si no se conoce)"},
                "tipo": {"type": "string", "description": "Tipo de reclamo (producto_danado, retraso_entrega, devolucion, otro)"},
                "descripcion": {"type": "string", "description": "Descripción breve del problema"},
            },
            "required": ["tipo", "descripcion"],
        },
    },
    {
        "name": "derivar_a_humano",
        "description": "Crea un ticket de atención humana con resumen de la conversación. Requiere confirmación del cliente.",
        "parameters": {
            "type": "object",
            "properties": {
                "motivo": {"type": "string", "description": "Motivo de la derivación a un agente humano"}
            },
            "required": ["motivo"],
        },
    },
]


def _summarize_history(history: list[ChatHistoryMessage], latest_message: str) -> str:
    snippets: list[str] = []
    for msg in history[-6:]:
        role = "Cliente" if msg.role == "user" else "Asistente"
        snippets.append(f"{role}: {mask_pii_text(msg.content[:140])}")
    snippets.append(f"Cliente: {mask_pii_text(latest_message[:140])}")
    return " | ".join(snippets)


def _log_tool(
    repo: DataRepository,
    record: ToolExecutionRecord,
    *,
    tenant_id: str,
    conversation_id: Optional[str] = None,
) -> ToolExecutionRecord:
    recorder = getattr(repo, "record_tool_execution", None)
    if callable(recorder):
        recorder(record, tenant_id=tenant_id, conversation_id=conversation_id)
    return record


def tool_consultar_pedido(
    codigo: str,
    repo: DataRepository,
    *,
    tenant_id: str,
    conversation_id: Optional[str] = None,
) -> tuple[Optional[OrderRecord], ToolExecutionRecord]:
    started = perf_counter()
    clean_code = codigo.strip().upper()
    order = repo.get_order(clean_code, tenant_id=tenant_id)
    latency_ms = int((perf_counter() - started) * 1000)

    if not order:
        log = _log_tool(
            repo,
            ToolExecutionRecord(
                tool_name="consultar_pedido",
                arguments_masked=mask_pii_dict({"codigo": clean_code}),
                result_summary=f"Pedido {clean_code} no encontrado.",
                requires_confirmation=False,
                confirmed=True,
                status="executed",
                latency_ms=latency_ms,
            ),
            tenant_id=tenant_id,
            conversation_id=conversation_id,
        )
        return None, log

    status_label = STATUS_LABELS.get(order.status, order.status)
    log = _log_tool(
        repo,
        ToolExecutionRecord(
            tool_name="consultar_pedido",
            arguments_masked=mask_pii_dict({"codigo": clean_code}),
            result_summary=f"Encontrado {order.code} en estado {status_label} ({order.district}).",
            requires_confirmation=False,
            confirmed=True,
            status="executed",
            latency_ms=latency_ms,
        ),
        tenant_id=tenant_id,
        conversation_id=conversation_id,
    )
    return order, log


def prepare_crear_reclamo(
    *,
    codigo: Optional[str],
    tipo: str,
    descripcion: str,
    repo: DataRepository,
    tenant_id: str,
    conversation_id: Optional[str] = None,
) -> tuple[PendingActionConfirmation, ToolExecutionRecord]:
    args = {
        "codigo": (codigo or "").strip().upper() or None,
        "tipo": tipo.strip() or "otro",
        "descripcion": mask_pii_text(descripcion.strip()[:400]),
    }
    order_part = f" para el pedido {args['codigo']}" if args["codigo"] else ""
    summary = f"Registrar reclamo ({args['tipo']}){order_part}: \"{args['descripcion'][:160]}\""
    pending = PendingActionConfirmation(
        action_id=f"act-{uuid4().hex[:10]}",
        tool_name="crear_reclamo",
        summary=summary,
        arguments=args,
    )
    log = _log_tool(
        repo,
        ToolExecutionRecord(
            tool_name="crear_reclamo",
            arguments_masked=mask_pii_dict(args),
            result_summary="Esperando confirmación explícita del cliente.",
            requires_confirmation=True,
            confirmed=False,
            status="pending_confirmation",
            latency_ms=0,
        ),
        tenant_id=tenant_id,
        conversation_id=conversation_id,
    )
    return pending, log


def execute_crear_reclamo(
    *,
    codigo: Optional[str],
    tipo: str,
    descripcion: str,
    history: list[ChatHistoryMessage],
    latest_message: str,
    repo: DataRepository,
    tenant_id: str,
    conversation_id: Optional[str] = None,
) -> tuple[ClaimRecord, ToolExecutionRecord]:
    started = perf_counter()
    clean_code = (codigo or "").strip().upper() or None
    conv_summary = _summarize_history(history, latest_message)
    priority = "alta" if tipo in ("producto_danado", "falla_electrica") else "media"
    claim = repo.create_claim(
        tenant_id=tenant_id,
        record_type="reclamo",
        order_code=clean_code,
        claim_type=tipo.strip() or "otro",
        description=mask_pii_text(descripcion.strip() or latest_message),
        conversation_id=conversation_id,
        conversation_summary=conv_summary,
        priority=priority,
    )
    latency_ms = int((perf_counter() - started) * 1000)
    log = _log_tool(
        repo,
        ToolExecutionRecord(
            tool_name="crear_reclamo",
            arguments_masked=mask_pii_dict({"codigo": clean_code, "tipo": tipo, "descripcion": descripcion}),
            result_summary=f"Reclamo creado con código {claim.tracking_code}.",
            requires_confirmation=True,
            confirmed=True,
            status="executed",
            latency_ms=latency_ms,
        ),
        tenant_id=tenant_id,
        conversation_id=conversation_id,
    )
    return claim, log


def prepare_derivar_a_humano(
    *,
    motivo: str,
    repo: DataRepository,
    tenant_id: str,
    conversation_id: Optional[str] = None,
) -> tuple[PendingActionConfirmation, ToolExecutionRecord]:
    args = {"motivo": mask_pii_text(motivo.strip()[:300] or "Solicitud de atención humana")}
    pending = PendingActionConfirmation(
        action_id=f"act-{uuid4().hex[:10]}",
        tool_name="derivar_a_humano",
        summary=f"Derivar esta conversación a un agente humano. Motivo: \"{args['motivo']}\"",
        arguments=args,
    )
    log = _log_tool(
        repo,
        ToolExecutionRecord(
            tool_name="derivar_a_humano",
            arguments_masked=mask_pii_dict(args),
            result_summary="Esperando confirmación explícita del cliente.",
            requires_confirmation=True,
            confirmed=False,
            status="pending_confirmation",
            latency_ms=0,
        ),
        tenant_id=tenant_id,
        conversation_id=conversation_id,
    )
    return pending, log


def execute_derivar_a_humano(
    *,
    motivo: str,
    history: list[ChatHistoryMessage],
    latest_message: str,
    repo: DataRepository,
    tenant_id: str,
    conversation_id: Optional[str] = None,
    order_code: Optional[str] = None,
) -> tuple[ClaimRecord, ToolExecutionRecord]:
    started = perf_counter()
    conv_summary = _summarize_history(history, latest_message)
    claim = repo.create_claim(
        tenant_id=tenant_id,
        record_type="ticket_derivado",
        order_code=order_code,
        claim_type="derivacion_humana",
        description=mask_pii_text(motivo.strip() or "Solicitud de atención por un agente humano."),
        conversation_id=conversation_id,
        conversation_summary=conv_summary,
        priority="media",
    )
    latency_ms = int((perf_counter() - started) * 1000)
    log = _log_tool(
        repo,
        ToolExecutionRecord(
            tool_name="derivar_a_humano",
            arguments_masked=mask_pii_dict({"motivo": motivo, "order_code": order_code}),
            result_summary=f"Ticket derivado creado con código {claim.tracking_code}.",
            requires_confirmation=True,
            confirmed=True,
            status="executed",
            latency_ms=latency_ms,
        ),
        tenant_id=tenant_id,
        conversation_id=conversation_id,
    )
    return claim, log
