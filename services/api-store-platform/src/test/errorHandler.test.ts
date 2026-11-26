import { DrizzleQueryError } from 'drizzle-orm/errors'
import type express from 'express'
import { DatabaseError } from 'pg'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { handleError } from '../middleware/errorHandler'
import { InvalidParameterError } from '../shared/errors'
import { ERROR_CODES } from '../shared/errorCodes'

const ROUTE_DEFAULT_STATUS = 409

const respondTo = (error: unknown) => {
	const status = vi.fn().mockReturnThis()
	const json = vi.fn()

	handleError(
		error as Parameters<typeof handleError>[0],
		ROUTE_DEFAULT_STATUS,
		{ status, json } as unknown as express.Response,
	)

	return { status: status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] }
}

const pgError = (code: string, message: string) => {
	const error = new DatabaseError(message, message.length, 'error')

	// what the pg parser fills in for a real server error
	error.code = code
	error.severity = 'ERROR'
	error.table = 'customers'
	error.constraint = 'customers_email_unique'

	return error
}

const failedQuery = (cause: unknown) =>
	new DrizzleQueryError(
		'insert into "store"."customers" ("name") values ($1)',
		['Rami Customer'],
		cause as Error,
	)

describe('handleError', () => {
	let consoleError: ReturnType<typeof vi.spyOn>

	beforeEach(() => {
		consoleError = vi
			.spyOn(console, 'error')
			.mockImplementation(() => undefined)
	})

	afterEach(() => consoleError.mockRestore())

	it('answers 500 for a bug, not the route default 409', () => {
		const { status, body } = respondTo(
			new TypeError("Cannot read properties of undefined (reading 'id')"),
		)

		expect(status).toBe(500)
		expect(body).toMatchObject({
			errorCode: ERROR_CODES.GLOBAL.INTERNAL_SERVER_ERROR,
			message: 'Internal server error.',
		})
	})

	it('answers 500 for a database failure and never sends the SQL or its params', () => {
		const { status, body } = respondTo(
			failedQuery(new Error('connect ECONNREFUSED 127.0.0.1:5432')),
		)

		expect(status).toBe(500)
		expect(body.errorCode).toBe(ERROR_CODES.GLOBAL.INTERNAL_SERVER_ERROR)
		expect(JSON.stringify(body)).not.toMatch(/insert into|Rami Customer/)
	})

	it('answers 409 for a unique violation, without the SQL, and logs the pg reason instead', () => {
		const { status, body } = respondTo(
			failedQuery(
				pgError(
					'23505',
					'duplicate key value violates unique constraint "customers_email_unique"',
				),
			),
		)

		expect(status).toBe(409)
		expect(body.errorCode).toBe(ERROR_CODES.GLOBAL.DATA_CONFLICT)
		expect(JSON.stringify(body)).not.toMatch(/insert into|Rami Customer/)
		expect(String(consoleError.mock.calls[0]?.[0])).toBe(
			'Database error 23505 table=customers constraint=customers_email_unique',
		)
	})

	it('never logs values a pg message quotes, also for a pg error without the Drizzle wrapper', () => {
		const error = pgError(
			'23505',
			'Key (email)=(rami@example.com) already exists.',
		)

		const { status, body } = respondTo(error)

		expect(status).toBe(409)
		expect(JSON.stringify(body)).not.toMatch(/rami@example\.com/)
		expect(String(consoleError.mock.calls[0]?.[0])).not.toMatch(
			/rami@example\.com/,
		)
	})

	it('scrubs a Drizzle error from another package copy (not instanceof), by its shape', () => {
		const foreignCopy = Object.assign(
			new Error(
				'Failed query: insert into "store"."customers" ("name") values ($1)\nparams: Rami Customer',
			),
			{ query: 'insert into "store"."customers" ("name") values ($1)' },
		)

		const { status, body } = respondTo(foreignCopy)

		expect(status).toBe(500)
		expect(JSON.stringify(body)).not.toMatch(/insert into|Rami Customer/)
	})

	it('keeps the route default and the message for a plain input-rule Error', () => {
		const { status, body } = respondTo(
			new Error('Transfer amount must be greater than zero.'),
		)

		expect(status).toBe(ROUTE_DEFAULT_STATUS)
		expect(body).toMatchObject({
			errorCode: ERROR_CODES.GLOBAL.GLOBAL_UNKNOWN_ERROR,
			message: 'Transfer amount must be greater than zero.',
		})
	})

	it('keeps the status an error carries itself', () => {
		const { status, body } = respondTo(
			new InvalidParameterError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Bad date',
			),
		)

		expect(status).toBe(400)
		expect(body.errorCode).toBe(
			ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
		)
	})
})
