import {
	Accordion,
	AccordionButton,
	AccordionIcon,
	AccordionItem,
	AccordionPanel,
	Box,
	Flex,
	Grid,
	GridItem,
	Skeleton,
	Table,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import TableSort from '../common/CustomTableSort'
import {
	compareNumbersForSorting,
	compareStringsForSorting,
} from '../list/shared/utils'
import { SortOrder } from '../list/shared/globalEnums'
import { listStyles } from '../../shared/styles'
import { useBreakpoints } from '../../shared/hooks/useBreakpoints'
import { buildRoutePath } from '../../shared/routes'
import { compareBreakpoint, formatNumber } from '../../shared/utils'
import { Employee } from '../../shared/employee'
import { EmployeeBalanceCircle, EmployeeBalanceText } from './EmployeeBalance'

// Same look as the customers / suppliers list (CustomerListItem, CustomerListHeaderRow)
const COLUMN_WIDTHS_IN_REM = {
	name: 12,
	employmentType: 9,
	status: 8,
	startDate: 8,
	currentSalary: 10,
	balance: 10,
	stickyRight: 5,
}

type Column = Exclude<keyof typeof COLUMN_WIDTHS_IN_REM, 'stickyRight'>
type SortKey = 'name' | 'startDate' | 'balance'

const COLUMNS: Array<{ key: Column; sortKey?: SortKey }> = [
	{ key: 'name', sortKey: 'name' },
	{ key: 'employmentType' },
	{ key: 'status' },
	{ key: 'startDate', sortKey: 'startDate' },
	{ key: 'currentSalary' },
	{ key: 'balance', sortKey: 'balance' },
]

const styles = {
	tableHeader: { paddingY: '1rem', paddingX: '0.375rem' },
	tableHeaderText: {
		fontStyle: 'normal',
		textTransform: 'none',
		color: '#939596',
		fontSize: '0.625rem',
		fontWeight: 500,
		lineHeight: '1.2rem',
		letterSpacing: 'normal',
		whiteSpace: 'nowrap',
	},
	tableRow: { padding: 0, height: 0 },
	cellContentWrapper: {
		...listStyles.tableCell,
		height: '100%',
		width: '100%',
		alignItems: 'center',
		justifyContent: 'start',
	},
	text: { ...listStyles.tableCellText },
	stickyRight: {
		width: `${COLUMN_WIDTHS_IN_REM.stickyRight}rem`,
		position: 'sticky',
		right: 0,
		zIndex: 1,
	},
	mobileItem: {
		borderColor: '#EAEAEA',
		borderTop: 'none',
		_notLast: { borderBottom: '1px solid', borderBottomColor: '#EAEAEA' },
	},
	mobileButton: {
		width: '100%',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	mobileField: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'start',
	},
	mobileLabel: { fontSize: 'xs', color: '#929494' },
	mobileValue: {
		fontSize: 'sm',
		fontWeight: 'bold',
		textAlign: 'start',
		wordBreak: 'break-word',
	},
} satisfies StylesObject

const salaryLabel = (employee: Employee) => {
	const salary = employee.currentSalary

	if (!salary) return '—'

	return `${formatNumber(salary.amount) ?? salary.amount} ${salary.currencyName}`
}

const compareEmployees = (
	left: Employee,
	right: Employee,
	sortKey: SortKey,
	order: SortOrder | null,
) => {
	if (sortKey === 'name') {
		return compareStringsForSorting(left.name, right.name, order)
	}

	if (sortKey === 'startDate') {
		return compareStringsForSorting(left.startDate, right.startDate, order)
	}

	return compareNumbersForSorting(left.balance ?? 0, right.balance ?? 0, order)
}

const EmployeeMobileItem = ({ employee }: { employee: Employee }) => {
	const { t } = useTranslation()
	const navigate = useNavigate()
	const details: Array<{ label: string; value: string }> = [
		{
			label: t('employees.employmentType'),
			value: t(`employees.types.${employee.employmentType}`),
		},
		{
			label: t('employees.status'),
			value: t(`employees.statuses.${employee.status}`),
		},
		{ label: t('employees.startDate'), value: employee.startDate },
		{ label: t('employees.currentSalary'), value: salaryLabel(employee) },
	]

	return (
		<AccordionItem sx={styles.mobileItem}>
			<AccordionButton sx={styles.mobileButton}>
				<Flex alignItems="center" gap="6" flexGrow={1}>
					<Box sx={{ ...styles.mobileField, flex: 1 }}>
						<Text sx={styles.mobileLabel}>{t('employees.name')}</Text>
						<Text
							sx={styles.mobileValue}
							cursor="pointer"
							onClick={event => {
								event.stopPropagation()
								navigate(buildRoutePath.employeeById(employee.employeeId))
							}}
						>
							{employee.name}
						</Text>
					</Box>
					<Box sx={{ ...styles.mobileField, flex: 1 }}>
						<Text sx={styles.mobileLabel}>{t('employees.balance')}</Text>
						<Flex alignItems="center" gap={2}>
							<EmployeeBalanceText employee={employee} fontSize="sm" />
							<EmployeeBalanceCircle employee={employee} />
						</Flex>
					</Box>
				</Flex>
				<AccordionIcon minWidth="3rem" />
			</AccordionButton>
			<AccordionPanel>
				<Grid templateColumns="repeat(2, 1fr)" gap="6">
					{details.map(detail => (
						<GridItem key={detail.label} sx={styles.mobileField}>
							<Text sx={styles.mobileLabel}>{detail.label}</Text>
							<Text sx={styles.mobileValue}>{detail.value}</Text>
						</GridItem>
					))}
				</Grid>
			</AccordionPanel>
		</AccordionItem>
	)
}

const EmployeeRowCells = ({
	employee,
	isLoading,
	backgroundColor,
}: {
	employee: Employee
	isLoading: boolean
	backgroundColor: string
}) => {
	const { t } = useTranslation()
	const cells: Array<{ key: Column; content: React.ReactNode }> = [
		{
			key: 'name',
			content: (
				<Text sx={{ ...styles.text, fontWeight: 600 }}>{employee.name}</Text>
			),
		},
		{
			key: 'employmentType',
			content: (
				<Text sx={styles.text}>
					{t(`employees.types.${employee.employmentType}`)}
				</Text>
			),
		},
		{
			key: 'status',
			content: (
				<Text sx={styles.text}>
					{t(`employees.statuses.${employee.status}`)}
				</Text>
			),
		},
		{
			key: 'startDate',
			content: <Text sx={styles.text}>{employee.startDate}</Text>,
		},
		{
			key: 'currentSalary',
			content: <Text sx={styles.text}>{salaryLabel(employee)}</Text>,
		},
		{
			key: 'balance',
			content: <EmployeeBalanceText employee={employee} fontSize="sm" />,
		},
	]

	return (
		<>
			{cells.map(cell => (
				<Td key={cell.key} sx={styles.tableRow}>
					<Flex sx={styles.cellContentWrapper}>
						<Skeleton isLoaded={!isLoading}>{cell.content}</Skeleton>
					</Flex>
				</Td>
			))}
			<Td sx={{ ...styles.tableRow, ...styles.stickyRight, backgroundColor }}>
				<Flex sx={{ ...styles.cellContentWrapper, justifyContent: 'center' }}>
					<EmployeeBalanceCircle employee={employee} />
				</Flex>
			</Td>
		</>
	)
}

const EmployeeList = ({
	employees,
	isLoading,
}: {
	employees: Employee[]
	isLoading: boolean
}) => {
	const { t } = useTranslation()
	const navigate = useNavigate()
	const { isMobile } = compareBreakpoint(useBreakpoints())
	const [sortKey, setSortKey] = useState<SortKey | null>(null)
	const [sortOrder, setSortOrder] = useState<SortOrder | null>(null)
	const [hoveredHeader, setHoveredHeader] = useState<Column | null>(null)
	const [hoveredId, setHoveredId] = useState<string | null>(null)

	const sorted = useMemo(() => {
		if (!sortKey) return employees

		return [...employees].sort((left, right) =>
			compareEmployees(left, right, sortKey, sortOrder),
		)
	}, [employees, sortKey, sortOrder])

	if (isMobile) {
		return (
			<Accordion allowToggle>
				{sorted.map(employee => (
					<EmployeeMobileItem key={employee.employeeId} employee={employee} />
				))}
			</Accordion>
		)
	}

	const tableWidth = Object.values(COLUMN_WIDTHS_IN_REM).reduce(
		(sum, width) => sum + width,
		0,
	)

	return (
		<Box overflowX="auto" w="100%">
			<Table
				variant="simple"
				size="sm"
				layout="fixed"
				minWidth={`${tableWidth}rem`}
			>
				<Thead>
					<Tr background="#fff">
						{COLUMNS.map(column => (
							<Th
								key={column.key}
								sx={styles.tableHeader}
								width={`${COLUMN_WIDTHS_IN_REM[column.key]}rem`}
								onMouseEnter={() => setHoveredHeader(column.key)}
								onMouseLeave={() => setHoveredHeader(null)}
							>
								<Flex alignItems="center" sx={styles.tableHeaderText}>
									<Text sx={styles.tableHeaderText}>
										{t(`employees.${column.key}`)}
									</Text>
									{column.sortKey &&
										(hoveredHeader === column.key ||
											sortKey === column.sortKey) && (
											<Box marginInlineStart="0.5rem">
												<TableSort
													handleSort={order => {
														setSortKey(column.sortKey ?? null)
														setSortOrder(order)
													}}
													sortingOrder={
														sortKey === column.sortKey ? sortOrder : null
													}
												/>
											</Box>
										)}
								</Flex>
							</Th>
						))}
						<Th
							sx={{
								...styles.tableHeader,
								...styles.stickyRight,
								background: '#fff',
							}}
						/>
					</Tr>
				</Thead>
				<Tbody>
					{sorted.map(employee => {
						const backgroundColor =
							hoveredId === employee.employeeId ? '#F4F4F4' : '#FFFFFF'

						return (
							<Tr
								key={employee.employeeId}
								background={backgroundColor}
								cursor="pointer"
								onClick={() =>
									navigate(buildRoutePath.employeeById(employee.employeeId))
								}
								onMouseEnter={() => setHoveredId(employee.employeeId)}
								onMouseLeave={() => setHoveredId(null)}
							>
								<EmployeeRowCells
									employee={employee}
									isLoading={isLoading}
									backgroundColor={backgroundColor}
								/>
							</Tr>
						)
					})}
				</Tbody>
			</Table>
		</Box>
	)
}

export default EmployeeList
