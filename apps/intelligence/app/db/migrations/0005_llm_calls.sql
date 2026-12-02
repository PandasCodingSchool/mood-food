-- Every OpenAI / JEV call, costed (app/learning/llm_calls.py).
CREATE TABLE IF NOT EXISTS llm_calls (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,         -- UTC ISO-8601 (sorts the same on SQLite and Postgres)
    day TEXT NOT NULL,                -- YYYY-MM-DD (UTC)
    request_id TEXT,
    user_id TEXT,
    kind TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    ok BOOLEAN NOT NULL,
    error TEXT,
    latency_ms REAL,
    input_tokens INTEGER,
    output_tokens INTEGER,
    total_tokens INTEGER,
    cost_usd REAL,
    extra_json TEXT
);
CREATE INDEX IF NOT EXISTS llm_calls_created ON llm_calls (created_at);
CREATE INDEX IF NOT EXISTS llm_calls_user ON llm_calls (user_id);
