/**
 * Capacity test (how slow, when does it break) for the API. Correctness under races stays in
 * `npm run stress` (src/scripts/stress.ts): run it on the same tenant after every capacity run.
 *
 * Needs k6 v1.0+ (`brew install k6`). Not part of `npm test`; nothing here runs in CI.
 *
 *   K6_BASE=http://127.0.0.1:3002 K6_EMAIL=user@app.com K6_PASSWORD=W123-456z \
 *   K6_PROFILE=smoke k6 run scripts/load-test.k6.js
 *
 * (:3002 = the test database 5433, which stress:local writes to with the same demo login. Never point
 * it at `npm run dev` / 5434: that is the database you test by hand.)
 *
 * Env:
 *   K6_BASE      API origin, no /api/data (local :3002 from stress-local.sh, or staging)
 *   K6_EMAIL     login of a throwaway tenant's owner (creates one product + many cash sales)
 *   K6_PASSWORD  never commit it; pass it in the shell
 *   K6_PROFILE   smoke | ramp | rush | ceiling (default smoke)
 *   K6_VUS       peak users for ramp / rush / ceiling (defaults: 100 / 100 / 1000)
 *   K6_SALES     "false" = read-only (no product, no sales). Any host but local/staging is
 *                forced read-only and allowed only K6_PROFILE=smoke (10 users, 2 min).
 *
 * One virtual user = one cashier device, copying what the web app really calls:
 *   open app  → GET sync/bootstrap (the 6.8 MB call that stalled Node for oneDollar)
 *   every loop → GET sync/changes, POST selling-invoices (one cash sale), wait 10–20 s
 *   ~every 5 min → GET products/catalog (useProductCatalogSync)
 *
 * Pass line (decided before the run, see the thresholds below):
 *   sale p95 < 1 s, sync/changes p95 < 1 s, app open (bootstrap) p95 < 5 s and < 1 % failed,
 *   all requests < 1 % failed at 100 users; afterwards `npm run stress` still green and the
 *   next single sale is fast again within seconds. ceiling: stops itself at 5 % errors.
 *   Each profile only gets thresholds for calls it makes (k6 passes a threshold with no samples).
 *
 * ─── Later steps (in this order) ────────────────────────────────────────────────────────────
 *  1. Ship PERF-BOOT-1 and the oneDollar fixes from PERF-DIAG-1 (docs/backlog/perf-*.md) first.
 *     A crowd test on slow endpoints only repeats the same slow number louder.
 *  2. Check the login limiter behind Render: the API sets no `trust proxy`, so `req.ip` is
 *     probably Render's proxy and all shops may share 5 logins/min (middleware/rateLimiter.ts).
 *     Confirm in the Render log (429s on /login), then fix in its own ticket.
 *  3. Make staging match production: same Render instance plan, same Postgres plan,
 *     REDIS_ENABLED + REDIS_CACHE_TTL_SECONDS as prod, PERF_DIAGNOSTICS=true.
 *  4. Put a big tenant (oneDollar size) on staging; wipe it afterwards (GDPR). A 5-product tenant
 *     hides the slowness. Give it a staging-only owner password. No copy-tenant script is in the
 *     repo yet: write one (pg_dump of that tenant's rows → staging) before this step.
 *  5. Local: `npm run build && sh scripts/stress-local.sh` must pass, then start the API the same
 *     way (:3002, test DB 5433) and run K6_PROFILE=smoke until the script is clean.
 *  6. Staging, nobody else testing: K6_PROFILE=rush K6_VUS=50, then ramp K6_VUS=50, then ramp 100.
 *     After each: `npm run stress` against staging (docs/reference/databases.md). Save p95,
 *     error rate and the poolWaiting / loopLagMax / heapMb lines from the Render log.
 *  7. Only if 100 passes: K6_PROFILE=ceiling (1000). Write down the user count where p95 > 3 s
 *     or errors climb, and which wait it was (poolWaiting = DB pool, loopLagMax = Node).
 *     If the k6 machine sits at 100 % CPU while the server is idle, you measured the laptop.
 *  8. Soak: 50 users for 30–60 min. Needs token refresh first (see shortcut in setup()).
 *  9. Production, optional: K6_PROFILE=smoke K6_SALES=false, off hours, a few minutes. Never more.
 * 10. Delete the test sales/products or reset the staging database; delete this list's done steps.
 */
import http from 'k6/http'
import { check, sleep } from 'k6'
import exec from 'k6/execution'

const BASE = (__ENV.K6_BASE || '').replace(/\/$/, '')
const API = `${BASE}/api/data`
const PROFILE = __ENV.K6_PROFILE || 'smoke'

const SAFE_HOSTS = ['127.0.0.1', 'localhost', 'storeplatform-1.onrender.com']
// Exact host match: "localhost.example.com" must not count as local. A URL with user info
// ("http://127.0.0.1:3002@evil.example") is refused below: its real host is after the "@".
const authority = (BASE.match(/^https?:\/\/([^/?#]+)/i) || [])[1] || ''
const hostname = authority.includes('@') ? '' : authority.split(':')[0]
const isSafeHost = SAFE_HOSTS.includes(hostname.toLowerCase())
const sellsInvoices = isSafeHost && __ENV.K6_SALES !== 'false'

const PRICE = 10
const STOCK_FOR_RUN = 1_000_000 // never runs out, so a 4xx is a real error, not empty stock
const THINK_MIN_S = 10
const THINK_MAX_S = 20
const CATALOG_EVERY_N_LOOPS = 20 // ≈ 5 min at 15 s per loop

const peakUsers = fallback => Number(__ENV.K6_VUS || fallback)

// Each profile stays under 14 min: the shared access token lives 15 min.
const PROFILES = {
	smoke: {
		executor: 'constant-vus',
		vus: 10,
		duration: '2m',
		exec: 'cashier',
	},
	ramp: {
		executor: 'ramping-vus',
		stages: [
			{ target: Math.ceil(peakUsers(100) * 0.1), duration: '1m' },
			{ target: Math.ceil(peakUsers(100) * 0.5), duration: '3m' },
			{ target: peakUsers(100), duration: '8m' },
			{ target: 0, duration: '1m' },
		],
		exec: 'cashier',
	},
	// Morning rush: every device opens the app at the same moment.
	rush: {
		executor: 'per-vu-iterations',
		vus: peakUsers(100),
		iterations: 1,
		maxDuration: '5m',
		exec: 'openApp',
	},
	ceiling: {
		executor: 'ramping-vus',
		stages: [
			{ target: peakUsers(1000), duration: '12m' },
			{ target: 0, duration: '1m' },
		],
		exec: 'cashier',
	},
}

// Only thresholds for calls this run makes: k6 passes a threshold that got no samples.
const thresholdsFor = profile => {
	const thresholds = {
		'http_req_duration{name:bootstrap}': ['p(95)<5000'],
		'http_req_failed{name:bootstrap}': ['rate<0.01'],
		http_req_failed:
			profile === 'ceiling'
				? [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' }]
				: ['rate<0.01'],
	}

	if (PROFILES[profile].exec !== 'cashier') return thresholds

	thresholds['http_req_duration{name:changes}'] = ['p(95)<1000']

	if (sellsInvoices) thresholds['http_req_duration{name:sale}'] = ['p(95)<1000']

	return thresholds
}

const refuseUnsafeRun = () => {
	if (!PROFILES[PROFILE]) throw new Error(`Unknown K6_PROFILE "${PROFILE}"`)

	if (!hostname) {
		throw new Error('K6_BASE must be an http(s) URL without user info ("@")')
	}

	if (!isSafeHost && PROFILE !== 'smoke') {
		throw new Error(
			`${hostname} is not local or staging: only K6_PROFILE=smoke (10 read-only users) is allowed`,
		)
	}
}

// Runs before options, so a refused run never starts a request.
refuseUnsafeRun()

export const options = {
	scenarios: { [PROFILE]: PROFILES[PROFILE] },
	thresholds: thresholdsFor(PROFILE),
	setupTimeout: '2m',
}

const jsonHeaders = session => ({
	'content-type': 'application/json',
	authorization: `Bearer ${session.accessToken}`,
	'x-warehouse-scope': session.warehouseId,
})

const mustSucceed = (response, what) => {
	if (response.status >= 300) {
		throw new Error(`${what} → ${response.status} ${response.body}`)
	}

	return response.json()
}

/**
 * Logs in once and shares the token with every user: the login limiter allows 5/min per IP.
 * shortcut: one token for all users and runs must stay < 15 min; add a refresh (POST /refresh with
 * the cookie, one per user) before the soak run in step 8.
 */
export function setup() {
	const login = mustSucceed(
		http.post(
			`${API}/login`,
			JSON.stringify({ email: __ENV.K6_EMAIL, password: __ENV.K6_PASSWORD }),
			{ headers: { 'content-type': 'application/json' } },
		),
		'login',
	)
	const session = { accessToken: login.accessToken, warehouseId: '' }
	const authOnly = {
		headers: { authorization: `Bearer ${session.accessToken}` },
	}

	session.warehouseId = mustSucceed(
		http.get(`${API}/warehouses`, authOnly),
		'warehouses',
	).data[0].warehouseId

	const primaryCurrency = mustSucceed(
		http.get(`${API}/currency-settings`, { headers: jsonHeaders(session) }),
		'currency-settings',
	).primaryCurrency

	if (!sellsInvoices) return { session, primaryCurrency, productId: null }

	const productId = crypto.randomUUID()

	mustSucceed(
		http.post(
			`${API}/product`,
			JSON.stringify({
				productId,
				name: `k6 load ${Date.now()}`,
				barcode: `8${Date.now()}`,
				price: {
					retailPrice: PRICE,
					purchasePrice: 5,
					currency: primaryCurrency.currencyId,
				},
				status: 'active',
				quantity: STOCK_FOR_RUN,
				warehouseId: session.warehouseId,
			}),
			{ headers: jsonHeaders(session) },
		),
		'create product',
	)

	return { session, primaryCurrency, productId }
}

/** Same body as stress.ts `sale()` / the web app's buildInvoiceRequestBody: one item, paid cash. */
const cashSale = ({ productId, primaryCurrency, session }) => ({
	invoiceId: crypto.randomUUID(),
	clientMutationId: crypto.randomUUID(), // new per sale: a repeated id is the same sale
	paymentType: 'cash',
	items: [
		{ productId, name: 'k6', quantity: 1, unitPrice: PRICE, lineTotal: PRICE },
	],
	status: 'paid',
	paymentStatus: 'paid',
	invoiceCurrencyId: primaryCurrency.currencyId,
	cashAccountType: 'daily_cash',
	tenders: [{ currencyId: primaryCurrency.currencyId, tenderedAmount: PRICE }],
	currencyAmounts: [
		{
			currencyId: primaryCurrency.currencyId,
			name: primaryCurrency.name,
			internalCode: primaryCurrency.internalCode,
			exchangeRate: 1,
			isPrimary: true,
			amount: PRICE,
			paidAmount: PRICE,
			remainingAmount: 0,
			subtotal: PRICE,
			tax: 0,
			discount: 0,
		},
	],
	warehouseId: session.warehouseId,
	issuedAt: new Date().toISOString(),
})

// Bodies of bootstrap and catalog are dropped (responseType none): 100 × 6.8 MB would fill k6's memory.
/** Returns the sync start time, or null when the app could not open (not 200). */
const bootstrap = data => {
	const startedAt = new Date().toISOString()
	const response = http.get(`${API}/sync/bootstrap`, {
		headers: jsonHeaders(data.session),
		responseType: 'none',
		tags: { name: 'bootstrap' },
		timeout: '60s',
	})
	const isOpen = check(response, { 'bootstrap 200': r => r.status === 200 })

	return isOpen ? startedAt : null
}

const thinkLikeACashier = () =>
	sleep(THINK_MIN_S + Math.random() * (THINK_MAX_S - THINK_MIN_S))

export function openApp(data) {
	bootstrap(data)
}

const vuState = { lastSyncedAt: null }

export function cashier(data) {
	if (vuState.lastSyncedAt === null) {
		vuState.lastSyncedAt = bootstrap(data)

		// A register that could not open does not sell; it tries again after a pause, like a person.
		if (vuState.lastSyncedAt === null) {
			thinkLikeACashier()
			return
		}
	}

	const changes = http.get(
		`${API}/sync/changes?since=${encodeURIComponent(vuState.lastSyncedAt)}`,
		{ headers: jsonHeaders(data.session), tags: { name: 'changes' } },
	)

	if (check(changes, { 'changes 200': r => r.status === 200 })) {
		vuState.lastSyncedAt = changes.json('serverTime') || vuState.lastSyncedAt
	}

	if (exec.vu.iterationInScenario % CATALOG_EVERY_N_LOOPS === 0) {
		const catalog = http.get(`${API}/products/catalog`, {
			headers: jsonHeaders(data.session),
			responseType: 'none',
			tags: { name: 'catalog' },
		})

		check(catalog, { 'catalog 200': r => r.status === 200 })
	}

	if (data.productId) {
		const sale = http.post(
			`${API}/selling-invoices`,
			JSON.stringify(cashSale(data)),
			{
				headers: jsonHeaders(data.session),
				tags: { name: 'sale' },
			},
		)

		check(sale, { 'sale 2xx': r => r.status >= 200 && r.status < 300 })
	}

	thinkLikeACashier()
}
