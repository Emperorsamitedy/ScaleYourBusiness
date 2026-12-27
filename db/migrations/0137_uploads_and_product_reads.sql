CREATE TABLE "product_reads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"source" text NOT NULL,
	"url" text,
	"products" jsonb,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	"running_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "uploaded_file_removals" (
	"pathname" text PRIMARY KEY NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"purge_after" timestamp with time zone DEFAULT now() NOT NULL,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploaded_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"pathname" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"reader" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_at" timestamp with time zone,
	CONSTRAINT "uploaded_files_bytes_positive" CHECK ("uploaded_files"."bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_reads" ADD CONSTRAINT "product_reads_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploaded_files" ADD CONSTRAINT "uploaded_files_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_reads_profile_idx" ON "product_reads" USING btree ("profile_id","read_at");--> statement-breakpoint
CREATE INDEX "product_reads_at_idx" ON "product_reads" USING btree ("read_at");--> statement-breakpoint
CREATE INDEX "uploaded_files_profile_idx" ON "uploaded_files" USING btree ("profile_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uploaded_files_pathname_uq" ON "uploaded_files" USING btree ("pathname");--> statement-breakpoint
-- TASKS-TEDI 49: a file must never outlive its row. Deleting a business
-- cascades to uploaded_files; the bytes sit in object storage, which a cascade
-- can't reach, so every deleted row leaves its path here and the storage
-- upkeep (lib/uploads/files purgeFiles) deletes it and then this line. A grant
-- to send can't be taken back, so bytes may land on a path after its row is
-- gone: the line waits an hour after the grant was given, twice its life
-- (UPLOAD_GRANT_MS), because a sending that began in its last minute may
-- still be under way.
CREATE FUNCTION uploaded_files_queue_removal() RETURNS trigger AS $$
BEGIN
  INSERT INTO "uploaded_file_removals" ("pathname", "bytes", "purge_after")
  VALUES (OLD."pathname", OLD."bytes", OLD."created_at" + interval '1 hour')
  ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER uploaded_files_removed AFTER DELETE ON "uploaded_files"
  FOR EACH ROW EXECUTE FUNCTION uploaded_files_queue_removal();
