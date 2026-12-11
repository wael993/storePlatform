import express from 'express'

import ProductController from '../api.controller'
import ActivityAuthorization from '../api.authorize'
import { handleError } from '../../middleware/errorHandler'
import { HttpError, RequestContext } from '../../shared/types'
import { buildRequestContext } from '../../shared/buildRequestContext'
import { ERROR_CODES } from '../../shared/errorCodes'
import EmployeeController from './api.controller'

type EmployeeHttpRequest = express.Request & {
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

export default class EmployeeRoutes {
	private readonly baseRoute = '/api/data'

	public constructor(
		private employeeController: EmployeeController,
		private productController: ProductController,
	) {}

	private async authorizationValidator(
		request: EmployeeHttpRequest,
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

	private getRequestContext(request: EmployeeHttpRequest): RequestContext {
		return buildRequestContext(request)
	}

	private send(
		handler: (
			request: EmployeeHttpRequest,
			requestContext: RequestContext,
		) => Promise<{ status: number; body: unknown }>,
	) {
		return async (
			request: EmployeeHttpRequest,
			response: express.Response,
		): Promise<void> => {
			const requestContext = this.getRequestContext(request)

			try {
				const result = await handler(request, requestContext)

				response.status(result.status).json(result.body)
			} catch (error: unknown) {
				this.handleRouteError(error, 409, response)
			}
		}
	}

	public setRoutes(app: express.Application): void {
		const guard = [this.authorizationValidator.bind(this)]

		app
			.route(`${this.baseRoute}/employees`)
			.get(
				...guard,
				this.send(async (_request, requestContext) => ({
					status: 200,
					body: await this.employeeController.getEmployees(requestContext),
				})),
			)
			.post(
				...guard,
				this.send(async (request, requestContext) => ({
					status: 201,
					body: await this.employeeController.postEmployee(
						requestContext,
						request.body,
					),
				})),
			)

		// Team routes before `/employees/:id`, or Express would read "attendance" as an id
		app.route(`${this.baseRoute}/employees/attendance`).get(
			...guard,
			this.send(async (request, requestContext) => ({
				status: 200,
				body: await this.employeeController.getTeamAttendance(
					request.query.month,
					requestContext,
				),
			})),
		)

		app.route(`${this.baseRoute}/employees/attendance/:date/all-present`).post(
			...guard,
			this.send(async (request, requestContext) => ({
				status: 200,
				body: await this.employeeController.markAllPresent(
					request.params.date,
					requestContext,
				),
			})),
		)

		app
			.route(`${this.baseRoute}/employees/:id`)
			.get(
				...guard,
				this.send(async (request, requestContext) => ({
					status: 200,
					body: await this.employeeController.getEmployee(
						request.params.id,
						requestContext,
					),
				})),
			)
			.patch(
				...guard,
				this.send(async (request, requestContext) => ({
					status: 200,
					body: await this.employeeController.patchEmployee(
						request.params.id,
						requestContext,
						request.body,
					),
				})),
			)

		app.route(`${this.baseRoute}/employees/:id/salaries`).post(
			...guard,
			this.send(async (request, requestContext) => ({
				status: 201,
				body: await this.employeeController.postSalary(
					request.params.id,
					requestContext,
					request.body,
				),
			})),
		)

		app.route(`${this.baseRoute}/employees/:id/attendance`).get(
			...guard,
			this.send(async (request, requestContext) => ({
				status: 200,
				body: await this.employeeController.getAttendance(
					request.params.id,
					request.query.month,
					requestContext,
				),
			})),
		)

		app
			.route(`${this.baseRoute}/employees/:id/attendance/:date`)
			.put(
				...guard,
				this.send(async (request, requestContext) => ({
					status: 200,
					body: await this.employeeController.putAttendanceDay(
						request.params.id,
						request.params.date,
						requestContext,
						request.body,
					),
				})),
			)
			.delete(
				...guard,
				this.send(async (request, requestContext) => ({
					status: 200,
					body: await this.employeeController.deleteAttendanceDay(
						request.params.id,
						request.params.date,
						requestContext,
					),
				})),
			)
	}
}
