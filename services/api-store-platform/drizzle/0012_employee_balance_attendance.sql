CREATE TABLE "store"."employee_attendance" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"date" date NOT NULL,
	"clock_in" text,
	"clock_out" text,
	"is_worked" boolean DEFAULT false NOT NULL,
	"leave_reason" text,
	"scheduled_start" text,
	"scheduled_end" text,
	"count_early_as_overtime" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_attendance_tenant_id_employee_id_date_pk" PRIMARY KEY("tenant_id","employee_id","date")
);
--> statement-breakpoint
ALTER TABLE "store"."daily_actions" ADD COLUMN "salary_rate_to_primary" numeric;--> statement-breakpoint
ALTER TABLE "store"."employees" ADD COLUMN "opening_amount" numeric DEFAULT '0' NOT NULL;--> statement-breakpoint
-- Existing employees open on the first day of the business month this runs in (Asia/Amman, docs/reference/business-day.md).
ALTER TABLE "store"."employees" ADD COLUMN "opening_date" date;--> statement-breakpoint
UPDATE "store"."employees" SET "opening_date" = date_trunc('month', now() AT TIME ZONE 'Asia/Amman')::date WHERE "opening_date" IS NULL;--> statement-breakpoint
ALTER TABLE "store"."employees" ALTER COLUMN "opening_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "store"."employees" ADD COLUMN "count_early_as_overtime" boolean DEFAULT false NOT NULL;