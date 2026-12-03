import express from 'express'

import ProductController from '../api.controller'
import ActivityAuthorization from '../api.authorize'
import { loadPartyNames, PARTY_LIST_VIEW_NAMES } from '../mappings/partyNames'
import { handleError } from '../../middleware/errorHandler'
import {
	HttpError,
	RequestContext,
	SupplierRequestBody,
} from '../../shared/types'
import { buildRequestContext } from '../../shared/buildRequestContext'
import { ERROR_CODES } from '../../shared/errorCodes'
import SupplierController from './api.controller'

type SupplierHttpRequest = express.Request & {
	user?: RequestContext['user'] & {
		userId?: string
		tenantId?: string
		tenantName?: string
		role?: RequestContext['role']
	}
	allowedFields?: string[]
	see?: string[]
}

const isHandleableError = (error: unknown): error is HttpError =>
	typeof error === 'object' && error !== null && 'message' in error

export default class SupplierRoutes {
	private readonly baseRoute = '/api/data'

	public constructor(
		private supplierController: SupplierController,
		private productController: ProductController,
	) {}

	private async authorizationValidator(
		request: SupplierHttpRequest,
		response: express.Response,
		next: express.NextFunction,
	): Promise<void> {
		try {
			const activityAuthorization = new ActivityAuthorization(
				this.productController,
			)

			await activityAuthorization.authorizationValidator(
				request,
				response,
				next,
			)
		} catch (error: unknown) {
			this.handleRouteError(error, 403, response)
		}
	}

	private handleRouteError(
		error: unknown,
		defaultHttpStatus: number,
		response: express.Response,
	): void {
		handleError(
			isHandleableError(error)
				? error
				: {
						httpStatus: defaultHttpStatus,
						message: 'Unknown error',
						errorCode: ERROR_CODES.GLOBAL.GLOBAL_UNKNOWN_ERROR,
					},
			defaultHttpStatus,
			response,
		)
	}

	private getRequestContext(request: SupplierHttpRequest): RequestContext {
		return buildRequestContext(request)
	}

	public setRoutes(app: express.Application): void {
		const baseRoute = this.baseRoute

		app
			.route(`${baseRoute}/suppliers`)
			.get(this.authorizationValidator.bind(this), this.getSuppliers.bind(this))
			.post(
				this.authorizationValidator.bind(this),
				this.postSupplier.bind(this),
			)

		app
			.route(`${baseRoute}/suppliers/bulk-delete`)
			.post(
				this.authorizationValidator.bind(this),
				this.bulkDeleteSuppliers.bind(this),
			)

		app
			.route(`${baseRoute}/suppliers/:id/name`)
			.patch(
				this.authorizationValidator.bind(this),
				this.patchSupplierName.bind(this),
			)

		app
			.route(`${baseRoute}/suppliers/:id`)
			.get(this.authorizationValidator.bind(this), this.getSupplier.bind(this))
			.patch(
				this.authorizationValidator.bind(this),
				this.patchOpeningBalance.bind(this),
			)
			.delete(
				this.authorizationValidator.bind(this),
				this.deleteSupplier.bind(this),
			)
	}

	private async getSuppliers(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			const resp =
				request.query.view === PARTY_LIST_VIEW_NAMES
					? await loadPartyNames(requestContext, 'supplier')
					: await this.supplierController.getSuppliers(requestContext)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async postSupplier(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)
		const requestBody: SupplierRequestBody = request.body

		try {
			const resp = await this.supplierController.postSupplier(
				requestContext,
				requestBody,
			)

			response.status(201).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async getSupplier(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			const resp = await this.supplierController.getSupplier(
				request.params.id,
				requestContext,
			)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async patchOpeningBalance(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			const resp = await this.supplierController.patchOpeningBalance(
				request.params.id,
				request.body ?? {},
				requestContext,
			)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async patchSupplierName(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			await this.supplierController.renameSupplier(
				request.params.id,
				request.body?.name,
				requestContext,
			)

			response.status(204).send()
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async deleteSupplier(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			await this.supplierController.deleteSupplier(
				request.params.id,
				requestContext,
			)

			response.status(204).send()
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async bulkDeleteSuppliers(
		request: SupplierHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)
		const supplierIds = Array.isArray(request.body?.supplierIds)
			? request.body.supplierIds.filter(
					(id: unknown): id is string => typeof id === 'string',
				)
			: []

		try {
			const resp = await this.supplierController.bulkDeleteSuppliers(
				supplierIds,
				requestContext,
			)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}
}
