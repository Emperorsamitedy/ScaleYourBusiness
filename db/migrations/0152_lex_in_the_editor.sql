CREATE TABLE "clip_cards" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"card" jsonb NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clip_money" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid,
	"project_id" uuid,
	"talk_id" uuid,
	"workload" text NOT NULL,
	"eur" numeric(10, 6) NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "clip_money_eur" CHECK ("clip_money"."eur" >= 0)
);
--> statement-breakpoint
CREATE TABLE "clip_talk_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"talk_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"role" text NOT NULL,
	"content" json NOT NULL,
	"stop_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clip_talk_turns_role" CHECK ("clip_talk_turns"."role" IN ('user', 'assistant'))
);
--> statement-breakpoint
CREATE TABLE "clip_talks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"created_by" uuid,
	"state" text DEFAULT 'open' NOT NULL,
	"fixed" text NOT NULL,
	"effort" text NOT NULL,
	"say" text NOT NULL,
	"answer" text,
	"calls" integer DEFAULT 0 NOT NULL,
	"pictures" integer DEFAULT 0 NOT NULL,
	"rounds" integer DEFAULT 0 NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	"busy_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clip_talks_state" CHECK ("clip_talks"."state" IN ('open', 'checking', 'done', 'stopped', 'failed')),
	CONSTRAINT "clip_talks_effort" CHECK ("clip_talks"."effort" IN ('low', 'medium'))
);
--> statement-breakpoint
ALTER TABLE "clip_cards" ADD CONSTRAINT "clip_cards_file_id_clip_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."clip_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_cards" ADD CONSTRAINT "clip_cards_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_money" ADD CONSTRAINT "clip_money_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_money" ADD CONSTRAINT "clip_money_project_id_clip_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."clip_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_money" ADD CONSTRAINT "clip_money_talk_id_clip_talks_id_fk" FOREIGN KEY ("talk_id") REFERENCES "public"."clip_talks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_talk_turns" ADD CONSTRAINT "clip_talk_turns_talk_id_clip_talks_id_fk" FOREIGN KEY ("talk_id") REFERENCES "public"."clip_talks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_talks" ADD CONSTRAINT "clip_talks_project_id_clip_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."clip_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_talks" ADD CONSTRAINT "clip_talks_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_talks" ADD CONSTRAINT "clip_talks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clip_money_at_idx" ON "clip_money" USING btree ("at");--> statement-breakpoint
CREATE INDEX "clip_money_talk_idx" ON "clip_money" USING btree ("talk_id");--> statement-breakpoint
CREATE UNIQUE INDEX "clip_talk_turns_uq" ON "clip_talk_turns" USING btree ("talk_id","n");--> statement-breakpoint
CREATE INDEX "clip_talks_project_idx" ON "clip_talks" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "clip_talks_busy_idx" ON "clip_talks" USING btree ("busy_until");--> statement-breakpoint
-- What was said is never edited: the model checks that its own words come back
-- as it wrote them. DELETE stays open so a project's erasure cascades.
-- Same trigger pattern as decision_log (0010) and guarantee_evaluations (0114).
CREATE FUNCTION clip_talk_turns_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'clip_talk_turns is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'raise_exception';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER clip_talk_turns_no_update
  BEFORE UPDATE ON clip_talk_turns
  FOR EACH ROW EXECUTE FUNCTION clip_talk_turns_append_only();
