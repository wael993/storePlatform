import { DbTx, inTransaction } from '../../db'
import { insertDoc, saveDoc } from '../../db/docs'
import type { Doc } from '../../db/docRows'
import { pgFind, pgFindOne } from '../../db/filterQuery'
import {
	AttendanceRow,
	deleteAttendanceDay,
	insertMissingAttendanceDays,
	listAttendance,
	saveAttendanceDay,
} from '../../db/repos/employeeAttendance'
import { v4 as uuidv4 } from 'uuid'

import { config } from '../../config/config'
import { BusinessLogicError } from '../../middleware/errorHandler'
import { Currency } from '../../models/Currency'
import { DailyAction } from '../../models/DailyAction'
import {
	assertHourlySchedule,
	Employee,
	EmployeeBalanceView,
	EmployeeDto,
	EmployeeSalary,
	hasHourlyPay,
	IEmployee,
	isCalendarDate,
	isClockTime,
	parseBoolean,
	parseEmploymentType,
	parseOpeningAmount,
	parseOptionalClock,
	parseOptionalText,
	parseRequiredName,
	parseSalaryInput,
	parseStatus,
	parseWorkingDays,
	resolveEmploymentDates,
	toEmployeeDto,
	Weekday,
	WEEKDAYS,
} from '../../models/Employee'
import { ERROR_CODES, ErrorCodes } from '../../shared/errorCodes'
import logger from '../../shared/logger/logger'
import { getTenantContext } from '../../shared/tenant'
import { ensureSeeIds } from '../../shared/seePermissions'
import { SEE } from '../../shared/seeCatalog'
import { businessDayKey } from '../../shared/store-domain/businessDay'
import { DailyActionType } from '../../shared/globalEnums'
import { RequestContext } from '../../shared/types'
import {
	AttendanceDay,
	attendanceDayHours,
	DayHours,
	employeeBalance,
	lastDayOfMonth,
	LEAVE_REASONS,
	LeaveReason,
	PayoutForBalance,
	salaryCurrencyId,
} from './employeeBalance'

const businessError = (
	message: string,
	errorCode: ErrorCodes = ERROR_CODES.BUSINESS_LOGIC
		.GENERAL_BUSINESS_LOGIC_ERROR,
) => new BusinessLogicError(errorCode, message)

const parseOrThrow = <T>(run: () => T): T => {
	try {
		return run()
	} catch (error) {
		throw businessError(
			error instanceof Error ? error.message : 'Invalid input',
		)
	}
}

const actor = (requestContext: RequestContext) => ({
	_id: requestContext.userId ?? '',
	displayName:
		`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim() ||
		'Unknown',
	role: requestContext.user?.role ?? requestContext.role,
})

const withHours = (day: AttendanceRow): TeamAttendanceDayDto => ({
	...day,
	...attendanceDayHours(day),
})

/** One broken payout must not take the whole list down: that employee shows "balance unavailable". */
const balanceOrUnavailable = (
	employee: IEmployee,
	compute: () => EmployeeBalanceView,
): EmployeeBalanceView => {
	try {
		return compute()
	} catch (error) {
		if (
			!(error instanceof BusinessLogicError) ||
			error.errorCode !== ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_PAYOUT_NO_RATE
		) {
			throw error
		}

		logger.error('Employee balance unavailable', {
			employeeId: employee.employeeId,
			error: error.message,
		})

		return {
			balance: null,
			currencyId: salaryCurrencyId(employee.salaries),
			isHoursNotRecorded: false,
			isBalanceUnavailable: true,
		}
	}
}

const todayKey = () => businessDayKey(new Date(), config.businessTimeZone)

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const isLeaveReason = (value: unknown): value is LeaveReason =>
	typeof value === 'string' &&
	(LEAVE_REASONS as readonly string[]).includes(value)

/** Weekday of a business day `YYYY-MM-DD` (calendar math only, no time zone). */
const weekdayOf = (day: string): Weekday =>
	WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

type EmployeeCostRow = {
	employeeId?: string
	invoiceDate?: Date | string
	currencyId?: string
	singleUnitPrice?: string
	totalPrice?: string
	exchangeRateToPrimary?: number
	salaryRateToPrimary?: number
}

const toPayoutForBalance = (row: EmployeeCostRow): PayoutForBalance => {
	const amount = parseFloat(
		String(row.singleUnitPrice ?? row.totalPrice ?? '0').replace(/,/g, ''),
	)

	return {
		day: businessDayKey(
			new Date(row.invoiceDate ?? 0),
			config.businessTimeZone,
		),
		amount: Number.isFinite(amount) ? Math.abs(amount) : 0,
		currencyId: row.currencyId ?? '',
		exchangeRateToPrimary: row.exchangeRateToPrimary,
		salaryRateToPrimary: row.salaryRateToPrimary,
	}
}

export type AttendanceDayDto = AttendanceDay & DayHours

export type TeamAttendanceDayDto = AttendanceDayDto & { employeeId: string }

/** Employed on that business day: started, and not past the end date. */
const isEmployedOn = (employee: IEmployee, date: string) =>
	employee.startDate <= date && (!employee.endDate || date <= employee.endDate)

/**
 * "On leave" / "Inactive" are not expected at work today. The status has no history, so it says
 * nothing about past days: those go by start and end date only. Either can still be recorded by hand.
 */
const isExpectedAtWork = (employee: IEmployee, date: string) =>
	date !== todayKey() ||
	(employee.status !== 'on_leave' && employee.status !== 'inactive')

export default class EmployeeController {
	private async requireAccess(requestContext: RequestContext): Promise<string> {
		await ensureSeeIds(requestContext, [SEE.employees])

		return getTenantContext(requestContext).tenantId
	}

	private async findEmployee(
		tenantId: string,
		employeeId: string,
		tx?: DbTx,
	): Promise<IEmployee> {
		const employee = (await pgFindOne(
			Employee,
			tenantId,
			{ employeeId },
			tx ? { db: tx, lock: true } : {},
		)) as IEmployee | null

		if (!employee) {
			throw businessError('Employee not found')
		}

		return employee
	}

	/**
	 * One balance per employee, over every warehouse (not the user's warehouse access):
	 * the money is owed to the person, wherever it was paid out. Rules: docs/reference/employees.md.
	 */
	private async withBalances(
		tenantId: string,
		employees: IEmployee[],
	): Promise<EmployeeDto[]> {
		const employeeIds = employees.map(employee => employee.employeeId)
		const today = todayKey()
		const [attendance, costs] = await Promise.all([
			listAttendance({ tenantId, employeeIds, to: today }),
			employeeIds.length
				? (pgFind(DailyAction, tenantId, {
						entryType: DailyActionType.EMPLOYEE_COST,
						employeeId: { $in: employeeIds },
					}) as unknown as Promise<EmployeeCostRow[]>)
				: Promise.resolve([]),
		])

		return employees.map(employee => {
			const balance = balanceOrUnavailable(employee, () =>
				employeeBalance({
					openingAmount: Number(employee.openingAmount ?? 0),
					openingDate: employee.openingDate,
					startDate: employee.startDate,
					endDate: employee.endDate,
					salaries: employee.salaries,
					workingDays: employee.workingDays ?? [],
					attendance: attendance.filter(
						day => day.employeeId === employee.employeeId,
					),
					payouts: costs
						.filter(cost => cost.employeeId === employee.employeeId)
						.map(toPayoutForBalance),
					today,
				}),
			)

			return toEmployeeDto(employee, balance, today)
		})
	}

	private async toDto(tenantId: string, employee: IEmployee) {
		const [dto] = await this.withBalances(tenantId, [employee])

		return dto
	}

	/** Load (row lock) → change → save in one transaction: parallel edits cannot overwrite each other. */
	private async changeEmployee(
		tenantId: string,
		employeeId: string,
		requestContext: RequestContext,
		change: (employee: IEmployee) => Promise<void>,
	): Promise<EmployeeDto> {
		const saved = await inTransaction(undefined, async tx => {
			const employee = await this.findEmployee(tenantId, employeeId, tx)

			await change(employee)
			employee.updatedBy = { ...actor(requestContext), updatedAt: new Date() }
			await saveDoc(Employee, tenantId, employee as unknown as Doc, tx)

			return employee
		})

		return this.toDto(tenantId, saved)
	}

	private async currencyName(
		tenantId: string,
		currencyId: string,
	): Promise<string> {
		const currency = await pgFindOne(Currency, tenantId, { currencyId })

		if (!currency) {
			throw businessError('Currency not found')
		}

		return currency.name
	}

	private guardHourlySchedule(employee: IEmployee): void {
		if (!hasHourlyPay(employee.salaries, todayKey())) {
			return
		}

		try {
			assertHourlySchedule(employee.workStart, employee.workEnd)
		} catch (error) {
			throw businessError(
				error instanceof Error ? error.message : 'Invalid schedule',
				ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_HOURLY_NEEDS_SCHEDULE,
			)
		}
	}

	private async parseSalaryRow(
		tenantId: string,
		input: unknown,
	): Promise<EmployeeSalary> {
		const salary = parseOrThrow(() => parseSalaryInput(input))

		return {
			...salary,
			salaryId: uuidv4(),
			currencyName: await this.currencyName(tenantId, salary.currencyId),
		}
	}

	public async getEmployees(
		requestContext: RequestContext,
	): Promise<{ data: EmployeeDto[]; totalCount: number }> {
		const tenantId = await this.requireAccess(requestContext)
		const employees = (await pgFind(
			Employee,
			tenantId,
			{},
			{
				sort: {
					name: 1,
				},
			},
		)) as IEmployee[]
		const data = await this.withBalances(tenantId, employees)

		return { data, totalCount: data.length }
	}

	public async getEmployee(
		employeeId: string,
		requestContext: RequestContext,
	): Promise<EmployeeDto> {
		const tenantId = await this.requireAccess(requestContext)
		const employee = await this.findEmployee(tenantId, employeeId)

		return this.toDto(tenantId, employee)
	}

	/** The first salary comes with the employee; its effective date is the start date. */
	public async postEmployee(
		requestContext: RequestContext,
		body: Record<string, unknown>,
	): Promise<{ employeeId: string }> {
		const tenantId = await this.requireAccess(requestContext)

		await ensureSeeIds(requestContext, [SEE.employeesAdd])
		const today = todayKey()
		const name = parseOrThrow(() => parseRequiredName(body.name))
		const employmentType = parseOrThrow(() =>
			parseEmploymentType(body.employmentType),
		)
		const status = parseOrThrow(() => parseStatus(body.status, 'active'))
		const dates = parseOrThrow(() =>
			resolveEmploymentDates({
				status,
				startDate: body.startDate,
				endDate: body.endDate,
				today,
			}),
		)
		const workingDays = parseOrThrow(() => parseWorkingDays(body.workingDays))
		const workStart = parseOrThrow(() => parseOptionalClock(body.workStart))
		const workEnd = parseOrThrow(() => parseOptionalClock(body.workEnd))
		const salaryInput =
			body.salary && typeof body.salary === 'object'
				? { ...body.salary, effectiveDate: dates.startDate }
				: body.salary
		const salary = await this.parseSalaryRow(tenantId, salaryInput)
		const employeeId = uuidv4()
		const created = actor(requestContext)
		const employee = {
			_id: employeeId,
			tenantId,
			employeeId,
			name,
			phone: parseOrThrow(() => parseOptionalText(body.phone)),
			address: parseOrThrow(() => parseOptionalText(body.address)),
			status,
			employmentType,
			startDate: dates.startDate,
			endDate: dates.endDate,
			workingDays,
			workStart,
			workEnd,
			openingAmount: 0,
			openingDate: today,
			countEarlyAsOvertime: false,
			salaries: [salary],
			createdBy: { ...created, createdAt: new Date() },
		}

		this.guardHourlySchedule(employee as unknown as IEmployee)
		await insertDoc(Employee, employee)

		return { employeeId }
	}

	public async patchEmployee(
		employeeId: string,
		requestContext: RequestContext,
		body: Record<string, unknown>,
	): Promise<EmployeeDto> {
		const tenantId = await this.requireAccess(requestContext)

		return this.changeEmployee(
			tenantId,
			employeeId,
			requestContext,
			async employee => {
				if (body.name !== undefined) {
					employee.name = parseOrThrow(() => parseRequiredName(body.name))
				}

				if (body.phone !== undefined) {
					employee.phone = parseOrThrow(() => parseOptionalText(body.phone))
				}

				if (body.address !== undefined) {
					employee.address = parseOrThrow(() => parseOptionalText(body.address))
				}

				if (body.employmentType !== undefined) {
					employee.employmentType = parseOrThrow(() =>
						parseEmploymentType(body.employmentType),
					)
				}

				if (body.workingDays !== undefined) {
					employee.workingDays = parseOrThrow(() =>
						parseWorkingDays(body.workingDays),
					)
				}

				if (body.workStart !== undefined) {
					employee.workStart = parseOrThrow(() =>
						parseOptionalClock(body.workStart),
					)
				}

				if (body.workEnd !== undefined) {
					employee.workEnd = parseOrThrow(() =>
						parseOptionalClock(body.workEnd),
					)
				}

				if (body.openingAmount !== undefined) {
					employee.openingAmount = parseOrThrow(() =>
						parseOpeningAmount(body.openingAmount),
					)
				}

				if (body.countEarlyAsOvertime !== undefined) {
					employee.countEarlyAsOvertime = parseOrThrow(() =>
						parseBoolean(body.countEarlyAsOvertime, 'countEarlyAsOvertime'),
					)
				}

				const status = parseOrThrow(() =>
					parseStatus(body.status, employee.status),
				)
				const dates = parseOrThrow(() =>
					resolveEmploymentDates({
						status,
						startDate:
							body.startDate !== undefined
								? body.startDate
								: employee.startDate,
						endDate:
							body.endDate !== undefined ? body.endDate : employee.endDate,
						today: todayKey(),
					}),
				)

				employee.status = status
				employee.startDate = dates.startDate
				employee.endDate = dates.endDate
				this.guardHourlySchedule(employee)
			},
		)
	}

	/** A raise is a new row; older months keep their amount. The currency never changes. */
	public async postSalary(
		employeeId: string,
		requestContext: RequestContext,
		body: Record<string, unknown>,
	): Promise<EmployeeDto> {
		const tenantId = await this.requireAccess(requestContext)

		return this.changeEmployee(
			tenantId,
			employeeId,
			requestContext,
			async employee => {
				const salary = await this.parseSalaryRow(tenantId, body)
				const fixedCurrencyId = salaryCurrencyId(employee.salaries)

				if (fixedCurrencyId && fixedCurrencyId !== salary.currencyId) {
					throw businessError(
						'Salary currency cannot change',
						ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_SALARY_CURRENCY_FIXED,
					)
				}

				employee.salaries.push(salary)
				this.guardHourlySchedule(employee)
			},
		)
	}

	private async listAllEmployees(tenantId: string): Promise<IEmployee[]> {
		return (await pgFind(Employee, tenantId, {})) as IEmployee[]
	}

	private parseMonth(month: unknown): string {
		if (typeof month !== 'string' || !MONTH_RE.test(month)) {
			throw businessError('month must be YYYY-MM')
		}

		return month
	}

	/** Every employee's recorded days of one month, for the team calendar. */
	public async getTeamAttendance(
		month: unknown,
		requestContext: RequestContext,
	): Promise<{ data: TeamAttendanceDayDto[] }> {
		const tenantId = await this.requireAccess(requestContext)
		const validMonth = this.parseMonth(month)
		const employees = await this.listAllEmployees(tenantId)
		const days = await listAttendance({
			tenantId,
			employeeIds: employees.map(employee => employee.employeeId),
			from: `${validMonth}-01`,
			to: lastDayOfMonth(validMonth),
		})

		return { data: days.map(withHours) }
	}

	/**
	 * Marks everyone employed and scheduled that day as worked per schedule, skipping anyone who
	 * already has a row (leave, times, or worked). Not for future days: that would pay hours ahead.
	 */
	public async markAllPresent(
		date: string,
		requestContext: RequestContext,
	): Promise<{ data: TeamAttendanceDayDto[] }> {
		const tenantId = await this.requireAccess(requestContext)

		if (!isCalendarDate(date)) {
			throw businessError('Invalid date')
		}

		if (date > todayKey()) {
			throw businessError(
				'Cannot mark a future day present',
				ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_ATTENDANCE_FUTURE_DAY,
			)
		}

		const scheduled = (await this.listAllEmployees(tenantId)).filter(
			employee =>
				isExpectedAtWork(employee, date) &&
				isEmployedOn(employee, date) &&
				employee.workingDays.includes(weekdayOf(date)),
		)
		const inserted = await insertMissingAttendanceDays(
			tenantId,
			scheduled.map(employee => ({
				...this.parseAttendanceDay(employee, date, { isWorked: true }),
				employeeId: employee.employeeId,
			})),
		)

		return { data: inserted.map(withHours) }
	}

	public async getAttendance(
		employeeId: string,
		month: unknown,
		requestContext: RequestContext,
	): Promise<{ data: AttendanceDayDto[] }> {
		const tenantId = await this.requireAccess(requestContext)
		const validMonth = this.parseMonth(month)

		await this.findEmployee(tenantId, employeeId)
		const days = await listAttendance({
			tenantId,
			employeeIds: [employeeId],
			from: `${validMonth}-01`,
			to: lastDayOfMonth(validMonth),
		})

		return {
			data: days.map(day => ({ ...day, ...attendanceDayHours(day) })),
		}
	}

	/**
	 * Saves one day. The schedule and the early-arrival choice are copied onto the day,
	 * so changing them later does not rewrite past hours.
	 */
	public async putAttendanceDay(
		employeeId: string,
		date: string,
		requestContext: RequestContext,
		body: Record<string, unknown>,
	): Promise<AttendanceDayDto> {
		const tenantId = await this.requireAccess(requestContext)

		if (!isCalendarDate(date)) {
			throw businessError('Invalid date')
		}

		const employee = await this.findEmployee(tenantId, employeeId)
		const day = this.parseAttendanceDay(employee, date, body)

		// leave can be planned ahead; hours cannot (they would be paid on that day unchecked)
		if (date > todayKey() && day.isWorked) {
			throw businessError(
				'Cannot record worked hours on a future day',
				ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_ATTENDANCE_FUTURE_DAY,
			)
		}

		await saveAttendanceDay(tenantId, { ...day, employeeId })

		return { ...day, ...attendanceDayHours(day) }
	}

	private parseAttendanceDay(
		employee: IEmployee,
		date: string,
		body: Record<string, unknown>,
	): AttendanceDay {
		const clockIn = parseOrThrow(() => parseOptionalClock(body.clockIn))
		const clockOut = parseOrThrow(() => parseOptionalClock(body.clockOut))
		const leaveReason =
			body.leaveReason === undefined ||
			body.leaveReason === null ||
			body.leaveReason === ''
				? null
				: body.leaveReason

		if (leaveReason !== null && !isLeaveReason(leaveReason)) {
			throw businessError('Invalid leave reason')
		}

		if (Boolean(clockIn) !== Boolean(clockOut)) {
			throw businessError('Set both clock in and clock out, or neither')
		}

		if (clockIn && clockOut && clockOut <= clockIn) {
			throw businessError(
				'Clock out must be after clock in',
				ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_ATTENDANCE_CLOCK_ORDER,
			)
		}

		const isWorkingDay = employee.workingDays.includes(weekdayOf(date))
		const hasSchedule =
			isWorkingDay &&
			isClockTime(employee.workStart) &&
			isClockTime(employee.workEnd)

		return {
			date,
			clockIn: leaveReason ? null : (clockIn ?? null),
			clockOut: leaveReason ? null : (clockOut ?? null),
			isWorked: !leaveReason && (body.isWorked === true || Boolean(clockIn)),
			leaveReason,
			scheduledStart: hasSchedule ? employee.workStart : null,
			scheduledEnd: hasSchedule ? employee.workEnd : null,
			countEarlyAsOvertime: Boolean(employee.countEarlyAsOvertime),
		}
	}

	public async deleteAttendanceDay(
		employeeId: string,
		date: string,
		requestContext: RequestContext,
	): Promise<{ deleted: true }> {
		const tenantId = await this.requireAccess(requestContext)

		if (!isCalendarDate(date)) {
			throw businessError('Invalid date')
		}

		await deleteAttendanceDay({ tenantId, employeeId, date })

		return { deleted: true }
	}
}
