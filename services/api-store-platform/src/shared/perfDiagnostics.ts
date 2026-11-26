/**
 * TEMPORARY performance diagnostics (plan: docs/backlog/perf-diagnostics.md).
 * Off unless PERF_DIAGNOSTICS=true. Delete this file and its call sites once the
 * log analysis is done; nothing else depends on it.
 *
 * Only shapes are logged (query-string keys, SQL text with $n placeholders, cache
 * key prefixes), never values, so no customer data reaches the logs.
 */
import type { Pool } from 'pg'
import { monitorEventLoopDelay } from 'perf_hooks'
import logger from './logger/logger'

export const isPerfDiagnosticsEnabled = process.env.PERF_DIAGNOSTICS === 'true'

const SLOW_QUERY_MS = 500
const SQL_PREVIEW_CHARS = 300
const STATS_INTERVAL_MS = 60_000
const BYTES_PER_MB = 1024 * 1024
const NS_PER_MS = 1e6

/** Per-request DB counters, kept on the request's AsyncLocalStorage store. */
export interface RequestDbStats {
	queries: number
	totalMs: number
	maxPoolWaiting: number
}

interface DiagnosticsContext {
	db?: RequestDbStats
	cacheMs?: number
	requestId: string
	method?: string
	path?: string
}

type GetRequestContext = () => DiagnosticsContext | undefined

let getCurrentRequest: GetRequestContext = () => undefined

const minuteStats = {
	requests: 0,
	inFlight: 0,
	maxInFlight: 0,
	maxPoolWaiting: 0,
	slowQueries: 0,
	cacheByPrefix: new Map<string, { hits: number; misses: number }>(),
}

const sqlTextOf = (queryArg: unknown): string => {
	if (typeof queryArg === 'string') return queryArg

	if (queryArg && typeof queryArg === 'object' && 'text' in queryArg) {
		return String((queryArg as { text: unknown }).text)
	}

	return ''
}

const toSqlPreview = (sqlText: string): string =>
	sqlText.replace(/\s+/g, ' ').trim().slice(0, SQL_PREVIEW_CHARS)

/**
 * Wraps `pool.query` (what drizzle calls outside transactions) to count queries,
 * time them (pool wait included) and log the slow ones.
 */
export const instrumentPool = (
	pool: Pool,
	getRequestContext: GetRequestContext,
): void => {
	if (!isPerfDiagnosticsEnabled) return

	getCurrentRequest = getRequestContext

	const originalQuery = pool.query.bind(pool) as (...args: unknown[]) => unknown

	const instrumentedQuery = (...args: unknown[]): unknown => {
		const startedAt = performance.now()
		const poolWaiting = pool.waitingCount
		const context = getRequestContext()
		const result = originalQuery(...args)

		// callback form (not used by drizzle) passes through untimed
		if (!(result instanceof Promise)) return result

		minuteStats.maxPoolWaiting = Math.max(
			minuteStats.maxPoolWaiting,
			poolWaiting,
		)

		const record = () => {
			const durationMs = performance.now() - startedAt

			if (context) {
				context.db ??= { queries: 0, totalMs: 0, maxPoolWaiting: 0 }
				context.db.queries += 1
				context.db.totalMs += durationMs
				context.db.maxPoolWaiting = Math.max(
					context.db.maxPoolWaiting,
					poolWaiting,
				)
			}

			if (durationMs < SLOW_QUERY_MS) return

			minuteStats.slowQueries += 1
			logger.warn(
				[
					`[PERF] slow query ${Math.round(durationMs)}ms`,
					`poolWaiting=${poolWaiting}`,
					context && `req=${context.requestId.slice(0, 8)}`,
					context && `${context.method} ${context.path}`,
					`sql="${toSqlPreview(sqlTextOf(args[0]))}"`,
				]
					.filter(Boolean)
					.join(' '),
			)
		}

		result.then(record, record)

		return result
	}

	pool.query = instrumentedQuery as unknown as Pool['query']
}

/** Adds the time of one Redis call to the current request (`cache=Nms`). */
export const timeCacheCall = async <T>(call: Promise<T>): Promise<T> => {
	if (!isPerfDiagnosticsEnabled) return call

	const startedAt = performance.now()

	try {
		return await call
	} finally {
		const context = getCurrentRequest()

		if (context) {
			context.cacheMs = (context.cacheMs ?? 0) + performance.now() - startedAt
		}
	}
}

/** Extra fields for the request log line: DB use, Redis time, response size, query-string keys. */
export const requestDiagnosticFields = (params: {
	db?: RequestDbStats
	cacheMs?: number
	responseBytes?: string | number | string[]
	query: Record<string, unknown>
}): string[] => {
	if (!isPerfDiagnosticsEnabled) return []

	const queryKeys = Object.keys(params.query).sort().join(',')
	const responseKb = Number(params.responseBytes)

	return [
		`db=${params.db?.queries ?? 0}q/${Math.round(params.db?.totalMs ?? 0)}ms`,
		params.db?.maxPoolWaiting ? `poolWaiting=${params.db.maxPoolWaiting}` : '',
		params.cacheMs ? `cache=${Math.round(params.cacheMs)}ms` : '',
		Number.isFinite(responseKb) && responseKb > 0
			? `kb=${Math.round(responseKb / 1024)}`
			: '',
		queryKeys ? `qs=${queryKeys}` : '',
	].filter(Boolean)
}

export const trackRequestStart = (): void => {
	if (!isPerfDiagnosticsEnabled) return

	minuteStats.requests += 1
	minuteStats.inFlight += 1
	minuteStats.maxInFlight = Math.max(
		minuteStats.maxInFlight,
		minuteStats.inFlight,
	)
}

export const trackRequestEnd = (): void => {
	if (!isPerfDiagnosticsEnabled) return

	minuteStats.inFlight -= 1
}

/** `cache:warehouses:list:<tenantId>:g3` → `warehouses:list` */
export const cacheKeyPrefix = (key: string): string =>
	key.split(':').slice(1, 3).join(':')

export const trackCacheLookup = (key: string, isHit: boolean): void => {
	if (!isPerfDiagnosticsEnabled) return

	const prefix = cacheKeyPrefix(key)
	const counts = minuteStats.cacheByPrefix.get(prefix) ?? { hits: 0, misses: 0 }

	if (isHit) counts.hits += 1
	else counts.misses += 1

	minuteStats.cacheByPrefix.set(prefix, counts)
}

/** One `[PERF] minute` line: load, event-loop lag (CPU blocking), memory, pool, cache. */
export const startPerfStatsLog = (pool: Pool): void => {
	if (!isPerfDiagnosticsEnabled) return

	const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 })

	eventLoopDelay.enable()

	const timer = setInterval(() => {
		const memory = process.memoryUsage()
		const cache = [...minuteStats.cacheByPrefix]
			.map(([prefix, counts]) => `${prefix}=${counts.hits}h/${counts.misses}m`)
			.join(' ')

		logger.info(
			[
				'[PERF] minute',
				`requests=${minuteStats.requests}`,
				`maxInFlight=${minuteStats.maxInFlight}`,
				`loopLagP99=${Math.round(eventLoopDelay.percentile(99) / NS_PER_MS)}ms`,
				`loopLagMax=${Math.round(eventLoopDelay.max / NS_PER_MS)}ms`,
				`heapMb=${Math.round(memory.heapUsed / BYTES_PER_MB)}`,
				`rssMb=${Math.round(memory.rss / BYTES_PER_MB)}`,
				`pool=${pool.totalCount}total/${pool.idleCount}idle`,
				`maxPoolWaiting=${minuteStats.maxPoolWaiting}`,
				`slowQueries=${minuteStats.slowQueries}`,
				cache && `cache: ${cache}`,
			]
				.filter(Boolean)
				.join(' '),
		)

		eventLoopDelay.reset()
		minuteStats.requests = 0
		minuteStats.maxInFlight = minuteStats.inFlight
		minuteStats.maxPoolWaiting = 0
		minuteStats.slowQueries = 0
		minuteStats.cacheByPrefix.clear()
	}, STATS_INTERVAL_MS)

	timer.unref()
}
