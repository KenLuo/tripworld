CREATE TABLE "place_lookup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"query" text NOT NULL,
	"provider_place_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "place_lookup_provider_query_unique" ON "place_lookup" USING btree ("provider","query");