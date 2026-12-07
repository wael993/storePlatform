import {
	Box,
	Button,
	Checkbox,
	FormControl,
	FormLabel,
	Grid,
	HStack,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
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
import {
	useDeleteEmployeeAttendanceDayMutation,
	useGetEmployeeAttendanceQuery,
	useSaveEmployeeAttendanceDayMutation,
} from '../../api/apiStore'
import { getTranslatedApiErrorMessage } from '../../offline/getApiErrorMessage'
import {
	AttendanceDay,
	LEAVE_REASONS,
	Weekday,
	WEEKDAYS,
} from '../../shared/employee'
import useCustomToast from '../common/CustomToast'
import { PAGE_COLORS } from '../SellingInvoice/constants'

const MINUTES_PER_HOUR = 60

const styles = {
	dayCell: {
		minH: '4.5rem',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		borderRadius: 'md',
		p: 2,
		cursor: 'pointer',
		_hover: { bg: 'gray.50' },
	},
	weekdayHeader: {
		fontSize: 'xs',
		fontWeight: 700,
		color: PAGE_COLORS.muted,
		textAlign: 'center',
	},
	selectIcon: {
		'& + div': {
			left: '0.75rem',
			right: 'auto',
		},
	},
} satisfies StylesObject

/** 480 → "8", 510 → "8:30". */
export const formatMinutesAsHours = (minutes: number): string => {
	const hours = Math.floor(minutes / MINUTES_PER_HOUR)
	const rest = minutes % MINUTES_PER_HOUR

	return rest === 0
		? String(hours)
		: `${hours}:${String(rest).padStart(2, '0')}`
}

/** Every day `YYYY-MM-DD` of a month `YYYY-MM` (calendar math, no time zone). */
export const daysOfMonth = (month: string): string[] => {
	const [year, monthNumber] = month.split('-').map(Number)
	const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()

	return Array.from(
		{ length: count },
		(_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
	)
}

export const weekdayOf = (day: string): Weekday =>
	WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

/** What the user typed for one day, before saving. */
export type DayForm = {
	clockIn: string
	clockOut: string
	isWorked: boolean
	leaveReason: string
}

export const dayFormFrom = (day?: AttendanceDay): DayForm => ({
	clockIn: day?.clockIn ?? '',
	clockOut: day?.clockOut ?? '',
	isWorked: day?.isWorked ?? false,
	leaveReason: day?.leaveReason ?? '',
})

/** Leave, or both times, or "worked" without times; one time alone is not a day. */
export const isDayFormSavable = (form: DayForm) => {
	if (form.leaveReason) return true
	if (Boolean(form.clockIn) !== Boolean(form.clockOut)) return false

	return Boolean(form.clockIn) || form.isWorked
}

export const dayFormBody = (form: DayForm) =>
	form.leaveReason
		? { leaveReason: form.leaveReason }
		: {
				clockIn: form.clockIn.slice(0, 5) || undefined,
				clockOut: form.clockOut.slice(0, 5) || undefined,
				isWorked: form.isWorked || Boolean(form.clockIn),
			}

type MonthProps = {
	employeeId: string
	month: string
	onMonthChange: (month: string) => void
}

const useMonthAttendance = (employeeId: string, month: string) =>
	useGetEmployeeAttendanceQuery({ employeeId, month }, { skip: !month })

export const MonthPicker = ({
	month,
	onMonthChange,
}: Pick<MonthProps, 'month' | 'onMonthChange'>) => {
	const { t } = useTranslation()

	return (
		<FormControl maxW="12rem" mb={4}>
			<FormLabel>{t('employees.attendance.month')}</FormLabel>
			<Input
				type="month"
				value={month}
				onChange={event => {
					if (event.target.value) onMonthChange(event.target.value)
				}}
			/>
		</FormControl>
	)
}

const DayEditor = ({
	employeeId,
	date,
	day,
	onClose,
}: {
	employeeId: string
	date: string
	day?: AttendanceDay
	onClose: () => void
}) => {
	const { t, i18n } = useTranslation()
	const showToast = useCustomToast()
	const [form, setForm] = useState(() => dayFormFrom(day))
	const { clockIn, clockOut, isWorked, leaveReason } = form
	const setField = (field: Partial<DayForm>) =>
		setForm(previous => ({ ...previous, ...field }))
	const [saveDay, { isLoading: isSaving }] =
		useSaveEmployeeAttendanceDayMutation()
	const [deleteDay, { isLoading: isDeleting }] =
		useDeleteEmployeeAttendanceDayMutation()
	const isLeave = Boolean(leaveReason)

	const fail = (error: unknown) =>
		showToast({
			status: 'error',
			title: getTranslatedApiErrorMessage(error, t, t('employees.saveFailed')),
		})

	const handleSave = async () => {
		try {
			await saveDay({
				employeeId,
				date,
				body: dayFormBody(form),
			}).unwrap()
			onClose()
		} catch (error) {
			fail(error)
		}
	}

	const handleClear = async () => {
		try {
			await deleteDay({ employeeId, date }).unwrap()
			onClose()
		} catch (error) {
			fail(error)
		}
	}

	return (
		<Modal isOpen onClose={onClose}>
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>
					{new Date(`${date}T00:00:00Z`).toLocaleDateString(i18n.language, {
						timeZone: 'UTC',
						weekday: 'long',
						day: 'numeric',
						month: 'long',
					})}
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody>
					<FormControl mb={3}>
						<FormLabel>{t('employees.attendance.leave')}</FormLabel>
						<Select
							sx={styles.selectIcon}
							value={leaveReason}
							onChange={event => setField({ leaveReason: event.target.value })}
						>
							<option value="">{t('employees.attendance.noLeave')}</option>
							{LEAVE_REASONS.map(reason => (
								<option key={reason} value={reason}>
									{t(`employees.leaveReasons.${reason}`)}
								</option>
							))}
						</Select>
					</FormControl>
					{!isLeave && (
						<>
							<HStack mb={3}>
								<FormControl>
									<FormLabel>{t('employees.attendance.clockIn')}</FormLabel>
									<Input
										type="time"
										value={clockIn}
										onChange={event =>
											setField({ clockIn: event.target.value })
										}
									/>
								</FormControl>
								<FormControl>
									<FormLabel>{t('employees.attendance.clockOut')}</FormLabel>
									<Input
										type="time"
										value={clockOut}
										onChange={event =>
											setField({ clockOut: event.target.value })
										}
									/>
								</FormControl>
							</HStack>
							<Checkbox
								isChecked={isWorked}
								onChange={event => setField({ isWorked: event.target.checked })}
							>
								{t('employees.attendance.workedNoTimes')}
							</Checkbox>
						</>
					)}
				</ModalBody>
				<ModalFooter gap={2}>
					{day && (
						<Button
							variant="outline"
							isLoading={isDeleting}
							onClick={handleClear}
						>
							{t('employees.attendance.clearDay')}
						</Button>
					)}
					<Button variant="ghost" onClick={onClose}>
						{t('common.cancel')}
					</Button>
					<Button
						colorScheme="blue"
						isLoading={isSaving}
						isDisabled={!isDayFormSavable(form)}
						onClick={handleSave}
					>
						{t('common.save')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

const DayCellContent = ({
	day,
	isWorkingDay,
}: {
	day?: AttendanceDay
	isWorkingDay: boolean
}) => {
	const { t } = useTranslation()

	if (day?.leaveReason) {
		return (
			<Text fontSize="xs" color={PAGE_COLORS.warning} fontWeight={600}>
				{t(`employees.leaveReasons.${day.leaveReason}`)}
			</Text>
		)
	}

	if (day && (day.regularMinutes > 0 || day.overtimeMinutes > 0)) {
		return (
			<>
				<Text fontSize="xs" fontWeight={600}>
					{t('employees.attendance.hoursShort', {
						hours: formatMinutesAsHours(day.regularMinutes),
					})}
				</Text>
				{day.overtimeMinutes > 0 && (
					<Text fontSize="xs" color={PAGE_COLORS.primary}>
						+
						{t('employees.attendance.hoursShort', {
							hours: formatMinutesAsHours(day.overtimeMinutes),
						})}
					</Text>
				)}
			</>
		)
	}

	if (!isWorkingDay) {
		return (
			<Text fontSize="xs" color={PAGE_COLORS.muted}>
				{t('employees.attendance.dayOff')}
			</Text>
		)
	}

	return null
}

/** Hand-entered month grid: click a day to set in/out, mark it worked, or set leave. */
export const EmployeeAttendanceTab = ({
	employeeId,
	month,
	onMonthChange,
	workingDays,
}: MonthProps & { workingDays: Weekday[] }) => {
	const { t } = useTranslation()
	const { data: days = [], isFetching } = useMonthAttendance(employeeId, month)
	const [editingDate, setEditingDate] = useState<string | null>(null)
	const dayByDate = useMemo(
		() => new Map(days.map(day => [day.date, day])),
		[days],
	)
	const monthDays = daysOfMonth(month)
	const leadingBlanks = WEEKDAYS.indexOf(weekdayOf(monthDays[0]))
	const totals = days.reduce(
		(sum, day) => ({
			regular: sum.regular + day.regularMinutes,
			overtime: sum.overtime + day.overtimeMinutes,
		}),
		{ regular: 0, overtime: 0 },
	)

	return (
		<Box>
			<HStack align="flex-end" gap={6} flexWrap="wrap">
				<MonthPicker month={month} onMonthChange={onMonthChange} />
				<Text mb={5} fontSize="sm">
					{t('employees.attendance.totalRegular')}:{' '}
					<b>{formatMinutesAsHours(totals.regular)}</b>
				</Text>
				<Text mb={5} fontSize="sm">
					{t('employees.attendance.totalOvertime')}:{' '}
					<b>{formatMinutesAsHours(totals.overtime)}</b>
				</Text>
				{isFetching && <Spinner size="sm" mb={5} />}
			</HStack>
			<Grid templateColumns="repeat(7, minmax(0, 1fr))" gap={2} maxW="56rem">
				{WEEKDAYS.map(weekday => (
					<Text key={weekday} sx={styles.weekdayHeader} noOfLines={1}>
						{t(`employees.days.${weekday}`)}
					</Text>
				))}
				{Array.from({ length: leadingBlanks }, (_, index) => (
					<Box key={`blank-${index}`} />
				))}
				{monthDays.map(date => (
					<Box
						key={date}
						sx={styles.dayCell}
						onClick={() => setEditingDate(date)}
					>
						<Text fontSize="sm" fontWeight={700}>
							{Number(date.slice(8))}
						</Text>
						<DayCellContent
							day={dayByDate.get(date)}
							isWorkingDay={workingDays.includes(weekdayOf(date))}
						/>
					</Box>
				))}
			</Grid>
			{editingDate && (
				<DayEditor
					key={editingDate}
					employeeId={employeeId}
					date={editingDate}
					day={dayByDate.get(editingDate)}
					onClose={() => setEditingDate(null)}
				/>
			)}
		</Box>
	)
}

/** The month's leave days. Leave is set on the Attendance grid; there is no request or approval. */
export const EmployeeLeaveTab = ({
	employeeId,
	month,
	onMonthChange,
}: MonthProps) => {
	const { t } = useTranslation()
	const { data: days = [] } = useMonthAttendance(employeeId, month)
	const leaveDays = days.filter(day => day.leaveReason)

	return (
		<Box>
			<MonthPicker month={month} onMonthChange={onMonthChange} />
			{leaveDays.length === 0 ? (
				<Text color={PAGE_COLORS.muted}>
					{t('employees.attendance.noLeaveDays')}
				</Text>
			) : (
				<Table size="sm" maxW="32rem">
					<Thead>
						<Tr>
							<Th>{t('employees.attendance.date')}</Th>
							<Th>{t('employees.attendance.reason')}</Th>
						</Tr>
					</Thead>
					<Tbody>
						{leaveDays.map(day => (
							<Tr key={day.date}>
								<Td>{day.date}</Td>
								<Td>{t(`employees.leaveReasons.${day.leaveReason}`)}</Td>
							</Tr>
						))}
					</Tbody>
				</Table>
			)}
		</Box>
	)
}
