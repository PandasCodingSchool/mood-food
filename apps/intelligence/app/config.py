import json

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    openai_api_key: str = ""
    openai_model: str = "gpt-6-luna"
    # Lightweight model for fast mid-game assists (option copy, flavor text).
    openai_mini_model: str = "gpt-6-luna"
    # Vision + structured output (food-photo moderation, recipes).
    openai_vision_model: str = "gpt-6-luna"
    # KitchenCircle chat: the agent that decides and calls tools, and the (cheapest) model that writes its replies.
    kitchen_circle_agent_model: str = "gpt-6-luna"
    # Replies: cheapest model that writes them correctly. Measured 2026-10-28 on the same outcomes: gpt-5-nano ($0.05/$0.40)
    # invented facts at minimal reasoning and returned empty at low; gpt-6-luna ($0.10/$0.50) with reasoning off was ~1.3 s
    # and correct every time. gpt-4.1-nano is deprecated.
    kitchen_circle_reply_model: str = "gpt-6-luna"
    kitchen_circle_reply_reasoning: str = "none"
    # Sent as reasoning_effort with the agent's tools ("" to omit for models that don't take it).
    kitchen_circle_agent_reasoning: str = "none"
    # Recipe writing: reasoning off is ~1/3 faster with the same structured output ("" = model default).
    kitchen_circle_recipe_reasoning: str = "none"
    # Voice in the chat: cheapest transcription model on OpenAI's pricing page (2026-10-28: $0.003/min).
    kitchen_circle_transcribe_model: str = "gpt-4o-mini-transcribe"
    # Read-aloud for the cook view (recipe + ingredients in the cook's language).
    kitchen_circle_tts_model: str = "gpt-4o-mini-tts"
    kitchen_circle_tts_voice: str = "coral"
    # Some current models reject `temperature`; scripts/openai_smoke.py tells you.
    openai_supports_temperature: bool = True
    llm_timeout_s: float = 30.0
    unsplash_access_key: str = ""

    # --- Service security / runtime ---
    # "production" makes missing secrets fail closed instead of open.
    environment: str = "development"
    # Bearer token the API sends (AI_SERVICE_KEY). Empty = auth off (dev only).
    ai_service_key: str = ""
    # Comma-separated browser origins; the API calls us server-to-server.
    allowed_origins: str = ""
    json_logs: bool = False
    # Intelligence Lab (/api/lab/*): dev-only routes that return decisions with
    # their full trace. Never mounted when ENVIRONMENT=production.
    lab_enabled: bool = False
    # Refuse every Swiggy MCP tool except discovery reads (always on when lab_enabled).
    swiggy_read_only: bool = False

    # --- Swiggy MCP (Food server) ---
    # Streamable-HTTP MCP endpoint. See https://mcp.swiggy.com/builders
    swiggy_mcp_url: str = "https://mcp.swiggy.com/food"
    # Instamart (grocery) MCP endpoint — same auth model, separate server.
    swiggy_instamart_mcp_url: str = "https://mcp.swiggy.com/im"
    # Phase 1: a single service/bootstrap account token (OAuth'd once) used to
    # power discovery. Tokens last 5 days with no refresh in v1 — re-auth via ops.
    swiggy_bootstrap_token: str = ""
    # Runtime token store (JSON). A freshly minted token written here is picked
    # up by new requests WITHOUT restarting the service. Takes precedence over
    # SWIGGY_BOOTSTRAP_TOKEN when it holds a valid (unexpired) token.
    swiggy_token_file: str = "swiggy_token.json"
    # JSON object mapping a lowercase city name -> the bootstrap account's saved
    # Swiggy addressId, e.g. {"bangalore": "addr_123", "mumbai": "addr_456"}.
    swiggy_city_address_map: str = "{}"
    # Default city used when the caller does not specify one.
    swiggy_default_city: str = ""
    # MCP call resiliency (ship-to-production guidance: 500ms base, max 4 attempts).
    swiggy_max_retries: int = 4
    swiggy_retry_base_ms: int = 500
    swiggy_timeout_s: float = 20.0
    # Cap concurrent MCP HTTP calls to avoid 429s (Swiggy: ~120 req/min/user).
    swiggy_max_concurrency: int = 3
    # 429 responses back off much harder than transient errors.
    swiggy_rate_limit_base_ms: int = 1500
    # Once a 429 is detected, all subsequent Swiggy calls (this request and the
    # next) wait out this cooldown up front instead of re-discovering the rate
    # limit via their own retry loop. Dev-mode default; tune via env if needed.
    swiggy_rate_limit_cooldown_s: float = 8.0
    # When true, logs full raw tool requests/responses (DEBUG level). Helpful for
    # diagnosing why restaurants/items aren't coming back (e.g. response-shape
    # mismatches). Leave off in production — payloads can be large.
    swiggy_debug: bool = False
    # When false (default — the user's address hasn't been retrieved yet),
    # resolve_address_id will NOT fall through to a live get_addresses call once
    # explicit address_id / city map lookups are exhausted; it raises
    # SwiggyAddressRequiredError instead so callers can prompt for an address.
    # When true, it kicks off the live get_addresses lookup as a last resort.
    swiggy_address_retrieval_enabled: bool = False
    log_level: str = "INFO"

    # --- Learning / personalization layer ---
    # Local SQLite model store for learned per-user state (taste vectors, mood
    # maps, trade-off weights, calibration). Treated as a rebuildable cache over
    # the Node backend's durable signals log — losable, always replayable.
    model_store_path: str = "model_store.db"
    # Postgres for the model store (overrides model_store_path when set). Local:
    # postgresql://moodfood:moodfood@localhost:5432/moodfood (pgvector image).
    database_url: str = ""
    database_schema: str = "intelligence"
    database_pool_max: int = 5
    # Model-call cost tracking (llm_calls): USD per 1M tokens per model, e.g.
    # {"gpt-6-luna": {"input": 0.4, "output": 1.6}} — take prices from the provider's pricing page.
    # A model without a price is stored with a null cost, never a guessed one.
    llm_prices_json: str = ""
    llm_calls_retention_days: int = 90
    # OpenAI embedding model for the dish "item tower" and craving/mood anchors.
    embedding_model: str = "text-embedding-3-small"
    embedding_dim: int = 256
    # Shared secret for the Node replay feed (x-sync-key header, both tiers).
    sync_key: str = ""
    # Node backend base URL for pulling the signals replay feed.
    node_base_url: str = "http://localhost:3001"

    # --- JEV (TypeSafe System One) decision model ---
    # Fast typed decisions (noul / choice / score) with calibrated confidence.
    # See https://docs.typesafe.ai/api. Pin a version: thresholds are tuned per model.
    jev_api_key: str = ""
    jev_base_url: str = "https://api.typesafe.ai"  # API root; SDK posts to /v1/systemone
    jev_model: str = "jev-1.13.0"
    jev_timeout_s: float = 2.0
    # Guard against oversized state (Jev: 32k tokens for state + longest question).
    jev_max_state_chars: int = 40_000
    # Circuit breaker: after N consecutive failures, skip JEV for the cooldown.
    jev_breaker_failures: int = 3
    jev_breaker_cooldown_s: float = 60.0
    # Per-decision-site rollout: off | shadow (log only, user sees no change) | jev.
    ranker_provider: str = "jev"
    # Blend: final = (1-w)*deterministic + w*JEV fit.
    jev_weight: float = 0.65
    # Commit confidence thresholds for meta.suggested_count (1 card / 2-card duel).
    commit_one_threshold: float = 0.75
    commit_two_threshold: float = 0.45
    # Polish the hero card's copy with the LLM while Swiggy matching runs.
    polish_hero_copy: bool = True
    polish_timeout_s: float = 1.5
    scout_provider: str = "jev"  # jev | gpt

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "protected_namespaces": ("settings_",),
    }

    @property
    def swiggy_city_addresses(self) -> dict[str, str]:
        try:
            parsed = json.loads(self.swiggy_city_address_map or "{}")
            return {str(k).lower(): str(v) for k, v in parsed.items()}
        except (json.JSONDecodeError, AttributeError):
            return {}


settings = Settings()
