from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any


def validate_balanced_journal(lines: list[dict[str, Any]]) -> tuple[Decimal, Decimal]:
    """
    Domain invariant enforcing double-entry balance before journal posting.
    Matches the deferred PostgreSQL trigger in database/SUPABASE_SCHEMA.sql.
    """
    if len(lines) < 2:
        raise ValueError("Journal entry must contain at least 2 lines before posting.")

    total_dr = Decimal("0")
    total_cr = Decimal("0")
    for idx, line in enumerate(lines, start=1):
        dr = Decimal(str(line.get("debit", 0)))
        cr = Decimal(str(line.get("credit", 0)))
        if dr < 0 or cr < 0:
            raise ValueError(f"Line {idx}: debit/credit cannot be negative.")
        if (dr > 0 and cr > 0) or (dr == 0 and cr == 0):
            raise ValueError(f"Line {idx}: must contain strictly either a debit or a credit.")
        total_dr += dr
        total_cr += cr

    if total_dr <= 0 or total_dr != total_cr:
        raise ValueError(f"Unbalanced journal: total_debit ({total_dr}) != total_credit ({total_cr}).")

    return total_dr, total_cr


def enforce_maker_checker(requester_user_id: str, actor_user_id: str, requires_maker_checker: bool = True) -> None:
    """Blocks self-approval on maker-checker controlled workflows."""
    if requires_maker_checker and requester_user_id == actor_user_id:
        raise ValueError("Maker-Checker violation: requester cannot approve their own request.")


def default_idempotency_expiry(hours: int = 24) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()
