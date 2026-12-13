CREATE TABLE "routing_rules" (
	"capability" text PRIMARY KEY NOT NULL,
	"strategy" text DEFAULT 'priority' NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"manual_provider_id" uuid,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_manual_provider_id_providers_id_fk" FOREIGN KEY ("manual_provider_id") REFERENCES "public"."providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;