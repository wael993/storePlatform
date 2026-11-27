import { Box, Button, ButtonGroup, Flex, Text } from '@chakra-ui/react'
import { format } from 'date-fns'
import type { EChartsOption } from 'echarts'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useGetSellingInvoicesQuery } from '../../api/apiStore'
import type { SalesProfitChartId } from '../../shared/dashboardShell'
import { useSee } from '../../shared/hooks/useSee'
import { SEE } from '../../shared/seeFlags'
import { formatNumber } from '../../shared/utils'
import EChartsHost from './EChartsHost'
import { KpiHint } from './kpiComponents'
import {
	CHART_DAY_OPTIONS,
	type ChartDayCount,
	categorySalesSlices,
	dailySalesProfitPoints,
	monthlySalesPoints,
	salesProfitChartRange,
	type SalesProfitPoint,
} from './salesProfitSeries'

const SALES_COLOR = '#2563EB'
const PROFIT_COLOR = '#16A34A'
// Distinct but muted hues so slices stay apart without looking loud; "Other" stays gray.
const CATEGORY_COLORS = [
	'#4A6FA5',
	'#5B9A8B',
	'#C9A15B',
	'#8E7CB8',
	'#C47F7A',
	'#A0AEC0',
] as const

// Up to this many days a point gets a dot and a weekday label; longer spans would crowd both.
const SHORT_DAY_SPAN = 7

const CHART_HEIGHT = { base: '20rem', md: '24rem' }

const chartCardStyles = {
	card: {
		position: 'relative',
		overflow: 'hidden',
		bg: 'white',
		border: '1px solid',
		borderColor: 'gray.200',
		borderRadius: '2xl',
		minW: 0,
		h: '100%',
		px: { base: 4, sm: 5 },
		py: { base: 4, sm: 5 },
		boxShadow: '0 8px 30px rgba(15, 23, 42, 0.06)',
	},
	title: {
		fontSize: { base: 'md', sm: 'lg' },
		fontWeight: 600,
		color: 'gray.800',
		lineHeight: '1.2',
		mb: 3,
		pe: 8,
	},
	dayCountButtons: {
		mb: 3,
	},
	placeholder: {
		h: CHART_HEIGHT,
		alignItems: 'center',
		justifyContent: 'center',
		color: 'gray.500',
		fontSize: 'sm',
	},
} satisfies StylesObject

const STATUS_KEYS = {
	loading: 'dashboard.kpi.loading',
	unavailable: 'dashboard.kpi.unavailable',
	error: 'dashboard.kpi.error',
} as const

const formatChartValue = (value: unknown) =>
	formatNumber(Number(value)) ?? String(value)

const tooltipBase = {
	backgroundColor: 'rgba(15, 23, 42, 0.95)',
	borderWidth: 0,
	textStyle: { color: '#FFFFFF', fontSize: 13 },
	valueFormatter: formatChartValue,
	// On narrow screens a tap near the edge would place the tooltip outside the clipped card.
	confine: true,
} satisfies EChartsOption['tooltip']

const valueAxis = {
	type: 'value',
	axisLine: { show: false },
	splitLine: { lineStyle: { color: '#E2E8F0' } },
	axisLabel: { color: '#64748B' },
} as const

const categoryAxis = (labels: string[]) =>
	({
		type: 'category',
		data: labels,
		axisLine: { lineStyle: { color: '#E2E8F0' } },
		axisLabel: { color: '#64748B' },
	}) as const

const buildSalesByCategoryOption = (
	slices: Array<{ name: string; value: number }>,
): EChartsOption => ({
	color: [...CATEGORY_COLORS],
	tooltip: { ...tooltipBase, trigger: 'item' },
	legend: {
		bottom: '4%',
		left: 'center',
		icon: 'circle',
		itemWidth: 9,
		itemHeight: 9,
		itemGap: 16,
		textStyle: { color: '#475569', fontSize: 12, fontWeight: 500 },
	},
	series: [
		{
			type: 'pie',
			radius: '70%',
			center: ['50%', '43%'],
			itemStyle: { borderRadius: 8, borderColor: '#FFFFFF', borderWidth: 4 },
			label: { show: false },
			labelLine: { show: false },
			emphasis: {
				scale: true,
				scaleSize: 6,
				label: {
					show: true,
					position: 'center',
					formatter: '{b}\n{d}%',
					fontSize: 16,
					fontWeight: 700,
					color: '#0F172A',
				},
			},
			data: slices,
		},
	],
})

const buildSalesByMonthOption = ({
	labels,
	sales,
	salesLabel,
}: {
	labels: string[]
	sales: number[]
	salesLabel: string
}): EChartsOption => ({
	tooltip: { ...tooltipBase, trigger: 'axis' },
	grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
	xAxis: categoryAxis(labels),
	yAxis: valueAxis,
	series: [
		{
			name: salesLabel,
			type: 'bar',
			barWidth: '48%',
			itemStyle: { borderRadius: [6, 6, 0, 0], color: SALES_COLOR },
			data: sales,
		},
	],
})

const buildDailySalesProfitOption = ({
	labels,
	points,
	salesLabel,
	profitLabel,
}: {
	labels: string[]
	points: SalesProfitPoint[]
	salesLabel: string
	profitLabel: string
}): EChartsOption => ({
	color: [SALES_COLOR, PROFIT_COLOR],
	tooltip: { ...tooltipBase, trigger: 'axis' },
	legend: {
		bottom: 0,
		icon: 'circle',
		itemWidth: 9,
		itemHeight: 9,
		textStyle: { color: '#475569', fontSize: 12, fontWeight: 500 },
	},
	grid: { left: 8, right: 16, top: 24, bottom: 36, containLabel: true },
	xAxis: { ...categoryAxis(labels), boundaryGap: false },
	yAxis: valueAxis,
	series: [
		{
			name: salesLabel,
			type: 'line',
			symbol: 'circle',
			symbolSize: 7,
			showSymbol: points.length <= SHORT_DAY_SPAN,
			lineStyle: { width: 3 },
			data: points.map(point => point.sales),
		},
		{
			name: profitLabel,
			type: 'line',
			symbol: 'circle',
			symbolSize: 7,
			showSymbol: points.length <= SHORT_DAY_SPAN,
			lineStyle: { width: 3 },
			data: points.map(point => point.profit),
		},
	],
})

const useSalesProfitCharts = (range: { dateFrom: Date; dateTo: Date }) => {
	const { canSee } = useSee()
	const allowed = canSee(SEE.sellingInvoicesSummary)
	const query = useGetSellingInvoicesQuery(
		{
			dateFrom: format(range.dateFrom, 'yyyy-MM-dd'),
			dateTo: format(range.dateTo, 'yyyy-MM-dd'),
			summaryOnly: true,
			includeCharts: true,
		},
		{ skip: !allowed, refetchOnMountOrArgChange: false },
	)
	const charts = query.data?.summary?.charts
	const isLoading =
		allowed && (query.isLoading || (query.isFetching && !query.data))

	let status: keyof typeof STATUS_KEYS | 'ready' = 'ready'
	if (!allowed) status = 'unavailable'
	else if (isLoading) status = 'loading'
	else if (query.isError) status = 'error'
	else if (!charts) status = 'unavailable'

	return { status, charts }
}

interface SalesProfitChartCardProps {
	chartId: SalesProfitChartId
	dateFrom: Date
	dateTo: Date
}

export const SalesProfitChartCard = ({
	chartId,
	dateFrom,
	dateTo,
}: SalesProfitChartCardProps) => {
	const { t, i18n } = useTranslation()
	const [dayCount, setDayCount] = useState<ChartDayCount>(CHART_DAY_OPTIONS[0])
	const isDailyChart = chartId === 'salesProfit7Days'
	const { status, charts } = useSalesProfitCharts(
		salesProfitChartRange({ chartId, dateFrom, dateTo }),
	)

	const chart = useMemo(() => {
		if (!charts) return null

		if (chartId === 'salesByCategory') {
			return {
				hasSales: charts.categories.length > 0,
				isProfitPartial: false,
				option: buildSalesByCategoryOption(
					categorySalesSlices(charts.categories, {
						uncategorized: t('dashboard.charts.uncategorized'),
						other: t('dashboard.charts.other'),
					}),
				),
			}
		}

		if (chartId === 'salesByMonth') {
			const points = monthlySalesPoints(charts.months, dateTo)
			const monthLabel = new Intl.DateTimeFormat(i18n.language, {
				month: 'short',
				year: '2-digit',
			})

			return {
				hasSales: charts.months.length > 0,
				isProfitPartial: false,
				option: buildSalesByMonthOption({
					labels: points.map(point => monthLabel.format(point.date)),
					sales: points.map(point => point.sales),
					salesLabel: t('dashboard.charts.series.sales'),
				}),
			}
		}

		const points = dailySalesProfitPoints(charts.days, dateTo, dayCount)
		const dayLabel = new Intl.DateTimeFormat(
			i18n.language,
			dayCount <= SHORT_DAY_SPAN
				? { weekday: 'short', day: 'numeric' }
				: { day: 'numeric', month: 'short' },
		)

		return {
			hasSales: points.some(point => point.sales !== 0),
			isProfitPartial: points.some(point => !point.profitReliable),
			option: buildDailySalesProfitOption({
				labels: points.map(point => dayLabel.format(point.date)),
				points,
				salesLabel: t('dashboard.charts.series.sales'),
				profitLabel: t('dashboard.charts.series.profit'),
			}),
		}
	}, [charts, chartId, dateTo, dayCount, i18n.language, t])

	const readPlaceholder = () => {
		if (status !== 'ready') return t(STATUS_KEYS[status])
		if (!chart?.hasSales) return t('dashboard.charts.noSales')
		return null
	}
	const placeholder = readPlaceholder()

	return (
		<Box sx={{ ...chartCardStyles.card }}>
			<KpiHint
				label={t(`dashboard.kpi.hints.${chartId}`, { count: dayCount })}
				uncertain={Boolean(chart?.isProfitPartial)}
			/>
			<Text sx={chartCardStyles.title}>
				{t(`dashboard.charts.${chartId}`, { count: dayCount })}
			</Text>
			{isDailyChart && (
				<ButtonGroup
					size="xs"
					isAttached
					variant="outline"
					sx={chartCardStyles.dayCountButtons}
				>
					{CHART_DAY_OPTIONS.map(option => (
						<Button
							key={option}
							onClick={() => setDayCount(option)}
							isActive={option === dayCount}
							aria-pressed={option === dayCount}
						>
							{t('dashboard.charts.dayCountOption', { count: option })}
						</Button>
					))}
				</ButtonGroup>
			)}
			{placeholder !== null || !chart ? (
				<Flex sx={chartCardStyles.placeholder}>{placeholder}</Flex>
			) : (
				<EChartsHost option={chart.option} height={CHART_HEIGHT} />
			)}
		</Box>
	)
}
