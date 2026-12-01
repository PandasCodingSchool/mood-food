"""Account deletion: /api/learn/purge removes every row stored for the user."""

from app.learning import store

# Every per-user table and a minimal row for it.
_ROWS = {
    "user_vectors": ("INSERT INTO user_vectors (user_id, positive_json, negative_json) VALUES (?, '[]', '[]')",),
    "user_mood_map": ("INSERT INTO user_mood_map (user_id, mood_key, food_archetype) VALUES (?, 'happy', 'comfort')",),
    "tradeoff_weights": ("INSERT INTO tradeoff_weights (user_id, context_bucket, dimension) VALUES (?, 'dinner', 'price')",),
    "calibration_stats": ("INSERT INTO calibration_stats (user_id, key, value_json) VALUES (?, 'k', '1')",),
    "personas": ("INSERT INTO personas (user_id, archetype) VALUES (?, 'explorer')",),
    "usage_stats": ("INSERT INTO usage_stats (user_id, key, value_json) VALUES (?, 'food_orders', '[]')",),
    "signal_cursor": ("INSERT INTO signal_cursor (user_id, last_signal_id) VALUES (?, 7)",),
    "mood_checkins": ("INSERT INTO mood_checkins (user_id, signal_id, energy, stress, hunger, social, day) VALUES (?, 1, 5, 3, 7, 2, '2026-12-01')",),
    "recent_picks": ("INSERT INTO recent_picks (user_id, signal_id, dish_id) VALUES (?, 1, 'in_001')",),
    "game_sessions": ("INSERT INTO game_sessions (id, user_id, game, status, state_json) VALUES (? || '-g', ?, 'wheel', 'done', '{}')", 2),
    "recommendation_runs": ("INSERT INTO recommendation_runs (request_id, user_id, mode) VALUES (? || '-r', ?, 'sos_home')", 2),
    "memory_facts": ("INSERT INTO memory_facts (user_id, fact_id, kind, subject, statement, scope, status) VALUES (?, 'loves:x', 'loves', 'x', 'Loves X', 'personal', 'active')",),
    "llm_calls": ("INSERT INTO llm_calls (id, created_at, day, user_id, kind, provider, model, ok) VALUES (? || '-c', '2026-12-01T00:00:00Z', '2026-12-01', ?, 'k', 'openai', 'm', TRUE)", 2),
}


def _seed(user_id: str) -> None:
    for sql, *arity in _ROWS.values():
        store.execute(sql, (user_id,) * (arity[0] if arity else 1))


def _count(table: str, user_id: str) -> int:
    return store.fetchone(f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", (user_id,))[0]


def test_purge_removes_every_user_table_and_keeps_other_users():
    _seed("gone")
    _seed("kept")
    store.purge_user("gone")
    for table in _ROWS:
        assert _count(table, "gone") == 0, table
        assert _count(table, "kept") == 1, table
    assert not store.known_user("gone")


def test_purge_covers_every_table_with_user_rows():
    """A new per-user table must be added to the purge (and to this test)."""
    assert set(_ROWS) == set(store._STATE_TABLES) | set(store._USER_LOG_TABLES)


def test_wipe_learned_state_keeps_session_and_run_logs():
    _seed("u1")
    store.wipe_learned_state("u1")
    assert _count("usage_stats", "u1") == 0
    assert _count("game_sessions", "u1") == 1
    assert _count("recommendation_runs", "u1") == 1
    assert _count("llm_calls", "u1") == 1


def test_purge_route(client):
    _seed("u2")
    resp = client.post("/api/learn/purge", json={"user_id": "u2"})
    assert resp.status_code == 200
    assert resp.json() == {"success": True}
    assert _count("mood_checkins", "u2") == 0
    assert client.post("/api/learn/purge", json={"user_id": ""}).status_code == 422
