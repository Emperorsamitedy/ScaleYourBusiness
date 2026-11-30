CREATE TABLE "presence_sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"html" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"taken_down_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "presence_sites" ADD CONSTRAINT "presence_sites_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presence_sites" ADD CONSTRAINT "presence_sites_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "presence_sites_live_slug_uq" ON "presence_sites" USING btree ("slug") WHERE taken_down_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "presence_sites_live_profile_uq" ON "presence_sites" USING btree ("profile_id") WHERE taken_down_at IS NULL;