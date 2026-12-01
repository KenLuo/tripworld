CREATE TABLE "ai_call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"trip_id" uuid,
	"draft_id" uuid,
	"draft_version" integer,
	"proposal_id" uuid,
	"feature" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" double precision NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "place" ADD COLUMN "english_name" text;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "origin_airport" text;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "arrive_offset_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "home_offset_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "outbound_note" text;--> statement-breakpoint
ALTER TABLE "trip" ADD COLUMN "return_note" text;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_draft_id_trip_draft_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."trip_draft"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_call_trip_idx" ON "ai_call" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "ai_call_draft_idx" ON "ai_call" USING btree ("draft_id");--> statement-breakpoint
CREATE INDEX "ai_call_proposal_idx" ON "ai_call" USING btree ("proposal_id");--> statement-breakpoint
ALTER TABLE "trip" ADD CONSTRAINT "trip_travel_offsets" CHECK ("trip"."arrive_offset_days" between 0 and 3 and "trip"."home_offset_days" between 0 and 3);