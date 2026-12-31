CREATE TABLE "report_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"step" text DEFAULT 'reading' NOT NULL,
	"step_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" text,
	"report_id" uuid,
	CONSTRAINT "report_runs_step" CHECK ("report_runs"."step" IN ('reading', 'findings', 'recommendations', 'writing')),
	CONSTRAINT "report_runs_outcome" CHECK ("report_runs"."outcome" IN ('done', 'failed', 'stopped')),
	CONSTRAINT "report_runs_ended" CHECK (("report_runs"."finished_at" IS NULL) = ("report_runs"."outcome" IS NULL) AND ("report_runs"."report_id" IS NULL OR "report_runs"."outcome" = 'done'))
);
--> statement-breakpoint
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_report_id_diagnosis_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."diagnosis_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "report_runs_open" ON "report_runs" USING btree ("profile_id") WHERE "report_runs"."finished_at" IS NULL;