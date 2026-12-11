import { describe, expect, it } from 'vitest'
import {
	dayFormBody,
	formatMinutesAsHours,
	isDayFormSavable,
} from '../components/employee/EmployeeAttendance'
import { dayProgress } from '../components/employee/TeamAttendance'
import { filterDailyActionsByParams } from '../offline/dailyActionFilters'
import {
	Employee,
	employeeBalanceState,
	isEmployedOn,
	isExpectedAtWorkOn,
	payoutSalaryRate,
	todayBusinessDay,
} from '../shared/employee'

const employee = (overrides: Partial<Employee>): Employee => ({
	employeeId: 'e1',
	name: 'Sami',
	status: 'active',
	employmentType: 'full_time',
	startDate: '2025-01-15',
	workingDays: [],
	openingAmount: 0,
	openingDate: '2026-12-01',
	countEarlyAsOvertime: false,
	salaries: [],
	balance: 0,
	isHoursNotRecorded: false,
	...overrides,
})

describe('employee balance circle', () => {
	it('is red when we owe him, green when settled, orange when he owes us', () => {
		expect(employeeBalanceState(employee({ balance: 500 }))).toBe('weOwe')
		expect(employeeBalanceState(employee({ balance: 0 }))).toBe('settled')
		expect(employeeBalanceState(employee({ balance: -100 }))).toBe('heOwes')
	})

	it('shows hours not recorded for an hourly employee without a recorded day', () => {
		expect(
			employeeBalanceState(
				employee({ balance: null, isHoursNotRecorded: true }),
			),
		).toBe('hoursNotRecorded')
		expect(employeeBalanceState(employee({ balance: null }))).toBe('noSalary')
	})
})

describe('attendance hours', () => {
	it('writes whole hours plain and the rest as minutes', () => {
		expect(formatMinutesAsHours(480)).toBe('8')
		expect(formatMinutesAsHours(510)).toBe('8:30')
	})
})

describe('daily action employee filter', () => {
	it('keeps only the payouts of the given employee offline', () => {
		const actions = [
			{ actionId: 'a1', employeeId: 'e1' },
			{ actionId: 'a2', employeeId: 'e2' },
			{ actionId: 'a3' },
		] as Parameters<typeof filterDailyActionsByParams>[0]

		expect(
			filterDailyActionsByParams(actions, { employee: ['e1'] }).map(
				action => action.actionId,
			),
		).toEqual(['a1'])
	})
})

describe('attendance day form', () => {
	const form = { clockIn: '', clockOut: '', isWorked: false, leaveReason: '' }

	it('saves leave, both times, or worked without times, but not one time alone', () => {
		expect(isDayFormSavable({ ...form, leaveReason: 'sick' })).toBe(true)
		expect(isDayFormSavable({ ...form, isWorked: true })).toBe(true)
		expect(
			isDayFormSavable({ ...form, clockIn: '09:00', clockOut: '17:00' }),
		).toBe(true)
		expect(isDayFormSavable({ ...form, clockIn: '09:00' })).toBe(false)
		expect(isDayFormSavable(form)).toBe(false)
	})

	it('sends only the leave reason on a leave day', () => {
		expect(
			dayFormBody({ ...form, clockIn: '09:00', leaveReason: 'sick' }),
		).toEqual({ leaveReason: 'sick' })
	})
})

describe('team attendance', () => {
	it('lists an employee only between the start and the end date', () => {
		const leaver = employee({ startDate: '2026-11-10', endDate: '2026-12-15' })

		expect(isEmployedOn(leaver, '2026-11-09')).toBe(false)
		expect(isEmployedOn(leaver, '2026-12-15')).toBe(true)
		expect(isEmployedOn(leaver, '2026-12-16')).toBe(false)
	})

	it('counts an employee on leave as not expected today, but as expected on past days', () => {
		const onLeave = employee({ status: 'on_leave' })

		expect(isExpectedAtWorkOn(onLeave, todayBusinessDay())).toBe(false)
		expect(isExpectedAtWorkOn(onLeave, '2026-12-01')).toBe(true)
	})
})

describe('payout salary rate', () => {
	const employees = [employee({ balanceCurrencyId: 'eur' })]
	const rates = [
		{ currencyId: 'usd', exchangeRate: 1 },
		{ currencyId: 'eur', exchangeRate: 0.9 },
	]

	it('sends the salary currency rate with a payout in another currency', () => {
		expect(
			payoutSalaryRate({
				employees,
				employeeId: 'e1',
				currencyId: 'usd',
				rates,
			}),
		).toBe(0.9)
	})

	it('sends no rate when the payout is in the salary currency', () => {
		expect(
			payoutSalaryRate({
				employees,
				employeeId: 'e1',
				currencyId: 'eur',
				rates,
			}),
		).toBeUndefined()
	})
})

describe('team calendar day', () => {
	it('is not finished while a scheduled person is missing, even with extra hours from someone off that day', () => {
		// 2026-12-01 is a Tuesday: Sami works it, Rana is off and came in for extra hours
		const sami = employee({ employeeId: 'sami', workingDays: ['tue'] })
		const rana = employee({ employeeId: 'rana', workingDays: ['sat'] })

		expect(
			dayProgress({
				date: '2026-12-01',
				employees: [sami, rana],
				recordedIds: new Set(['rana']),
				today: '2026-12-05',
			}),
		).toMatchObject({ recorded: 0, expected: 1 })
	})
})
