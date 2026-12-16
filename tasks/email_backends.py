"""Email delivery backends.

Resend is called over HTTPS instead of SMTP because serverless platforms such
as Vercel are more reliable with HTTPS requests than long-lived SMTP sockets.
Generic SMTP remains fully supported through Django's built-in backend.
"""

from __future__ import annotations

import base64
import logging
import mimetypes
from typing import Any

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.mail.backends.base import BaseEmailBackend

logger = logging.getLogger(__name__)


class ResendEmailBackend(BaseEmailBackend):
    """Django email backend that delivers messages through Resend's API."""

    api_url = "https://api.resend.com/emails"

    def __init__(
        self,
        fail_silently: bool = False,
        api_key: str | None = None,
        timeout: float | None = None,
        **kwargs: Any,
    ) -> None:
        super().__init__(fail_silently=fail_silently)
        self.api_key = (
            api_key
            if api_key is not None
            else getattr(settings, "RESEND_API_KEY", "")
        ).strip()
        if not self.api_key:
            raise ImproperlyConfigured(
                "RESEND_API_KEY must be set to use ResendEmailBackend."
            )
        self.timeout = (
            timeout
            if timeout is not None
            else getattr(settings, "EMAIL_TIMEOUT", 10)
        )

    def send_messages(self, email_messages: list) -> int:
        if not email_messages:
            return 0
        sent = 0
        for message in email_messages:
            if not message.recipients():
                continue
            if self._send(message):
                sent += 1
        return sent

    def _send(self, message: Any) -> bool:
        try:
            payload = self._build_payload(message)
            response = requests.post(
                self.api_url,
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=self.timeout,
            )
            if response.status_code >= 400:
                raise RuntimeError(self._error_detail(response))
            return True
        except Exception as exc:
            if not self.fail_silently:
                raise
            logger.exception("Failed to deliver email through Resend: %s", exc)
            return False

    def _build_payload(self, message: Any) -> dict[str, Any]:
        from_email = getattr(message, "from_email", "") or settings.DEFAULT_FROM_EMAIL
        payload: dict[str, Any] = {
            "from": from_email,
            "to": list(message.to),
            "subject": message.subject,
        }
        if message.cc:
            payload["cc"] = list(message.cc)
        if message.bcc:
            payload["bcc"] = list(message.bcc)
        if getattr(message, "reply_to", None):
            payload["reply_to"] = list(message.reply_to)

        html_body = None
        for alternative, mimetype in getattr(message, "alternatives", []):
            if mimetype == "text/html":
                html_body = alternative
                break

        if getattr(message, "content_subtype", "plain") == "html":
            payload["html"] = message.body
        else:
            payload["text"] = message.body
            if html_body is not None:
                payload["html"] = html_body

        headers = {
            key: value
            for key, value in (getattr(message, "extra_headers", None) or {}).items()
            if value is not None
        }
        if headers:
            payload["headers"] = headers

        attachments = self._encode_attachments(message)
        if attachments:
            payload["attachments"] = attachments
        return payload

    def _encode_attachments(self, message: Any) -> list[dict[str, str]]:
        encoded: list[dict[str, str]] = []
        for attachment in getattr(message, "attachments", []):
            mimetype = None
            if isinstance(attachment, tuple):
                filename, content = attachment[0], attachment[1]
                if len(attachment) > 2:
                    mimetype = attachment[2]
            else:
                filename = attachment.get_filename()
                content = attachment.get_payload(decode=True) or b""
                mimetype = attachment.get_content_type()
            if not filename or content is None:
                continue
            if isinstance(content, str):
                content = content.encode("utf-8")
            item = {
                "filename": filename,
                "content": base64.b64encode(content).decode("ascii"),
            }
            if not mimetype:
                mimetype = mimetypes.guess_type(filename)[0]
            if mimetype:
                item["content_type"] = mimetype
            encoded.append(item)
        return encoded

    @staticmethod
    def _error_detail(response: Any) -> str:
        detail = ""
        try:
            data = response.json()
            if isinstance(data, dict):
                detail = data.get("message") or data.get("error") or ""
        except Exception:
            detail = ""
        if not detail:
            detail = (getattr(response, "text", "") or "").strip()
        detail = str(detail)[:300]
        suffix = f": {detail}" if detail else ""
        return f"Resend API error {response.status_code}{suffix}"
