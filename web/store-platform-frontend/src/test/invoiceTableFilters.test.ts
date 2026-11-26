import dayjs from 'dayjs'
import { businessDayKey } from 'store-domain'
import { describe, expect, it } from 'vitest'

import { config } from '../config'
import { parseDateInputValue } from '../shared/dateUtils'

import type { InvoiceTableRow } from '../components/SellingInvoice/entryTableMappers'
import {
	filterTableRows,
	getPeriodRange,
	sortTableRows,
	todayInvoiceListParams,
} from '../components/SellingInvoice/utils'

const invoice = (
	id: string,
	kind: 'selling' | 'buying',
	status: 'paid' | 'credit' | 'cancelled',
	timestamp = 0,
): InvoiceTableRow => ({
	kind,
	id,
	invoiceNumber: Number(id),
	time: '10:00 AM',
	timestamp,
	customerName: 'Rami',
	status,
	paymentType: 'cash',
	itemCount: 1,
	total: 10,
	paid: 10,
	due: 0,
})

const receipt: InvoiceTableRow = {
	kind: 'entry',
	entrySubType: 'receipt',
	id: 'e-1',
	sortKey: 0,
	time: '09:00 AM',
	entityName: 'Rami',
	amount: 5,
	currencyId: 'usd',
	currencyName: 'USD',
}

const transfer: InvoiceTableRow = {
	kind: 'transfer',
	id: 't-1',
	sortKey: 0,
	time: '08:00 AM',
	productSummary: 'Tea',
	customerLabel: 'Main → Shop',
	totalQuantity: 2,
	fromWarehouseName: 'Main',
	toWarehouseName: 'Shop',
	editable: false,
}

const rows = [
	invoice('1', 'selling', 'paid'),
	invoice('2', 'buying', 'credit'),
	invoice('3', 'selling', 'cancelled'),
	receipt,
	transfer,
]

const idsOf = (filtered: InvoiceTableRow[]) => filtered.map(row => row.id)

describe('filterTableRows', () => {
	it('shows every row when no type and no status is picked', () => {
		expect(filterTableRows(rows, { types: [], statuses: [] })).toHaveLength(5)
	})

	it('keeps every picked type, invoices and entries alike', () => {
		expect(
			idsOf(
				filterTableRows(rows, {
					types: ['buying', 'receipt', 'transfer'],
					statuses: [],
				}),
			),
		).toEqual(['2', 'e-1', 't-1'])
	})

	it('keeps every picked status and hides entries and transfers, which have none', () => {
		expect(
			idsOf(
				filterTableRows(rows, { types: [], statuses: ['paid', 'cancelled'] }),
			),
		).toEqual(['1', '3'])
	})

	it('ignores a status left picked once only non-invoice types are picked', () => {
		expect(
			idsOf(
				filterTableRows(rows, {
					types: ['receipt', 'transfer'],
					statuses: ['paid'],
				}),
			),
		).toEqual(['e-1', 't-1'])
	})

	it('applies type and status together', () => {
		expect(
			idsOf(
				filterTableRows(rows, { types: ['selling'], statuses: ['cancelled'] }),
			),
		).toEqual(['3'])
	})
})

describe('getPeriodRange', () => {
	const today = new Date(2026, 10, 24)

	it('is today alone for Today', () => {
		expect(getPeriodRange('today', today)).toEqual({
			dateFrom: today,
			dateTo: today,
		})
	})

	it('runs from the 1st to today for the current month', () => {
		expect(getPeriodRange('currentMonth', today)).toEqual({
			dateFrom: new Date(2026, 10, 1),
			dateTo: today,
		})
	})

	it('covers the whole previous month, across a year change too', () => {
		expect(getPeriodRange('lastMonth', today)).toEqual({
			dateFrom: new Date(2026, 9, 1),
			dateTo: new Date(2026, 9, 31),
		})
		expect(getPeriodRange('lastMonth', new Date(2027, 0, 15))).toEqual({
			dateFrom: new Date(2026, 11, 1),
			dateTo: new Date(2026, 11, 31),
		})
	})
})

describe('sortTableRows by time', () => {
	it('sorts by the full moment, so a later day wins over an earlier hour', () => {
		const yesterdayEvening = invoice(
			'1',
			'selling',
			'paid',
			new Date(2026, 10, 23, 20).getTime(),
		)
		const todayMorning = invoice(
			'2',
			'selling',
			'paid',
			new Date(2026, 10, 24, 8).getTime(),
		)

		expect(
			idsOf(sortTableRows([yesterdayEvening, todayMorning], 'time', 'desc')),
		).toEqual(['2', '1'])
	})
})

describe('todayInvoiceListParams', () => {
	it('matches the invoice table default view, so the next-number call shares its request', () => {
		// what InvoiceTableSection sends on first load: period "today", no search
		const today = parseDateInputValue(
			businessDayKey(new Date(), config.businessTimeZone),
		)
		const { dateFrom, dateTo } = getPeriodRange('today', today)

		expect(todayInvoiceListParams()).toEqual({
			issuedDateFrom: dayjs(dateFrom).format('YYYY-MM-DD'),
			issuedDateTo: dayjs(dateTo).format('YYYY-MM-DD'),
		})
	})
})
