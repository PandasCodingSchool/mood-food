CREATE TABLE "feature_flags" (
	"key" varchar(100) PRIMARY KEY NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"rollout_percent" integer DEFAULT 0 NOT NULL,
	"allow_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"client_visible" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_consents" (
	"user_id" uuid NOT NULL,
	"scope" varchar(50) NOT NULL,
	"granted" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_consents_user_id_scope_pk" PRIMARY KEY("user_id","scope")
);
--> statement-breakpoint
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "feature_flags" ("key", "description", "client_visible") VALUES
	('mood_journal', 'Food memory P1: Mood & Food journal screen', true),
	('your_food', 'Food memory P1: Your Food analytics and monthly recap', true),
	('memory_facts', 'Food memory P2: shared memory facts and the Your Food Memory screen', true),
	('cross_mode_memory', 'Food memory P2: MoodFood and KitchenCircle read each other''s memory (X1–X7)', false),
	('haldi_personal', 'Food memory P3: personal Haldi chat in MoodFood', true),
	('nudges', 'Food memory P3: proactive nudges (max one a day)', false)
ON CONFLICT ("key") DO NOTHING;
