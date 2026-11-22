import express from 'express'
import { format } from 'date-fns'
import ProductController from '../api.controller'
import ActivityAuthorization from '../api.authorize'
import { handleError } from '../../middleware/errorHandler'
import { HttpError, RequestContext } from '../../shared/types'
import { buildRequestContext } from '../../shared/buildRequestContext'
import { ERROR_CODES } from '../../shared/errorCodes'
import StockCountController from './api.controller'

type StockCountHttpRequest = express.Request & {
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

export default class StockCountRoutes {
	private readonly baseRoute = '/api/data'

	public constructor(
		private stockCountController: StockCountController,
		private productController: ProductController,
	) {}

	private async authorizationValidator(
		request: StockCountHttpRequest,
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

	private getRequestContext(request: StockCountHttpRequest): RequestContext {
		return buildRequestContext(request)
	}

	public setRoutes(app: express.Application): void {
		const base = `${this.baseRoute}/stock-count`
		const auth = this.authorizationValidator.bind(this)

		app
			.route(base)
			.get(auth, this.getCurrent.bind(this))
			.post(auth, this.start.bind(this))

		app
			.route(`${base}/:countId/lines/:productId`)
			.get(auth, this.lookupProduct.bind(this))
			.put(auth, this.saveLine.bind(this))
			.delete(auth, this.removeLine.bind(this))

		app.route(`${base}/:countId/close`).post(auth, this.close.bind(this))

		app
			.route(`${base}/:countId/unscanned`)
			.get(auth, this.listUnscanned.bind(this))

		app.route(`${base}/:countId/excel`).get(auth, this.excel.bind(this))
	}

	private async getCurrent(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.getCurrent(
				this.getRequestContext(request),
				request.query.page,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async start(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.start(
				this.getRequestContext(request),
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async lookupProduct(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.lookupProduct(
				this.getRequestContext(request),
				request.params.countId,
				request.params.productId,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async saveLine(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.saveLine(
				this.getRequestContext(request),
				request.params.countId,
				request.params.productId,
				request.body?.countedQuantity,
				request.body?.expectedQuantity,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async removeLine(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.removeLine(
				this.getRequestContext(request),
				request.params.countId,
				request.params.productId,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async close(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.close(
				this.getRequestContext(request),
				request.params.countId,
				request.body?.apply,
				request.body?.unscannedFingerprint,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async listUnscanned(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const result = await this.stockCountController.listUnscanned(
				this.getRequestContext(request),
				request.params.countId,
			)

			response.status(200).json(result)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}

	private async excel(
		request: StockCountHttpRequest,
		response: express.Response,
	) {
		try {
			const workbook = await this.stockCountController.excel(
				this.getRequestContext(request),
				request.params.countId,
				request.query.lang,
			)
			const filename = `${format(new Date(), 'yyyy.MM.dd')}_stock_count.xlsx`
			const workbookBuffer = await workbook.xlsx.writeBuffer({
				useStyles: true,
				useSharedStrings: true,
				filename,
			})

			response.attachment(filename).send(workbookBuffer)
		} catch (error: unknown) {
			this.handleRouteError(error, 409, response)
		}
	}
}
