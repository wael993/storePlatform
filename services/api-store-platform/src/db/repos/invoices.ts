import { and, asc, eq, isNull, notInArray, or, SQL, sql } from 'drizzle-orm'
import { newObjectId } from '../modelSchema'

import { DbTx, Executor, getDb, inTransaction, requireTenantId } from '..'
import { BusinessLogicError } from '../../middleware/errorHandler'
import { ERROR_CODES } from '../../shared/errorCodes'
import { InvoiceStatus } from '../../shared/globalEnums'
import {
	formatInvoiceNumber,
	InvoiceNumberPrefix,
	isPrefixedInvoiceNumber,
	parseInvoiceSequence,
} from '../../shared/invoiceNumbering'
import { BALANCE_EXCLUDED_INVOICE_STATUSES } from '../../shared/constants'
import {
	buyingInvoiceCurrencyAmounts,
	buyingInvoiceItems,
	buyingInvoices,
	invoiceCurrencyAmounts,
	invoiceItems,
	invoices,
	offlineSyncStates as sync,
} from '../schema'

/**
 * Postgres versions of the invoice-number and last-price helpers in
 * `api.controller.ts`. Same rules; the offline block is one atomic upsert
 * instead of read-then-write.
 *
 * Invoice numbers have no unique constraint yet (legacy duplicates exist, INV-NUM-1);
 * `allocateInvoiceNumber` serializes allocation per tenant and kind instead.
 */

type Kind = 'selling' | 'buying'

const tableOf = (kind: Kind) => (kind === 'selling' ? invoices : buyingInvoices)

/**
 * First step of an invoice edit transaction: locks the invoice row and fails
 * unless it is still the version the edit read (`updatedAt`). The edit reverses
 * the old lines as stock deltas, so two edits from the same snapshot would both
 * reverse them; the second one now waits here and is refused (EDIT-RACE).
 */
export const lockUnchangedInvoice = async (
	tx: DbTx,
	kind: Kind,
	tenantId: string,
	id: string,
	seenUpdatedAt: unknown,
): Promise<void> => {
	const table = tableOf(kind)
	const idColumn =
		kind === 'selling' ? invoices.invoiceId : buyingInvoices.buyingInvoiceId
	const [row] = await tx
		.select({ updatedAt: table.updatedAt })
		.from(table)
		.where(and(eq(table.tenantId, requireTenantId(tenantId)), eq(idColumn, id)))
		.for('update')
	const seen = new Date(seenUpdatedAt as string | Date).getTime()

	if (!row || row.updatedAt.getTime() !== seen) {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
			'This invoice changed meanwhile. Reload and try again.',
		)
	}
}

/** `resolveLatestInvoiceSequence`: highest parsed sequence + 1 (same JS parser). */
export const latestInvoiceSequence = async (
	tenantId: string,
	kind: Kind,
	db: Executor = getDb(),
) => {
	const table = tableOf(kind)
	const rows = await db
		.select({ invoiceNumber: table.invoiceNumber })
		.from(table)
		.where(eq(table.tenantId, requireTenantId(tenantId)))

	return (
		rows.reduce(
			(max, row) => Math.max(max, parseInvoiceSequence(row.invoiceNumber)),
			0,
		) + 1
	)
}

/**
 * `resolveNextInvoiceNumber` / buying variant: never below the floor, which offline
 * blocks and restores raise (a restore must not reissue numbers already printed).
 */
export const nextInvoiceSequence = async (
	tenantId: string,
	kind: Kind,
	db: Executor = getDb(),
) => {
	const latest = await latestInvoiceSequence(tenantId, kind, db)
	const [state] = await db
		.select({
			floor:
				kind === 'selling'
					? sync.minOnlineInvoiceNumber
					: sync.minOnlineBuyingInvoiceNumber,
		})
		.from(sync)
		.where(eq(sync.tenantId, requireTenantId(tenantId)))

	return Math.max(latest, state?.floor ?? 1)
}

/**
 * Per-tenant, per-kind transaction lock around every invoice-number decision:
 * online creates and offline block reservations wait for each other, so a
 * block can never cover a number an uncommitted online create already took.
 */
const lockInvoiceNumbers = (db: Executor, tenantId: string, kind: Kind) =>
	db.execute(
		sql`select pg_advisory_xact_lock(hashtext(${`invoice-number:${requireTenantId(tenantId)}:${kind}`}))`,
	)

/**
 * `allocateInvoiceNumberForCreate`: a client-prefixed number is used when free
 * (offline reserved blocks); otherwise the first free one from the next sequence.
 *
 * Call it inside the transaction that inserts the invoice: the advisory lock is
 * held until that transaction ends, so a parallel create in the same tenant waits
 * and then sees this number as taken (INV-NUM-1). Outside a transaction the lock
 * is released at once and nothing is protected.
 */
export const allocateInvoiceNumber = async (
	tenantId: string,
	prefix: InvoiceNumberPrefix,
	requestedNumber: string | undefined,
	db: Executor = getDb(),
): Promise<string> => {
	const kind: Kind = prefix === 'SI' ? 'selling' : 'buying'
	const table = tableOf(kind)

	await lockInvoiceNumbers(db, tenantId, kind)

	const taken = async (invoiceNumber: string) =>
		(
			await db
				.select({ id: table.id })
				.from(table)
				.where(
					and(
						eq(table.tenantId, requireTenantId(tenantId)),
						eq(table.invoiceNumber, invoiceNumber),
					),
				)
				.limit(1)
		).length > 0
	const requested = requestedNumber?.trim()

	if (
		requested &&
		isPrefixedInvoiceNumber(requested, prefix) &&
		!(await taken(requested))
	) {
		return requested
	}

	const sequence = await nextInvoiceSequence(tenantId, kind, db)

	for (let offset = 0; offset < 50; offset++) {
		const candidate = formatInvoiceNumber(prefix, sequence + offset)

		if (!(await taken(candidate))) return candidate
	}

	throw new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
		`Unable to allocate a unique ${prefix} invoice number.`,
	)
}

/**
 * `allocateOfflineInvoiceBlock` / buying variant: reserves [start, start + size - 1]
 * and raises the online floor past it, atomically (concurrent devices never overlap).
 */
export const allocateOfflineBlock = (
	tenantId: string,
	kind: Kind,
	blockSize: number,
): Promise<{ blockStart: number; blockEnd: number }> =>
	inTransaction(undefined, async db => {
		await lockInvoiceNumbers(db, tenantId, kind)

		return reserveOfflineBlock(db, tenantId, kind, blockSize)
	})

/**
 * Before a restore replaces the invoices: online numbers and offline blocks continue
 * after today's highest numbers, so none printed since the backup is issued again.
 * `offline_sync_states` is not backed up, so these floors survive the restore.
 */
export const raiseInvoiceNumberFloors = async (db: DbTx, tenantId: string) => {
	await lockInvoiceNumbers(db, tenantId, 'selling')
	await lockInvoiceNumbers(db, tenantId, 'buying')

	const selling = await latestInvoiceSequence(tenantId, 'selling', db)
	const buying = await latestInvoiceSequence(tenantId, 'buying', db)

	await db
		.insert(sync)
		.values({
			id: newObjectId(),
			tenantId: requireTenantId(tenantId),
			nextBlockStart: selling,
			minOnlineInvoiceNumber: selling,
			buyingNextBlockStart: buying,
			minOnlineBuyingInvoiceNumber: buying,
		})
		.onConflictDoUpdate({
			target: sync.tenantId,
			// greatest() ignores NULL: a tenant without blocks gets the floor as start
			set: {
				nextBlockStart: sql`greatest(${sync.nextBlockStart}, ${selling})`,
				minOnlineInvoiceNumber: sql`greatest(${sync.minOnlineInvoiceNumber}, ${selling})`,
				buyingNextBlockStart: sql`greatest(${sync.buyingNextBlockStart}, ${buying})`,
				minOnlineBuyingInvoiceNumber: sql`greatest(${sync.minOnlineBuyingInvoiceNumber}, ${buying})`,
			},
		})
}

const reserveOfflineBlock = async (
	db: DbTx,
	tenantId: string,
	kind: Kind,
	blockSize: number,
) => {
	const latest = await latestInvoiceSequence(tenantId, kind, db)
	const next =
		kind === 'selling' ? sync.nextBlockStart : sync.buyingNextBlockStart
	const floor =
		kind === 'selling'
			? sync.minOnlineInvoiceNumber
			: sync.minOnlineBuyingInvoiceNumber
	const nextKey = kind === 'selling' ? 'nextBlockStart' : 'buyingNextBlockStart'
	const floorKey =
		kind === 'selling'
			? 'minOnlineInvoiceNumber'
			: 'minOnlineBuyingInvoiceNumber'
	// online sales since the last block used numbers from its old start: skip past them
	const after = sql`greatest(coalesce(${next}, ${latest}), ${latest}) + ${blockSize}`
	const [row] = await db
		.insert(sync)
		.values({
			id: newObjectId(),
			tenantId: requireTenantId(tenantId),
			[nextKey]: latest + blockSize,
			[floorKey]: latest + blockSize,
		})
		.onConflictDoUpdate({
			target: sync.tenantId,
			// greatest() ignores NULL, like $max on a missing field
			set: { [nextKey]: after, [floorKey]: sql`greatest(${floor}, ${after})` },
		})
		.returning({ nextBlockStart: next })
	const blockStart = Number(row.nextBlockStart) - blockSize

	return { blockStart, blockEnd: blockStart + blockSize - 1 }
}

/**
 * `resolveLastSellingPricesByProductId` / buying variant: newest posted
 * invoice's unit price per product. Like `$nin`, a missing status counts as
 * posted; like Mongo's descending sort, a missing issuedAt sorts last.
 */
export const lastUnitPricesByProduct = async (
	tenantId: string,
	kind: Kind,
	db: Executor = getDb(),
): Promise<Map<string, number>> => {
	const header = tableOf(kind)
	const items = kind === 'selling' ? invoiceItems : buyingInvoiceItems
	const link =
		kind === 'selling'
			? invoiceItems.invoiceRowId
			: buyingInvoiceItems.buyingInvoiceRowId
	const excluded = [
		InvoiceStatus.DRAFT,
		InvoiceStatus.CANCELLED,
		InvoiceStatus.VOID,
	]
	const rows = await db
		.selectDistinctOn([items.productId], {
			productId: items.productId,
			unitPrice: items.unitPrice,
		})
		.from(items)
		.innerJoin(header, eq(header.id, link))
		.where(
			and(
				eq(header.tenantId, requireTenantId(tenantId)),
				or(isNull(header.status), notInArray(header.status, excluded)),
			),
		)
		.orderBy(
			items.productId,
			sql`${header.issuedAt} desc nulls last`,
			asc(items.position),
		)
	const map = new Map<string, number>()

	for (const row of rows) {
		const price = Number(row.unitPrice)

		if (row.productId && Number.isFinite(price)) map.set(row.productId, price)
	}

	return map
}

/** What one party's invoices add up to, in the primary currency (amounts were snapshotted at create). */
export type PartyInvoiceTotals = { invoiced: number; paid: number }

type PartyTotalsRow = {
	party_id: string | null
	invoiced: string
	paid: string
}

// Only what differs per kind; both invoice tables and both amount tables share the other columns.
const PARTY_INVOICE_SOURCES = {
	selling: {
		invoices,
		partyId: invoices.customerId,
		amounts: invoiceCurrencyAmounts,
		amountsRowId: invoiceCurrencyAmounts.invoiceRowId,
	},
	buying: {
		invoices: buyingInvoices,
		partyId: buyingInvoices.supplierId,
		amounts: buyingInvoiceCurrencyAmounts,
		amountsRowId: buyingInvoiceCurrencyAmounts.buyingInvoiceRowId,
	},
}

/**
 * Invoiced and paid per customer (selling) or supplier (buying), summed in Postgres instead of
 * loading every invoice into Node (PERF-BAL-1). Same rules as `buildCustomerInvoiceSummary`:
 * excluded statuses skipped, a missing status counts as confirmed, and each invoice counts its
 * primary currency row, or its first row when none is flagged. `where` narrows the invoices
 * (the warehouse ACL). Invoices without a party are left out.
 */
export const sumPartyInvoiceTotals = async ({
	tenantId,
	kind,
	where,
}: {
	tenantId: string
	kind: keyof typeof PARTY_INVOICE_SOURCES
	where?: SQL
}): Promise<Map<string, PartyInvoiceTotals>> => {
	const {
		invoices: table,
		partyId,
		amounts,
		amountsRowId,
	} = PARTY_INVOICE_SOURCES[kind]
	const result = await getDb().execute<PartyTotalsRow>(sql`
		select ${partyId} as party_id,
			sum(chosen.amount) as invoiced,
			sum(chosen.paid_amount) as paid
		from ${table}
		join lateral (
			select ${amounts.amount} as amount, ${amounts.paidAmount} as paid_amount
			from ${amounts}
			where ${amountsRowId} = ${table.id}
			order by ${amounts.isPrimary} desc, ${amounts.position} asc
			limit 1
		) chosen on true
		where ${and(
			eq(table.tenantId, requireTenantId(tenantId)),
			notInArray(sql`coalesce(${table.status}, ${InvoiceStatus.CONFIRMED})`, [
				...BALANCE_EXCLUDED_INVOICE_STATUSES,
			]),
			where,
		)}
		group by ${partyId}
	`)
	const totals = new Map<string, PartyInvoiceTotals>()

	for (const row of result.rows) {
		if (!row.party_id) continue

		totals.set(row.party_id, {
			invoiced: Number(row.invoiced),
			paid: Number(row.paid),
		})
	}

	return totals
}
