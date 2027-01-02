CREATE TABLE "clip_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"store" text NOT NULL,
	"pathname" text NOT NULL,
	"url" text,
	"content_type" text NOT NULL,
	"declared_bytes" integer NOT NULL,
	"bytes" integer,
	"label" text NOT NULL,
	"small_pathname" text,
	"small_url" text,
	"small_bytes" integer,
	"full_pathname" text,
	"full_url" text,
	"full_bytes" integer,
	"strip_pathname" text,
	"strip_url" text,
	"strip_bytes" integer,
	"poster_pathname" text,
	"poster_url" text,
	"poster_bytes" integer,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_at" timestamp with time zone,
	"reading_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	CONSTRAINT "clip_files_kind" CHECK ("clip_files"."kind" IN ('video', 'image', 'audio')),
	CONSTRAINT "clip_files_status" CHECK ("clip_files"."status" IN ('issued', 'uploaded', 'reading', 'ready', 'failed', 'released')),
	CONSTRAINT "clip_files_tries" CHECK ("clip_files"."tries" BETWEEN 0 AND 3),
	CONSTRAINT "clip_files_failed_says_why" CHECK ("clip_files"."status" <> 'failed' OR "clip_files"."note" IS NOT NULL),
	CONSTRAINT "clip_files_ready_has_copies" CHECK ("clip_files"."status" <> 'ready' OR ("clip_files"."full_url" IS NOT NULL AND "clip_files"."full_bytes" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "clip_finishes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"version" integer NOT NULL,
	"pathname" text NOT NULL,
	"url" text,
	"bytes" integer NOT NULL,
	"item_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	CONSTRAINT "clip_finishes_status" CHECK ("clip_finishes"."status" IN ('issued', 'placed', 'failed')),
	CONSTRAINT "clip_finishes_failed_says_why" CHECK ("clip_finishes"."status" <> 'failed' OR "clip_finishes"."note" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "clip_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"item_id" uuid,
	"title" text NOT NULL,
	"doc" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"frames" integer DEFAULT 0 NOT NULL,
	"poster_file_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clip_projects_version" CHECK ("clip_projects"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "clip_removals" (
	"pathname" text PRIMARY KEY NOT NULL,
	"url" text,
	"purge_after" timestamp with time zone DEFAULT now() NOT NULL,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clip_store_months" (
	"month" text PRIMARY KEY NOT NULL,
	"uploads" integer DEFAULT 0 NOT NULL,
	"bytes_out" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clip_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"by" text NOT NULL,
	"name" text NOT NULL,
	"kept" boolean DEFAULT false NOT NULL,
	"doc" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clip_versions_by" CHECK ("clip_versions"."by" IN ('person', 'lex'))
);
--> statement-breakpoint
ALTER TABLE "clip_files" ADD CONSTRAINT "clip_files_project_id_clip_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."clip_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_files" ADD CONSTRAINT "clip_files_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_finishes" ADD CONSTRAINT "clip_finishes_project_id_clip_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."clip_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_finishes" ADD CONSTRAINT "clip_finishes_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_finishes" ADD CONSTRAINT "clip_finishes_item_id_content_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_projects" ADD CONSTRAINT "clip_projects_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_projects" ADD CONSTRAINT "clip_projects_item_id_content_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_projects" ADD CONSTRAINT "clip_projects_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clip_versions" ADD CONSTRAINT "clip_versions_project_id_clip_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."clip_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clip_files_project_idx" ON "clip_files" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "clip_files_profile_idx" ON "clip_files" USING btree ("profile_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "clip_files_pathname_uq" ON "clip_files" USING btree ("pathname");--> statement-breakpoint
CREATE INDEX "clip_finishes_project_idx" ON "clip_finishes" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "clip_finishes_profile_idx" ON "clip_finishes" USING btree ("profile_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "clip_finishes_pathname_uq" ON "clip_finishes" USING btree ("pathname");--> statement-breakpoint
CREATE INDEX "clip_projects_profile_idx" ON "clip_projects" USING btree ("profile_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "clip_projects_item_uq" ON "clip_projects" USING btree ("item_id") WHERE "clip_projects"."item_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "clip_versions_uq" ON "clip_versions" USING btree ("project_id","version");--> statement-breakpoint
-- Bytes must never outlive their row. Deleting a file, a project or a business
-- cascades here; the bytes sit in object storage, which a cascade can't reach,
-- so every deleted row leaves its paths in clip_removals and lib/clips/reader
-- deletes the bytes and then the line. A grant to send can't be taken back, so
-- an upload's path waits an hour after the grant was given, twice its life.
CREATE FUNCTION clip_files_queue_removal() RETURNS trigger AS $$
BEGIN
  IF OLD."url" IS NOT NULL OR OLD."status" = 'issued' THEN
    INSERT INTO "clip_removals" ("pathname", "url", "purge_after")
    VALUES (OLD."pathname", OLD."url", OLD."created_at" + interval '1 hour')
    ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO "clip_removals" ("pathname", "url")
  SELECT p."pathname", p."url" FROM (
    VALUES (OLD."small_pathname", OLD."small_url"), (OLD."full_pathname", OLD."full_url"),
           (OLD."strip_pathname", OLD."strip_url"), (OLD."poster_pathname", OLD."poster_url")
  ) AS p("pathname", "url")
  WHERE p."pathname" IS NOT NULL
  ON CONFLICT DO NOTHING;
  IF jsonb_typeof(OLD."facts"->'parts') = 'array' THEN
    INSERT INTO "clip_removals" ("pathname", "url")
    SELECT q->>'pathname', q->>'url' FROM jsonb_array_elements(OLD."facts"->'parts') AS q
    WHERE q->>'pathname' IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER clip_files_removed AFTER DELETE ON "clip_files"
  FOR EACH ROW EXECUTE FUNCTION clip_files_queue_removal();--> statement-breakpoint
CREATE FUNCTION clip_finishes_queue_removal() RETURNS trigger AS $$
BEGIN
  IF OLD."url" IS NOT NULL OR OLD."status" = 'issued' THEN
    INSERT INTO "clip_removals" ("pathname", "url", "purge_after")
    VALUES (OLD."pathname", OLD."url", OLD."created_at" + interval '1 hour')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER clip_finishes_removed AFTER DELETE ON "clip_finishes"
  FOR EACH ROW EXECUTE FUNCTION clip_finishes_queue_removal();
