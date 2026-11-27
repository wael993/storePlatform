CREATE TABLE "store"."stock_count_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"tenant_id" text NOT NULL,
	"created_by_id" text,
	"created_by_name" text,
	"created_by_role" text,
	"created_by_at" timestamp with time zone,
	"updated_by_id" text,
	"updated_by_name" text,
	"updated_by_role" text,
	"updated_by_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"count_id" text NOT NULL,
	"product_id" text NOT NULL,
	"expected_quantity" numeric NOT NULL,
	"counted_quantity" numeric NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store"."stock_counts" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"tenant_id" text NOT NULL,
	"created_by_id" text,
	"created_by_name" text,
	"created_by_role" text,
	"created_by_at" timestamp with time zone,
	"updated_by_id" text,
	"updated_by_name" text,
	"updated_by_role" text,
	"updated_by_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"count_id" text NOT NULL,
	"warehouse_id" text NOT NULL,
	"status" text NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "stock_count_lines_tenant_id_count_id_product_id_index" ON "store"."stock_count_lines" USING btree ("tenant_id","count_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_counts_tenant_id_count_id_index" ON "store"."stock_counts" USING btree ("tenant_id","count_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_counts_one_open_per_warehouse" ON "store"."stock_counts" USING btree ("tenant_id","warehouse_id") WHERE "store"."stock_counts"."status" = 'open';