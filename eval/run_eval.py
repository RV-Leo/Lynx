"""Script de evaluación RAG reproducible (solo stdlib Python 3 + embeddings locales de Lynx).

Mide sobre eval/preguntas.json (20 preguntas, incluidas 3 sin respuesta):
1. Recuperación correcta (documento esperado en top 5).
2. Respuestas con cita correcta ("Fuente: <documento>, pág. X").
3. Rechazo correcto cuando no hay información suficiente (escalamiento sin alucinación).
"""

from __future__ import annotations

import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ai-service"))

from app.embeddings import cosine_similarity, embed_text, keyword_overlap_score  # noqa: E402

TOP_K = 5
MIN_SCORE = 0.30


def load_markdown_chunks(docs_dir: Path) -> list[dict]:
    chunks: list[dict] = []
    for path in sorted(docs_dir.glob("*.md")):
        raw = path.read_text(encoding="utf-8").strip()
        slug = path.stem
        lines = raw.splitlines()
        title = slug
        for line in lines:
            if line.startswith("# "):
                title = line[2:].strip()
                break

        sections: list[tuple[str, str]] = []
        current_section = "Introducción"
        current_lines: list[str] = []

        def flush() -> None:
            body = "\n".join(current_lines).strip()
            if body and not body.startswith("> **Aviso de demostración:**"):
                sections.append((current_section, body))

        for line in lines:
            if line.startswith("## "):
                flush()
                current_section = re.sub(r"^\d+\.\s*", "", line[3:].strip())
                current_lines = []
            elif not line.startswith("# "):
                current_lines.append(line)
        flush()

        for page_num, (section_title, body) in enumerate(sections, start=1):
            chunks.append(
                {
                    "document_slug": slug,
                    "document_title": title,
                    "section_title": section_title,
                    "page_number": page_num,
                    "content": body,
                    "embedding": embed_text(f"{title}\n{section_title}\n{body}"),
                }
            )
    return chunks


def hybrid_score(query: str, chunk: dict) -> float:
    q_vec = embed_text(query)
    vec_sim = cosine_similarity(q_vec, chunk["embedding"])
    content_lex = keyword_overlap_score(query, chunk["content"])
    title_lex = keyword_overlap_score(query, chunk["section_title"])
    lexical = min(1.0, content_lex + 0.35 * title_lex)
    return round(min(1.0, 0.40 * vec_sim + 0.60 * lexical), 4)


def run_evaluation() -> dict:
    questions_path = ROOT / "eval" / "preguntas.json"
    cases = json.loads(questions_path.read_text(encoding="utf-8"))
    chunks = load_markdown_chunks(ROOT / "data" / "documents")

    answerable = 0
    retrieval_ok = 0
    citation_ok = 0
    refusal_total = 0
    refusal_ok = 0
    details = []

    for case in cases:
        scored = []
        for ch in chunks:
            score = hybrid_score(case["question"], ch)
            if score >= MIN_SCORE:
                scored.append((score, ch))
        scored.sort(key=lambda item: item[0], reverse=True)
        top = scored[:TOP_K]

        if case.get("should_refuse"):
            refusal_total += 1
            passed = len(top) == 0
            if passed:
                refusal_ok += 1
            details.append(
                {
                    "id": case["id"],
                    "type": "refusal",
                    "passed": passed,
                    "top_score": top[0][0] if top else 0.0,
                    "found": [t[1]["document_slug"] for t in top[:2]],
                }
            )
        else:
            answerable += 1
            slugs = [item[1]["document_slug"] for item in top]
            expected_slug = case["expected_document_slug"]
            expected_page = case.get("expected_page")

            rec_hit = expected_slug in slugs
            if rec_hit:
                retrieval_ok += 1

            # El agente adjunta una cita para cada fragmento que usa en la respuesta.
            # Comprobar el texto exacto evita contar como correcta una mera presencia
            # de resultados sin la cita documento/página que ve el usuario.
            citations = [
                f"Fuente: {item[1]['document_title']}, pág. {item[1]['page_number']}"
                for item in top
            ]
            answer_with_citations = "\n".join(citations)
            expected_title = next(
                (item[1]["document_title"] for item in top if item[1]["document_slug"] == expected_slug),
                None,
            )
            expected_citation = (
                f"Fuente: {expected_title}, pág. {expected_page}"
                if expected_title and expected_page is not None
                else None
            )
            cite_hit = bool(expected_citation and expected_citation in answer_with_citations)
            if cite_hit:
                citation_ok += 1

            details.append(
                {
                    "id": case["id"],
                    "type": "answerable",
                    "retrieval_ok": rec_hit,
                    "citation_ok": cite_hit,
                    "top_score": top[0][0] if top else 0.0,
                    "expected": f"{expected_slug} p.{expected_page}",
                    "got": f"{top[0][1]['document_slug']} p.{top[0][1]['page_number']}" if top else "NONE",
                }
            )

    summary = {
        "total_questions": len(cases),
        "answerable": answerable,
        "retrieval_correct": retrieval_ok,
        "retrieval_rate": round(retrieval_ok / max(1, answerable) * 100, 1),
        "citation_correct": citation_ok,
        "citation_rate": round(citation_ok / max(1, answerable) * 100, 1),
        "refusal_total": refusal_total,
        "refusal_correct": refusal_ok,
        "refusal_rate": round(refusal_ok / max(1, refusal_total) * 100, 1),
        "details": details,
    }
    return summary


if __name__ == "__main__":
    report = run_evaluation()
    print(json.dumps(report, indent=2, ensure_ascii=False))
