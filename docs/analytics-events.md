# Analytics events (taxonomy v1)

Product analytics live in our own Postgres (`analytics_events`), not a third-party tool. They answer "what do people
do" (funnels, retention). They are separate from `signals`, which is what the product *learns* from, and from
`llm_calls` (intelligence), which records every model call and its cost.

Background and goals: `business_docs/food-memory-and-agent-prd.md` §8.

## Rules

- **Names** are `object_action`, snake_case, past tense: `mood_checkin_saved`, `haldi_action_applied`. The API rejects
  anything else (`EVENT_NAME` in `apps/api/src/misc/analytics.service.ts`).
- **No personal data in properties.** Keys like `email`, `phone`, `*_address`, `name`, `user_name`, `ip`, `lat`/`lng`,
  `password`, `token` are dropped on write. Properties over 4 KB keep only their scalar fields. Use ids
  (`dish_id`, `household_id`), not people.
- **IP addresses** are stored coarse (IPv4 /24, IPv6 /48), never in full.
- **Identity** is our `user_id` (set by the API from the session); signed-out events have none.
- **Source**: every row gets `properties.source` = `client` (app/site via `POST /analytics`) or `server`
  (`AnalyticsService.track`). Count things that must not be missed (orders, deletions, consent) on the server.

## Base properties (mobile adds them to every event)

| Property | Meaning |
| --- | --- |
| `session_id` | Random id per app launch |
| `app_version` | `expo-constants` `expoConfig.version` |
| `platform` | `ios` / `android` / `web` |

Callers add `surface` (screen) and `mode` (`moodfood` / `kitchencircle`) where it helps a funnel.

## Events

Existing names are kept. "Planned" events are in the PRD and get added with their features.

| Area | Event | Where | Status |
| --- | --- | --- | --- |
| Activation | `onboarding_finished`, `preferences_onboarding_completed`, `guest_continue`, `signup_email_success`, `signup_otp_success`, `login_email_success`, `login_otp_success`, `password_reset_success`, `email_verified`, `swiggy_connect_started` | mobile | live |
| | `consent_updated` | API (server) | live |
| | `account_deleted` | API (server, no user id) | live |
| MoodFood | `mood_checkin_saved`, `mood_journey_complete`, `game_started`, `game_completed`, `recommendation_viewed`, `recommendation_liked`, `recommendation_unliked`, `recommendation_vetoed`, `mind_reader_verdict`, `house_revealed` | mobile | live |
| Social | `group_created`, `group_joined` | mobile | live |
| Discovery | `twin_taste_opened` (with `rank`), `history_item_opened` (with `tab`, `has_restaurant`), `search_submitted` (with `tab`, `results`, `from`; never the query text), `search_result_opened` (with `tab`, `rank`) | mobile | live |
| Ask MoodFood | `assistant_message_sent` (with `method`: agent / template / no_address, `dishes`, `restaurants`, `from`: global / restaurant) | API (server) | live |
| | `assistant_opened` (with `from`) | mobile | live |
| Ordering | `address_changed` (with `from`: home / choose / checkout) | mobile | live |
| Site | `landing_page_viewed`, `waitlist_joined` | site | live |
| KitchenCircle | `household_created`, `autofill_applied`, `meal_feedback_given`, `grocery_list_built`, `cart_confirmed` | API (server) | planned |
| Haldi | `haldi_message_sent` (with `via`: text / voice, `searched`), `haldi_action_applied` (API) · `haldi_action_confirmed`, `restaurants_listed`, `restaurant_chosen` (mobile) | API (server) / mobile | live behind `haldi_personal` |
| | `haldi_action_rejected`, `haldi_fallback_used` | API (server) | planned |
| Memory | `memory_viewed`, `memory_fact_corrected`, `memory_fact_deleted`, `memory_household_changed`, `memory_paused`, `memory_resumed`, `memory_forgotten_all` | API (server) | live behind `memory_facts` |
| | `data_exported` | API (server, counts only) | live |
| Your Food | `your_food_viewed`, `journal_viewed`, `mood_day_deleted`, `mood_history_deleted` (API, counts only) · `recap_shared` (mobile) | API (server) / mobile | live behind `your_food` / `mood_journal` |
| Nudges | `nudge_sent`, `nudge_muted` | API (server) | live behind `nudges` |
| Push | `push_sent` (with `slot`: morning / evening / streak, `kind`, `result`: sent / no_token / failed) | API (server) | live behind `meal_push` |
| | `push_opened` (with `kind`, `slot`), `push_optin_answered` (with `granted`, `from`) | mobile | live |
| | `nudge_dismissed` | mobile | planned |

Every event the API and the app send must be listed here: `apps/api/src/misc/analytics-contract.test.ts` checks names,
the `object_action` shape and that no event carries personal-data properties.

## Reading it

Admin endpoints (Basic auth, `/admin.html`): `GET /api/admin/analytics` (counts), `GET /api/admin/metrics`
(funnel, retention, model-call cost). KitchenCircle's own funnel is `GET /api/kitchen-circle/admin/metrics`.
