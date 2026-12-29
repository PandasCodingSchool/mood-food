ALTER TABLE "users" ADD COLUMN "notification_prefs" jsonb;--> statement-breakpoint
-- Morning/evening meal picks, check-in reminder and streak alerts as push (notifications/meal-push.service). Starts on
-- for allow-listed users only (rollout 0): add internal ids to allow_user_ids, then raise rollout_percent.
INSERT INTO "feature_flags" ("key", "description", "enabled", "rollout_percent", "client_visible") VALUES
	('meal_push', 'Automatic push: morning/evening meal picks, check-in reminder, streak alert', true, 0, true)
ON CONFLICT ("key") DO NOTHING;
