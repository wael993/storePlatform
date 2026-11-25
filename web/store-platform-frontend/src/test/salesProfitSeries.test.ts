import { describe, expect, it } from 'vitest'
import {
	categorySalesSlices,
	dailySalesProfitPoints,
	monthlySalesPoints,
	salesProfitChartRange,
} from '../components/dashboard/salesProfitSeries'

const bucket = (key: string, sales: number, profitReliable = true) => ({
	bucket: key,
	sales,
	profit: sales / 2,
	profitReliable,
})

describe('sales and profit chart series', () => {
	it('shows seven days ending at the range end, with no-sale days as zero', () => {
		const points = dailySalesProfitPoints(
			[bucket('2026-11-16', 10), bucket('2026-11-22', 40, false)],
			new Date(2026, 10, 22),
			7,
		)

		expect(points.map(point => point.sales)).toEqual([10, 0, 0, 0, 0, 0, 40])
		expect(points.map(point => point.profitReliable)).toEqual([
			true,
			true,
			true,
			true,
			true,
			true,
			false,
		])
	})

	it('shows ninety days ending at the range end when ninety are picked', () => {
		const points = dailySalesProfitPoints(
			[bucket('2026-08-25', 3), bucket('2026-11-22', 9)],
			new Date(2026, 10, 22),
			90,
		)

		expect(points).toHaveLength(90)
		expect(points[0].sales).toBe(3)
		expect(points[89].sales).toBe(9)
	})

	it('shows twelve months ending at the range end month', () => {
		const points = monthlySalesPoints(
			[bucket('2025-12', 5), bucket('2026-11', 7)],
			new Date(2026, 10, 22),
		)

		expect(points).toHaveLength(12)
		expect(points[0].sales).toBe(5)
		expect(points[11].sales).toBe(7)
	})

	it('asks for twelve months for the month chart but the picked range for categories', () => {
		const dateFrom = new Date(2026, 10, 1)
		const dateTo = new Date(2026, 10, 22)

		expect(
			salesProfitChartRange({ chartId: 'salesByCategory', dateFrom, dateTo }),
		).toEqual({ dateFrom, dateTo })
		expect(
			salesProfitChartRange({ chartId: 'salesByMonth', dateFrom, dateTo })
				.dateFrom,
		).toEqual(new Date(2025, 11, 1))
	})

	it('folds categories beyond the top five into Other and names the uncategorized slice', () => {
		const slices = categorySalesSlices(
			[
				{ categoryId: 'a', categoryName: 'A', sales: 60 },
				{ categoryId: null, categoryName: '', sales: 50 },
				{ categoryId: 'c', categoryName: 'C', sales: 40 },
				{ categoryId: 'd', categoryName: 'D', sales: 30 },
				{ categoryId: 'e', categoryName: 'E', sales: 20 },
				{ categoryId: 'f', categoryName: 'F', sales: 7 },
				{ categoryId: 'g', categoryName: 'G', sales: 3 },
			],
			{ uncategorized: 'None', other: 'Other' },
		)

		expect(slices.map(slice => slice.name)).toEqual([
			'A',
			'None',
			'C',
			'D',
			'E',
			'Other',
		])
		expect(slices[5].value).toBe(10)
	})
})
