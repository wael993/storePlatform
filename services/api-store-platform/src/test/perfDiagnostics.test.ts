import type { Pool } from 'pg'
import { afterEach, describe, expect, it, vi } from 'vitest'

const loadDiagnostics = async () => {
	vi.resetModules()
	vi.stubEnv('PERF_DIAGNOSTICS', 'true')

	return import('../shared/perfDiagnostics')
}

const fakePool = (waitingCount: number) =>
	({
		waitingCount,
		query: () => Promise.resolve({ rows: [] }),
	}) as unknown as Pool

describe('perf diagnostics', () => {
	afterEach(() => {
		vi.unstubAllEnvs()
	})

	it('counts the queries of the current request and the pool queue it saw', async () => {
		const { instrumentPool } = await loadDiagnostics()
		const pool = fakePool(3)
		const context: {
			requestId: string
			db?: { queries: number; totalMs: number; maxPoolWaiting: number }
		} = { requestId: 'abc' }

		instrumentPool(pool, () => context)
		await pool.query('select 1')
		await pool.query({ text: 'select 2' })
		await Promise.resolve()

		expect(context.db?.queries).toBe(2)
		expect(context.db?.maxPoolWaiting).toBe(3)
	})

	it('adds DB use, response size and query-string keys (never values) to the request line', async () => {
		const { requestDiagnosticFields } = await loadDiagnostics()

		const fields = requestDiagnosticFields({
			db: { queries: 4, totalMs: 812.4, maxPoolWaiting: 0 },
			responseBytes: '20480',
			query: { searchText: 'Ali', issuedDateFrom: '2026-11-01' },
		})

		expect(fields).toEqual([
			'db=4q/812ms',
			'kb=20',
			'qs=issuedDateFrom,searchText',
		])
	})

	it('adds the Redis time of the current request to its line', async () => {
		const { instrumentPool, timeCacheCall, requestDiagnosticFields } =
			await loadDiagnostics()
		const context: { requestId: string; cacheMs?: number } = {
			requestId: 'abc',
		}

		instrumentPool(fakePool(0), () => context)
		await timeCacheCall(new Promise(resolve => setTimeout(resolve, 20)))

		expect(context.cacheMs).toBeGreaterThanOrEqual(15)
		expect(
			requestDiagnosticFields({ cacheMs: context.cacheMs, query: {} }),
		).toContain(`cache=${Math.round(context.cacheMs ?? 0)}ms`)
	})

	it('adds nothing when the flag is off', async () => {
		vi.resetModules()
		const { requestDiagnosticFields } =
			await import('../shared/perfDiagnostics')

		expect(requestDiagnosticFields({ query: { a: '1' } })).toEqual([])
	})

	it('groups cache keys by list name without tenant id or generation', async () => {
		const { cacheKeyPrefix } = await loadDiagnostics()

		expect(cacheKeyPrefix('cache:warehouses:list:tenant-1:g3')).toBe(
			'warehouses:list',
		)
	})
})
