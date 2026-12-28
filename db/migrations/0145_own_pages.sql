CREATE TABLE "own_page_looks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"town" text,
	"searches" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "own_page_looks_searches" CHECK ("own_page_looks"."searches" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE TABLE "own_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"key" text NOT NULL,
	"handle" text,
	"url" text NOT NULL,
	"name" text,
	"town" text,
	"why" text NOT NULL,
	"score" integer NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "own_pages_platform" CHECK ("own_pages"."platform" IN ('instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'google')),
	CONSTRAINT "own_pages_why" CHECK ("own_pages"."why" IN ('site', 'given', 'name_town', 'part_town', 'name', 'said')),
	CONSTRAINT "own_pages_state" CHECK ("own_pages"."state" IN ('waiting', 'confirmed', 'declined', 'none')),
	CONSTRAINT "own_pages_none" CHECK (("own_pages"."state" = 'none') = ("own_pages"."key" = '')),
	CONSTRAINT "own_pages_decided" CHECK (("own_pages"."state" = 'waiting') = ("own_pages"."decided_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "own_page_looks" ADD CONSTRAINT "own_page_looks_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_pages" ADD CONSTRAINT "own_pages_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "own_page_looks_newest" ON "own_page_looks" USING btree ("profile_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "own_pages_page_uq" ON "own_pages" USING btree ("profile_id","platform","key");