CREATE TABLE "question_lookups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"field_key" text NOT NULL,
	"why" text NOT NULL,
	"state" text DEFAULT 'looking' NOT NULL,
	"found" jsonb,
	"wording" jsonb,
	"looked_with" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"looked_at" timestamp with time zone,
	"passed_at" timestamp with time zone,
	"given_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "question_lookups_why" CHECK ("question_lookups"."why" IN ('asked', 'five_times')),
	CONSTRAINT "question_lookups_state" CHECK ("question_lookups"."state" IN ('looking', 'found', 'not_found', 'confirmed', 'declined')),
	CONSTRAINT "question_lookups_found" CHECK ("question_lookups"."state" <> 'found' OR "question_lookups"."found" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "question_lookups" ADD CONSTRAINT "question_lookups_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_lookups_live_uq" ON "question_lookups" USING btree ("profile_id","field_key") WHERE closed_at IS NULL;--> statement-breakpoint
CREATE INDEX "question_lookups_looking_idx" ON "question_lookups" USING btree ("created_at") WHERE state = 'looking' AND closed_at IS NULL;