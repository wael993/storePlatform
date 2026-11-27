import { describe, expect, it } from 'vitest'
import { splitPartyBalances } from 'store-domain'
import {
	countCreatedInRange,
	countPostedInvoices,
	sumInventoryCost,
} from '../components/dashboard/overviewKpis'

describe('splitPartyBalances', () => {
	it('puts supplier credit with money owed to us and customer credit with what we owe', () => {
		expect(
			splitPartyBalances(
				[
					{ totalReceivable: 10 },
					{ totalReceivable: -4 },
					{ totalReceivable: 0 },
				],
				[{ totalPayable: 7 }, { totalPayable: -3 }],
			),
		).toEqual({ owedToUs: 13, weOwe: 11 })
	})
})

describe('countCreatedInRange', () => {
	it('counts customers created inside the dashboard range', () => {
		expect(
			countCreatedInRange(
				['2026-10-02T10:00:00.000Z', '2026-09-01T10:00:00.000Z', undefined],
				{
					fromDay: '2026-10-01',
					toDay: '2026-10-13',
					timeZone: 'Asia/Amman',
				},
			),
		).toBe(1)
	})

	it('uses the business day, not the device clock', () => {
		// 00:30 on 1 Nov in Amman (UTC+3) is 21:30 UTC on 31 Oct; 00:30 on 1 Dec is still 30 Nov in UTC.
		expect(
			countCreatedInRange(
				['2026-10-31T21:30:00.000Z', '2026-11-30T21:30:00.000Z'],
				{
					fromDay: '2026-11-01',
					toDay: '2026-11-30',
					timeZone: 'Asia/Amman',
				},
			),
		).toBe(1)
	})
})

describe('countPostedInvoices', () => {
	it('skips draft, cancelled, void, and pending invoices', () => {
		expect(
			countPostedInvoices([
				'paid',
				'draft',
				'cancelled',
				'void',
				'pending',
				'confirmed',
			]),
		).toBe(2)
	})
})

describe('sumInventoryCost', () => {
	it('sums quantity times cost and marks missing cost as partial', () => {
		expect(
			sumInventoryCost([
				{ quantity: 2, averageCost: 10 },
				{ quantity: 4 },
				{ quantity: 0 },
			]),
		).toEqual({ total: 20, partial: true })
	})

	it('stays complete when every stocked row has a cost', () => {
		expect(
			sumInventoryCost([{ quantity: 0 }, { quantity: 3, averageCost: 5 }]),
		).toEqual({
			total: 15,
			partial: false,
		})
	})
})
