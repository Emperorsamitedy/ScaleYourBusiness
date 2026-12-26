CREATE TABLE "leftover_checks" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"run_key" text NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answers_hash" text,
	"question_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"locale" text,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "questions_left_out" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"field_key" text NOT NULL,
	"rests_on" jsonb NOT NULL,
	"left_out_at" timestamp with time zone DEFAULT now() NOT NULL,
	"taken_back_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "leftover_checks" ADD CONSTRAINT "leftover_checks_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions_left_out" ADD CONSTRAINT "questions_left_out_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "questions_left_out_live_uq" ON "questions_left_out" USING btree ("profile_id","field_key") WHERE taken_back_at IS NULL;