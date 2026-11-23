import { businessDayEnd, businessDayStart } from 'store-domain'

const EXCLUDED_INVOICE_STATUSES = new Set([
	'draft',
	'cancelled',
	'void',
	'pending',
])

/** Offline mirror of the API's new-customer count: `fromDay`…`toDay` are business days in the shop's zone. */
export const countCreatedInRange = (
	createdAt: Array<string | undefined>,
	{
		fromDay,
		toDay,
		timeZone,
	}: { fromDay: string; toDay: string; timeZone: string },
) => {
	const start = businessDayStart(fromDay, timeZone).getTime()
	const end = businessDayEnd(toDay, timeZone).getTime()

	return createdAt.reduce((count, value) => {
		if (!value) return count
		const time = new Date(value).getTime()
		return time >= start && time <= end ? count + 1 : count
	}, 0)
}

export const countPostedInvoices = (statuses: Array<string | undefined>) =>
	statuses.filter(status => !EXCLUDED_INVOICE_STATUSES.has(status ?? '')).length

/** Missing cost is excluded, never treated as 0. `partial` means some qty had no cost. */
export const sumInventoryCost = (
	rows: Array<{ quantity?: number; averageCost?: number }>,
) => {
	let total = 0
	let partial = false

	for (const row of rows) {
		const quantity = Number(row.quantity ?? 0)
		if (!Number.isFinite(quantity) || quantity <= 0) continue
		if (row.averageCost == null || !Number.isFinite(row.averageCost)) {
			partial = true
			continue
		}
		total += quantity * row.averageCost
	}

	return { total, partial }
}
