import {
	Box,
	Button,
	Flex,
	Heading,
	Menu,
	MenuButton,
	MenuItemOption,
	MenuList,
	MenuOptionGroup,
	Spinner,
} from '@chakra-ui/react'
import { ChevronDownIcon } from '@chakra-ui/icons'
import dayjs from 'dayjs'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import {
	useGetDailyActionsQuery,
	useGetExpensesQuery,
} from '../../api/apiStore'
import { generateBreadcrumbs } from '../../shared/routes'
import CustomBreadcrumb from '../CustomBreadcrumb'
import PartyActivityTable from '../common/PartyActivityTable'
import { PERIOD_PRESETS } from '../SellingInvoice/constants'
import { businessToday, getPeriodRange } from '../SellingInvoice/utils'
import { EXPENSE_KIND } from './classificationKinds'

type PeriodPreset = (typeof PERIOD_PRESETS)[number]

const DEFAULT_PERIOD: PeriodPreset = 'currentMonth'

const styles = {
	wrapper: {
		width: '100%',
		flexDir: 'column',
		paddingBottom: '1rem',
	},
	title: {
		fontSize: '1.5rem',
		fontWeight: 700,
		marginTop: '0.4rem',
		marginBottom: { base: '1.5rem', md: '2rem' },
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
} satisfies StylesObject

/**
 * The entries of one expense type for a period (this month first), read-only: there is no "Move to …",
 * because moving an entry to another expense type would change past bookkeeping.
 */
const ExpenseTypeEntriesPage = () => {
	const { t } = useTranslation()
	const { id = '' } = useParams()
	const [period, setPeriod] = useState<PeriodPreset>(DEFAULT_PERIOD)

	const { data: expenses = [] } = useGetExpensesQuery()
	const expenseType = expenses.find(expense => expense.expenseId === id)
	// older entries stored the internal code instead of the id
	const expenseKeys = useMemo(
		() =>
			[id, expenseType?.internalCode].filter((key): key is string =>
				Boolean(key),
			),
		[id, expenseType?.internalCode],
	)

	const { dateFrom, dateTo } = getPeriodRange(period, businessToday())
	const { data: entries = [], isLoading } = useGetDailyActionsQuery({
		expense: expenseKeys,
		invoiceDateFrom: dayjs(dateFrom).format('YYYY-MM-DD'),
		invoiceDateTo: dayjs(dateTo).format('YYYY-MM-DD'),
	})

	const name = expenseType?.name ?? ''
	const breadCrumbItems = generateBreadcrumbs({ id, name })

	return (
		<Flex sx={styles.wrapper}>
			<Box paddingX="1rem">
				<CustomBreadcrumb
					marginTop="2rem"
					items={breadCrumbItems[EXPENSE_KIND.entryBreadcrumb]}
				/>
			</Box>

			<Flex
				paddingX="1rem"
				justify="space-between"
				align="center"
				gap={3}
				flexWrap="wrap"
			>
				<Heading sx={styles.title} variant={'h5'}>
					{name}
				</Heading>
				<Menu>
					<MenuButton
						as={Button}
						size="sm"
						variant="outline"
						rightIcon={<ChevronDownIcon />}
						fontWeight={600}
					>
						{t('components.sellingInvoices.filters.period')}:{' '}
						{t(`components.sellingInvoices.filters.periods.${period}`)}
					</MenuButton>
					<MenuList zIndex={2}>
						<MenuOptionGroup
							type="radio"
							value={period}
							onChange={value => setPeriod(value as PeriodPreset)}
						>
							{PERIOD_PRESETS.map(preset => (
								<MenuItemOption key={preset} value={preset}>
									{t(`components.sellingInvoices.filters.periods.${preset}`)}
								</MenuItemOption>
							))}
						</MenuOptionGroup>
					</MenuList>
				</Menu>
			</Flex>

			<Box paddingX="1rem">
				{isLoading ? (
					<Flex justify="center" py={10}>
						<Spinner />
					</Flex>
				) : (
					<PartyActivityTable
						party="expense"
						partyId={id}
						partyName={name}
						entries={entries}
					/>
				)}
			</Box>
		</Flex>
	)
}

export default ExpenseTypeEntriesPage
