import type { Sort } from '../../db/filterQuery'
import type { DbTx } from '../../db'

import logger, { EntityType } from '../logger/logger'

import { RequestContext } from '../types'
import { TenantResource } from '../tenant'
import {
	createDocument as createDocumentAction,
	deleteDocument as deleteDocumentAction,
	deleteDocuments as deleteDocumentsAction,
	EntityModel,
	getDocumentByField as getDocumentByFieldAction,
	getDocuments as getDocumentsAction,
	updateDocument as updateDocumentAction,
} from './documentActions'
import {
	deleteTenantUser as deleteTenantUserAction,
	updateTenantUser as updateTenantUserAction,
} from './tenantUserActions'
import { IUser } from '../../models/User'
import { UpdateTenantUserRequestBody } from '../types'

interface DocumentReadOperationResponse {
	id?: string[]
	documents: any[]
	error?: RequestError
}

interface RequestError {
	message: string
	errorCode: string
	hint?: string
}
interface GetDocumentsContext {
	requestContext: RequestContext
	collectionName: TenantResource
	model: EntityModel
	sort: Sort
}
interface CreateDocumentContext {
	collectionName: TenantResource
	data: any
	session?: DbTx
}

interface UpdateDocumentContext {
	collectionName: TenantResource
	id: string
	session?: DbTx
}
interface DeleteDocumentContext {
	collectionName: TenantResource
	id: string
}
interface DeleteDocumentsContext {
	collectionName: TenantResource
	fieldName: string
	fieldValues: string[]
}

export default class DocumentController {
	public async getDocuments<T>({
		requestContext,
		collectionName,
		model,
		sort,
	}: GetDocumentsContext): Promise<DocumentReadOperationResponse> {
		const startTime = new Date().getTime()

		try {
			const result = await getDocumentsAction<T>(
				requestContext,
				collectionName,
				model,
				sort,
			)

			logger.debug(`List documents for resource: ${collectionName}`, {
				entity: EntityType.DATABASE,
				userId: requestContext.userId,
				sort,
			})

			return { documents: result }
		} catch (error: any) {
			logger.error(
				`Error listing documents for resource ${collectionName}: ${error?.message || error}`,
				{ entity: EntityType.DATABASE, userId: requestContext.userId },
			)

			throw error
		} finally {
			const endTime = new Date().getTime()

			logger.debug(`LIST ${collectionName}: ${endTime - startTime} ms`, {
				entity: EntityType.DATABASE,
			})
		}
	}

	public async getDocumentByField<T>(
		requestContext: RequestContext,
		resource: TenantResource,
		model: EntityModel,
		{ fieldName, fieldValue }: Record<string, string>,
		session?: DbTx,
	): Promise<T | null> {
		const startTime = new Date().getTime()

		try {
			const result = await getDocumentByFieldAction<T>(
				requestContext,
				resource,
				model,
				{
					fieldName,
					fieldValue,
				},
				session,
			)

			logger.debug(
				`Get document by field for resource: ${resource}, field: ${fieldName}`,
				{
					entity: EntityType.DATABASE,
					userId: requestContext.userId,
					fieldName,
					fieldValue,
				},
			)

			return result
		} catch (error: any) {
			logger.error(
				`Error getting document by field for resource ${resource}, field ${fieldName}: ${error?.message || error}`,
				{
					entity: EntityType.DATABASE,
					userId: requestContext.userId,
					fieldName,
					fieldValue,
				},
			)

			throw error
		} finally {
			const endTime = new Date().getTime()

			logger.debug(`READ_ONE ${resource}: ${endTime - startTime} ms`, {
				entity: EntityType.DATABASE,
			})
		}
	}

	public async createDocument(
		{ collectionName, data, session }: CreateDocumentContext,
		model: EntityModel,
		requestContext: RequestContext,
	): Promise<{ _id: string }> {
		logger.debug(`Creating document for resource: ${collectionName}`, {
			entity: EntityType.DATABASE,
			userId: requestContext.userId,
			data,
		})

		const result = await createDocumentAction(
			requestContext,
			collectionName,
			model,
			data,
			session,
		)

		logger.debug(
			`Created document for resource: ${collectionName} with id: ${result._id}`,
			{
				entity: EntityType.DATABASE,
				result,
			},
		)

		return result
	}

	public async updateDocument(
		{ collectionName, id, session }: UpdateDocumentContext,
		requestContext: RequestContext,
		model: EntityModel,
		payload: Record<string, unknown>,
	) {
		return updateDocumentAction(
			requestContext,
			collectionName,
			model,
			id,
			payload,
			session,
		)
	}

	public async deleteDocument(
		{ collectionName, id }: DeleteDocumentContext,
		requestContext: RequestContext,
		model: EntityModel,
		session?: DbTx,
	) {
		return deleteDocumentAction(
			requestContext,
			collectionName,
			model,
			id,
			session,
		)
	}

	public async deleteDocuments(
		{ collectionName, fieldName, fieldValues }: DeleteDocumentsContext,
		requestContext: RequestContext,
		model: EntityModel,
	) {
		return deleteDocumentsAction(requestContext, collectionName, model, {
			fieldName,
			fieldValues,
		})
	}

	public async updateTenantUser(
		userId: string,
		requestBody: UpdateTenantUserRequestBody,
		requestContext: RequestContext,
	): Promise<IUser> {
		return updateTenantUserAction(userId, requestBody, requestContext)
	}

	public async deleteTenantUser(
		userId: string,
		requestContext: RequestContext,
	): Promise<void> {
		return deleteTenantUserAction(userId, requestContext)
	}
}
