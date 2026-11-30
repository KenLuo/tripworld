CREATE TYPE "public"."booking_kind" AS ENUM('flight', 'lodging');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('candidate', 'booked');--> statement-breakpoint
CREATE TYPE "public"."change_entity" AS ENUM('trip', 'segment', 'day', 'variant', 'item', 'trip_place', 'booking');--> statement-breakpoint
CREATE TYPE "public"."content_source" AS ENUM('user', 'ai', 'parsed');--> statement-breakpoint
CREATE TYPE "public"."item_kind" AS ENUM('flight', 'lodging', 'meal', 'sight', 'shopping', 'transit', 'activity', 'free', 'note');--> statement-breakpoint
CREATE TYPE "public"."lodging_action" AS ENUM('check_in', 'check_out');--> statement-breakpoint
CREATE TYPE "public"."place_kind" AS ENUM('city', 'area', 'sight', 'restaurant', 'cafe', 'shop', 'market', 'hotel', 'station', 'airport', 'activity', 'other');--> statement-breakpoint
CREATE TYPE "public"."place_verification" AS ENUM('verified', 'unverified');--> statement-breakpoint
CREATE TYPE "public"."proposal_scope" AS ENUM('trip', 'segment', 'day', 'item');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('pending', 'accepted', 'partially_accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."quota_scope" AS ENUM('user_daily_ai', 'trip_search', 'trip_places', 'trip_images', 'trip_storage');--> statement-breakpoint
CREATE TYPE "public"."transit_mode" AS ENUM('walk', 'metro', 'train', 'bus', 'tram', 'taxi', 'rideshare', 'car', 'ferry', 'ropeway', 'flight', 'other');--> statement-breakpoint
CREATE TYPE "public"."trip_role" AS ENUM('owner', 'editor');--> statement-breakpoint
CREATE TYPE "public"."trip_status" AS ENUM('skeleton', 'planning', 'planned', 'ongoing', 'completed');--> statement-breakpoint
CREATE TYPE "public"."usage_kind" AS ENUM('ai', 'search', 'places', 'weather', 'image', 'upload');--> statement-breakpoint
CREATE TYPE "public"."wish_status" AS ENUM('open', 'scheduled', 'done');--> statement-breakpoint
CREATE TABLE "booking" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"kind" "booking_kind" NOT NULL,
	"status" "booking_status" DEFAULT 'candidate' NOT NULL,
	"source" "content_source" NOT NULL,
	"confirmation_code" text,
	"cost_amount" numeric(12, 2),
	"cost_currency" text,
	"note" text,
	"airline" text,
	"flight_number" text,
	"depart_airport_place_id" uuid,
	"arrive_airport_place_id" uuid,
	"depart_at" timestamp with time zone,
	"arrive_at" timestamp with time zone,
	"terminal" text,
	"seat" text,
	"segment_id" uuid,
	"place_id" uuid,
	"room_number" text,
	"recommend_reason" text,
	"price_band" text,
	"booking_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_lodging_has_place" CHECK ("booking"."kind" <> 'lodging' or "booking"."place_id" is not null),
	CONSTRAINT "booking_cost_has_currency" CHECK ("booking"."cost_amount" is null or "booking"."cost_currency" is not null)
);
--> statement-breakpoint
CREATE TABLE "change_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"actor_id" text,
	"proposal_id" uuid,
	"entity" "change_entity" NOT NULL,
	"entity_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_variant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"label" text NOT NULL,
	"title" text,
	"summary" text,
	"condition" text
);
--> statement-breakpoint
CREATE TABLE "invite" (
	"email" text PRIMARY KEY NOT NULL,
	"invited_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_email_lowercase" CHECK ("invite"."email" = lower("invite"."email"))
);
--> statement-breakpoint
CREATE TABLE "item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"variant_id" uuid,
	"order" integer DEFAULT 0 NOT NULL,
	"kind" "item_kind" NOT NULL,
	"is_key" boolean DEFAULT false NOT NULL,
	"time" jsonb,
	"title" text NOT NULL,
	"description" text,
	"place_id" uuid,
	"choice_place_ids" uuid[],
	"booking_id" uuid,
	"lodging_action" "lodging_action",
	"wish_item_id" uuid,
	"arrival" jsonb,
	"source" "content_source" NOT NULL,
	"actual" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "item_lodging_action_only_for_lodging" CHECK ("item"."lodging_action" is null or "item"."kind" = 'lodging')
);
--> statement-breakpoint
CREATE TABLE "photo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"item_id" uuid,
	"uploader_id" text,
	"storage_key" text NOT NULL,
	"thumb_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"taken_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "place_illustration" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"place_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"thumb_key" text NOT NULL,
	"style_version" text NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "place" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "place_kind" NOT NULL,
	"name" text NOT NULL,
	"local_name" text,
	"address_note" text,
	"country_code" text,
	"city_place_id" uuid,
	"verification" "place_verification" DEFAULT 'unverified' NOT NULL,
	"provider" text,
	"provider_place_id" text,
	"verified_at" timestamp with time zone,
	"geo_lat" double precision,
	"geo_lng" double precision,
	"geo_fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "place_geo_all_or_none" CHECK (("place"."geo_lat" is null and "place"."geo_lng" is null and "place"."geo_fetched_at" is null)
        or ("place"."geo_lat" is not null and "place"."geo_lng" is not null and "place"."geo_fetched_at" is not null)),
	CONSTRAINT "place_provider_pair" CHECK (("place"."provider" is null) = ("place"."provider_place_id" is null)),
	CONSTRAINT "place_verified_has_provider_id" CHECK ("place"."verification" = 'unverified' or "place"."provider_place_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "proposal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"requested_by" text,
	"scope" "proposal_scope" NOT NULL,
	"prompt" text NOT NULL,
	"summary" text NOT NULL,
	"operations" jsonb NOT NULL,
	"status" "proposal_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota" (
	"scope" "quota_scope" PRIMARY KEY NOT NULL,
	"limit" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "share_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"password_hash" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"reveal_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "share_link_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "tip_section" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"order" integer NOT NULL,
	"title" text NOT NULL,
	"lead" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transit_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mode" "transit_mode" NOT NULL,
	"color" text
);
--> statement-breakpoint
CREATE TABLE "trip_day" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"segment_id" uuid NOT NULL,
	"day_index" integer NOT NULL,
	"weather" jsonb,
	CONSTRAINT "trip_day_index_non_negative" CHECK ("trip_day"."day_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "trip_member" (
	"trip_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "trip_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_member_trip_id_user_id_pk" PRIMARY KEY("trip_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "trip_place" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"area" text,
	"is_must_see" boolean DEFAULT false NOT NULL,
	"is_optional" boolean DEFAULT false NOT NULL,
	"blurb" text,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tips" text[] DEFAULT '{}'::text[] NOT NULL,
	"ticket_info" text,
	"hours_info" text,
	"info_fetched_at" timestamp with time zone,
	"cover_photo_id" uuid,
	"source" "content_source" NOT NULL,
	CONSTRAINT "trip_place_info_has_date" CHECK (("trip_place"."ticket_info" is null and "trip_place"."hours_info" is null)
        or "trip_place"."info_fetched_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "trip_segment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"order" integer NOT NULL,
	"city_place_id" uuid NOT NULL,
	"nights" integer NOT NULL,
	"suggested_nights_min" integer,
	"suggested_nights_max" integer,
	"suggestion_reason" text,
	"arrival" jsonb,
	"note" text,
	CONSTRAINT "trip_segment_nights_positive" CHECK ("trip_segment"."nights" >= 1),
	CONSTRAINT "trip_segment_suggested_range" CHECK ("trip_segment"."suggested_nights_min" is null or "trip_segment"."suggested_nights_max" is null
        or "trip_segment"."suggested_nights_min" <= "trip_segment"."suggested_nights_max")
);
--> statement-breakpoint
CREATE TABLE "trip" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"theme" text,
	"start_date" date NOT NULL,
	"total_nights" integer NOT NULL,
	"timezone" text NOT NULL,
	"status" "trip_status" DEFAULT 'skeleton' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_total_nights_positive" CHECK ("trip"."total_nights" >= 1)
);
--> statement-breakpoint
CREATE TABLE "usage_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"trip_id" uuid,
	"kind" "usage_kind" NOT NULL,
	"units" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_event_units_non_negative" CHECK ("usage_event"."units" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "wish_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"place_id" uuid,
	"raw_input" text NOT NULL,
	"note" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "wish_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_depart_airport_place_id_place_id_fk" FOREIGN KEY ("depart_airport_place_id") REFERENCES "public"."place"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_arrive_airport_place_id_place_id_fk" FOREIGN KEY ("arrive_airport_place_id") REFERENCES "public"."place"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_segment_id_trip_segment_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."trip_segment"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_variant" ADD CONSTRAINT "day_variant_day_id_trip_day_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."trip_day"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_variant_id_day_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."day_variant"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_wish_item_id_wish_item_id_fk" FOREIGN KEY ("wish_item_id") REFERENCES "public"."wish_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item" ADD CONSTRAINT "item_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_item_id_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_uploader_id_user_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "place_illustration" ADD CONSTRAINT "place_illustration_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_link" ADD CONSTRAINT "share_link_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_section" ADD CONSTRAINT "tip_section_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transit_line" ADD CONSTRAINT "transit_line_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_day" ADD CONSTRAINT "trip_day_segment_id_trip_segment_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."trip_segment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_member" ADD CONSTRAINT "trip_member_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_member" ADD CONSTRAINT "trip_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_place" ADD CONSTRAINT "trip_place_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_place" ADD CONSTRAINT "trip_place_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_segment" ADD CONSTRAINT "trip_segment_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_segment" ADD CONSTRAINT "trip_segment_city_place_id_place_id_fk" FOREIGN KEY ("city_place_id") REFERENCES "public"."place"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wish_item" ADD CONSTRAINT "wish_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wish_item" ADD CONSTRAINT "wish_item_place_id_place_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."place"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_trip_idx" ON "booking" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "change_log_trip_at_idx" ON "change_log" USING btree ("trip_id","at");--> statement-breakpoint
CREATE INDEX "day_variant_day_idx" ON "day_variant" USING btree ("day_id");--> statement-breakpoint
CREATE UNIQUE INDEX "day_variant_one_primary_per_day" ON "day_variant" USING btree ("day_id") WHERE "day_variant"."is_primary";--> statement-breakpoint
CREATE INDEX "item_trip_idx" ON "item" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "item_variant_order_idx" ON "item" USING btree ("variant_id","order");--> statement-breakpoint
CREATE INDEX "photo_trip_idx" ON "photo" USING btree ("trip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "place_illustration_place_style_unique" ON "place_illustration" USING btree ("place_id","style_version");--> statement-breakpoint
CREATE UNIQUE INDEX "place_provider_id_unique" ON "place" USING btree ("provider","provider_place_id") WHERE "place"."provider_place_id" is not null;--> statement-breakpoint
CREATE INDEX "place_geo_fetched_at_idx" ON "place" USING btree ("geo_fetched_at");--> statement-breakpoint
CREATE INDEX "proposal_trip_idx" ON "proposal" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "tip_section_trip_order_idx" ON "tip_section" USING btree ("trip_id","order");--> statement-breakpoint
CREATE INDEX "transit_line_trip_idx" ON "transit_line" USING btree ("trip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_day_segment_index_unique" ON "trip_day" USING btree ("segment_id","day_index");--> statement-breakpoint
CREATE INDEX "trip_member_user_idx" ON "trip_member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_place_trip_place_unique" ON "trip_place" USING btree ("trip_id","place_id");--> statement-breakpoint
CREATE INDEX "trip_segment_trip_order_idx" ON "trip_segment" USING btree ("trip_id","order");--> statement-breakpoint
CREATE INDEX "usage_event_user_kind_at_idx" ON "usage_event" USING btree ("user_id","kind","at");--> statement-breakpoint
CREATE INDEX "usage_event_trip_kind_idx" ON "usage_event" USING btree ("trip_id","kind");--> statement-breakpoint
CREATE INDEX "wish_item_user_idx" ON "wish_item" USING btree ("user_id");