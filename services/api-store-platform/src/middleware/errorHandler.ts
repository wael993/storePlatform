import { NextFunction, Request, Response } from 'express'
import express from 'express'

import { pgErrorCode } from '../db'
import { ERROR_CODES, ErrorCodes } from '../shared/errorCodes'
import { HttpError, RequestError } from '../shared/types'

export class HttpErrorHandler extends Error {
	public hint?: string
	public httpStatus: number
	public errorCode: ErrorCodes
	public message: string
	public fields?: Record<string, string>

	constructor(
		errorCode: ErrorCodes,
		httpStatus: number,
		message: string,
		hint?: string,
		fields?: Record<string, string>,
	) {
		super()
		this.name = this.constructor.name
		this.errorCode = errorCode
		this.httpStatus = httpStatus
		this.hint = hint
		this.message = message
		this.fields = fields
	}
}

export class BusinessLogicError extends HttpErrorHandler {
	constructor(
		errorCode: ErrorCodes,
		message: string,
		hint?: string,
		fields?: Record<string, string>,
	) {
		super(errorCode, 422, message, hint, fields)
	}
}
export class AuthenticationError extends HttpErrorHandler {
	constructor(errorCode: ErrorCodes, message: string, hint?: string) {
		super(errorCode, 401, message, hint)
	}
}
export class AuthorizationError extends HttpErrorHandler {
	constructor(errorCode: ErrorCodes, message: string, hint?: string) {
		super(errorCode, 403, message, hint)
	}
}

// General error handling middleware
export const errorHandler = (
	err: Error,
	req: Request,
	res: Response,
	next: NextFunction,
): void => {
	console.error('Unhandled error:', err)

	if (res.headersSent) {
		next(err)

		return
	}

	res.status(500).json({
		success: false,
		message: 'Something went wrong. Please try again later.',
	})
}

export const isHandleableError = (error: unknown): error is HttpError =>
	typeof error === 'object' && error !== null && 'message' in error

const PROGRAMMING_ERRORS = [TypeError, ReferenceError, RangeError, SyntaxError]
// SQLSTATE class 23 (unique / foreign key / check): the write clashes with existing data
const INTEGRITY_VIOLATION_CLASS = '23'

const SQLSTATE = /^[0-9A-Z]{5}$/

interface PgErrorFields {
	constraint?: unknown
	table?: unknown
}

// duck-typed, not instanceof: a second copy of pg / drizzle-orm must not let SQL reach the client
const isDatabaseError = (error: unknown): boolean => {
	const { query, code, severity } = error as {
		query?: unknown
		code?: unknown
		severity?: unknown
	}

	// Drizzle wraps every query failure (pg errors, connection refused, pool timeout) with the SQL in `query`
	if (typeof query === 'string') return true

	return (
		typeof code === 'string' && SQLSTATE.test(code) && severity !== undefined
	)
}

const pgFieldsOf = (error: unknown): PgErrorFields => {
	const { cause } = error as { cause?: unknown }

	return (cause && typeof cause === 'object' ? cause : error) as PgErrorFields
}

/**
 * Bugs and database failures are server faults whatever the route's default status.
 * Plain `Error`s stay with the route default: many still carry input rules
 * ("Transfer amount must be greater than zero.") whose message the user should see.
 */
const describeServerFault = (
	error: HttpError,
): { httpStatus: number; errorCode: ErrorCodes; message: string } | null => {
	if (error.httpStatus) return null

	if (isDatabaseError(error)) {
		return pgErrorCode(error)?.startsWith(INTEGRITY_VIOLATION_CLASS)
			? {
					httpStatus: 409,
					errorCode: ERROR_CODES.GLOBAL.DATA_CONFLICT,
					message: 'The data conflicts with existing records.',
				}
			: {
					httpStatus: 500,
					errorCode: ERROR_CODES.GLOBAL.INTERNAL_SERVER_ERROR,
					message: 'Internal server error.',
				}
	}

	if (PROGRAMMING_ERRORS.some(errorType => error instanceof errorType)) {
		return {
			httpStatus: 500,
			errorCode: ERROR_CODES.GLOBAL.INTERNAL_SERVER_ERROR,
			message: 'Internal server error.',
		}
	}

	return null
}

// Drizzle's message holds the SQL + params, and pg texts can quote values ("Key (email)=(…)",
// invalid input "…"): log only the code and the schema names, which never carry customer data
const describeForLog = (error: HttpError): string => {
	if (!isDatabaseError(error)) return `${error}`

	const { constraint, table } = pgFieldsOf(error)

	return [
		`Database error ${pgErrorCode(error) ?? 'unknown'}`,
		typeof table === 'string' && `table=${table}`,
		typeof constraint === 'string' && `constraint=${constraint}`,
	]
		.filter(Boolean)
		.join(' ')
}

export const handleError = (
	error: HttpError,
	defaultHttpStatusCode: number,
	response: express.Response,
) => {
	const serverFault = describeServerFault(error)

	const errorCode: ErrorCodes =
		serverFault?.errorCode ||
		error.errorCode ||
		ERROR_CODES.GLOBAL.GLOBAL_UNKNOWN_ERROR
	const httpStatusCode =
		serverFault?.httpStatus || error.httpStatus || defaultHttpStatusCode

	const errorPayload: RequestError = {
		errorCode: errorCode,
		message: serverFault?.message ?? error.message,
		hint: error.hint,
		...('fields' in error && error.fields ? { fields: error.fields } : {}),
	}

	console.error(describeForLog(error), { errorCode })
	response.status(httpStatusCode).json(errorPayload)
}
