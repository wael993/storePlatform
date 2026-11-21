/**
 * Fire the 03:00 snapshot now (does not wait for the schedule).
 * npm run cron:negative-quantity-snapshot
 */
import { ALL_TENANTS, closeDb } from '../db'
import { pgFind } from '../db/filterQuery'
import { runNegativeQuantitySnapshot } from '../cron/snapshotNegativeQuantity'
import { NegativeQuantitySnapshot } from '../models/NegativeQuantitySnapshot'

const run = async () => {
	await runNegativeQuantitySnapshot()

	const snapshots = await pgFind(
		NegativeQuantitySnapshot,
		ALL_TENANTS,
		{},
		{ select: 'tenantId type runAt count productIds' },
	)

	console.log('stored snapshots:', JSON.stringify(snapshots, null, 2))
}

run()
	.catch(error => {
		console.error(error)
		process.exitCode = 1
	})
	.finally(() => closeDb())
