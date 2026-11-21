/**
 * Fire the daily subscription lifecycle now (does not wait for the schedule).
 * npm run cron:subscription-lifecycle
 */
import { closeDb } from '../db'
import { runSubscriptionLifecycle } from '../cron/manageSubscriptions'

runSubscriptionLifecycle()
	.catch(error => {
		console.error(error)
		process.exitCode = 1
	})
	.finally(() => closeDb())
