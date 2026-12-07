import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

import EmployeeController from '../apis/employee/api.controller'
import { config } from '../config/config'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOne } from '../db/filterQuery'
import { Currency } from '../models/Currency'
import { DailyAction } from '../models/DailyAction'
import { Employee } from '../models/Employee'
import { businessDayKey } from '../shared/store-domain/businessDay'
import type { RequestContext } from '../shared/types'

// SEE checks are covered elsewhere; here only the writes matter
vi.mock('../shared/seePermissions', () => ({ ensureSeeIds: vi.fn() }))

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const setup = async (overrides: Record<string, unknown> = {}) => {
	const tenantId = `t-${randomUUID()}`
	const ctx = { tenantId, role: 'owner', userId: 'u-1' } as RequestContext
	const controller = new EmployeeController()

	for (const currencyId of ['usd', 'eur']) {
		await insertDoc(Currency, {
			_id: `${tenantId}-${currencyId}`,
			tenantId,
			currencyId,
			name: currencyId.toUpperCase(),
			createdBy: actor,
		})
	}

	const { employeeId } = await controller.postEmployee(ctx, {
		name: 'Sami Nour',
		employmentType: 'full_time',
		status: 'terminated',
		startDate: '2026-01-01',
		endDate: '2026-10-01',
		workingDays: ['sun', 'mon', 'tue', 'wed', 'thu'],
		workStart: '09:00',
		workEnd: '17:00',
		salary: { type: 'monthly', amount: 500, currencyId: 'usd' },
		...overrides,
	})

	return { tenantId, ctx, controller, employeeId }
}

describe.skipIf(!enabled)('employee writes (Postgres)', () => {
	afterAll(closeDb)

	it('clears fields that were set to undefined (reactivate, empty work hours)', async () => {
		const { tenantId, ctx, controller, employeeId } = await setup()

		await controller.patchEmployee(employeeId, ctx, {
			status: 'active',
			workStart: '',
		})

		const saved = await pgFindOne(Employee, tenantId, { employeeId })

		expect(saved.status).toBe('active')
		expect(saved.endDate).toBeUndefined()
		expect(saved.workStart).toBeUndefined()
		expect(saved.workEnd).toBe('17:00')
	})

	it('saves the first salary with the employee, effective on the start date', async () => {
		const { ctx, controller, employeeId } = await setup({ status: 'active' })
		const employee = await controller.getEmployee(employeeId, ctx)

		expect(employee.salaries).toHaveLength(1)
		expect(employee.salaries[0]).toMatchObject({
			amount: 500,
			currencyId: 'usd',
			effectiveDate: '2026-01-01',
		})

		expect(employee.openingAmount).toBe(0)
		expect(employee.balance).not.toBeNull()
	})

	it('refuses an employee without a salary', async () => {
		await expect(setup({ salary: undefined })).rejects.toThrow()
	})

	it('refuses a raise in another currency', async () => {
		const { ctx, controller, employeeId } = await setup()

		await expect(
			controller.postSalary(employeeId, ctx, {
				type: 'monthly',
				amount: 600,
				currencyId: 'eur',
				effectiveDate: '2026-06-01',
			}),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_SALARY_CURRENCY_FIXED' })
	})

	it('adds the opening amount to the balance', async () => {
		const { ctx, controller, employeeId } = await setup({ status: 'active' })
		const before = await controller.getEmployee(employeeId, ctx)
		const after = await controller.patchEmployee(employeeId, ctx, {
			openingAmount: -40,
		})

		expect(after.balance).toBe((before.balance ?? 0) - 40)
	})

	it('copies the schedule onto an attendance day, so a later schedule change keeps its hours', async () => {
		const { ctx, controller, employeeId } = await setup()

		// 2026-12-01 is a Tuesday, a working day
		const saved = await controller.putAttendanceDay(
			employeeId,
			'2026-12-01',
			ctx,
			{ clockIn: '09:00', clockOut: '18:00' },
		)

		expect(saved).toMatchObject({ regularMinutes: 480, overtimeMinutes: 60 })

		await controller.patchEmployee(employeeId, ctx, { workEnd: '18:00' })
		const { data } = await controller.getAttendance(employeeId, '2026-12', ctx)

		expect(data).toHaveLength(1)
		expect(data[0]).toMatchObject({
			scheduledEnd: '17:00',
			regularMinutes: 480,
			overtimeMinutes: 60,
		})
	})

	it('refuses a clock out before the clock in', async () => {
		const { ctx, controller, employeeId } = await setup()

		await expect(
			controller.putAttendanceDay(employeeId, '2026-12-01', ctx, {
				clockIn: '18:00',
				clockOut: '09:00',
			}),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_ATTENDANCE_CLOCK_ORDER' })
	})

	it('deletes an attendance day', async () => {
		const { ctx, controller, employeeId } = await setup()

		await controller.putAttendanceDay(employeeId, '2026-12-01', ctx, {
			isWorked: true,
		})

		await controller.deleteAttendanceDay(employeeId, '2026-12-01', ctx)
		const { data } = await controller.getAttendance(employeeId, '2026-12', ctx)

		expect(data).toEqual([])
	})

	it('marks everyone scheduled that day present, keeping recorded days and skipping days off', async () => {
		const { ctx, controller, employeeId } = await setup({
			status: 'active',
			endDate: undefined,
		})
		const { employeeId: worksTuesday } = await controller.postEmployee(ctx, {
			name: 'Rana',
			employmentType: 'full_time',
			startDate: '2026-01-01',
			workingDays: ['tue'],
			workStart: '08:00',
			workEnd: '16:00',
			salary: { type: 'monthly', amount: 400, currencyId: 'usd' },
		})

		await controller.postEmployee(ctx, {
			name: 'Omar',
			employmentType: 'full_time',
			startDate: '2026-01-01',
			workingDays: ['sat'],
			salary: { type: 'monthly', amount: 300, currencyId: 'usd' },
		})

		// 2026-12-01 is a Tuesday; Sami is already on sick leave that day
		await controller.putAttendanceDay(employeeId, '2026-12-01', ctx, {
			leaveReason: 'sick',
		})

		const { data: marked } = await controller.markAllPresent('2026-12-01', ctx)
		const { data: month } = await controller.getTeamAttendance('2026-12', ctx)

		expect(marked).toEqual([
			expect.objectContaining({
				employeeId: worksTuesday,
				isWorked: true,
				regularMinutes: 480,
			}),
		])

		expect(month).toHaveLength(2)
		expect(month.find(day => day.employeeId === employeeId)).toMatchObject({
			leaveReason: 'sick',
		})

		const { data: again } = await controller.markAllPresent('2026-12-01', ctx)

		expect(again).toEqual([])
	})

	it('leaves out employees on leave today, but not on past days (the status has no history)', async () => {
		const { ctx, controller, employeeId } = await setup({
			status: 'on_leave',
			endDate: undefined,
			workingDays: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
		})
		const today = businessDayKey(new Date(), config.businessTimeZone)

		const { data: todayMarked } = await controller.markAllPresent(today, ctx)
		const { data: pastMarked } = await controller.markAllPresent(
			'2026-12-01',
			ctx,
		)

		expect(todayMarked).toEqual([])
		expect(pastMarked).toEqual([expect.objectContaining({ employeeId })])
	})

	it('allows planned leave on a future day but no worked hours', async () => {
		const { ctx, controller, employeeId } = await setup({ status: 'active' })

		await expect(
			controller.putAttendanceDay(employeeId, '2999-01-01', ctx, {
				isWorked: true,
			}),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_ATTENDANCE_FUTURE_DAY' })

		await expect(
			controller.putAttendanceDay(employeeId, '2999-01-01', ctx, {
				leaveReason: 'unpaid',
			}),
		).resolves.toMatchObject({ leaveReason: 'unpaid', isWorked: false })
	})

	it('shows one employee with a broken payout as balance unavailable and still lists the others', async () => {
		const { tenantId, ctx, controller, employeeId } = await setup({
			status: 'active',
			endDate: undefined,
		})
		const { employeeId: other } = await controller.postEmployee(ctx, {
			name: 'Rana',
			employmentType: 'full_time',
			startDate: '2026-01-01',
			salary: { type: 'monthly', amount: 400, currencyId: 'usd' },
		})

		// a payout in another currency without its saved rates (never written by the app)
		await insertDoc(DailyAction, {
			tenantId,
			warehouseId: 'w-1',
			createdBy: actor,
			actionId: 'broken',
			entryType: 'EMPLOYEE_COST',
			employeeId,
			currencyId: 'eur',
			currencyName: 'EUR',
			singleUnitPrice: '100',
			// today: payouts before the opening date (the creation day) are not counted
			invoiceDate: new Date(),
		})

		const { data } = await controller.getEmployees(ctx)

		expect(data.find(item => item.employeeId === employeeId)).toMatchObject({
			balance: null,
			isBalanceUnavailable: true,
		})

		expect(data.find(item => item.employeeId === other)).toMatchObject({
			isBalanceUnavailable: false,
		})

		expect(data.find(item => item.employeeId === other)?.balance).not.toBeNull()
	})

	it('refuses to mark a future day present', async () => {
		const { ctx, controller } = await setup({ status: 'active' })

		await expect(
			controller.markAllPresent('2999-01-01', ctx),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_ATTENDANCE_FUTURE_DAY' })
	})
})
