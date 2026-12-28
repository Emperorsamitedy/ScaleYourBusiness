CREATE TABLE "contact_pauses" (
	"contact_id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"until" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contact_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"language" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"by_owner" boolean DEFAULT false NOT NULL,
	"provenance" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone,
	CONSTRAINT "customer_messages_reason" CHECK ("customer_messages"."reason" IN ('righted', 'second', 'late', 'thanks')),
	CONSTRAINT "customer_messages_words" CHECK (length(trim("customer_messages"."body")) > 0 AND length(trim("customer_messages"."subject")) > 0)
);
--> statement-breakpoint
CREATE TABLE "style_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"own_words" text NOT NULL,
	"lines" jsonb NOT NULL,
	"say" jsonb NOT NULL,
	"never_say" jsonb NOT NULL,
	"never_show" jsonb NOT NULL,
	"links" jsonb NOT NULL,
	"picture_ids" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone,
	CONSTRAINT "style_profiles_status" CHECK ("style_profiles"."status" IN ('draft', 'confirmed')),
	CONSTRAINT "style_profiles_words" CHECK (char_length("style_profiles"."own_words") <= 600),
	CONSTRAINT "style_profiles_confirmed_whole" CHECK (("style_profiles"."status" = 'confirmed') = ("style_profiles"."confirmed_at" IS NOT NULL AND "style_profiles"."confirmed_by" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "contact_pauses" ADD CONSTRAINT "contact_pauses_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_pauses" ADD CONSTRAINT "contact_pauses_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_visits" ADD CONSTRAINT "contact_visits_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_visits" ADD CONSTRAINT "contact_visits_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_messages" ADD CONSTRAINT "customer_messages_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "style_profiles" ADD CONSTRAINT "style_profiles_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_pauses_account_idx" ON "contact_pauses" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_visits_day_idx" ON "contact_visits" USING btree ("contact_id","day");--> statement-breakpoint
CREATE INDEX "contact_visits_account_idx" ON "contact_visits" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_messages_live" ON "customer_messages" USING btree ("profile_id","reason") WHERE "customer_messages"."superseded_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "style_profiles_live" ON "style_profiles" USING btree ("profile_id","status") WHERE "style_profiles"."superseded_at" IS NULL;--> statement-breakpoint
-- The last purchase already on file is a day they bought.
INSERT INTO "contact_visits" ("account_id", "contact_id", "day")
SELECT "account_id", "id", ("last_purchase_at" AT TIME ZONE 'UTC')::date FROM "contacts"
WHERE "last_purchase_at" IS NOT NULL
ON CONFLICT DO NOTHING;
