from __future__ import annotations

import html
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import get_settings

RESEND_EMAILS_URL = "https://api.resend.com/emails"


@dataclass
class EmailSendResult:
    sent: bool
    provider: str
    message_id: str | None = None
    error: str | None = None


def _build_invite_html(
    *,
    invite_url: str,
    recipient_email: str,
    inviter_email: str,
    workspace_name: str,
    expires_date: str,
) -> str:
    safe_url = html.escape(invite_url, quote=True)
    safe_recipient = html.escape(recipient_email)
    safe_inviter = html.escape(inviter_email)
    safe_workspace = html.escape(workspace_name)
    safe_expires = html.escape(expires_date)
    return f"""<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#EDF2F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:#0B162C;padding:20px 28px;color:#FFFFFF;">
              <div style="font-size:16px;font-weight:700;letter-spacing:0.2px;">Gnanova <span style="color:#D4AF6A;">Agentic Business OS</span></div>
              <div style="font-size:12px;color:#94A3B8;margin-top:2px;">Workspace Invitation</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#0B162C;">You've been invited to {safe_workspace}</h1>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">
                <strong>{safe_inviter}</strong> invited <strong>{safe_recipient}</strong> to join their workspace on Gnanova Agentic Business OS.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                <tr>
                  <td style="border-radius:8px;background:#0D7A85;">
                    <a href="{safe_url}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;">
                      Accept Invitation &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px;font-size:12.5px;color:#475569;">Or copy and paste this one-time link in your browser:</p>
              <p style="margin:0 0 20px;padding:10px 12px;background:#F1F5F9;border-radius:6px;font-family:monospace;font-size:11.5px;word-break:break-all;color:#0F172A;">
                {safe_url}
              </p>
              <p style="margin:0;font-size:12px;color:#64748B;">
                Sign in with <strong>{safe_recipient}</strong> to redeem this invitation. This link expires on <strong>{safe_expires}</strong> and can only be used once.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:14px 28px;font-size:11px;color:#64748B;">
              If you did not expect this invitation, you can safely ignore this email.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


async def send_invitation_email(
    *,
    to_email: str,
    invite_url: str,
    inviter_email: str,
    workspace_name: str,
    expires_at: str,
) -> EmailSendResult:
    settings = get_settings()
    api_key = settings.effective_resend_key
    if not api_key:
        return EmailSendResult(sent=False, provider="none", error="RESEND_API_KEY is not configured.")

    expires_date = expires_at[:10]
    subject = f"You're invited to join {workspace_name} on Gnanova Business OS"
    text_body = (
        f"{inviter_email} invited {to_email} to join {workspace_name} on Gnanova Agentic Business OS.\n\n"
        f"Accept your one-time invitation here:\n{invite_url}\n\n"
        f"Sign in with {to_email} to redeem it. This link expires on {expires_date}."
    )
    html_body = _build_invite_html(
        invite_url=invite_url,
        recipient_email=to_email,
        inviter_email=inviter_email,
        workspace_name=workspace_name,
        expires_date=expires_date,
    )

    payload: dict[str, Any] = {
        "from": settings.resend_from_email.strip() or "Gnanova Business OS <onboarding@resend.dev>",
        "to": [to_email],
        "subject": subject,
        "html": html_body,
        "text": text_body,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(RESEND_EMAILS_URL, headers=headers, json=payload)
        if 200 <= resp.status_code < 300:
            data = resp.json() if resp.content else {}
            return EmailSendResult(sent=True, provider="resend", message_id=data.get("id"))
        try:
            err_json = resp.json()
            err_msg = err_json.get("message") or err_json.get("error") or resp.text
        except Exception:
            err_msg = resp.text or f"HTTP {resp.status_code}"
        return EmailSendResult(sent=False, provider="resend", error=f"Resend {resp.status_code}: {err_msg}")
    except Exception as exc:
        return EmailSendResult(sent=False, provider="resend", error=f"Resend request failed: {exc}")


async def send_operational_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    workspace_name: str = "Gnanova Workspace",
) -> EmailSendResult:
    """Sends a post-approval operational email (e.g., payment reminder, follow-up, briefing) via Resend."""
    settings = get_settings()
    api_key = settings.effective_resend_key
    if not api_key:
        return EmailSendResult(sent=False, provider="none", error="RESEND_API_KEY is not configured.")

    safe_workspace = html.escape(workspace_name)
    safe_body = "<br/>".join(html.escape(line) for line in body_text.strip().splitlines())
    html_body = (
        f"<html><body style='font-family:sans-serif;color:#0F172A;padding:24px;'>"
        f"<div style='max-width:560px;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;'>"
        f"<div style='background:#0B162C;color:#FFFFFF;padding:14px 20px;font-weight:700;'>{safe_workspace}</div>"
        f"<div style='padding:20px;font-size:14px;line-height:1.6;'>{safe_body}</div>"
        f"</div></body></html>"
    )
    payload: dict[str, Any] = {
        "from": settings.resend_from_email.strip() or "Gnanova Business OS <onboarding@resend.dev>",
        "to": [to_email],
        "subject": subject,
        "html": html_body,
        "text": body_text,
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(RESEND_EMAILS_URL, headers=headers, json=payload)
        if 200 <= resp.status_code < 300:
            data = resp.json() if resp.content else {}
            return EmailSendResult(sent=True, provider="resend", message_id=data.get("id"))
        return EmailSendResult(sent=False, provider="resend", error=f"Resend {resp.status_code}: {resp.text[:200]}")
    except Exception as exc:
        return EmailSendResult(sent=False, provider="resend", error=f"Resend request failed: {exc}")


async def dispatch_webhook_event(
    *,
    webhook_url: str,
    event_type: str,
    payload: dict[str, Any],
    correlation_id: str | None = None,
) -> dict[str, Any]:
    """Direct HTTP webhook dispatch replacing external n8n triggers."""
    if not webhook_url.startswith(("https://", "http://")):
        return {"delivered": False, "error": "Invalid webhook URL scheme."}
    headers = {"Content-Type": "application/json"}
    if correlation_id:
        headers["X-Correlation-ID"] = correlation_id
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                webhook_url,
                headers=headers,
                json={"event_type": event_type, "payload": payload, "correlation_id": correlation_id},
            )
        return {"delivered": 200 <= resp.status_code < 300, "status_code": resp.status_code}
    except Exception as exc:
        return {"delivered": False, "error": str(exc)}
