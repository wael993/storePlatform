import express from 'express'

import ProductController from '../api.controller'
import ActivityAuthorization from '../api.authorize'
import { loadPartyNames, PARTY_LIST_VIEW_NAMES } from '../mappings/partyNames'
import { handleError } from '../../middleware/errorHandler'
import {
	HttpError,
	PartnerRequestBody,
	RequestContext,
} from '../../shared/types'
import { buildRequestContext } from '../../shared/buildRequestContext'
import { ERROR_CODES } from '../../shared/errorCodes'
import PartnerController from './api.controller'

type PartnerHttpRequest = express.Request & {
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

export default class PartnerRoutes {
	private readonly baseRoute = '/api/data'

	public constructor(
		private partnerController: PartnerController,
		private productController: ProductController,
	) {}

	private async authorizationValidator(
		request: PartnerHttpRequest,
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

	private getRequestContext(request: PartnerHttpRequest): RequestContext {
		return buildRequestContext(request)
	}

	public setRoutes(app: express.Application): void {
		const baseRoute = this.baseRoute

		app
			.route(`${baseRoute}/partners`)
			.get(this.authorizationValidator.bind(this), this.getPartners.bind(this))
			.post(this.authorizationValidator.bind(this), this.postPartner.bind(this))

		app
			.route(`${baseRoute}/partners/bulk-delete`)
			.post(
				this.authorizationValidator.bind(this),
				this.bulkDeletePartners.bind(this),
			)

		app
			.route(`${baseRoute}/partners/:id/name`)
			.patch(
				this.authorizationValidator.bind(this),
				this.patchPartnerName.bind(this),
			)

		app
			.route(`${baseRoute}/partners/:id`)
			.get(this.authorizationValidator.bind(this), this.getPartner.bind(this))
			.delete(
				this.authorizationValidator.bind(this),
				this.deletePartner.bind(this),
			)
	}

	private async getPartners(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			const resp =
				request.query.view === PARTY_LIST_VIEW_NAMES
					? await loadPartyNames(requestContext, 'partner')
					: await this.partnerController.getPartners(requestContext)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async postPartner(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)
		const requestBody: PartnerRequestBody = request.body

		try {
			const resp = await this.partnerController.postPartner(
				requestContext,
				requestBody,
			)

			response.status(201).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async getPartner(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			const resp = await this.partnerController.getPartner(
				request.params.id,
				requestContext,
			)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async patchPartnerName(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			await this.partnerController.renamePartner(
				request.params.id,
				request.body?.name,
				requestContext,
			)

			response.status(204).send()
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async deletePartner(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)

		try {
			await this.partnerController.deletePartner(
				request.params.id,
				requestContext,
			)

			response.status(204).send()
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async bulkDeletePartners(
		request: PartnerHttpRequest,
		response: express.Response,
	): Promise<void> {
		const requestContext = this.getRequestContext(request)
		const partnerIds = Array.isArray(request.body?.partnerIds)
			? request.body.partnerIds.filter(
					(id: unknown): id is string => typeof id === 'string',
				)
			: []

		try {
			const resp = await this.partnerController.bulkDeletePartners(
				partnerIds,
				requestContext,
			)

			response.status(200).json(resp)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}
}
