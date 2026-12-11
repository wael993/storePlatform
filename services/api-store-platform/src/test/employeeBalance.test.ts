import { describe, expect, it } from 'vitest'

import {
	AttendanceDay,
	attendanceDayHours,
	countedMonths,
	employeeBalance,
	EmployeeBalanceInput,
	payoutInSalaryCurrency,
} from '../apis/employee/employeeBalance'
import type { EmployeeSalary, Weekday } from '../models/Employee'
import { roundPrimaryAmount } from '../shared/store-domain/primaryCost'

const monthly = (
	amount: number,
	effectiveDate: string,
	currencyId = 'usd',
): EmployeeSalary => ({
	salaryId: `s-${effectiveDate}`,
	type: 'monthly',
	amount,
	currencyId,
	currencyName: currencyId.toUpperCase(),
	effectiveDate,
})

const hourly = (
	amount: number,
	effectiveDate: string,
	overtimeRate?: number,
): EmployeeSalary => ({
	...monthly(amount, effectiveDate),
	type: 'hourly',
	overtimeRate,
})

const workDay = (overrides: Partial<AttendanceDay>): AttendanceDay => ({
	date: '2026-12-02',
	isWorked: true,
	scheduledStart: '09:00',
	scheduledEnd: '17:00',
	countEarlyAsOvertime: false,
	...overrides,
})

const balanceInput = (
	overrides: Partial<EmployeeBalanceInput>,
): EmployeeBalanceInput => ({
	openingAmount: 0,
	openingDate: '2026-12-01',
	startDate: '2025-01-15',
	salaries: [monthly(500, '2025-01-15')],
	attendance: [],
	payouts: [],
	workingDays: [],
	today: '2026-12-04',
	...overrides,
})

/** December 2026 has 23 of these days. */
const SUN_TO_THU: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu']

describe('attendance day hours', () => {
	it('counts 09:00–18:00 against a 09:00–17:00 schedule as 8 regular and 1 overtime hour', () => {
		expect(
			attendanceDayHours(workDay({ clockIn: '09:00', clockOut: '18:00' })),
		).toEqual({ regularMinutes: 480, overtimeMinutes: 60 })
	})

	it('counts an early hour as overtime only when the owner turned it on', () => {
		const early = { clockIn: '08:00', clockOut: '17:00' }

		expect(attendanceDayHours(workDay(early))).toEqual({
			regularMinutes: 480,
			overtimeMinutes: 0,
		})

		expect(
			attendanceDayHours(workDay({ ...early, countEarlyAsOvertime: true })),
		).toEqual({ regularMinutes: 480, overtimeMinutes: 60 })
	})

	it('pays a late arrival only inside the schedule and the time after the end as overtime', () => {
		expect(
			attendanceDayHours(workDay({ clockIn: '10:00', clockOut: '18:00' })),
		).toEqual({ regularMinutes: 420, overtimeMinutes: 60 })
	})

	it('uses the schedule for a worked day without times', () => {
		expect(attendanceDayHours(workDay({}))).toEqual({
			regularMinutes: 480,
			overtimeMinutes: 0,
		})
	})

	it('counts every hour on a non-working day as overtime', () => {
		expect(
			attendanceDayHours(
				workDay({
					scheduledStart: null,
					scheduledEnd: null,
					clockIn: '10:00',
					clockOut: '14:00',
				}),
			),
		).toEqual({ regularMinutes: 0, overtimeMinutes: 240 })
	})

	it('adds nothing for unpaid leave and the scheduled hours for sick leave', () => {
		expect(attendanceDayHours(workDay({ leaveReason: 'unpaid' }))).toEqual({
			regularMinutes: 0,
			overtimeMinutes: 0,
		})

		expect(attendanceDayHours(workDay({ leaveReason: 'sick' }))).toEqual({
			regularMinutes: 480,
			overtimeMinutes: 0,
		})
	})
})

describe('counted months', () => {
	it('starts at the later of opening and start month and stops at the end month', () => {
		expect(
			countedMonths({
				openingDate: '2026-12-01',
				startDate: '2025-01-15',
				endDate: '2027-02-10',
				today: '2027-04-01',
			}),
		).toEqual(['2026-12', '2027-01', '2027-02'])
	})

	it('counts nothing for a start date in a future month', () => {
		expect(
			countedMonths({
				openingDate: '2026-12-04',
				startDate: '2027-01-10',
				today: '2026-12-04',
			}),
		).toEqual([])
	})
})

describe('employee balance', () => {
	it('starts an existing employee at opening 0 plus the current month’s salary', () => {
		expect(employeeBalance(balanceInput({})).balance).toBe(500)
	})

	it('keeps the old amount before a raise and counts a mid-month raise for that whole month', () => {
		const input = balanceInput({
			salaries: [monthly(500, '2025-01-15'), monthly(600, '2027-01-15')],
			today: '2027-02-03',
		})

		expect(employeeBalance(input).balance).toBe(500 + 600 + 600)
	})

	it('lowers the balance by a payout in another currency at the rates saved on it', () => {
		const input = balanceInput({
			payouts: [
				{
					day: '2026-12-02',
					amount: 700000,
					currencyId: 'syp',
					exchangeRateToPrimary: 14000,
					salaryRateToPrimary: 1,
				},
			],
		})

		expect(employeeBalance(input).balance).toBe(450)
	})

	it('shows an advance as a negative balance', () => {
		const input = balanceInput({
			payouts: [{ day: '2026-12-10', amount: 600, currencyId: 'usd' }],
		})

		expect(employeeBalance(input).balance).toBe(-100)
	})

	it('ignores payouts before the opening date', () => {
		const input = balanceInput({
			payouts: [{ day: '2026-11-23', amount: 200, currencyId: 'usd' }],
		})

		expect(employeeBalance(input).balance).toBe(500)
	})

	it('adds the opening amount', () => {
		expect(employeeBalance(balanceInput({ openingAmount: -40 })).balance).toBe(
			460,
		)
	})

	it('shows no balance for an hourly employee until a day is recorded', () => {
		const input = balanceInput({ salaries: [hourly(10, '2025-01-15', 15)] })

		expect(employeeBalance(input)).toEqual({
			balance: null,
			currencyId: 'usd',
			isHoursNotRecorded: true,
		})
	})

	it('pays hourly regular and overtime hours at that day’s rates', () => {
		const input = balanceInput({
			salaries: [hourly(10, '2025-01-15', 15)],
			attendance: [workDay({ clockIn: '09:00', clockOut: '18:00' })],
		})

		expect(employeeBalance(input).balance).toBe(8 * 10 + 15)
	})

	it('adds nothing for overtime when the overtime rate is empty', () => {
		const input = balanceInput({
			salaries: [hourly(10, '2025-01-15')],
			attendance: [workDay({ clockIn: '09:00', clockOut: '18:00' })],
		})

		expect(employeeBalance(input).balance).toBe(80)
	})

	it('keeps a monthly salary whole for sick leave', () => {
		const input = balanceInput({
			workingDays: SUN_TO_THU,
			today: '2026-12-31',
			attendance: [workDay({ date: '2026-12-02', leaveReason: 'sick' })],
		})

		expect(employeeBalance(input).balance).toBe(500)
	})

	it('takes one share off a monthly salary for an unpaid working day', () => {
		// 2026-12-02 is a Wednesday, one of 23 Sun–Thu days in December 2026
		const input = balanceInput({
			workingDays: SUN_TO_THU,
			today: '2026-12-31',
			attendance: [workDay({ date: '2026-12-02', leaveReason: 'unpaid' })],
		})

		expect(employeeBalance(input).balance).toBe(
			roundPrimaryAmount((500 * 22) / 23),
		)
	})

	it('takes a week of unpaid working days off the monthly salary', () => {
		const week = [
			'2026-12-01',
			'2026-12-02',
			'2026-12-03',
			'2026-12-06',
			'2026-12-07',
		]
		const input = balanceInput({
			workingDays: SUN_TO_THU,
			today: '2026-12-31',
			attendance: week.map(date => workDay({ date, leaveReason: 'unpaid' })),
		})

		expect(employeeBalance(input).balance).toBe(
			roundPrimaryAmount((500 * 18) / 23),
		)
	})

	it('leaves the month whole when the unpaid day is not a working day', () => {
		// 2026-12-04 is a Friday
		const input = balanceInput({
			workingDays: SUN_TO_THU,
			today: '2026-12-31',
			attendance: [workDay({ date: '2026-12-04', leaveReason: 'unpaid' })],
		})

		expect(employeeBalance(input).balance).toBe(500)
	})

	it('leaves the month whole when no working days are set', () => {
		const input = balanceInput({
			attendance: [workDay({ leaveReason: 'unpaid' })],
		})

		expect(employeeBalance(input).balance).toBe(500)
	})

	it('waits until an unpaid day arrives before taking it off the month', () => {
		const input = balanceInput({
			workingDays: SUN_TO_THU,
			attendance: [workDay({ date: '2026-12-07', leaveReason: 'unpaid' })],
		})

		expect(employeeBalance(input).balance).toBe(500)
	})

	it('shows no balance without a salary', () => {
		expect(employeeBalance(balanceInput({ salaries: [] })).balance).toBeNull()
	})
})

describe('payout in salary currency', () => {
	it('refuses a payout in another currency without saved rates instead of counting it as nothing', () => {
		expect(() =>
			payoutInSalaryCurrency(
				{ day: '2026-12-02', amount: 5, currencyId: 'eur' },
				'usd',
			),
		).toThrow('has no saved rates')
	})

	it('converts at the rates saved on the payout', () => {
		// 700,000 SYP at 14,000 SYP = 1 primary, salary in the primary currency (rate 1) → 50
		expect(
			payoutInSalaryCurrency(
				{
					day: '2026-12-02',
					amount: 700_000,
					currencyId: 'syp',
					exchangeRateToPrimary: 14_000,
					salaryRateToPrimary: 1,
				},
				'usd',
			),
		).toBe(50)
	})
})

describe('salary corrections and pay type changes', () => {
	it('uses the later of two salaries saved for the same day', () => {
		const input = balanceInput({
			salaries: [monthly(500, '2026-12-01'), monthly(700, '2026-12-01')],
		})

		expect(employeeBalance(input).balance).toBe(700)
	})

	it('keeps monthly pay already earned after the switch to hourly with no day recorded', () => {
		const input = balanceInput({
			salaries: [monthly(500, '2025-01-15'), hourly(10, '2027-01-01')],
			today: '2027-01-05',
		})

		expect(employeeBalance(input)).toMatchObject({
			balance: 500,
			isHoursNotRecorded: false,
		})
	})
})
