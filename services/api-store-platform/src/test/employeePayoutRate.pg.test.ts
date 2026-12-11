import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'

import ProductController from '../apis/api.controller'
import EmployeeController from '../apis/employee/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOneAndUpdate } from '../db/filterQuery'
import { Currency } from '../models/Currency'
import CurrencySettings from '../models/CurrencySettings'
import { Employee } from '../models/Employee'
import DocumentController from '../shared/documents/documentController'
import { DailyActionType } from '../shared/globalEnums'
import type { RequestContext } from '../shared/types'

// SEE checks are covered elsewhere; here only the saved rate matters
vi.mock('../shared/seePermissions', () => ({ ensureSeeIds: vi.fn() }))

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

type SalaryRateParams = {
	tenantId: string
	requestBody: DailyActionRequestBody
	isSyncReplay: boolean
	existing?: {
		currencyId?: string
		employeeId?: string
		salaryRateToPrimary?: number
	} | null
}

// the decision is private to the daily-action write; the full write needs warehouses and cash first
type WithSalaryRate = {
	employeeSalaryRate: (params: SalaryRateParams) => Promise<number | undefined>
}

const secondaryCurrencies = (eurRate: number) => [
	{ currencyId: 'eur', name: 'EUR', exchangeRate: eurRate },
	{ currencyId: 'syp', name: 'SYP', exchangeRate: 14_000 },
]

const setup = async () => {
	const tenantId = `t-${randomUUID()}`
	const ctx = { tenantId, role: 'owner', userId: 'u-1' } as RequestContext
	const employees = new EmployeeController()

	for (const currencyId of ['usd', 'eur', 'syp']) {
		await insertDoc(Currency, {
			_id: `${tenantId}-${currencyId}`,
			tenantId,
			currencyId,
			name: currencyId.toUpperCase(),
			createdBy: actor,
		})
	}

	await insertDoc(CurrencySettings, {
		tenantId,
		primaryCurrency: { currencyId: 'usd', name: 'USD' },
		secondaryCurrencies: secondaryCurrencies(0.9),
	})

	const addEmployee = async (name: string, currencyId: string) =>
		(
			await employees.postEmployee(ctx, {
				name,
				employmentType: 'full_time',
				startDate: '2026-01-01',
				salary: { type: 'monthly', amount: 500, currencyId },
			})
		).employeeId

	const salaryRate = (params: Omit<SalaryRateParams, 'tenantId'>) =>
		(
			new ProductController(
				{} as never,
				new DocumentController(),
			) as unknown as WithSalaryRate
		).employeeSalaryRate({ tenantId, ...params })

	const payout = (employeeId: string, currencyId: string) =>
		({
			entryType: DailyActionType.EMPLOYEE_COST,
			employeeId,
			currencyId,
			cashAccountType: 'daily_cash',
		}) as DailyActionRequestBody

	const changeEurRate = (eurRate: number) =>
		pgFindOneAndUpdate(
			CurrencySettings,
			tenantId,
			{ tenantId },
			{ $set: { secondaryCurrencies: secondaryCurrencies(eurRate) } },
		)

	return { tenantId, addEmployee, salaryRate, payout, changeEurRate }
}

describe.skipIf(!enabled)('employee payout salary rate (Postgres)', () => {
	afterAll(closeDb)

	it("saves the salary currency's rate only when the payout is in another currency", async () => {
		const { addEmployee, salaryRate, payout } = await setup()
		const sami = await addEmployee('Sami', 'eur')

		expect(
			await salaryRate({
				requestBody: payout(sami, 'syp'),
				isSyncReplay: false,
			}),
		).toBe(0.9)

		expect(
			await salaryRate({
				requestBody: payout(sami, 'eur'),
				isSyncReplay: false,
			}),
		).toBeUndefined()
	})

	it('refuses a payout to an employee without a salary, since it could never be valued later', async () => {
		const { tenantId, salaryRate, payout } = await setup()

		// employees from before the salary became required on Add employee
		await insertDoc(Employee, {
			_id: `${tenantId}-old`,
			tenantId,
			employeeId: 'old',
			name: 'Old',
			employmentType: 'full_time',
			status: 'active',
			startDate: '2026-01-01',
			openingDate: '2026-12-01',
			workingDays: [],
			salaries: [],
			createdBy: actor,
		})

		await expect(
			salaryRate({ requestBody: payout('old', 'syp'), isSyncReplay: false }),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_NO_SALARY' })
	})

	it('keeps the saved rate on edit, even after the rate in settings changed', async () => {
		const { addEmployee, salaryRate, payout, changeEurRate } = await setup()
		const sami = await addEmployee('Sami', 'eur')

		await changeEurRate(0.8)

		expect(
			await salaryRate({
				requestBody: payout(sami, 'syp'),
				isSyncReplay: false,
				existing: {
					currencyId: 'syp',
					employeeId: sami,
					salaryRateToPrimary: 0.9,
				},
			}),
		).toBe(0.9)
	})

	it("takes the new employee's rate when the payout moves to another employee", async () => {
		const { addEmployee, salaryRate, payout } = await setup()
		const sami = await addEmployee('Sami', 'eur')
		const rana = await addEmployee('Rana', 'usd')

		// Sami's EUR rate must not become Rana's USD rate (USD is primary: 1)
		expect(
			await salaryRate({
				requestBody: payout(rana, 'syp'),
				isSyncReplay: false,
				existing: {
					currencyId: 'syp',
					employeeId: sami,
					salaryRateToPrimary: 0.9,
				},
			}),
		).toBe(1)
	})

	it('keeps the rate the device saved when an offline payout syncs later', async () => {
		const { addEmployee, salaryRate, payout, changeEurRate } = await setup()
		const sami = await addEmployee('Sami', 'eur')

		await changeEurRate(0.8)

		expect(
			await salaryRate({
				requestBody: { ...payout(sami, 'syp'), salaryRateToPrimary: 0.9 },
				isSyncReplay: true,
			}),
		).toBe(0.9)
	})

	it('refuses an employee cost queued offline by the old app (no cash account) instead of taking cash', async () => {
		const { addEmployee, salaryRate, payout } = await setup()
		const sami = await addEmployee('Sami', 'eur')

		await expect(
			salaryRate({
				requestBody: { ...payout(sami, 'eur'), cashAccountType: undefined },
				isSyncReplay: true,
			}),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_PAYOUT_OLD_OFFLINE_ENTRY' })
	})

	it("refuses a synced payout in another currency without the device's salary rate", async () => {
		const { addEmployee, salaryRate, payout } = await setup()
		const sami = await addEmployee('Sami', 'eur')

		await expect(
			salaryRate({ requestBody: payout(sami, 'syp'), isSyncReplay: true }),
		).rejects.toMatchObject({ errorCode: 'EMPLOYEE_PAYOUT_OLD_OFFLINE_ENTRY' })
	})
})
