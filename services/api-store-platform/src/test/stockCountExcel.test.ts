import { describe, expect, it } from 'vitest'

import { generateStockCountExcel } from '../shared/files/excel'

describe('generateStockCountExcel', () => {
	it('writes stock now next to the expected count', () => {
		const sheet = generateStockCountExcel(
			[
				{
					name: 'Tea',
					barcode: '123',
					countedQuantity: 8,
					expectedQuantity: 10,
					currentQuantity: 9,
				},
			],
			'ar',
		).worksheets[0]

		expect(sheet.getRow(1).values).toEqual([
			undefined,
			'اسم المنتج',
			'الباركود',
			'العدد',
			'العدد المتوقع',
			'الرصيد الآن',
			'مطابق',
		])

		expect(sheet.getRow(2).values).toEqual([
			undefined,
			'Tea',
			'123',
			8,
			10,
			9,
			'لا',
		])
	})
})
