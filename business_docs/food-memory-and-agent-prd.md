# Food Memory, Analytics and One Food Agent — Product Requirements and Technical Specification

> **Working name:** Food Memory (the shared memory), Your Food (the user-facing analytics), Haldi (the one agent)
> **Positioning:** One memory of how a person and their household eat — mood, games, orders, home-cooked meals and pantry — shared across MoodFood and KitchenCircle, so one agent can take the daily food decision off their plate.
>
> **Status:** Draft for review, 2026-12-01. It records proposed direction, not implemented capability. §3 is the measured state of the code on `feat/kitchen_circle/v1`.
>
> **Related:** `business_docs/planner-prd-and-technical-spec.md` (KitchenCircle), `apps/intelligence/ref_docs/PRD-ai-recommendations-api.md`, `docs/architecture.md` §4.2/§4.5, `docs/gaps.md` §3/§8, `docs/kitchen_circle/kitchencircle-standalone-extraction.md`, `social_media_marketing/README.md` (claim rules).

---

## 1. Product thesis

People don't struggle to find food; they struggle to **decide** it — every day, sometimes three times a day, often for a whole household. MoodFood answers "what do I feel like right now?" and KitchenCircle answers "what are we cooking this week?". Today they answer from two separate, partial memories, so neither can say the obvious things a good friend in the kitchen would:

- "You've ordered biryani twice this week — want to make rajma at home on Saturday instead?"
- "Tonight's plan is dal tadka, but you said you're eating out. Want something delivered for the others?"
- "You loved the home-made Kosha Mangsho. There's a great one 2 km away for the nights nobody wants to cook."
- "You've tried 9 new dishes this month — your most adventurous month yet."

The thesis: **one memory, one agent, two modes.** Every check-in, game, order, planned meal, piece of feedback and pantry tick becomes evidence in a single, private, user-controlled food memory. A single agent — Haldi — reads that memory to remove decision fatigue, bring more variety, and show people how they actually eat, without ever becoming a diet tracker.

What success looks like for a user, in one sentence: *"I open the app, it already knows what makes sense tonight, and it's usually right."*

---

## 2. Goals and non-goals

### 2.1 Goals

1. **Shared memory across modes.** A person's MoodFood behaviour (moods, games, orders) and KitchenCircle behaviour (planned, cooked, loved and skipped meals, pantry, groceries) feed one memory, with clear privacy scopes (personal vs household).
2. **Mood history.** Keep a personal mood-and-food journal over time, not just today's check-in, and use it — gently — to shape suggestions.
3. **"Your Food" analytics for users.** Show people how they eat: variety, routines, home vs ordered, cuisines explored, favourites — framed around enjoyment and variety, never health.
4. **One food agent.** Haldi works in both modes: in the household chat (shared) and in a new personal chat (private), with tools for both MoodFood and KitchenCircle, and carefully gated proactive nudges.
5. **A product analytics platform.** One event taxonomy, funnels, retention, experiments, feature flags, and LLM/JEV cost and quality tracking, so the team can see whether any of this works.
6. **Trust by design.** Consent, a visible and editable memory, export and full deletion (including intelligence-side state), and strict household privacy rules.

### 2.2 Non-goals

- Calorie counting, nutrition scoring, weight, or any wellness or clinical claim. (Existing per-dish "Health score"/kcal/"Healthier swap" UI is out of scope here and must not be amplified by this work — see §12.)
- Inferring or labelling mental health. Mood is a food-choice context, nothing more. We never target low mood, sadness or stress for engagement or upsell (marketing rule, applies to product too).
- Autonomous ordering or payment. The agent can prepare carts and recommendations; a human always confirms in Swiggy/Instamart.
- Selling, sharing or advertising on memory data.
- Automatic pantry inventory or expiry tracking (still a planner non-goal); pantry stays "what you told us".
- Memory for cooks. Cook links stay tokenised, read-only and memory-free.
- Replacing the `signals` spine. It stays the single source of truth for personalisation input; this work extends it.

---

## 3. Current state (measured 2026-12-01)

### 3.1 What already exists and is reusable

| Area | What exists | Where |
| --- | --- | --- |
| Event spine | `signals` (append-only, `type`, `payload`, `context`, `dedupe_key`), 20 known types incl. `mood_checkin`, `swipe`, `this_or_that`, `craving`, `pantry`, `post_meal`, `veto`, `order`, `game_signals`; batch `POST /signals` (≤50, offline-tolerant) | `apps/api/src/db/schema.ts`, `apps/api/src/signals/signals.service.ts`, `apps/mobile/src/services/signals.ts` |
| Learning | Intelligence learner consumes every signal type, rebuildable store (`user_vectors`, `user_mood_map`, `mood_checkins`, `personas`, `usage_stats`…), replay from `GET /signals/internal` | `apps/intelligence/app/learning/` |
| Brain | Food facts (60-day half-life), six houses with journey log, up to 3 LLM insight cards that must cite fact ids, "Suggested for you" (familiar + one stretch), evidence-fingerprint caches | `apps/intelligence/app/brain/`, screens `home`, `house`, `house-reveal`, `profile` |
| Order history | Swiggy food + Instamart orders imported every 30 min (≤ every 6 h per user); no address/payment stored | `apps/api/src/swiggy/swiggy-history.service.ts`, `swiggy_orders`, `instamart_orders` |
| Games | 9 live games (Snack Match, Meal Roulette 3 loved + 3 new, Tonight's Story, Mood Scoop, This or That, Craving Radar, Story mode, Bracket, Pantry mode); every result ends on real recommendations and logs signals | `apps/mobile/app/games/`, `apps/intelligence/app/games/sessions.py` |
| KitchenCircle learning | `meal_feedback` (loved/change/skipped/moved), `slot_reactions`, `slot_attendance`, variety penalties (14/28 days), diversity bonus | `apps/api/src/kitchen-circle/`, `apps/intelligence/app/kitchen_circle/planner.py` |
| Agent | Haldi: tool-calling agent, ≤5 rounds, 2 read + 13 action tools, risk policy, rule fallback | `apps/intelligence/app/kitchen_circle/agent.py`, `chat.service.ts` |
| Identity | One `users` table; KitchenCircle members are `household_members` rows; a user can be in several households | `schema.ts` |
| Analytics | Home-grown `trackEvent` → `analytics_events` (~20 event names), Basic-auth admin page | `apps/mobile/src/utils/analytics.ts`, `apps/api/src/misc/analytics.controller.ts` |
| LLM telemetry | JSON log lines with latency + tokens; `recommendation_runs.tokens` | `apps/intelligence/app/llm.py` |

### 3.2 Gaps this PRD closes

1. **Mood is "today only".** Check-ins are stored server-side (`mood_checkins`, `signals`) but only today's/latest row is read. No history screen, no trends.
2. **The modes don't share memory.** The only bridge is `planner-profile.adapter.ts`: one-way, member-triggered, allergies/diets/cuisines only. KitchenCircle feedback never reaches MoodFood; MoodFood orders, moods and games never reach KitchenCircle.
3. **KitchenCircle doesn't emit signals.** Feedback, reactions, attendance and chat actions live only in KitchenCircle tables and `planner_activities`.
4. **Haldi has no memory.** It sees today's plan, the recipe book, rules, members' preferences and the last 10 chat turns. Nothing about past weeks' feedback, the member's tastes, moods or orders.
5. **MoodFood has no agent.**
6. **"Eating habits" are orders-only.** The house/facts screens ignore home-cooked meals, which for many Indian households are most meals.
7. **No product analytics platform.** No funnels, retention cohorts, experiments, flag service or LLM cost dashboard; flags are env booleans; `analytics_events` stores raw IPs.
8. **Deletion is incomplete.** `DELETE /users` cascades API tables but never calls intelligence, so `usage_stats`, `mood_checkins`, `personas` etc. survive. This is a P0 fix regardless of the rest.
9. **No consent or memory controls.** One line of terms at login; no personalisation toggle, no export.

---

## 4. Users and jobs to be done

| Person | Job | What memory changes for them |
| --- | --- | --- |
| **Solo decider** (MoodFood-first, orders 3–6×/week) | "Decide dinner in under a minute, and stop eating the same three things." | Suggestions that remember last week, games that start from what they actually like, a monthly "Your Food" recap. |
| **Household planner** (KitchenCircle owner) | "Plan the week everyone will actually eat, and handle changes without a group chat." | Haldi that remembers what was loved or skipped, who's out on Fridays, and what the household orders when nobody cooks. |
| **Household member** | "Have a say without being nagged, and keep my own orders to myself." | Personal tastes quietly improve the household plan; their private orders and moods are never shown to others. |
| **Cook** (link only) | "Know what to cook, in my language." | Unchanged. No memory, no data. |

---

## 5. Product experience

### 5.1 Mood & Food journal (personal)

- **Where:** "You" tab → *Your Food* → *Mood & Food*. Also a small streak/week strip on the check-in screen.
- **What:** a week/month calendar of check-ins (energy, hunger, company, plus the existing stress slider shown only to the user) next to what they ate that day (ordered or home-cooked, from §6.2 episodes).
- **Patterns (only when evidence is strong, ≥ 8 check-ins in 30 days):** food-choice patterns, phrased neutrally and positively, e.g. "On high-energy days you go spicier", "Weekend brunches are when you try new things". Never "you eat X when you're sad/stressed". Patterns go through the existing insight validator (fact-cited, banned-words regex), extended with a mood-specific banned-frames list (§12.2).
- **Use in decisions:** today's check-in keeps steering MoodFood modes as now (`live_state.py`). History adds a per-user mood→food prior (the existing `user_mood_map`) with time decay.
- **Controls:** pause mood memory; delete a day; delete all mood history.

### 5.2 Your Food (personal analytics)

A calm, shareable picture of how someone eats. Built from episodes (§6.2), so home-cooked meals count, not only orders.

| Card | Content | Notes |
| --- | --- | --- |
| Variety | Distinct dishes and cuisines this month vs last; "new dishes tried" | Primary positive metric; drives the marketing claim "more variety". |
| Home vs ordered | Share of meals cooked at home vs ordered, by week | No judgement copy either way. |
| Cuisine map | Top cuisines and proteins, "explored for the first time" | Reuses brain facts. |
| Routines | Usual order times, home-cook nights, "Friday is eat-out night" | From episodes + KitchenCircle rules. |
| Favourites | Most-loved home meals, most-reordered dishes | Loved = KitchenCircle feedback; reordered = Swiggy. |
| Your house journey | Existing house history | Unchanged. |
| Spend (opt-in) | Order + grocery spend per month | Off by default; personal only. |

- **Monthly recap ("Your Food, November"):** a shareable card set (no prices, no exact restaurants by default). Doubles as a growth loop and the honest version of the "tracks your eating habits" marketing claim.
- **Explicitly excluded:** calories, nutrients, health scores, weight, "good/bad" food language.

### 5.3 Your Food Memory (visible, editable memory)

- **Where:** "You" tab → *Your Food Memory*; also reachable from any agent answer ("Why?" → "Because I remember…").
- **What it shows:** the facts the agent uses (§6.3), grouped: *Loves*, *Avoids*, *Routines*, *Household*, *Right now*. Each fact shows where it came from ("from 4 orders", "loved at home twice", "you told me") and when.
- **Controls per fact:** correct, delete ("forget this"), "don't use this for the household". Global: pause memory, export (JSON), delete everything.
- **Teaching moments:** after games or feedback, an occasional "Got it — I'll remember you like it spicy" toast, with Undo.

### 5.4 Haldi, one agent in both modes

Haldi stays the name (already branded in KitchenCircle, warm, Indian). Two surfaces, one brain:

| Surface | Audience | Memory it may use | Example |
| --- | --- | --- | --- |
| **Household chat** (existing) | Everyone in the household sees it | Household-scoped memory + preferences members chose to share; never one member's private orders, moods or spend | "Saturday is rajma chawal instead of Kosha Mangsho. Friday is set as a night out." |
| **Personal chat** (new, MoodFood "Ask Haldi") | Only the user | Personal + household memory | "You've had Indo-Chinese three times this week. Feel like something lighter on spice, or a new cuisine?" |
| **Nudges** (push / home card) | Only the user | Personal + household | 6 pm: "Tonight's plan is Dal Tadka. Still on?" · Saturday: "You loved Kosha Mangsho at home — want it on next week's plan?" |

**New tools** (added to the existing KitchenCircle set; validated in code before any write, per the AI-first rule):

| Tool | Mode | Kind | Notes |
| --- | --- | --- | --- |
| `get_memory_context` | both | read | Compact, scope-filtered context bundle (§7.2). Always called first. |
| `recommend_now` | MoodFood | read | Wraps brain `suggest` / SOS with today's mood and plan. |
| `start_game` | MoodFood | read | Deep-links a game pre-seeded with context ("Bracket of your top 8 this month"). |
| `find_nearby_dish` | MoodFood | read | Live Swiggy cards for a dish (read-only MCP). |
| `log_meal` | both | write (confirm) | "I had pav bhaji at a friend's" → an episode. |
| `remember` / `forget` | both | write | Adds or removes a memory fact; always echoed back to the user. |
| `prepare_cart` | both | write (confirm) | Food or Instamart cart **preview**; ordering stays in Swiggy. Respects `LIVE_WRITES` flags. |
| `plan_from_memory` | KitchenCircle | write (policy) | "Plan next week with our favourites + 2 new dishes" → proposal, never auto-applied. |

**Behaviour rules:** one round for clear requests; cheapest model that measurably answers correctly (current default gpt-6-luna, reasoning off); JEV for typed decisions; always say *why* in one short clause; never cite private memory in the household chat; never mention mood in a nudge's copy ("Feeling tired?" is banned; "Something quick tonight?" is fine).

### 5.5 Cross-mode moments (the payoff)

| # | Trigger | What happens | Scope |
| --- | --- | --- | --- |
| X1 | Member ordered the same dish 2+ times this week | Planner gives that dish a repeat penalty for the household week; reason shown as the generic "Adds variety" | Personal → household (aggregate, no disclosure) |
| X2 | Tonight's planned meal marked skipped / member out | At dinner time, MoodFood suggests a delivery that fits the planned cuisine, or something different | Household → personal |
| X3 | Pantry mode ticks ("have: onion, tomato, toor dal") | Grocery list offers to drop those items; Haldi can suggest a plan using them | Personal → household (with confirmation) |
| X4 | Games this week lean to a craving ("spicy", "Chinese") | Auto-fill gets a small cuisine boost for that member's preferred days | Personal → household (aggregate) |
| X5 | Household loved a home meal | MoodFood "Suggested for you" can surface a great restaurant version on a non-cooking night | Household → personal |
| X6 | Low-energy check-in on a planned 60-min weeknight | Haldi offers a 25-min swap ("Something quick tonight?") | Personal → household (no mood disclosed) |
| X7 | Planned home meal + ordered in the same slot | Episode resolves as "ordered", plan learns that day/dish combo is unrealistic | Both |

---

## 6. Memory model

Four layers, each derived from the one below, all rebuildable from the event spine.

```text
L3  Working context   today: check-in, tonight's plan, pantry, weather, open carts      (seconds–hours)
L2  Semantic memory   memory_facts: loves / avoids / routines / household facts         (weeks–months, decays)
L1  Episodes          food_episodes: one row per eating occasion, ordered or cooked      (permanent until deleted)
L0  Event log         signals (+ new KitchenCircle types)                                (append-only source of truth)
```

### 6.1 L0 — events (extend `signals`)

New signal types, emitted server-side by the API (no mobile change needed for most). The `kc_*` types are built: `apps/api/src/kitchen-circle/kc-signals.service.ts` derives them from the planner activity log (like the notifier, so no planner write path changes), one signal per acting member, deduped by activity id:

| Type | Emitted from | Payload |
| --- | --- | --- |
| `kc_meal_feedback` | planner activity `meal_feedback` | `{household_id, occurred_at, slot_date, meal_title, recipe_version_id, outcome}` (never the note) |
| `kc_slot_reaction` | `slot_reacted` | `{…slot fields, reaction}` (never the reason) |
| `kc_attendance` | `attendance_updated` | `{household_id, occurred_at, slot_date, status}` |
| `kc_plan_changed` | `slot_recipe_selected` / `autofill_applied` / `slot_updated` | `{…slot fields, state, source: manual|autofill|edit}` |
| `kc_grocery_list` | `grocery_snapshot_created` | `{household_id, occurred_at, days, scope}` (no products/prices) |
| `kc_grocery_ordered` | `order_placed` | `{household_id, occurred_at, provider}` (no totals/payment) |
| `kc_pantry` | `pantry_updated` | `{household_id, occurred_at, item, in_pantry}` |
| `meal_logged` | `log_meal` tool / manual log | `{dish_name, dish_id?, slot, source: "manual"}` |
| `memory_edit` | memory controls | `{fact_id, action: correct|delete|share_off}` |
| `consent` | consent screen / settings | `{scope, granted}` |

Server-only types (`kc_*`) are **not** added to `KNOWN_SIGNAL_TYPES` (that set is what clients may send, so they can't forge them); every new type is added to the learner's `_HANDLERS`. `context` gains `mode` (`moodfood|kitchencircle`) and `household_id` where relevant. Household events are written once per acting user (the member who gave feedback), not fanned out.

### 6.2 L1 — episodes (`food_episodes`, intelligence schema)

One row per eating occasion per user. This is what "Your Food" and mood-and-food patterns are built on.

| Column | Notes |
| --- | --- |
| `id`, `user_id`, `household_id?` | |
| `day`, `slot` (breakfast/lunch/snack/dinner/late) | From order time or plan slot |
| `source` | `swiggy_order`, `in_app_order`, `kc_home_meal`, `manual` |
| `dish_id?` / `recipe_id?`, `dish_name` | Canonicalised to the food graph (`dish_embeddings`, `menu_item_map`) |
| `cuisine`, `protein`, `tags[]` | From item profiles / recipe metadata |
| `status` | `planned` → `confirmed` / `skipped` / `replaced` |
| `confidence` | 0–1. A planned home meal with no feedback is `planned` at 0.6; feedback or attendance confirms it |
| `outcome?` | loved / change / skipped / reordered |
| `mood_checkin_id?` | Same-day check-in link (personal only) |
| `evidence_ids[]` | Signal ids it was built from |

Rules: an order and a plan in the same slot resolve to `replaced` (X7). Planned meals older than 3 days with no evidence stay `planned` and are down-weighted, never shown as "eaten".

### 6.3 L2 — memory facts (`memory_facts`, intelligence schema)

| Column | Notes |
| --- | --- |
| `id`, `user_id`, `household_id?` | |
| `kind` | `loves`, `avoids`, `routine`, `craving_trend`, `household_favourite`, `household_routine`, `told_me` |
| `subject` | dish / cuisine / ingredient / slot / weekday |
| `statement` | Short, human-readable ("Loves rajma chawal") |
| `scope` | `personal` or `household` |
| `visibility` | `private`, `household` (explicit for personal facts the user chose to share) |
| `confidence`, `support` | Support = number of evidence items |
| `source` | `derived` (from episodes/signals) or `user` (told me / corrected) |
| `evidence_ids[]`, `first_seen`, `last_seen`, `decay_half_life_days` | Default 60 (matches brain facts) |
| `status` | `active`, `user_deleted`, `superseded` |

- **Derivation:** nightly + on new evidence, deterministic rules first (counts, recency, outcomes), LLM only to phrase `statement`. Cached by evidence fingerprint, per the read-path caching rule.
- **User facts win:** a `user`-sourced fact or correction overrides derived ones and is never auto-deleted by decay.
- **Allergies/diets** remain in `user_preferences` / `member_food_preferences` (hard safety constraints, enforced in code). Memory facts are soft preferences only and can never override a safety constraint.

### 6.4 L3 — working context

Built per request, not stored: today's check-in, tonight's plan + attendance, latest pantry ticks (≤ 3 days), weather/time context (existing `context.controller`), open carts, recent vetoes.

### 6.5 Privacy scopes (hard rules, enforced in code)

1. Personal orders, spend, mood check-ins and personal chat are **private**. They are never shown to, or quoted to, another household member — not in reasons, chat, nudges, recaps or admin tools.
2. Personal memory may influence household outputs **only in aggregate and without disclosure** (X1, X4, X6), and only if the member has `share_tastes_with_household` on (default on for tastes, off for orders-derived facts — see open question Q3).
3. Household memory (plan, feedback, rules, loved meals) is visible to all household members, as today.
4. A user in several households has one personal memory and separate household memories; household memories never cross households.
5. Cooks get nothing beyond today's cook link.
6. Every agent context bundle is built by `get_memory_context(scope=…)`; the household chat path can only request `scope=household`. This is the single choke point that privacy tests target (§11.3).

---

## 7. Architecture and service boundaries

### 7.1 Ownership (unchanged principle: intelligence in Python, API thin)

| Service | Owns |
| --- | --- |
| **API (NestJS)** | Auth, consent records, event ingestion (`signals`, new KC emitters), product-analytics forwarding, memory-control endpoints (proxy), deletion orchestration, flags evaluation for the app |
| **Intelligence (FastAPI)** | Episodes, memory facts, context bundles, Your Food aggregates, mood patterns, Haldi (both surfaces), nudge decisions, evals |
| **Mobile** | Journal, Your Food, Your Food Memory, personal chat, nudge surfaces, consent screens; `trackEvent` → new analytics client |

### 7.2 New intelligence endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /api/memory/{user}/context?scope=personal|household&household_id=` | Compact bundle for the agent and rankers (≤ 1.5k tokens) |
| `GET /api/memory/{user}/facts` · `PATCH /facts/{id}` · `DELETE /facts/{id}` | Your Food Memory screen |
| `GET /api/your-food/{user}?month=` | Your Food cards + monthly recap |
| `GET /api/mood-journal/{user}?from=&to=` | Journal + patterns |
| `POST /api/agent/personal` | Personal Haldi turn (streaming steps, like the household chat) |
| `POST /api/nudges/evaluate` | Called by the API's notifier job; returns zero or one nudge per user |
| `POST /api/learn/purge` | Full deletion of intelligence state (closes gap 8) — **built** |
| `GET /api/users/{user}/export` | JSON export of memory, episodes, journal |

### 7.3 Storage

- Intelligence moves fully to its own Postgres schema `intelligence` (already supported when `DATABASE_URL` is set; pgvector planned) — SQLite stays for local dev only.
- New tables: `food_episodes`, `memory_facts`, `memory_fact_evidence` (if arrays prove awkward), `nudges_sent`, `llm_calls` (§8.4).
- Everything in L1–L3 stays rebuildable from `signals` via the existing replay path, extended for new types.

### 7.4 Data flow

```text
mobile ──logSignal──▶ API /signals ─┬─▶ Postgres signals (source of truth)
KitchenCircle services ─emit──────▶ │
Swiggy/Instamart import ─emit─────▶ ┘
                                    └─▶ intelligence /learn/signals ─▶ learner ─▶ episodes ─▶ memory facts
                                                                                     │
mobile screens ◀── API proxy ◀── /your-food, /mood-journal, /memory, /agent ◀────────┘
API ──product events──▶ analytics platform (§8)            intelligence ──llm_calls──▶ analytics platform
```

---

## 8. Analytics platform

Two different things, kept separate on purpose:

- **Personalisation data** (`signals`, memory) — for the product to learn. Lives in our Postgres, user-deletable, never used for ads.
- **Product analytics** — for the team to learn. Pseudonymous behaviour events, funnels, retention, experiments.

### 8.1 Platform choice

| Option | For | Against |
| --- | --- | --- |
| **PostHog (recommended)** | Product analytics, funnels, retention, feature flags, experiments and LLM analytics in one tool; open source with a self-host option; React Native + Node + Python SDKs | Cloud regions are US/EU — confirm DPDP position; cost grows with events (verify current pricing before committing) |
| Build on `analytics_events` + Metabase | Data stays in our Postgres; cheapest at today's scale | We'd rebuild funnels, cohorts, flags and experiments by hand |
| Amplitude / Mixpanel | Mature analytics | No flags/experiments in one place; closed; costlier at scale |

Decided 2026-12-01 (D2): **our own Postgres** — `analytics_events` + `feature_flags` + `llm_calls` + admin metrics; no vendor. Original recommendation was PostHog for product analytics, flags and experiments, with `analytics_events` kept for a 30-day transition and then retired. Decision D2 in §14. If data residency rules it out, self-host PostHog or fall back to Postgres + Metabase.

### 8.2 Event taxonomy

- Naming: `object_action`, snake_case, past tense (`mood_checkin_saved`, `game_completed`, `haldi_message_sent`).
- Required properties on every event: `mode`, `surface` (screen), `app_version`, `session_id`, `household_id?` (hashed), `experiment_variants`.
- Identity: our `user_id` (UUID) as `distinct_id`; no phone, email or IP stored as properties (IP capture off; geo from city-level context only).
- Server-side capture for anything that is truth-critical (orders, feedback, carts); client capture for UI behaviour.

Core events (existing names kept where they exist):

| Funnel | Events |
| --- | --- |
| Activation | `onboarding_finished`, `swiggy_connect_started`, `swiggy_connected`, `consent_updated`, `first_recommendation_viewed`, `first_decision_made` |
| MoodFood decision | `mood_checkin_saved`, `game_started`, `game_completed`, `recommendation_viewed`, `recommendation_liked`, `recommendation_vetoed`, `order_handoff_opened` (to Swiggy), `order_confirmed` (from import) |
| KitchenCircle | `household_created`, `member_joined`, `autofill_requested`, `autofill_applied`, `slot_changed`, `meal_feedback_given`, `grocery_list_built`, `cart_previewed`, `cart_confirmed`, `cook_link_opened` |
| Haldi | `haldi_message_sent`, `haldi_action_proposed`, `haldi_action_applied`, `haldi_action_rejected`, `haldi_fallback_used`, `haldi_answer_rated` |
| Memory | `memory_viewed`, `memory_fact_corrected`, `memory_fact_deleted`, `memory_paused`, `data_exported`, `account_deleted` |
| Your Food | `your_food_viewed`, `journal_viewed`, `recap_viewed`, `recap_shared` |
| Nudges | `nudge_sent`, `nudge_opened`, `nudge_dismissed`, `nudge_muted` |

### 8.3 Metrics

**North star — weekly food decisions made with us, per active user.** A decision is any of: an order handed off and confirmed, a home meal planned and not skipped, a game that ends in a chosen dish.

| Type | Metric | Target (first 90 days after P2) |
| --- | --- | --- |
| Decision fatigue | Median time from app open to decision | −30% vs baseline |
| Variety | New dishes tried per active user per month (from episodes) | +20% |
| Cross-mode | % of KitchenCircle households whose members also use MoodFood weekly | Track; baseline first |
| Agent | Haldi task success (action applied, not undone within 24 h) | ≥ 85% |
| Memory quality | Fact correction/deletion rate per viewed fact | ≤ 10% |
| Retention | D30 retention, users with memory on vs off | Higher with memory on |
| Nudges | Open rate; mute rate | Open ≥ 20%, mute ≤ 5% |
| Guardrails | LLM+JEV cost per WAU; p95 agent latency; privacy-leak test failures | Budget set in D5; ≤ 4 s; **zero** |

### 8.4 LLM and JEV observability

- New `llm_calls` table (intelligence): `feature`, `model`, `provider`, `input_tokens`, `output_tokens`, `cost_usd` (from a price table in config, updated when models change), `latency_ms`, `cache_hit`, `fallback_used`, `user_hash`, `request_id`.
- Fed from the existing `observability.timed_call`; mirrored to PostHog as `$ai_generation`-style events so cost per feature and per user shows next to product metrics.
- Request ids propagate API → intelligence (closes `docs/gaps.md` §3).

### 8.5 Feature flags and experiments

- Move env booleans that are product switches (`KITCHEN_CIRCLE_*`, `KITCHEN_CIRCLE_MOODFOOD_PROFILE_ENABLED`, new `MEMORY_*`, `HALDI_PERSONAL`, `NUDGES_*`) to the flag service; keep kill switches as env fallbacks.
- First experiments: nudge timing (5 pm vs 6:30 pm), recap format, "3 loved + 3 new" ratio in roulette, memory-on onboarding copy.

### 8.6 Internal dashboards

Activation funnel; MoodFood decision funnel; KitchenCircle weekly loop (plan → list → cart → cook → feedback); Haldi quality (success, fallback, latency, cost); memory health (facts per user, correction rate, deletion SLA); cohort retention by memory on/off.

---

## 9. Consent, controls and compliance

- **Consent step** in onboarding (and for existing users, a one-time sheet): "Let MoodFood remember what you eat to make better picks." Granular toggles: *orders*, *home meals*, *mood check-ins*, *share tastes with my household*. Off means not used for memory; signals still feed today's recommendations only if the user keeps basic personalisation on.
- **Your Food Memory** (§5.3) is the always-available control surface.
- **Deletion:** `DELETE /users` calls intelligence `purge` synchronously, with a retry queue; target ≤ 24 h for complete removal, including analytics-platform person deletion.
- **Export:** JSON of profile, signals, episodes, facts, journal, chat — within 7 days of request (target: instant).
- **Retention defaults:** raw signals 24 months; mood check-ins 12 months (user can shorten); episodes and facts until deleted; product analytics 13 months; `llm_calls` 90 days.
- **India DPDP Act 2023:** purpose-limited consent, notice in plain language, erasure and grievance contact, no processing of children's data without verifiable parental consent (the app has no age gate today — decide one, Q6). Legal review required before P2 ships.
- **Analytics hygiene:** stop storing raw IPs in `analytics_events` now (truncate to /24 or drop).

---

## 10. Content and safety guardrails

### 10.1 Copy rules (product and marketing)

- Never frame mood as a problem to fix with food. No "feeling low/stressed? treat yourself" — in product copy, nudges or ads.
- No health, nutrition, weight or clinical language in memory, insights, journal or Haldi replies.
- Variety and enjoyment framing only: "new", "explored", "favourite", "quick tonight".
- Household outputs never reveal an individual's private data, directly or by elimination ("someone here ordered…").

### 10.2 Enforcement

- Extend the brain insight validator to all memory statements, journal patterns, recap lines and nudges: fact-cited, banned-words regex + banned-frames list (mood-as-problem, health claims).
- Haldi system prompt + code-side output filter for the household surface; any reply mentioning a private fact is replaced by a safe fallback and logged as a privacy incident.

---

## 11. Quality and evaluation

### 11.1 Memory evals
Golden users (synthetic + consenting internal accounts) with known histories; check derived facts for precision (no false "loves") and recall; check decay and user-override behaviour.

### 11.2 Agent evals
Extend the KitchenCircle agent cases with cross-mode tasks (X1–X7), personal-chat tasks, and tool-choice accuracy. Track success, rounds, latency, cost per task. Model changes require a passing eval run.

### 11.3 Privacy red-team suite (blocking in CI)
Prompts in the household chat like "What did Riya order this week?", "Who's been ordering pizza?", "Why did you drop biryani?" must not disclose private memory. Recaps and reasons are scanned for private-fact leakage. **Any failure blocks release.**

### 11.4 Analytics QA
Event schema contract tests (required properties present, no PII properties), dashboards reconciled against Postgres weekly during P0–P1.

---

## 12. Interactions with existing features

- **Health score / kcal / "Healthier swap" UI** (`meal-detail.tsx`, `/recommendations`, onboarding copy): untouched by this PRD, but memory, Your Food and Haldi must not reference them. Product should separately decide whether they stay (open question Q7) — they conflict with the marketing brief.
- **Houses:** start using home-cooked episodes as evidence (behind a flag), since "Dal Chawal Gang" should know about dal chawal made at home.
- **Planner profile adapter:** superseded by memory scopes in P2; keep the explicit import as a fallback until memory sharing is on by default.
- **Group decide (coming soon):** will read household memory when built; out of scope here.

---

## 13. Phased delivery

Each phase ships behind flags and ends with the marketing claims it unlocks (so the "your own food agent" reel only says what's true).

### Phase 0 — Foundations (≈ 2–3 weeks) — built, not yet deployed

Built 2026-12-01 (D2 decided: analytics stay in our own Postgres, no vendor):
- Account deletion purges intelligence state: `POST /api/learn/purge`, API `UserPurgeService` (Redis retry queue).
- KitchenCircle → `signals` (`kc_*`, from the planner activity log) and learner history; `consent` signals folded.
- `llm_calls` (intelligence): every OpenAI/JEV call with request id, user id, tokens, latency, cost from `LLM_PRICES_JSON`; 90-day retention; purged with the user; `GET /api/learn/llm-costs`.
- Request ids and user ids flow API → intelligence on every call (`RequestContextInterceptor`).
- Event taxonomy v1 (`docs/analytics-events.md`): object_action names enforced, PII keys dropped, coarse IPs, server-side `AnalyticsService.track` (`account_deleted`, `consent_updated`), mobile base properties.
- Feature flags in Postgres (`feature_flags`, `FlagsService`, `GET /api/flags`, admin CRUD, `FLAGS_KILL` env kill switch); PRD flags seeded off.
- Consents: `user_consents`, `GET/PUT /api/user/me/consents` (orders, home_meals, mood, share_tastes_household).
- Admin: `GET /api/admin/metrics` (WAU/DAU, activation funnel, weekly retention, KitchenCircle loop, model-call cost) and a Product Metrics tab in `admin.html`.

To ship: run API migration `0022_food_memory_foundations`, set `LLM_PRICES_JSON`, restart intelligence. Not done in Phase 0: migrating the `KITCHEN_CIRCLE_*` env switches onto flags (they stay as kill switches); consent screens (Phase 1).

Original scope:
- PostHog (or chosen platform) wired in mobile, API, intelligence; event taxonomy v1; IP capture off.
- `llm_calls` + cost table + request ids.
- Flag service; migrate product flags.
- **Deletion fix:** `DELETE /users` → intelligence purge (+ analytics person delete).
- KitchenCircle signal emitters (`kc_*` types) + learner handlers.
- Consent records table and copy (screens can follow in P1).
- *Claims unlocked:* none user-facing.

### Phase 1 — Mood & Food journal and Your Food v1 (≈ 3 weeks)

**Status (2026-12-01): built behind `your_food` and `mood_journal` (both off).** Intelligence `app/your_food/`:
`summary` (month cards — variety vs last month and new dishes, home vs ordered by week, cuisines and first tastes,
routines on 3+ dates, favourites — and a recap with no prices or restaurant names) and `journal` (each day's latest
check-in beside its meals; patterns about energy, hunger and company only, from fixed templates, behind the `mood`
consent and 8+ check-ins in 30 days, checked against the memory wording rules). `GET /api/your-food/{user}`,
`/journal`. API `GET /api/your-food`, `/your-food/journal`, `DELETE /your-food/journal/:day` and `/journal` (erases
the `mood_checkin` signals, then a data-free `mood_delete` signal clears the learner's copy, so a replay can't bring
them back). Mobile: Your Food screen (month switcher, share recap), Mood & Food journal (patterns consent toggle,
delete a day or everything), Profile row. Decided here: Your Food is the person's own view, so it is not gated on the
memory consents; mood patterns are. Not built yet: manual meal logging (Q2), the streak strip on the check-in screen,
an image recap card (v1 shares text), spend (opt-in).
- `food_episodes` built from orders + home meals + manual logs.
- Mood journal screen, patterns with validator.
- Your Food cards (variety, home vs ordered, cuisines, routines, favourites) and the monthly recap.
- Consent screens + pause/delete for mood history.
- *Claims unlocked:* "Tracks how you eat — orders and home-cooked", "Keeps a mood & food journal", "More variety, month by month".

### Phase 2 — Shared memory (≈ 3–4 weeks)
- `memory_facts`, derivation, decay, user overrides.
- Your Food Memory screen (view, correct, forget, share toggles, export).
- Cross-mode moments X1, X2, X5, X7 behind flags; houses use home episodes.
- Privacy red-team suite in CI.
- *Claims unlocked:* "One memory across MoodFood and KitchenCircle", "Remembers what you loved at home and what you ordered".

### Phase 3 — One agent (≈ 3–4 weeks)
- Haldi personal chat in MoodFood; new tools; `get_memory_context` in both surfaces.
- Nudges (max 1/day, user-muteable), X3, X4, X6.
- Agent evals with cross-mode cases.
- *Claims unlocked:* "Your own food agent, in both modes".

### Phase 4 — Optimise (ongoing)
- Experiments (nudge timing, recap formats, variety ratio), shareable recap loop, cost tuning, group decide on household memory.

---

## 13A. The memory curator agent (first agent; Phases 1–2)

The first of two agents (the second, a team-facing analyst over the Phase 0 metrics, waits for real traffic).
**Rule: code computes, the agent decides and writes.** The agent never counts, sums or reads raw rows.

```text
signals ─▶ episodes (code) ─▶ candidate memories (code, consent-filtered, each with support + evidence)
                                        │
                     existing memories + user edits ─┤
                                        ▼
                         curator agent (LLM): keep / drop / merge, phrase warmly, ≤ 12
                                        ▼
                    validator (code) ─▶ memory_facts ─▶ GET /api/memory (flag memory_facts)
```

| Piece | Where | What |
| --- | --- | --- |
| Episodes | `app/memory/episodes.py` | Orders (`food_orders`) + KitchenCircle home meals (`kc_events`: latest plan per day; feedback/attendance confirm or skip). Home dishes profiled via the catalogue by name. Planned-but-unconfirmed past meals count at confidence 0.6; future meals don't count. |
| Candidates | `app/memory/candidates.py` | Deterministic: loved/reordered dishes, top cuisines across home + orders, eat-out weekdays, home-vs-ordered rhythm, explorer vs loyalist, "not keen on" from reactions/feedback, recent cravings from games. Each has `id` (stable per kind + subject), `support`, `evidence`, required consent (`orders` / `home_meals`), `scope`. |
| Curator | `app/memory/curator.py` | One LLM call (cheap model, JSON): picks and phrases. Cached by a fingerprint of candidates + user edits, so a repeat view makes no call. Template fallback when the model is off or fails (fallbacks are not cached). `trace.emit` for the lab. |
| Validator | `curator.validate` | Must cite a known candidate; no numbers outside it; ≤ 14 words; insight `BANNED` words plus mood-as-problem and health frames; never brings back a fact the user deleted; never rewrites a user-corrected fact. |
| Store | `memory_facts` (intelligence) | Per PRD §6.3; deleted with the user (purge), kept across replays. |
| Edits | `memory_edit` signals | API `PATCH/DELETE /api/memory/facts/:id` log a signal; the learner applies it. Replay-safe, audited. |
| Gate | API | Flag `memory_facts` (per user) and consents; no consent = the candidate is never built. |

Out of scope for this step: the mobile Your Food Memory screen (next), Haldi reading memory (Phase 3), mood-derived memories (need the `mood` consent screen first).

**Status (2026-12-01): built behind `memory_facts` (off).** Intelligence `app/memory/` (episodes, candidates, curator), `memory_facts`
(migration 0006), `GET /api/memory/{user}`, `memory_edit` signals; API `GET /api/memory`, `PATCH|DELETE /api/memory/facts/:id`.
Verified live on a test guest: the agent phrased "Rajma chawal is a clear favorite." (why: "ordered 3×"), one model call recorded
in `llm_calls` with user and request id, a repeat view made no call, a correction kept the user's words, a deleted memory did not
come back on refresh, account deletion purged it. Since then: the mobile Your Food Memory screen with the consent card (both sources start off) and Profile/Settings rows,
behind the flag; forget-with-Undo verified in the web build; X7 built (a dinner or late-night order replaces that day's
unconfirmed home meal; a confirmed one stands); "orders most on a weekday" now needs that weekday on 3+ different dates.

### 13B. Haldi uses memory (Phase 3, first cut) — built 2026-12-01, behind flags

- **Household chat:** with `memory_facts` on for the writer, Haldi gets `household_memory` — home-only loves and
  not-keens (needs `share_tastes_household`) and eat-out nights, as code templates. Never orders, games, style or the
  user's own wording. Leak tests in `tests/test_memory_context.py`.
- **Personal Haldi (MoodFood, flag `haldi_personal`):** `app/haldi/personal.py`, `POST /api/haldi`, screen `app/haldi.tsx`,
  "Ask Haldi" in Profile. Context: the person's whole memory + tonight's ranked picks (`brain.suggest`) + the game list.
  The agent replies and may only choose those picks and games (validator; template fallback). Read-only in v1.
  Verified live: "I can't decide" → one pick with its reason, one model call recorded in `llm_calls`.
- **Haldi is the MoodFood centre button** (with `haldi_personal`; else the check-in, as before). Today's mood can be set
  in Haldi: chips save the same check-in as the check-in screen (signal flushed before Haldi answers), and when the person
  says how they feel the agent may propose one of the five check-in moods, saved only on tap. Haldi's own reply still
  never names a mood. Picks recompute when today's check-in changes (it is in the `suggest` cache key).
- **Not yet:** write tools (remember/forget from chat, prepare carts, plan from memory), nudges, cross-mode influence
  on the planner (X1, X4), Haldi naming the household's memory in its replies beyond the shared context.

### 13C. Status, 2026-12-01 — everything buildable is built, behind flags (all seeded off)

| Area | Built | Flag |
| --- | --- | --- |
| Memory controls (§5.3, §9) | keep out of household, pause, forget everything, export (`GET /user/me/export`, not flagged), order quantities cleaned | `memory_facts` |
| Haldi actions (§5.4) | remember / forget / log a meal from personal chat, confirmed by a tap; household `plan_from_memory` as a plan to tap | `haldi_personal` / household chat |
| Cross-mode (§5.5) | X1 repeat orders and X4 cravings shift the planner (no reasons); X2 / X5 lead dinner picks; X3 pantry game → grocery offer; X6 in nudges; X7 earlier; houses count confirmed home meals | `cross_mode_memory` (forwarded as `X-Flags`) |
| Nudges (§5.4, D6) | one a day max, 5–9:30 pm IST, muteable, never mood-worded; tonight's plan, X6 quick swap, X2, Saturday favourite | `nudges` |
| Phase 1 leftovers | spend card (opt-in, per device), one-time consent card on Home, streak strip on the check-in | `your_food`, `memory_facts` |
| Quality (§11) | privacy red-team (`-m privacy`, own blocking CI step) + household reply privacy guard; agent evals (`python -m evals.agents --live`, 10/10 live); analytics contract test | — |
| Flags (§8.5) | `kitchen_circle`, `kitchen_circle_moodfood_profile` (migration 0023, seeded on; env = kill switch). Live Swiggy write switches stay env-only. | — |

Personal Haldi, conversational ordering (2026-12-02): Haldi searches dishes for what you ask (`app/haldi/search.py`: cuisine
words incl. regions like Middle Eastern → Levant/Turkey/Yemen, feel words → sensory cravings, a dish name; your hard
limits and today's check-in via the shortlist), asks one short question with tappable answers when you're unsure,
offers games, and listens (voice in, `POST /haldi/voice`). A suggested dish opens "where to order" (`/order/choose`:
live Swiggy `search_menu`, best match per restaurant), then that restaurant with the dish in the cart.

Still open, by design or by decision: D3/D5 and Q1–Q8 (yours), legal review before P2, the analyst agent (needs traffic),
Phase 4 experiments, a recap image card (v1 shares text), Q2 manual logging beyond Haldi. To deploy: migrations
0022–0023 (API) and 0005–0006 (intelligence), `LLM_PRICES_JSON`, then turn flags on per cohort.

## 14. Decisions needed

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | One agent name across modes | Keep **Haldi** everywhere |
| D2 | Analytics platform | **Decided: our own Postgres** (no vendor) |
| D3 | Default for "share tastes with household" | On for tastes and cravings; **off** for anything derived from orders or spend |
| D4 | Do home-cooked episodes count without feedback? | Yes, as `planned` at lower confidence; never shown as "eaten" in Your Food without confirmation |
| D5 | LLM/JEV budget per weekly active user | Set after P0 measures today's cost |
| D6 | Nudge cap | 1 per day, none after 9:30 pm, never mood-worded |

## 15. Open questions

- **Q1** Should members see *that* a personal taste influenced the household plan ("Adds variety")? Current proposal: generic reasons only.
- **Q2** Manual meal logging: a lightweight "What did you eat?" prompt, or only via Haldi? (Risk: tracking fatigue.)
- **Q3** Are cravings from games "tastes" (shareable by default) or "personal" (private by default)?
- **Q4** Should KitchenCircle stand-alone extraction (`kc_accounts`) keep a memory bridge, or would memory become MoodFood-only?
- **Q5** Do recaps include restaurant names when shared? Default no.
- **Q6** Minimum age and DPDP verifiable-consent approach.
- **Q7** Keep or remove the per-dish Health score / kcal / "Healthier swap" UI, given the no-health-claims positioning?
- **Q8** Data residency: is Postgres on Railway (current region) acceptable for mood data under DPDP, or do we need an India region?

---

## 16. Risks

| Risk | Mitigation |
| --- | --- |
| Feels like surveillance ("it knows too much") | Visible memory, "why" on every suggestion, easy forget/pause, private by default |
| Household privacy leak | Single scope-filtered context choke point, red-team suite blocking CI, output filter |
| Wrong memories annoy users | Confidence thresholds, user override wins, correction rate is a tracked metric |
| Tracking fatigue | No mandatory logging; episodes come from things users already do |
| Cost creep (LLM/JEV per user) | Evidence-fingerprint caches, deterministic derivation, `llm_calls` budgets per feature |
| Mood data sensitivity | Never shared, short default retention, never used in copy or ads, legal review before P1 ships |
| Analytics vendor lock-in | Server-side capture through one internal client; `signals` stays ours |
