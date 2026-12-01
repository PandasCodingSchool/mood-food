-- What the food memory remembers about a user (app/memory/curator.py).
CREATE TABLE IF NOT EXISTS memory_facts (
    user_id TEXT NOT NULL,
    fact_id TEXT NOT NULL,            -- kind:subject, stable across curations
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    statement TEXT NOT NULL,
    scope TEXT NOT NULL,              -- personal | household
    status TEXT NOT NULL,             -- active | dormant | user_deleted
    corrected BOOLEAN NOT NULL DEFAULT FALSE,  -- the user rewrote it: the curator never changes the wording
    support INTEGER NOT NULL DEFAULT 0,
    evidence_json TEXT,
    first_seen TEXT,                  -- UTC ISO-8601
    last_seen TEXT,
    updated_at TEXT,
    PRIMARY KEY (user_id, fact_id)
);
