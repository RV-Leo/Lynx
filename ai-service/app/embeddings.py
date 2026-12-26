import hashlib
import math
import re
import unicodedata

EMBEDDING_DIM = 384

SPANISH_STOPWORDS = {
    "a", "al", "algo", "algunas", "algunos", "ante", "antes", "como", "con",
    "contra", "cual", "cuando", "de", "del", "desde", "donde", "dos", "el",
    "ella", "ellas", "ellos", "en", "entre", "era", "es", "esa", "esas",
    "ese", "eso", "esos", "esta", "estaba", "estado", "estan", "estar",
    "estas", "este", "esto", "estos", "fue", "ha", "hace", "hacen", "hacer",
    "hacia", "hasta", "hay", "la", "las", "le", "les", "lo", "los", "mas",
    "me", "mi", "mis", "mucho", "muy", "nada", "ni", "no", "nos", "nosotros",
    "o", "os", "otra", "otras", "otro", "otros", "para", "pero", "por",
    "porque", "que", "quien", "se", "sea", "segun", "ser", "si", "sin",
    "sobre", "somos", "son", "su", "sus", "tambien", "te", "tengo", "ti",
    "tiene", "tienen", "todo", "todos", "tu", "tus", "un", "una", "unas",
    "uno", "unos", "usted", "ustedes", "y", "ya", "yo",
    "debo", "necesito", "quiero", "puedo", "pueden", "aceptan", "llego",
}


def normalize_text(text: str) -> str:
    """Normaliza texto en español: minúsculas y sin tildes."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    without_accents = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", without_accents).strip()


def tokenize(text: str) -> list[str]:
    """Extrae tokens alfanuméricos relevantes filtrando palabras vacías."""
    norm = normalize_text(text)
    tokens = re.findall(r"[a-z0-9]{2,}", norm)
    return [tok for tok in tokens if tok not in SPANISH_STOPWORDS]


def _char_ngrams(token: str, n: int = 3) -> list[str]:
    if len(token) <= n:
        return [token]
    return [token[i : i + n] for i in range(len(token) - n + 1)]


def _normalize_dim(vector: list[float], dim: int = EMBEDDING_DIM) -> list[float]:
    if len(vector) > dim:
        vector = vector[:dim]
    elif len(vector) < dim:
        vector = vector + [0.0] * (dim - len(vector))
    norm = math.sqrt(sum(v * v for v in vector))
    if norm == 0.0:
        return vector
    return [v / norm for v in vector]


def embed_text(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Genera un embedding determinista local de 384 dimensiones basado en tokens y n-gramas.

    Sirve como respaldo rápido y reproducible sin requerir GPU ni descargas.
    """
    vector = [0.0] * dim
    tokens = tokenize(text)
    if not tokens:
        return vector

    for token in tokens:
        idx = int.from_bytes(hashlib.blake2b(token.encode("utf-8"), digest_size=4).digest(), "little") % dim
        vector[idx] += 2.0
        for ng in _char_ngrams(token, 3):
            ng_idx = int.from_bytes(hashlib.blake2b(ng.encode("utf-8"), digest_size=4).digest(), "little") % dim
            vector[ng_idx] += 0.5

    return _normalize_dim(vector, dim)


def active_embedding_mode(provider: str, api_key: str) -> str:
    p = (provider or "local").strip().lower()
    if p in ("gemini", "openai") and (api_key or "").strip():
        return "external"
    return "local_fallback"


def embed_text_configurable(
    text: str,
    *,
    provider: str = "local",
    model: str = "local-hash-384",
    api_key: str = "",
    dim: int = EMBEDDING_DIM,
) -> tuple[list[float], str]:
    """Calcula embeddings según EMBEDDING_PROVIDER/MODEL con fallback local seguro."""
    p = (provider or "local").strip().lower()
    key = (api_key or "").strip()

    if p == "openai" and key:
        try:
            import httpx
            res = httpx.post(
                "https://api.openai.com/v1/embeddings",
                headers={"Authorization": f"Bearer {key}"},
                json={"model": model or "text-embedding-3-small", "input": text, "dimensions": dim},
                timeout=15.0,
            )
            res.raise_for_status()
            vec = res.json()["data"][0]["embedding"]
            return _normalize_dim([float(x) for x in vec], dim), f"openai:{model}"
        except Exception:
            return embed_text(text, dim), "local-hash-384 (fallback)"

    if p == "gemini" and key:
        try:
            import httpx
            gem_model = model or "text-embedding-004"
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{gem_model}:embedContent?key={key}"
            res = httpx.post(
                url,
                json={"content": {"parts": [{"text": text}]}, "outputDimensionality": dim},
                timeout=15.0,
            )
            res.raise_for_status()
            vec = res.json()["embedding"]["values"]
            return _normalize_dim([float(x) for x in vec], dim), f"gemini:{gem_model}"
        except Exception:
            return embed_text(text, dim), "local-hash-384 (fallback)"

    return embed_text(text, dim), "local-hash-384"


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """Calcula similitud coseno entre dos vectores unitarios."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    return max(0.0, min(1.0, dot))


def keyword_overlap_score(query: str, document_text: str) -> float:
    """Calcula coincidencia léxica normalizada entre consulta y fragmento."""
    q_tokens = set(tokenize(query))
    if not q_tokens:
        return 0.0
    d_tokens = set(tokenize(document_text))
    if not d_tokens:
        return 0.0

    matches = 0.0
    for qt in q_tokens:
        if qt in d_tokens:
            matches += 1.0
        elif len(qt) >= 5:
            matched = False
            for dt in d_tokens:
                if len(dt) < 5:
                    continue
                min_len = min(len(qt), len(dt))
                # Solo tolerar variaciones morfológicas reales (plural/género/conjugación), no prefijos cortos de 4 letras.
                req_prefix = max(5, math.ceil(min_len * 0.78))
                if qt[:req_prefix] == dt[:req_prefix] and abs(len(qt) - len(dt)) <= 3:
                    matched = True
                    break
            if matched:
                matches += 0.85
    return min(1.0, matches / len(q_tokens))
