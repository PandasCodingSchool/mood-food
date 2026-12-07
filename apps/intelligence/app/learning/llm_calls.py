"""Every OpenAI / JEV call, costed: what each feature and each user spends, and how often calls fail.

``observability.timed_call`` hands each finished call to :func:`record` (registered at startup). Cost uses
``LLM_PRICES_JSON`` (USD per 1M tokens, per model); a model without a price is stored with a null cost
rather than a guessed one. Rows are kept ``LLM_CALLS_RETENTION_DAYS`` and deleted with the user (purge).
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from app.config import settings
from app.learning import store

logger = logging.getLogger("llm_calls")

PRUNE_EVERY = 500
_since_prune = 0


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def prices() -> dict[str, dict[str, float]]:
    try:
        raw = json.loads(settings.llm_prices_json or "{}")
        return {str(m): {k: float(v) for k, v in p.items()} for m, p in raw.items() if isinstance(p, dict)}
    except (ValueError, TypeError, AttributeError):
        logger.warning("LLM_PRICES_JSON is not valid JSON; costs are not computed")
        return {}


def cost_usd(model: str, input_tokens: Optional[int], output_tokens: Optional[int]) -> Optional[float]:
    price = prices().get(model)
    if not price or (input_tokens is None and output_tokens is None):
        return None
    total = (input_tokens or 0) * price.get("input", 0.0) + (output_tokens or 0) * price.get("output", 0.0)
    return round(total / 1_000_000, 8)


def _int(v: Any) -> Optional[int]:
    return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def record(fields: dict) -> None:
    """Store one finished call (the timed_call sink). Raises nothing the caller must handle: timed_call guards it."""
    global _since_prune
    now = datetime.now(timezone.utc)
    model = str(fields.get("model") or "")
    inp, out = _int(fields.get("input_tokens")), _int(fields.get("output_tokens"))
    total = _int(fields.get("tokens"))
    if total is None and (inp is not None or out is not None):
        total = (inp or 0) + (out or 0)
    known = {"kind", "provider", "model", "ok", "error", "latency_ms", "tokens", "input_tokens", "output_tokens", "request_id", "user_id"}
    extra = {k: v for k, v in fields.items() if k not in known and isinstance(v, (str, int, float, bool))}
    store.execute(
        """INSERT INTO llm_calls (id, created_at, day, request_id, user_id, kind, provider, model, ok, error,
                                  latency_ms, input_tokens, output_tokens, total_tokens, cost_usd, extra_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (uuid.uuid4().hex, _iso(now), now.strftime("%Y-%m-%d"), fields.get("request_id"), fields.get("user_id"),
         str(fields.get("kind") or ""), str(fields.get("provider") or ""), model, bool(fields.get("ok", True)),
         fields.get("error"), fields.get("latency_ms"), inp, out, total, cost_usd(model, inp, out),
         json.dumps(extra) if extra else None),
    )
    _since_prune += 1
    if _since_prune >= PRUNE_EVERY:
        _since_prune = 0
        prune(now)


def prune(now: Optional[datetime] = None) -> None:
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=settings.llm_calls_retention_days)
    store.execute("DELETE FROM llm_calls WHERE created_at < ?", (_iso(cutoff),))


def summary(days: int = 7) -> dict:
    """Calls, failures, latency, tokens and cost for the last ``days``: by feature, by model and by day,
    plus the most expensive users (ids only)."""
    since = _iso(datetime.now(timezone.utc) - timedelta(days=days))

    def grouped(column: str, limit: int = 50) -> list[dict]:
        rows = store.fetchall(
            f"""SELECT {column} AS key, COUNT(*) AS calls,
                       SUM(CASE WHEN ok THEN 0 ELSE 1 END) AS failed,
                       AVG(latency_ms) AS avg_latency_ms,
                       SUM(total_tokens) AS tokens,
                       SUM(cost_usd) AS cost_usd,
                       SUM(CASE WHEN cost_usd IS NULL THEN 1 ELSE 0 END) AS unpriced
                FROM llm_calls WHERE created_at >= ? AND {column} IS NOT NULL
                GROUP BY {column} ORDER BY cost_usd DESC, calls DESC LIMIT {int(limit)}""",
            (since,),
        )
        return [{
            "key": r["key"], "calls": r["calls"], "failed": r["failed"] or 0,
            "avg_latency_ms": round(r["avg_latency_ms"] or 0, 1), "tokens": r["tokens"] or 0,
            "cost_usd": round(r["cost_usd"] or 0, 6), "unpriced_calls": r["unpriced"] or 0,
        } for r in rows]

    by_day = grouped("day", 400)
    return {
        "days": days,
        "total": {k: sum(d[k] for d in by_day) for k in ("calls", "failed", "tokens", "cost_usd", "unpriced_calls")},
        "by_kind": grouped("kind"),
        "by_model": grouped("model"),
        "by_day": sorted(by_day, key=lambda d: d["key"]),
        "top_users": grouped("user_id", 20),
        "priced_models": sorted(prices()),
    }
