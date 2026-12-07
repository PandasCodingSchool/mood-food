"""The memory curator: the agent that decides what the food memory remembers (PRD §13A).

Code builds the candidates (``candidates.build``) with every number they may use. The agent
picks which are worth remembering and phrases them warmly; a validator rejects anything not
grounded in its candidate. Results are cached by a fingerprint of the candidates and the
user's own edits, so a repeat view makes no model call. User edits always win: a deleted fact
never comes back and a corrected one keeps the user's words.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import date, datetime, timezone
from typing import Any, Optional

from app.brain.insights import BANNED
from app.config import settings
from app.lab import trace
from app.learning import store
from app.memory import candidates as candidates_mod
from app.memory import episodes as episodes_mod

logger = logging.getLogger("memory")

MAX_FACTS = 12
MAX_WORDS = 14
CACHE_KEY = "memory_curation"
PAUSED_KEY = "memory_paused"            # bool: the person paused their memory
PRIVATE_KEY = "memory_private"          # fact ids the person keeps out of the household
EDIT_ACTIONS = ("delete", "correct", "remember", "household_off", "household_on", "pause", "resume", "forget_all")
# Mood is a food-choice context, never a problem food solves; and no health framing (PRD §10).
FRAMES = re.compile(r"\b(sad|stress|stressed|anxious|lonely|depress\w*|comfort eat\w*|cope|coping|healthy|healthier|diet\w*|"
                    r"lose|losing|binge\w*|craving control)\b", re.I)
_NUM = re.compile(r"\d+(?:\.\d+)?")
_WORD = re.compile(r"[a-z]{3,}")
# Kinds whose statement need not name the subject (it is a trait, not a dish or day).
_TRAITS = {"style", "rhythm"}


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def validate(memory: dict, by_id: dict[str, dict]) -> Optional[str]:
    """None if the phrased memory is acceptable, else why not."""
    cand = by_id.get(memory.get("id", ""))
    if not cand:
        return "unknown candidate"
    text = str(memory.get("statement", "")).strip()
    if not text:
        return "empty"
    if len(text.split()) > MAX_WORDS:
        return "too long"
    if BANNED.search(text) or FRAMES.search(text):
        return "banned framing"
    allowed = set(_NUM.findall(f"{cand['statement']} {json.dumps(cand['evidence'])}"))
    stray = [n for n in _NUM.findall(text) if n not in allowed]
    if stray:
        return f"unsupported numbers {stray}"
    if cand["kind"] not in _TRAITS:
        subject_words = set(_WORD.findall(cand["subject"].replace("_", " ").lower()))
        if subject_words and not subject_words & set(_WORD.findall(text.lower())):
            return "does not name its subject"
    return None


def _rows(user_id: str) -> dict[str, dict]:
    rows = store.fetchall("SELECT * FROM memory_facts WHERE user_id = ?", (user_id,))
    return {r["fact_id"]: {k: r[k] for k in r.keys()} for r in rows}


def _fingerprint(cands: list[dict], rows: dict[str, dict]) -> str:
    basis = {
        "candidates": [[c["id"], c["statement"], c["evidence"]] for c in cands],
        "deleted": sorted(f for f, r in rows.items() if r["status"] == "user_deleted"),
        "corrected": sorted([f, r["statement"]] for f, r in rows.items() if r["corrected"]),
    }
    return hashlib.sha1(json.dumps(basis, sort_keys=True, default=str).encode()).hexdigest()[:16]


def _templates(cands: list[dict]) -> list[dict]:
    """Deterministic picks: strongest evidence first, the code's own wording."""
    ranked = sorted(cands, key=lambda c: (c["kind"] != "loves", -c["support"]))
    return [{"id": c["id"], "statement": c["statement"]} for c in ranked[:MAX_FACTS]]


async def _pick(cands: list[dict], corrected: list[dict]) -> dict[str, Any]:
    fallback = _templates(cands)
    if not settings.openai_api_key or not cands:
        return {"memories": fallback, "method": "templates", "rejected": []}
    from app.llm import JsonChat

    by_id = {c["id"]: c for c in cands}
    prompt = {
        "candidates": [{"id": c["id"], "kind": c["kind"], "draft": c["statement"], "evidence": c["evidence"]} for c in cands],
        "the_user_wrote_these_already": [r["statement"] for r in corrected],
    }
    try:
        llm = JsonChat(model=settings.openai_mini_model, kind="memory_curator", temperature=0.4, max_tokens=700, timeout_s=10.0)
        res = await llm.ainvoke([
            {"role": "system", "content": (
                "You curate what a food app remembers about one person, so it can take daily food decisions off their plate. "
                f"From the candidates, keep at most {MAX_FACTS} that are most useful for choosing their next meal: strong "
                "evidence first, no two saying the same thing, nothing that repeats what the user already wrote. Rewrite each "
                f"draft as a short, warm, plain line (at most {MAX_WORDS} words, no 'you'), naming its dish, cuisine or day. "
                "Use only numbers present in that candidate's draft or evidence. Never mention mood, stress, health, diets, "
                "weight or money. Reply as JSON: {\"memories\": [{\"id\": str, \"statement\": str}]}, most useful first.")},
            {"role": "user", "content": json.dumps(prompt)},
        ])
        picked = json.loads(res.content).get("memories", [])
    except Exception as exc:  # noqa: BLE001 — templates are always available
        logger.warning("memory curator LLM failed: %s", type(exc).__name__)
        return {"memories": fallback, "method": "templates", "rejected": []}
    good, rejected, seen = [], [], set()
    for m in picked[:MAX_FACTS]:
        why = validate(m, by_id) or ("duplicate" if m.get("id") in seen else None)
        if why:
            rejected.append({**m, "rejected_because": why})
        else:
            seen.add(m["id"])
            good.append({"id": m["id"], "statement": str(m["statement"]).strip()})
    trace.emit("memory.curator", candidates=len(cands), kept=[m["id"] for m in good], rejected=rejected)
    return {"memories": good or fallback, "method": "llm" if good else "templates", "rejected": rejected}


def _write(user_id: str, cands: list[dict], picked: list[dict], rows: dict[str, dict]) -> None:
    now = _now()
    by_id = {c["id"]: c for c in cands}
    chosen = {m["id"]: m["statement"] for m in picked}
    for fact_id, cand in by_id.items():
        row = rows.get(fact_id)
        if row and row["status"] == "user_deleted":
            continue
        corrected = bool(row and row["corrected"])
        active = fact_id in chosen or corrected
        statement = row["statement"] if corrected else chosen.get(fact_id) or (row or {}).get("statement") or cand["statement"]
        store.execute(
            """INSERT INTO memory_facts (user_id, fact_id, kind, subject, statement, scope, status, corrected, support,
                                         evidence_json, first_seen, last_seen, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (user_id, fact_id) DO UPDATE SET kind = excluded.kind, subject = excluded.subject,
                 statement = excluded.statement, scope = excluded.scope, status = excluded.status, support = excluded.support,
                 evidence_json = excluded.evidence_json, last_seen = excluded.last_seen, updated_at = excluded.updated_at""",
            (user_id, fact_id, cand["kind"], cand["subject"], statement, cand["scope"], "active" if active else "dormant",
             corrected, cand["support"], json.dumps(cand["evidence"]), (row or {}).get("first_seen") or now, now, now),
        )
    # Derived facts the evidence no longer supports go quiet; the user's own corrections stay.
    for fact_id, row in rows.items():
        if fact_id not in by_id and row["status"] == "active" and not row["corrected"]:
            store.execute("UPDATE memory_facts SET status = 'dormant', updated_at = ? WHERE user_id = ? AND fact_id = ?", (now, user_id, fact_id))


def paused(user_id: str) -> bool:
    return store.get_usage(user_id, PAUSED_KEY, False) is True


def private_ids(user_id: str) -> set[str]:
    return set(store.get_usage(user_id, PRIVATE_KEY, []) or [])


async def curate(user_id: str, refresh: bool = False, today: Optional[date] = None) -> dict[str, Any]:
    """Bring the user's memory up to date with their evidence. Cached: the agent runs again only when the
    candidates or the user's edits change (or ``refresh``). While memory is paused nothing new is learned."""
    if paused(user_id):
        return {"facts": facts(user_id), "method": None, "cached": True, "rejected": [], "paused": True}
    built = episodes_mod.build(user_id, today)
    rows = _rows(user_id)
    cands = [c for c in candidates_mod.build(user_id, built["episodes"], built["eat_out"], today)
             if rows.get(c["id"], {}).get("status") != "user_deleted"]
    key = _fingerprint(cands, rows)
    cached = store.get_usage(user_id, CACHE_KEY, {}) or {}
    if not refresh and cached.get("key") == key:
        return {"facts": facts(user_id), "method": cached.get("method"), "cached": True, "rejected": [], "paused": False}
    corrected = [r for r in rows.values() if r["corrected"] and r["status"] != "user_deleted"]
    result = await _pick([c for c in cands if not rows.get(c["id"], {}).get("corrected")], corrected)
    _write(user_id, cands, result["memories"], rows)
    # Agent results are cached, and template picks when there is no key (deterministic). A template fallback
    # after a model failure is not, so the next view retries the agent.
    if result["method"] == "llm" or not settings.openai_api_key:
        store.set_usage(user_id, CACHE_KEY, {"key": key, "method": result["method"]})
    return {"facts": facts(user_id), "method": result["method"], "cached": False, "rejected": result["rejected"], "paused": False}


def why(kind: str, evidence: dict) -> str:
    """Where a memory came from, in words (code, never the model)."""
    parts = []
    if evidence.get("times_ordered"):
        parts.append(f"ordered {evidence['times_ordered']}×")
    if evidence.get("times_at_home"):
        parts.append(f"made at home {evidence['times_at_home']}×")
    if evidence.get("loved_at_home"):
        parts.append(f"loved at home {evidence['loved_at_home']}×")
    if evidence.get("times_not_for_me"):
        parts.append(f"marked not for me {evidence['times_not_for_me']}×")
    if kind == "eat_out_night":
        parts.append(f"eat-out night {evidence.get('times')}×")
    if kind in ("cuisine", "style", "rhythm", "order_day"):
        parts.append(f"from {evidence.get('support')} recent meals")
    if evidence.get("from") == "games":
        parts.append("from your games")
    return ", ".join(parts)


def for_agent(user_id: str) -> list[dict]:
    """The memory an agent may use: nothing while the person has paused it."""
    return [] if paused(user_id) else facts(user_id)


def facts(user_id: str) -> list[dict]:
    """What the memory currently holds (active facts), strongest first."""
    private = private_ids(user_id)
    rows = store.fetchall(
        "SELECT * FROM memory_facts WHERE user_id = ? AND status = 'active' ORDER BY corrected DESC, support DESC, fact_id",
        (user_id,),
    )
    out = []
    for r in rows:
        evidence = json.loads(r["evidence_json"]) if r["evidence_json"] else {}
        out.append({"id": r["fact_id"], "kind": r["kind"], "statement": r["statement"], "scope": r["scope"],
                    "corrected": bool(r["corrected"]), "why": "you told us" if r["corrected"] and not evidence else why(r["kind"], evidence),
                    "household_ok": r["fact_id"] not in private,
                    "first_seen": r["first_seen"], "last_seen": r["last_seen"]})
    return out


def apply_edit(user_id: str, payload: dict) -> None:
    """A user's edit (``memory_edit`` signal): delete forgets for good; correct keeps their words; household_off/on
    keeps a memory out of (or back in) the household chat; pause/resume stops or restarts all use and learning;
    forget_all forgets everything remembered so far, for good."""
    action = payload.get("action")
    if action not in EDIT_ACTIONS:
        return
    if action in ("pause", "resume"):
        store.set_usage(user_id, PAUSED_KEY, action == "pause")
        return
    if action == "remember":
        statement = str(payload.get("statement") or "").strip()[:200]
        subject = re.sub(r"[^a-z0-9]+", " ", statement.lower()).strip()[:60]
        if not subject:
            return
        now = _now()
        # Something the person told us: their words, kept like a correction (never re-phrased, never goes dormant).
        store.execute(
            """INSERT INTO memory_facts (user_id, fact_id, kind, subject, statement, scope, status, corrected, first_seen, last_seen, updated_at)
               VALUES (?, ?, 'told', ?, ?, 'personal', 'active', ?, ?, ?, ?)
               ON CONFLICT (user_id, fact_id) DO UPDATE SET statement = excluded.statement, status = 'active', corrected = excluded.corrected,
                 updated_at = excluded.updated_at""",
            (user_id, f"told:{subject}", subject, statement, True, now, now, now),
        )
        return
    if action == "forget_all":
        store.execute("UPDATE memory_facts SET status = 'user_deleted', corrected = ?, updated_at = ? WHERE user_id = ?",
                      (False, _now(), user_id))
        store.set_usage(user_id, CACHE_KEY, {})
        store.set_usage(user_id, PRIVATE_KEY, [])
        return
    fact_id = str(payload.get("fact_id") or "")
    if ":" not in fact_id:
        return
    if action in ("household_off", "household_on"):
        private = private_ids(user_id)
        private = private | {fact_id} if action == "household_off" else private - {fact_id}
        store.set_usage(user_id, PRIVATE_KEY, sorted(private))
        return
    statement = str(payload.get("statement") or "").strip()[:200]
    if action == "correct" and not statement:
        return
    kind, subject = fact_id.split(":", 1)
    now = _now()
    store.execute(
        """INSERT INTO memory_facts (user_id, fact_id, kind, subject, statement, scope, status, corrected, first_seen, last_seen, updated_at)
           VALUES (?, ?, ?, ?, ?, 'personal', ?, ?, ?, ?, ?)
           ON CONFLICT (user_id, fact_id) DO UPDATE SET status = excluded.status, corrected = excluded.corrected,
             statement = CASE WHEN excluded.corrected THEN excluded.statement ELSE memory_facts.statement END,
             updated_at = excluded.updated_at""",
        (user_id, fact_id, kind, subject, statement or subject, "user_deleted" if action == "delete" else "active",
         action == "correct", now, now, now),
    )
