import { pgFindOne, pgFindOneAndUpdate } from '../db/filterQuery'
import type { Model } from '../db/modelSchema'
import { BusinessLogicError } from '../middleware/errorHandler'
import { redisCache } from './cache/redisCache'
import { ERROR_CODES } from './errorCodes'
import { getTenantContext } from './tenant'
import type { RequestContext } from './types'

interface RenameRecordInput {
	model: Model
	idField:
		| 'customerId'
		| 'supplierId'
		| 'partnerId'
		| 'categoryId'
		| 'brandId'
		| 'unitId'
		| 'expenseId'
	id: string
	name: unknown
	requestContext: RequestContext
}

const updatedByOf = (requestContext: RequestContext) => ({
	_id: requestContext.userId as string,
	displayName:
		`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim(),
	role: requestContext.user?.role ?? requestContext.role,
	updatedAt: new Date(),
})

const escapeRegex = (value: string): string =>
	value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Renames one master record (customer, supplier, partner, category, brand).
 * Invoices and daily actions keep the name they snapshotted at create.
 * The caller checks the SEE permission first.
 */
export const renameRecord = async ({
	model,
	idField,
	id,
	name,
	requestContext,
}: RenameRecordInput): Promise<void> => {
	const { tenantId } = getTenantContext(requestContext)
	const newName = typeof name === 'string' ? name.trim() : ''

	if (!newName) {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
			'Name is required',
		)
	}

	// Same case-insensitive uniqueness rule as create, ignoring the record itself.
	const duplicate = await pgFindOne(model, tenantId, {
		[idField]: { $ne: id },
		name: new RegExp(`^${escapeRegex(newName)}$`, 'i'),
	})

	if (duplicate) {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
			'Name already exists in this tenant.',
		)
	}

	const updated = await pgFindOneAndUpdate(
		model,
		tenantId,
		{ [idField]: id },
		{
			$set: {
				name: newName,
				updatedBy: updatedByOf(requestContext),
			},
		},
	)

	if (!updated) {
		throw new BusinessLogicError(
			ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
			'Record not found.',
		)
	}

	await redisCache.invalidate(tenantId)
}

interface UpdateDescriptionInput {
	model: Model
	idField: 'categoryId' | 'brandId'
	id: string
	description: unknown
	requestContext: RequestContext
}

/**
 * Sets the description of a category or brand, same rules as create: trimmed, empty = no description.
 * The caller checks the SEE permission first.
 */
export const updateRecordDescription = async ({
	model,
	idField,
	id,
	description,
	requestContext,
}: UpdateDescriptionInput): Promise<void> => {
	if (description != null && typeof description !== 'string') {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
			'Description must be text.',
		)
	}

	const { tenantId } = getTenantContext(requestContext)
	const updated = await pgFindOneAndUpdate(
		model,
		tenantId,
		{ [idField]: id },
		{
			$set: {
				// null clears the column
				description: description?.trim() || null,
				updatedBy: updatedByOf(requestContext),
			},
		},
	)

	if (!updated) {
		throw new BusinessLogicError(
			ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
			'Record not found.',
		)
	}

	await redisCache.invalidate(tenantId)
}
