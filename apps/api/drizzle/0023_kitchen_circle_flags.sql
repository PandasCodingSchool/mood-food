-- KitchenCircle's product switches move onto feature flags (food-memory PRD §8.5). Seeded fully on so nothing changes on
-- deploy; the KITCHEN_CIRCLE_* env values stay as kill switches (and the live Swiggy write switches stay env-only).
INSERT INTO "feature_flags" ("key", "description", "enabled", "rollout_percent", "client_visible") VALUES
	('kitchen_circle', 'KitchenCircle mode (env KITCHEN_CIRCLE_ENABLED is the kill switch)', true, 100, true),
	('kitchen_circle_moodfood_profile', 'KitchenCircle: import food limits from the MoodFood profile (env kill switch)', true, 100, false)
ON CONFLICT ("key") DO NOTHING;
