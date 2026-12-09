CREATE TABLE "weather_usage" (
	"trip_id" uuid NOT NULL,
	"used_on" date NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "weather_usage_trip_id_used_on_pk" PRIMARY KEY("trip_id","used_on")
);
--> statement-breakpoint
ALTER TABLE "weather_usage" ADD CONSTRAINT "weather_usage_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;