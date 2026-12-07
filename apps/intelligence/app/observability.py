"""Request ids, structured logs and per-call timing for every external model call."""

from __future__ import annotations

import contextvars
import json
import logging
import time
from contextlib import contextmanager
from typing import Any, Callable, Iterator, Optional

request_id_var: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("request_id", default=None)
# The API user a request is for (X-User-Id from the API), so model calls can be costed per user.
user_id_var: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("user_id", default=None)
# Feature flags on for that user that the API forwards (X-Flags), e.g. cross_mode_memory.
flags_var: contextvars.ContextVar[frozenset] = contextvars.ContextVar("flags", default=frozenset())


def flag_on(name: str) -> bool:
    return name in flags_var.get()

_calls = logging.getLogger("calls")
# Where finished calls are recorded besides the log (app.learning.llm_calls registers it at startup).
_call_sink: Optional[Callable[[dict], None]] = None


def set_call_sink(sink: Optional[Callable[[dict], None]]) -> None:
    global _call_sink
    _call_sink = sink


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id_var.get() or "-"
        return True


class JsonFormatter(logging.Formatter):
    """One JSON object per line; extra fields passed via ``extra={"fields": {...}}``."""

    def format(self, record: logging.LogRecord) -> str:
        out: dict[str, Any] = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "request_id": getattr(record, "request_id", "-"),
            "msg": record.getMessage(),
        }
        fields = getattr(record, "fields", None)
        if isinstance(fields, dict):
            out.update(fields)
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def configure_logging(level: str, json_logs: bool) -> None:
    handler = logging.StreamHandler()
    handler.addFilter(RequestIdFilter())
    handler.setFormatter(
        JsonFormatter()
        if json_logs
        else logging.Formatter("%(asctime)s %(levelname)s %(name)s [%(request_id)s]: %(message)s")
    )
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)


def add_usage(fields: dict, usage: Any) -> None:
    """Token counts from an OpenAI (prompt/completion) or JEV (input/output) usage object or dict."""
    if usage is None:
        return
    get = usage.get if isinstance(usage, dict) else lambda k: getattr(usage, k, None)
    inp = get("prompt_tokens") if get("prompt_tokens") is not None else get("input_tokens")
    out = get("completion_tokens") if get("completion_tokens") is not None else get("output_tokens")
    total = get("total_tokens")
    if total is None and (inp is not None or out is not None):
        total = (inp or 0) + (out or 0)
    fields.update(tokens=total, input_tokens=inp, output_tokens=out)


@contextmanager
def timed_call(kind: str, provider: str, model: str) -> Iterator[dict]:
    """Log latency/outcome of one external call; callers may add fields (tokens, input_tokens,
    output_tokens…). The registered sink also stores it (llm_calls)."""
    fields: dict[str, Any] = {"kind": kind, "provider": provider, "model": model}
    start = time.perf_counter()
    try:
        yield fields
        fields.setdefault("ok", True)
    except BaseException as exc:
        fields["ok"] = False
        fields["error"] = type(exc).__name__
        raise
    finally:
        fields["latency_ms"] = round((time.perf_counter() - start) * 1000, 1)
        _calls.info("%s %s %s", provider, kind, "ok" if fields.get("ok") else "failed", extra={"fields": fields})
        if _call_sink is not None:
            try:
                _call_sink({**fields, "request_id": request_id_var.get(), "user_id": user_id_var.get()})
            except Exception:  # noqa: BLE001 — recording a call must never break or fail it
                _calls.warning("call sink failed for %s %s", provider, kind, exc_info=True)
