import { businessDayKey } from 'store-domain'
import { config } from '../config'

export const EMPLOYEE_STATUSES = [
	'active',
	'inactive',
	'on_leave',
	'terminated',
] as const
export const EMPLOYMENT_TYPES = [
	'full_time',
	'part_time',
	'hourly',
	'other',
] as const
export const SALARY_TYPES = ['monthly', 'hourly'] as const
export const WEEKDAYS = [
	'sun',
	'mon',
	'tue',
	'wed',
	'thu',
	'fri',
	'sat',
] as const

export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number]
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]
export type SalaryType = (typeof SALARY_TYPES)[number]
export type Weekday = (typeof WEEKDAYS)[number]

export interface EmployeeSalary {
	salaryId: string
	type: SalaryType
	amount: number
	currencyId: string
	currencyName: string
	effectiveDate: string
	overtimeRate?: number
}

export const LEAVE_REASONS = ['sick', 'unpaid'] as const
export type LeaveReason = (typeof LEAVE_REASONS)[number]

/** One hand-entered day; hours come from the server (schedule snapshot taken on save). */
export interface AttendanceDay {
	date: string
	clockIn?: string | null
	clockOut?: string | null
	isWorked: boolean
	leaveReason?: LeaveReason | null
	scheduledStart?: string | null
	scheduledEnd?: string | null
	countEarlyAsOvertime: boolean
	regularMinutes: number
	overtimeMinutes: number
}

export type TeamAttendanceDay = AttendanceDay & { employeeId: string }

/** Employed on that business day: started, and not past the end date (same rule as the server). */
export const isEmployedOn = (employee: Employee, date: string) =>
	employee.startDate <= date && (!employee.endDate || date <= employee.endDate)

/** The status has no history: it says who is expected today, nothing about past days (same as the server). */
export const isExpectedAtWorkOn = (employee: Employee, date: string) =>
	date !== todayBusinessDay() ||
	(employee.status !== 'on_leave' && employee.status !== 'inactive')

/**
 * The salary currency's rate right now, sent with a payout in another currency. The server keeps it only
 * when an offline payout syncs later, so the payout keeps the rate of the day it was entered.
 */
export const payoutSalaryRate = ({
	employees,
	employeeId,
	currencyId,
	rates,
}: {
	employees: Employee[]
	employeeId: string
	currencyId: string
	rates: ReadonlyArray<{ currencyId: string; exchangeRate: number }>
}): number | undefined => {
	const salaryCurrencyId = employees.find(
		employee => employee.employeeId === employeeId,
	)?.balanceCurrencyId

	if (!salaryCurrencyId || salaryCurrencyId === currencyId) return undefined

	return rates.find(rate => rate.currencyId === salaryCurrencyId)?.exchangeRate
}

export interface Employee {
	employeeId: string
	name: string
	phone?: string
	address?: string
	status: EmployeeStatus
	employmentType: EmploymentType
	startDate: string
	endDate?: string
	workingDays: Weekday[]
	workStart?: string
	workEnd?: string
	/** In the salary currency, before `openingDate`. Positive = we owe him. */
	openingAmount: number
	openingDate: string
	countEarlyAsOvertime: boolean
	salaries: EmployeeSalary[]
	currentSalary?: EmployeeSalary
	/** In the salary currency. Positive = we owe him; null = no salary, or hours not recorded. */
	balance: number | null
	balanceCurrencyId?: string
	isHoursNotRecorded: boolean
	/** A payout has no saved rates (broken data): no balance rather than a wrong one. */
	isBalanceUnavailable?: boolean
}

export type BalanceState =
	| 'weOwe'
	| 'settled'
	| 'heOwes'
	| 'hoursNotRecorded'
	| 'noSalary'
	| 'unavailable'

/** Circle state for the list and the header (docs/reference/employees.md). */
export const employeeBalanceState = (employee: Employee): BalanceState => {
	if (employee.isBalanceUnavailable) return 'unavailable'
	if (employee.balance === null) {
		return employee.isHoursNotRecorded ? 'hoursNotRecorded' : 'noSalary'
	}
	if (employee.balance > 0) return 'weOwe'
	if (employee.balance < 0) return 'heOwes'
	return 'settled'
}

export const defaultSalaryType = (
	employmentType: EmploymentType,
): SalaryType => (employmentType === 'hourly' ? 'hourly' : 'monthly')

export const isTerminated = (employee: Employee) =>
	employee.status === 'terminated'

/** Today's business day `YYYY-MM-DD` (docs/reference/business-day.md), not the device's day. */
export const todayBusinessDay = () =>
	businessDayKey(new Date(), config.businessTimeZone)
