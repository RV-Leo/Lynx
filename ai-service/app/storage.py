"""Almacenamiento de PDFs en Supabase Storage con respaldo local automático."""

from __future__ import annotations

from pathlib import Path
import re
import httpx

from .config import Settings


class DocumentStorage:
    """Guarda y elimina PDFs privados usando `<tenant_id>/<doc_slug>/v<n>_<archivo.pdf>`."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    @property
    def uses_supabase(self) -> bool:
        return bool(self.settings.supabase_url.strip() and self.settings.supabase_service_role_key.strip())

    def _safe_segment(self, value: str) -> str:
        return re.sub(r"[^A-Za-z0-9._-]", "_", value).strip("._") or "item"

    def build_object_path(self, tenant_id: str, doc_slug: str, version_number: int, safe_filename: str) -> str:
        return (
            f"{self._safe_segment(tenant_id)}/"
            f"{self._safe_segment(doc_slug)}/"
            f"v{version_number}_{self._safe_segment(safe_filename)}"
        )

    def upload_pdf(
        self,
        *,
        tenant_id: str,
        doc_slug: str,
        version_number: int,
        safe_filename: str,
        data: bytes,
    ) -> tuple[str, str]:
        """Devuelve `(storage_path, backend)` donde backend es `'supabase'` o `'local'`."""
        object_path = self.build_object_path(tenant_id, doc_slug, version_number, safe_filename)

        if self.uses_supabase:
            base_url = self.settings.supabase_url.rstrip("/")
            bucket = self.settings.supabase_storage_bucket
            url = f"{base_url}/storage/v1/object/{bucket}/{object_path}"
            headers = {
                "Authorization": f"Bearer {self.settings.supabase_service_role_key.strip()}",
                "apikey": self.settings.supabase_service_role_key.strip(),
                "Content-Type": "application/pdf",
                "x-upsert": "true",
            }
            response = httpx.post(url, headers=headers, content=data, timeout=20.0)
            response.raise_for_status()
            return f"supabase://{bucket}/{object_path}", "supabase"

        local_root = Path(self.settings.uploads_dir)
        target = local_root / object_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return str(target), "local"

    def delete_object(self, storage_path: str | None) -> None:
        if not storage_path:
            return
        if storage_path.startswith("supabase://") and self.uses_supabase:
            without_scheme = storage_path.removeprefix("supabase://")
            bucket, _, obj_path = without_scheme.partition("/")
            if not bucket or not obj_path:
                return
            url = f"{self.settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}/{obj_path}"
            headers = {
                "Authorization": f"Bearer {self.settings.supabase_service_role_key.strip()}",
                "apikey": self.settings.supabase_service_role_key.strip(),
            }
            try:
                httpx.delete(url, headers=headers, timeout=10.0)
            except Exception:
                pass
            return

        path = Path(storage_path)
        if path.is_file():
            try:
                path.unlink()
            except Exception:
                pass
