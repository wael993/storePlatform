import { describe, expect, it } from 'vitest'

import { mapDailyActionToEntryTableRow } from '../components/SellingInvoice/entryTableMappers'
import { DailyActionType } from '../shared/globalEnums'

type DailyActionInput = Parameters<typeof mapDailyActionToEntryTableRow>[0]

describe('mapDailyActionToEntryTableRow', () => {
	it('dates and sorts a back-dated receipt by its own day, not the day it was typed', () => {
		const backDated = '2026-11-10T07:15:00.000Z' // 10:15 in Amman
		const row = mapDailyActionToEntryTableRow({
			actionId: 'a-1',
			entryType: DailyActionType.RECEIPT_ENTRY,
			customerName: 'Rami',
			totalPrice: '5',
			invoiceDate: backDated,
			createdAt: '2026-11-24T09:00:00.000Z',
		} as DailyActionInput)

		expect(row?.sortKey).toBe(new Date(backDated).getTime())
		expect(row?.time).toBe('10:15 AM')
	})
})
