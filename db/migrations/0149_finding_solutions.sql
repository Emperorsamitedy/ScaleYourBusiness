CREATE TABLE "finding_solutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"report_id" uuid NOT NULL,
	"finding_key" text NOT NULL,
	"area" text NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'asking' NOT NULL,
	"picked" jsonb NOT NULL,
	"own_words" text,
	"questions" jsonb NOT NULL,
	"plan" jsonb,
	"started_at" timestamp with time zone,
	"started_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_solutions_status" CHECK ("finding_solutions"."status" IN ('asking', 'ready', 'started', 'done', 'dropped')),
	CONSTRAINT "finding_solutions_planned" CHECK ("finding_solutions"."status" NOT IN ('ready', 'started', 'done') OR "finding_solutions"."plan" IS NOT NULL),
	CONSTRAINT "finding_solutions_started" CHECK ("finding_solutions"."status" NOT IN ('started', 'done') OR "finding_solutions"."started_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "diagnosis_reports" ADD COLUMN "ways" jsonb;--> statement-breakpoint
ALTER TABLE "finding_solutions" ADD CONSTRAINT "finding_solutions_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_solutions" ADD CONSTRAINT "finding_solutions_report_id_diagnosis_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."diagnosis_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "finding_solutions_open" ON "finding_solutions" USING btree ("profile_id","finding_key") WHERE status IN ('asking', 'ready', 'started');--> statement-breakpoint
CREATE INDEX "finding_solutions_profile_idx" ON "finding_solutions" USING btree ("profile_id","created_at");