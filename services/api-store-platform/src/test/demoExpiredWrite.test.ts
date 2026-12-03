import express from 'express'
import { describe, expect, it, vi } from 'vitest'

import ActivityAuthorization from '../apis/api.authorize'
import type ProductController from '../apis/api.controller'
import { ERROR_CODES } from '../shared/errorCodes'

vi.mock('../shared/seePermissions', () => ({
	getSeeSet: async () => new Set(),
	invalidateSeeCache: () => undefined,
}))

/** Runs the auth middleware for an owner of a tenant whose subscription has expired. */
const authorizeExpired = async (method: string, isDemo: boolean) => {
	const controller = {
		validateUser: async () => ({ tenantId: 't1', role: 'owner' }),
		getTenantRequestAccess: async () => ({
			accessiblePages: ['PRODUCTS'],
			subscriptionExpired: true,
			restoreInProgress: false,
			isDemo,
		}),
	} as unknown as ProductController
	const response = {
		statusCode: 200,
		status(code: number) {
			this.statusCode = code

			return this
		},
		json: vi.fn(),
	}
	const next = vi.fn()

	await new ActivityAuthorization(controller).authorizationValidator(
		{
			method,
			path: '/api/data/products',
			headers: { authorization: 'Bearer token' },
		},
		response as unknown as express.Response,
		next,
	)

	return {
		status: response.statusCode,
		passed: next.mock.calls.length === 1,
		errorCode: response.json.mock.calls[0]?.[0]?.errorCode,
	}
}

describe('writes after the subscription ended', () => {
	it('tells a demo owner the demo ended instead of asking to renew', async () => {
		expect(await authorizeExpired('POST', true)).toEqual({
			status: 403,
			passed: false,
			errorCode: ERROR_CODES.AUTHORIZATION.DEMO_TRIAL_ENDED,
		})
	})

	it('keeps the renew answer for a paying shop', async () => {
		expect(await authorizeExpired('POST', false)).toEqual({
			status: 403,
			passed: false,
			errorCode: ERROR_CODES.AUTHORIZATION.FORBIDDEN,
		})
	})

	it('still lets an ended demo read', async () => {
		expect(await authorizeExpired('GET', true)).toMatchObject({
			status: 200,
			passed: true,
		})
	})
})
