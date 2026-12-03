import dayjs from 'dayjs'
import { businessDayKey } from 'store-domain'

import { config } from '../../config'
import { parseDateInputValue } from '../../shared/dateUtils'
import type { ActionsPeriod } from './constants'
import type { InvoiceTableRow } from './entryTableMappers'
import type {
	SellingInvoice,
	SellingInvoiceSortKey,
	SortDirection,
} from './types'

type PartyRow = { id: string; name: string }

/** Partners, then the entry's own party type, then the other. Same order as quick entries. */
export const buildEntryPartyOptions = (
	partners: Array<{ partnerId?: string; internalCode?: string; name?: string }>,
	first: PartyRow[],
	second: PartyRow[],
): DropdownOption[] => {
	const partnerOptions = partners
		.map(partner => ({
			value: partner.partnerId ?? partner.internalCode ?? '',
			label: partner.name ?? partner.internalCode ?? 'TBD',
		}))
		.filter(option => option.value)

	return [
		...partnerOptions,
		...first.map(party => ({ value: party.id, label: party.name })),
		...second.map(party => ({ value: party.id, label: party.name })),
	]
}

/** When the row happened, in ms: a period can span days, so time of day alone does not sort. */
export const getRowTimestamp = (row: InvoiceTableRow) =>
	row.kind === 'entry' || row.kind === 'transfer'
		? row.sortKey
		: (row.timestamp ?? 0)

/** The Type filter value (ACTION_TYPE_FILTER_OPTIONS) a row belongs to. */
const getRowActionType = (row: InvoiceTableRow): string => {
	if (row.kind === 'entry') return row.entrySubType

	return row.kind
}

/** Status only exists on invoices: it applies while no type, or an invoice type, is picked. */
export const typesAllowStatusFilter = (types: string[]) =>
	types.length === 0 ||
	types.some(type => type === 'selling' || type === 'buying')

/**
 * Type and Status filters (multi-select). Nothing picked = everything.
 * A status only exists on invoices, so a status pick hides entries and transfers;
 * a status left picked while only non-invoice types are picked is ignored (its menu is hidden).
 */
export const filterTableRows = (
	rows: InvoiceTableRow[],
	{ types, statuses }: { types: string[]; statuses: string[] },
) =>
	rows.filter(row => {
		if (types.length > 0 && !types.includes(getRowActionType(row))) {
			return false
		}
		if (statuses.length === 0 || !typesAllowStatusFilter(types)) return true

		return (
			row.kind !== 'entry' &&
			row.kind !== 'transfer' &&
			statuses.includes(row.status)
		)
	})

/** The business day (what the API calls today), not this device's day. */
export const businessToday = () =>
	parseDateInputValue(businessDayKey(new Date(), config.businessTimeZone))

/** From / To of a preset period, `today` being the business day. */
export const getPeriodRange = (
	period: Exclude<ActionsPeriod, 'custom'>,
	today: Date,
): { dateFrom: Date; dateTo: Date } => {
	if (period === 'currentMonth') {
		return { dateFrom: dayjs(today).startOf('month').toDate(), dateTo: today }
	}
	if (period === 'lastMonth') {
		const lastMonth = dayjs(today).subtract(1, 'month')

		return {
			dateFrom: lastMonth.startOf('month').toDate(),
			dateTo: lastMonth.endOf('month').startOf('day').toDate(),
		}
	}

	return { dateFrom: today, dateTo: today }
}

/**
 * List args for today's invoices, the same as the invoice table's default view, so a
 * call that only needs `nextInvoiceNumber` (tenant-wide, any filter returns it) shares
 * the table's request instead of downloading the whole history.
 */
export const todayInvoiceListParams = () => {
	const todayKey = businessDayKey(new Date(), config.businessTimeZone)

	return { issuedDateFrom: todayKey, issuedDateTo: todayKey }
}

const getRowSortNumber = (row: InvoiceTableRow) =>
	row.kind === 'entry' || row.kind === 'transfer'
		? row.sortKey
		: row.invoiceNumber

export const sortTableRows = (
	rows: InvoiceTableRow[],
	sortKey: SellingInvoiceSortKey,
	direction: SortDirection,
) => {
	const sorted = [...rows]

	sorted.sort((a, b) => {
		let comparison = 0

		if (sortKey === 'invoiceNumber') {
			comparison = getRowSortNumber(a) - getRowSortNumber(b)
		} else {
			comparison = getRowTimestamp(a) - getRowTimestamp(b)
		}

		return direction === 'asc' ? comparison : -comparison
	})

	return sorted
}

export const filterInvoices = (
	invoices: SellingInvoice[],
	searchText: string,
	statusFilter: string,
) => {
	const normalizedSearch = searchText.trim().toLowerCase()

	return invoices.filter(invoice => {
		const matchesStatus =
			statusFilter === 'all' || invoice.status === statusFilter

		if (!matchesStatus) return false

		if (!normalizedSearch) return true

		return (
			String(invoice.invoiceNumber).includes(normalizedSearch) ||
			invoice.customerName.toLowerCase().includes(normalizedSearch)
		)
	})
}
