-- Payouts are EMPLOYEE_COST daily actions now. An old payout row is not copied anywhere: what it means for
-- the balance (part of which month's salary) is the owner's call, set as the employee's opening amount
-- (docs/backlog/employees.md, ship-day steps). So refuse to drop while rows remain, instead of losing them.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "store"."employee_payouts") THEN
		RAISE EXCEPTION 'employee_payouts still has rows: set the opening amounts, then delete the rows (docs/backlog/employees.md)';
	END IF;
END $$;
--> statement-breakpoint
DROP TABLE "store"."employee_payouts" CASCADE;
