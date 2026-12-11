import {
	Box,
	Button,
	Checkbox,
	Grid,
	Heading,
	HStack,
	Input,
	Select,
	Spinner,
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
import {
	useDeleteEmployeeAttendanceDayMutation,
	useGetTeamAttendanceQuery,
	useMarkAllEmployeesPresentMutation,
	useSaveEmployeeAttendanceDayMutation,
} from '../../api/apiStore'
import { getTranslatedApiErrorMessage } from '../../offline/getApiErrorMessage'
import {
	Employee,
	isEmployedOn,
	isExpectedAtWorkOn,
	LEAVE_REASONS,
	TeamAttendanceDay,
	todayBusinessDay,
	WEEKDAYS,
} from '../../shared/employee'
import { buildRoutePath } from '../../shared/routes'
import useCustomToast from '../common/CustomToast'
import { PAGE_COLORS } from '../SellingInvoice/constants'
import {
	DayForm,
	dayFormBody,
	dayFormFrom,
	daysOfMonth,
	formatMinutesAsHours,
	isDayFormSavable,
	MonthPicker,
	weekdayOf,
} from './EmployeeAttendance'

const styles = {
	layout: {
		gridTemplateColumns: { base: '1fr', xl: 'minmax(0, 26rem) minmax(0, 1fr)' },
		gap: 6,
		px: 4,
		alignItems: 'start',
	},
	dayCell: {
		minH: '3.5rem',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		borderRadius: 'md',
		p: 1.5,
		cursor: 'pointer',
		_hover: { bg: 'gray.50' },
	},
	weekdayHeader: {
		fontSize: 'xs',
		fontWeight: 700,
		color: PAGE_COLORS.muted,
		textAlign: 'center',
	},
	headerText: {
		textTransform: 'none',
		color: '#939596',
		fontSize: '0.625rem',
		fontWeight: 500,
		letterSpacing: 'normal',
		whiteSpace: 'nowrap',
	},
	selectIcon: { '& + div': { left: '0.5rem', right: 'auto' } },
} satisfies StylesObject

/** Same rule as the server's "All present": status (on leave / inactive) counts for today only. */
const isScheduledOn = (employee: Employee, date: string) =>
	isExpectedAtWorkOn(employee, date) &&
	isEmployedOn(employee, date) &&
	employee.workingDays.includes(weekdayOf(date))

/**
 * Recorded / expected for one calendar day, with the color the cell shows. Only scheduled people count,
 * so extra hours on someone's day off cannot hide a scheduled person who is missing.
 */
export const dayProgress = ({
	date,
	employees,
	recordedIds,
	today,
}: {
	date: string
	employees: Employee[]
	recordedIds: ReadonlySet<string> | ReadonlyMap<string, unknown>
	today: string
}) => {
	const scheduled = employees.filter(employee => isScheduledOn(employee, date))
	const expected = scheduled.length
	const recorded = scheduled.filter(employee =>
		recordedIds.has(employee.employeeId),
	).length
	const progress = (color: string) => ({ recorded, expected, color })

	if (date > today) return progress(PAGE_COLORS.muted)
	if (recorded >= expected) return progress(PAGE_COLORS.success)
	if (recorded > 0) return progress(PAGE_COLORS.warning)

	return progress(PAGE_COLORS.danger)
}

const AttendanceRow = ({
	employee,
	date,
	record,
}: {
	employee: Employee
	date: string
	record?: TeamAttendanceDay
}) => {
	const { t } = useTranslation()
	const navigate = useNavigate()
	const showToast = useCustomToast()
	const [form, setForm] = useState<DayForm>(() => dayFormFrom(record))
	const [saveDay, { isLoading: isSaving }] =
		useSaveEmployeeAttendanceDayMutation()
	const [deleteDay, { isLoading: isDeleting }] =
		useDeleteEmployeeAttendanceDayMutation()
	const isLeave = Boolean(form.leaveReason)
	const isChanged = JSON.stringify(form) !== JSON.stringify(dayFormFrom(record))
	const setField = (field: Partial<DayForm>) =>
		setForm(previous => ({ ...previous, ...field }))

	const run = async (action: () => Promise<unknown>) => {
		try {
			await action()
		} catch (error) {
			showToast({
				status: 'error',
				title: getTranslatedApiErrorMessage(
					error,
					t,
					t('employees.saveFailed'),
				),
			})
		}
	}

	const save = () =>
		run(() =>
			saveDay({
				employeeId: employee.employeeId,
				date,
				body: dayFormBody(form),
			}).unwrap(),
		)

	const clear = () =>
		run(() => deleteDay({ employeeId: employee.employeeId, date }).unwrap())

	return (
		<Tr>
			<Td>
				<Text
					fontWeight={600}
					cursor="pointer"
					onClick={() =>
						navigate(buildRoutePath.employeeById(employee.employeeId))
					}
				>
					{employee.name}
				</Text>
				{!employee.workingDays.includes(weekdayOf(date)) && (
					<Text fontSize="xs" color={PAGE_COLORS.muted}>
						{t('employees.attendance.dayOff')}
					</Text>
				)}
			</Td>
			<Td>
				<Select
					size="sm"
					sx={styles.selectIcon}
					value={form.leaveReason}
					onChange={event => setField({ leaveReason: event.target.value })}
				>
					<option value="">{t('employees.attendance.noLeave')}</option>
					{LEAVE_REASONS.map(reason => (
						<option key={reason} value={reason}>
							{t(`employees.leaveReasons.${reason}`)}
						</option>
					))}
				</Select>
			</Td>
			<Td>
				<Input
					size="sm"
					type="time"
					isDisabled={isLeave}
					value={form.clockIn}
					onChange={event => setField({ clockIn: event.target.value })}
				/>
			</Td>
			<Td>
				<Input
					size="sm"
					type="time"
					isDisabled={isLeave}
					value={form.clockOut}
					onChange={event => setField({ clockOut: event.target.value })}
				/>
			</Td>
			<Td>
				<Checkbox
					isDisabled={isLeave}
					isChecked={form.isWorked}
					onChange={event => setField({ isWorked: event.target.checked })}
					aria-label={t('employees.attendance.workedNoTimes')}
				/>
			</Td>
			<Td whiteSpace="nowrap">
				{record ? (
					<Text fontSize="sm">
						{t('employees.attendance.hoursShort', {
							hours: formatMinutesAsHours(record.regularMinutes),
						})}
						{record.overtimeMinutes > 0 && (
							<Text as="span" color={PAGE_COLORS.primary}>
								{' +'}
								{formatMinutesAsHours(record.overtimeMinutes)}
							</Text>
						)}
					</Text>
				) : (
					<Text fontSize="xs" color={PAGE_COLORS.danger}>
						{t('employees.attendance.notRecorded')}
					</Text>
				)}
			</Td>
			<Td>
				<HStack spacing={2}>
					<Button
						size="sm"
						colorScheme="blue"
						isLoading={isSaving}
						isDisabled={!isChanged || !isDayFormSavable(form)}
						onClick={save}
					>
						{t('common.save')}
					</Button>
					{record && (
						<Button
							size="sm"
							variant="ghost"
							isLoading={isDeleting}
							onClick={clear}
						>
							{t('employees.attendance.clearDay')}
						</Button>
					)}
				</HStack>
			</Td>
		</Tr>
	)
}

const DayPanel = ({
	date,
	employees,
	records,
}: {
	date: string
	employees: Employee[]
	records: Map<string, TeamAttendanceDay>
}) => {
	const { t, i18n } = useTranslation()
	const showToast = useCustomToast()
	const [markAllPresent, { isLoading: isMarking }] =
		useMarkAllEmployeesPresentMutation()
	const employed = employees.filter(employee => isEmployedOn(employee, date))
	const missingCount = employed.filter(
		employee =>
			isScheduledOn(employee, date) && !records.has(employee.employeeId),
	).length
	const isFuture = date > todayBusinessDay()

	const handleAllPresent = async () => {
		try {
			const { data } = await markAllPresent(date).unwrap()

			showToast({
				status: 'success',
				title: t('employees.attendance.allPresentDone', {
					count: data.length,
				}),
			})
		} catch (error) {
			showToast({
				status: 'error',
				title: getTranslatedApiErrorMessage(
					error,
					t,
					t('employees.saveFailed'),
				),
			})
		}
	}

	return (
		<Box>
			<HStack justify="space-between" flexWrap="wrap" gap={3} mb={3}>
				<Heading fontSize="md">
					{new Date(`${date}T00:00:00Z`).toLocaleDateString(i18n.language, {
						timeZone: 'UTC',
						weekday: 'long',
						day: 'numeric',
						month: 'long',
						year: 'numeric',
					})}
				</Heading>
				<Button
					size="sm"
					colorScheme="blue"
					variant="outline"
					isLoading={isMarking}
					isDisabled={isFuture || missingCount === 0}
					title={t('employees.attendance.allPresentHint')}
					onClick={handleAllPresent}
				>
					{t('employees.attendance.allPresent')}
				</Button>
			</HStack>
			{employed.length === 0 ? (
				<Text color={PAGE_COLORS.muted}>{t('employees.empty')}</Text>
			) : (
				<Box overflowX="auto">
					<Table size="sm">
						<Thead>
							<Tr>
								{[
									'employee',
									'leave',
									'clockIn',
									'clockOut',
									'worked',
									'hours',
								].map(column => (
									<Th key={column}>
										<Text sx={styles.headerText}>
											{t(`employees.attendance.${column}`)}
										</Text>
									</Th>
								))}
								<Th />
							</Tr>
						</Thead>
						<Tbody>
							{employed.map(employee => {
								const record = records.get(employee.employeeId)

								return (
									<AttendanceRow
										// a saved change re-reads the row, so the inputs start from the stored day
										key={`${employee.employeeId}-${date}-${JSON.stringify(dayFormFrom(record))}`}
										employee={employee}
										date={date}
										record={record}
									/>
								)
							})}
						</Tbody>
					</Table>
				</Box>
			)}
		</Box>
	)
}

/** Everyone's attendance: a month calendar, and the clicked day's rows to record in one place. */
const TeamAttendance = ({ employees }: { employees: Employee[] }) => {
	const { t } = useTranslation()
	const today = todayBusinessDay()
	const [month, setMonth] = useState(today.slice(0, 7))
	const [selectedDate, setSelectedDate] = useState<string>(today)
	const { data: days = [], isFetching } = useGetTeamAttendanceQuery(month)
	const recordsByDate = useMemo(() => {
		const byDate = new Map<string, Map<string, TeamAttendanceDay>>()

		for (const day of days) {
			const records = byDate.get(day.date) ?? new Map()

			records.set(day.employeeId, day)
			byDate.set(day.date, records)
		}

		return byDate
	}, [days])
	const monthDays = daysOfMonth(month)
	const leadingBlanks = WEEKDAYS.indexOf(weekdayOf(monthDays[0]))
	const isSelectedInMonth = selectedDate.startsWith(month)

	const changeMonth = (nextMonth: string) => {
		setMonth(nextMonth)
		setSelectedDate(today.startsWith(nextMonth) ? today : `${nextMonth}-01`)
	}

	return (
		<Grid sx={styles.layout}>
			<Box>
				<HStack align="flex-end" gap={3}>
					<MonthPicker month={month} onMonthChange={changeMonth} />
					{isFetching && <Spinner size="sm" mb={6} />}
				</HStack>
				<Grid templateColumns="repeat(7, minmax(0, 1fr))" gap={1.5}>
					{WEEKDAYS.map(weekday => (
						<Text key={weekday} sx={styles.weekdayHeader} noOfLines={1}>
							{t(`employees.days.${weekday}`)}
						</Text>
					))}
					{Array.from({ length: leadingBlanks }, (_, index) => (
						<Box key={`blank-${index}`} />
					))}
					{monthDays.map(date => {
						const { recorded, expected, color } = dayProgress({
							date,
							employees,
							recordedIds: recordsByDate.get(date) ?? new Map(),
							today,
						})
						const isSelected = date === selectedDate

						return (
							<Box
								key={date}
								sx={styles.dayCell}
								borderColor={isSelected ? PAGE_COLORS.primary : undefined}
								borderWidth={isSelected ? '2px' : undefined}
								onClick={() => setSelectedDate(date)}
							>
								<Text fontSize="sm" fontWeight={700}>
									{Number(date.slice(8))}
								</Text>
								{expected > 0 ? (
									<Text fontSize="xs" fontWeight={600} color={color}>
										{recorded}/{expected}
									</Text>
								) : (
									<Text fontSize="xs" color={PAGE_COLORS.muted}>
										{t('employees.attendance.dayOff')}
									</Text>
								)}
							</Box>
						)
					})}
				</Grid>
			</Box>
			{isSelectedInMonth ? (
				<DayPanel
					date={selectedDate}
					employees={employees}
					records={recordsByDate.get(selectedDate) ?? new Map()}
				/>
			) : (
				<Text color={PAGE_COLORS.muted}>
					{t('employees.attendance.pickDay')}
				</Text>
			)}
		</Grid>
	)
}

export default TeamAttendance
