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


def embed_text(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Genera un embedding determinista de 384 dimensiones basado en tokens y n-gramas.

    Permite búsqueda vectorial en pgvector sin depender de modelos externos ni descargas.
    """
    vector = [0.0] * dim
    tokens = tokenize(text)
    if not tokens:
        return vector

    for token in tokens:
        # Peso mayor para el token completo
        idx = int.from_bytes(hashlib.blake2b(token.encode("utf-8"), digest_size=4).digest(), "little") % dim
        vector[idx] += 2.0
        # Subpalabras para tolerar plurales y conjugaciones en español
        for ng in _char_ngrams(token, 3):
            ng_idx = int.from_bytes(hashlib.blake2b(ng.encode("utf-8"), digest_size=4).digest(), "little") % dim
            vector[ng_idx] += 0.5

    norm = math.sqrt(sum(v * v for v in vector))
    if norm == 0.0:
        return vector
    return [v / norm for v in vector]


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
        elif len(qt) >= 4 and any(dt.startswith(qt[:4]) or qt.startswith(dt[:4]) for dt in d_tokens if len(dt) >= 4):
            matches += 0.85
    return min(1.0, matches / len(q_tokens))
