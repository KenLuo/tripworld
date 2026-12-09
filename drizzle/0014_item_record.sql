CREATE TYPE "public"."record_status" AS ENUM('as_planned', 'changed', 'skipped', 'unplanned');--> statement-breakpoint
CREATE TABLE "item_record" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"status" "record_status",
	"chosen_place_id" uuid,
	"note" text,
	"recorded_by" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "photo" ADD COLUMN "record_id" uuid;--> statement-breakpoint
ALTER TABLE "item_record" ADD CONSTRAINT "item_record_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_record" ADD CONSTRAINT "item_record_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_record" ADD CONSTRAINT "item_record_chosen_place_id_place_id_fk" FOREIGN KEY ("chosen_place_id") REFERENCES "public"."place"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_record" ADD CONSTRAINT "item_record_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_record_trip_idx" ON "item_record" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "item_record_item_idx" ON "item_record" USING btree ("item_id","recorded_at");--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_record_id_item_record_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."item_record"("id") ON DELETE set null ON UPDATE no action;