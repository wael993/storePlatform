import { format, startOfMonth, subDays, subMonths } from 'date-fns'
import type {
	SalesProfitChartBucket,
	SellingInvoicesCharts,
} from '../../api/apiStore'
import type { SalesProfitChartId } from '../../shared/dashboardShell'

export const CHART_DAYS = 7
export const CHART_MONTHS = 12
export const CHART_CATEGORY_SLICES = 5

/** Category follows the picked range; month + 7-day charts share one request: 12 months up to the range end. */
export const salesProfitChartRange = ({
	chartId,
	dateFrom,
	dateTo,
}: {
	chartId: SalesProfitChartId
	dateFrom: Date
	dateTo: Date
}) =>
	chartId === 'salesByCategory'
		? { dateFrom, dateTo }
		: { dateFrom: startOfMonth(subMonths(dateTo, CHART_MONTHS - 1)), dateTo }

export interface SalesProfitPoint {
	date: Date
	sales: number
	profit: number
	profitReliable: boolean
}

/** One point per day/month ending at `end`; a day with no sales is 0, not missing. */
const pointsUpTo = (
	buckets: SalesProfitChartBucket[],
	{
		end,
		count,
		step,
		keyFormat,
	}: {
		end: Date
		count: number
		step: (date: Date, amount: number) => Date
		keyFormat: string
	},
): SalesProfitPoint[] => {
	const bucketByKey = new Map(buckets.map(bucket => [bucket.bucket, bucket]))

	return Array.from({ length: count }, (_, index) => {
		const date = step(end, count - 1 - index)
		const bucket = bucketByKey.get(format(date, keyFormat))

		return {
			date,
			sales: bucket?.sales ?? 0,
			profit: bucket?.profit ?? 0,
			profitReliable: bucket?.profitReliable ?? true,
		}
	})
}

export const dailySalesProfitPoints = (
	days: SalesProfitChartBucket[],
	end: Date,
) =>
	pointsUpTo(days, {
		end,
		count: CHART_DAYS,
		step: subDays,
		keyFormat: 'yyyy-MM-dd',
	})

export const monthlySalesPoints = (
	months: SalesProfitChartBucket[],
	end: Date,
) =>
	pointsUpTo(months, {
		end,
		count: CHART_MONTHS,
		step: subMonths,
		keyFormat: 'yyyy-MM',
	})

/** Biggest categories by name; the rest fold into one "Other" slice so the pie stays readable. */
export const categorySalesSlices = (
	categories: SellingInvoicesCharts['categories'],
	labels: { uncategorized: string; other: string },
): Array<{ name: string; value: number }> => {
	const shown = categories.slice(0, CHART_CATEGORY_SLICES).map(category => ({
		name: category.categoryId ? category.categoryName : labels.uncategorized,
		value: category.sales,
	}))
	const otherSales = categories
		.slice(CHART_CATEGORY_SLICES)
		.reduce((total, category) => total + category.sales, 0)

	return otherSales > 0
		? [...shown, { name: labels.other, value: otherSales }]
		: shown
}
