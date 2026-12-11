import { BusinessLogicError } from '../../middleware/errorHandler'
import {
	currentSalary,
	WEEKDAYS,
	type EmployeeSalary,
	type Weekday,
} from '../../models/Employee'
import { ERROR_CODES } from '../../shared/errorCodes'
import {
	amountToPrimaryWithSnapshot,
	roundPrimaryAmount,
} from '../../shared/store-domain/primaryCost'

/** Balance and hours rules: docs/reference/employees.md. Pure, no DB. */

export const LEAVE_REASONS = ['sick', 'unpaid'] as const
export type LeaveReason = (typeof LEAVE_REASONS)[number]

export type AttendanceDay = {
	date: string
	clockIn?: string | null
	clockOut?: string | null
	isWorked: boolean
	leaveReason?: LeaveReason | null
	/** Snapshot of the schedule when the day was saved; empty on a non-working day. */
	scheduledStart?: string | null
	scheduledEnd?: string | null
	countEarlyAsOvertime: boolean
}

export type DayHours = { regularMinutes: number; overtimeMinutes: number }

/** An EMPLOYEE_COST daily action, reduced to what the balance needs. */
export type PayoutForBalance = {
	day: string
	amount: number
	currencyId: string
	exchangeRateToPrimary?: number | null
	salaryRateToPrimary?: number | null
}

export type EmployeeBalanceInput = {
	openingAmount: number
	openingDate: string
	startDate: string
	endDate?: string
	salaries: EmployeeSalary[]
	attendance: AttendanceDay[]
	payouts: PayoutForBalance[]
	/** Weekday list as saved on the employee now. */
	workingDays: readonly Weekday[]
	/** Today's business day `YYYY-MM-DD`. */
	today: string
}

export type EmployeeBalance = {
	/** null: no salary yet, or hourly with no recorded day. */
	balance: number | null
	currencyId?: string
	isHoursNotRecorded: boolean
}

const MINUTES_PER_HOUR = 60

export const clockToMinutes = (clock: string): number => {
	const [hours, minutes] = clock.split(':').map(Number)

	return hours * MINUTES_PER_HOUR + minutes
}

const overlapMinutes = (
	from: number,
	to: number,
	windowFrom: number,
	windowTo: number,
) => Math.max(0, Math.min(to, windowTo) - Math.max(from, windowFrom))

const scheduledMinutes = (day: AttendanceDay): number =>
	day.scheduledStart && day.scheduledEnd
		? clockToMinutes(day.scheduledEnd) - clockToMinutes(day.scheduledStart)
		: 0

/**
 * Regular = the part of in–out inside the scheduled start–end. Overtime = the part after the
 * scheduled end, plus the part before the start when early arrival counts. Non-working day: all overtime.
 */
export const attendanceDayHours = (day: AttendanceDay): DayHours => {
	if (day.leaveReason === 'unpaid') {
		return { regularMinutes: 0, overtimeMinutes: 0 }
	}

	if (day.leaveReason) {
		return { regularMinutes: scheduledMinutes(day), overtimeMinutes: 0 }
	}

	if (!day.clockIn || !day.clockOut) {
		return {
			regularMinutes: day.isWorked ? scheduledMinutes(day) : 0,
			overtimeMinutes: 0,
		}
	}

	const clockIn = clockToMinutes(day.clockIn)
	const clockOut = clockToMinutes(day.clockOut)

	if (!day.scheduledStart || !day.scheduledEnd) {
		return {
			regularMinutes: 0,
			overtimeMinutes: Math.max(0, clockOut - clockIn),
		}
	}

	const start = clockToMinutes(day.scheduledStart)
	const end = clockToMinutes(day.scheduledEnd)
	const afterEnd = Math.max(0, clockOut - Math.max(clockIn, end))
	const beforeStart = day.countEarlyAsOvertime
		? Math.max(0, Math.min(clockOut, start) - clockIn)
		: 0

	return {
		regularMinutes: overlapMinutes(clockIn, clockOut, start, end),
		overtimeMinutes: afterEnd + beforeStart,
	}
}

const isRecordedDay = (day: AttendanceDay) =>
	Boolean(day.leaveReason) || day.isWorked || Boolean(day.clockIn)

/** The employee's one salary currency (fixed on the first row). */
export const salaryCurrencyId = (
	salaries: EmployeeSalary[],
): string | undefined =>
	[...salaries].sort((left, right) =>
		left.effectiveDate.localeCompare(right.effectiveDate),
	)[0]?.currencyId

const monthOf = (day: string) => day.slice(0, 7)

const weekdayOf = (day: string): Weekday =>
	WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

export const lastDayOfMonth = (month: string): string => {
	const [year, monthNumber] = month.split('-').map(Number)
	const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()

	return `${month}-${String(days).padStart(2, '0')}`
}

/** Dates in the calendar month that fall on `workingDays`. */
const workingDatesInMonth = (
	month: string,
	workingDays: readonly Weekday[],
): string[] => {
	const count = Number(lastDayOfMonth(month).slice(8))
	const dates: string[] = []

	for (let day = 1; day <= count; day += 1) {
		const date = `${month}-${String(day).padStart(2, '0')}`

		if (workingDays.includes(weekdayOf(date))) dates.push(date)
	}

	return dates
}

const nextMonth = (month: string): string => {
	const [year, monthNumber] = month.split('-').map(Number)
	const next = new Date(Date.UTC(year, monthNumber, 1))

	return next.toISOString().slice(0, 7)
}

/** Months from the later of opening/start month to the earlier of today's/end month. */
export const countedMonths = (input: {
	openingDate: string
	startDate: string
	endDate?: string
	today: string
}): string[] => {
	const first = [monthOf(input.openingDate), monthOf(input.startDate)].sort()[1]
	const last = [
		monthOf(input.today),
		monthOf(input.endDate ?? input.today),
	].sort()[0]
	const months: string[] = []

	for (let month = first; month <= last; month = nextMonth(month)) {
		months.push(month)
	}

	return months
}

/**
 * Full month from the 1st, minus one share per unpaid working day already reached.
 * ponytail: the share uses the weekday list as it is now, so editing working days later
 * changes what an old unpaid day is worth. Snapshot that list on the attendance row to freeze it.
 */
const monthlyPayAfterUnpaidLeave = (
	month: string,
	amount: number,
	input: EmployeeBalanceInput,
	counted: AttendanceDay[],
): number => {
	const workingDates = workingDatesInMonth(month, input.workingDays)

	if (workingDates.length === 0) return amount

	const unpaidDays = new Set(
		counted
			.filter(
				day =>
					monthOf(day.date) === month &&
					day.leaveReason === 'unpaid' &&
					input.workingDays.includes(weekdayOf(day.date)),
			)
			.map(day => day.date),
	)

	return (
		(amount * (workingDates.length - unpaidDays.size)) / workingDates.length
	)
}

const hourlyDayEarned = (
	day: AttendanceDay,
	salaries: EmployeeSalary[],
): number => {
	const salary = currentSalary(salaries, day.date)

	if (salary?.type !== 'hourly') return 0

	const hours = attendanceDayHours(day)

	return (
		(hours.regularMinutes / MINUTES_PER_HOUR) * salary.amount +
		(hours.overtimeMinutes / MINUTES_PER_HOUR) * (salary.overtimeRate ?? 0)
	)
}

const monthEarned = (
	month: string,
	input: EmployeeBalanceInput,
	counted: AttendanceDay[],
): number => {
	const salary = currentSalary(input.salaries, lastDayOfMonth(month))

	if (!salary) return 0

	if (salary.type === 'monthly') {
		return monthlyPayAfterUnpaidLeave(month, salary.amount, input, counted)
	}

	return counted
		.filter(day => monthOf(day.date) === month)
		.reduce((sum, day) => sum + hourlyDayEarned(day, input.salaries), 0)
}

/** Payout in the salary currency, at the rates saved on the payout. */
export const payoutInSalaryCurrency = (
	payout: PayoutForBalance,
	currencyId: string,
): number => {
	if (payout.currencyId === currencyId) return payout.amount

	// every write stamps both rates; a row without them is broken data, never "paid nothing" or 1 : 1
	if (!payout.salaryRateToPrimary || !payout.exchangeRateToPrimary) {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_PAYOUT_NO_RATE,
			`Employee payout of ${payout.day} in ${payout.currencyId} has no saved rates`,
		)
	}

	const primary = amountToPrimaryWithSnapshot(
		payout.amount,
		payout.currencyId,
		payout.exchangeRateToPrimary,
		[],
	)

	return roundPrimaryAmount(primary * payout.salaryRateToPrimary)
}

/** opening + earned − payouts, in the salary currency. Positive = we owe him. */
export const employeeBalance = (
	input: EmployeeBalanceInput,
): EmployeeBalance => {
	const currencyId = salaryCurrencyId(input.salaries)
	const current = currentSalary(input.salaries, input.today)

	if (!currencyId || !current) {
		return { balance: null, currencyId, isHoursNotRecorded: false }
	}

	const counted = input.attendance.filter(
		day =>
			day.date >= input.openingDate &&
			day.date >= input.startDate &&
			day.date <= input.today &&
			(!input.endDate || day.date <= input.endDate),
	)

	const months = countedMonths(input)
	const hasEarnedMonthlyPay = months.some(
		month =>
			currentSalary(input.salaries, lastDayOfMonth(month))?.type === 'monthly',
	)

	// nothing to show yet only for pure hourly pay: an earlier monthly salary or an opening amount is a real debt
	if (
		current.type === 'hourly' &&
		!counted.some(isRecordedDay) &&
		!hasEarnedMonthlyPay &&
		input.openingAmount === 0
	) {
		return { balance: null, currencyId, isHoursNotRecorded: true }
	}

	const earned = months.reduce(
		(sum, month) => sum + monthEarned(month, input, counted),
		0,
	)
	const paid = input.payouts
		.filter(payout => payout.day >= input.openingDate)
		.reduce(
			(sum, payout) => sum + payoutInSalaryCurrency(payout, currencyId),
			0,
		)

	return {
		balance: roundPrimaryAmount(input.openingAmount + earned - paid),
		currencyId,
		isHoursNotRecorded: false,
	}
}
