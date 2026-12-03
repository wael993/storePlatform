import { pgFind, pgFindOne } from '../../db/filterQuery'
import { BusinessLogicError } from '../../middleware/errorHandler'
import { Category } from '../../models/Category'
import { Product } from '../../models/Products'
import { ERROR_CODES } from '../../shared/errorCodes'
import logger, { EntityType } from '../../shared/logger/logger'
import DocumentController from '../../shared/documents/documentController'
import { redisCache } from '../../shared/cache/redisCache'
import { COLLECTION_NAMES } from '../../shared/general'
import { SEE } from '../../shared/seeCatalog'
import { ensureSeeIds } from '../../shared/seePermissions'
import {
	renameRecord,
	updateRecordDescription,
} from '../../shared/renameRecord'
import {
	DeleteBlockReason,
	stampDeleteAvailability,
} from '../../shared/deleteBlock'
import { ensureTenantAccess, getTenantContext } from '../../shared/tenant'
import { loadAccessibleProductIds } from '../../shared/warehouseAccess'
import { countProductsByField } from '../../db/repos/products'
import { resolveSyncClientId } from '../../shared/uuid'
import {
	CategoriesResponse,
	CategoryDocument,
	CategoryRequestBody,
	RequestContext,
} from '../../shared/types'

export default class CategoryController {
	constructor(private documentController: DocumentController) {}

	private getTenantId(requestContext: RequestContext): string {
		return requestContext.tenantId || 'global'
	}

	private escapeRegex(value: string): string {
		return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	}

	private async invalidateCategoryCache(
		requestContext: RequestContext,
	): Promise<void> {
		const tenantId = this.getTenantId(requestContext)

		await redisCache.invalidate(tenantId)
	}

	/**
	 * Products per category for the Categories page, counted over the products this user may see, so a count
	 * matches the list that opens. Not cached: it depends on the caller's warehouse scope.
	 */
	public async getCategoryProductCounts(
		requestContext: RequestContext,
	): Promise<{ data: Array<{ categoryId: string | null; count: number }> }> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.CATEGORIES)
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.PRODUCTS)
		const { tenantId } = getTenantContext(requestContext)
		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			tenantId,
		)

		const counts = await countProductsByField({
			tenantId,
			productIds: accessibleProductIds,
			field: 'categoryId',
		})

		return {
			data: counts.map(({ groupId, count }) => ({
				categoryId: groupId,
				count,
			})),
		}
	}

	public async getCategories(
		requestContext: RequestContext,
	): Promise<CategoriesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await redisCache.readThrough(
			redisCache.buildCategoryListKey(tenantId),
			tenantId,
			async (): Promise<CategoriesResponse> => {
				const categories = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.CATEGORIES,
					model: Category,
					sort: { name: 1 },
				})

				const data = categories.documents.map((category: CategoryDocument) => ({
					categoryId: category.categoryId,
					name: category.name,
					description: category.description,
					parentCategoryId: category.parentCategoryId,
					createdAt: category.createdAt?.toISOString?.(),
					updatedAt: category.updatedAt?.toISOString?.(),
					createdBy: category.createdBy,
					updatedBy: category.updatedBy,
				}))

				return {
					data,
					totalCount: data.length,
				}
			},
		)

		return {
			...response,
			data: await this.withCategoryDeleteFlags(tenantId, response.data),
		}
	}

	public async getCategory(
		categoryId: string,
		requestContext: RequestContext,
	): Promise<CategoryDocument | null> {
		return this.documentController.getDocumentByField<CategoryDocument>(
			requestContext,
			COLLECTION_NAMES.CATEGORIES,
			Category,
			{ fieldName: 'categoryId', fieldValue: categoryId },
		)
	}

	public async postCategory(
		requestBody: CategoryRequestBody,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.categoriesAdd])
		const tenantContext = getTenantContext(requestContext)

		if (!requestBody.name?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Category name is required',
			)
		}

		const existing = await pgFindOne(Category, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(requestBody.name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Category already exists in this tenant.',
			)
		}

		const categoryId = resolveSyncClientId(requestBody.categoryId)

		const existingById = await pgFindOne(Category, tenantContext.tenantId, {
			categoryId,
		})

		if (existingById) {
			return {
				_id: String(existingById._id),
				categoryId: existingById.categoryId,
			}
		}

		const categoryData: Record<string, unknown> = {
			categoryId,
			name: requestBody.name.trim(),
			description: requestBody.description?.trim(),
			parentCategoryId: requestBody.parentCategoryId,
		}

		logger.info('saving category to database.....', {
			entity: EntityType.DATABASE,
			categoryId,
			name: categoryData.name,
		})

		await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.CATEGORIES, data: categoryData },
			Category,
			requestContext,
		)

		logger.info('category created successfully.....', {
			entity: EntityType.DATABASE,
			categoryId,
			name: categoryData.name,
		})

		await this.invalidateCategoryCache(requestContext)

		return { _id: categoryId }
	}

	public async renameCategory(
		categoryId: string,
		name: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.categoriesAdd])
		await renameRecord({
			model: Category,
			idField: 'categoryId',
			id: categoryId,
			name,
			requestContext,
		})
	}

	public async updateCategoryDescription(
		categoryId: string,
		description: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.categoriesAdd])
		await updateRecordDescription({
			model: Category,
			idField: 'categoryId',
			id: categoryId,
			description,
			requestContext,
		})
	}

	private async findCategoryDeleteBlocks(tenantId: string, ids: string[]) {
		const uniqueIds = [...new Set(ids.filter(Boolean))]
		const blocked = new Map<string, string>()
		const products = await pgFind(
			Product,
			tenantId,
			{ categoryId: { $in: uniqueIds } },
			{ select: { categoryId: 1 } },
		)

		for (const row of products) {
			if (row.categoryId && !blocked.has(row.categoryId)) {
				blocked.set(row.categoryId, DeleteBlockReason.products)
			}
		}

		return blocked
	}

	private async withCategoryDeleteFlags<T extends { categoryId: string }>(
		tenantId: string,
		rows: T[],
	) {
		const blocked = await this.findCategoryDeleteBlocks(
			tenantId,
			rows.map(row => row.categoryId),
		)

		return stampDeleteAvailability(rows, row => row.categoryId, blocked)
	}

	public async deleteCategory(
		categoryId: string,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.categoriesDelete])

		const tenantContext = getTenantContext(requestContext)
		const blocked = await this.findCategoryDeleteBlocks(
			tenantContext.tenantId,
			[categoryId],
		)
		const reason = blocked.get(categoryId)

		if (reason) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				reason,
			)
		}

		const deleteResponse = await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.CATEGORIES, id: categoryId },
			requestContext,
			Category,
		)

		await this.invalidateCategoryCache(requestContext)

		return deleteResponse
	}

	public async bulkDeleteCategories(
		categoryIds: string[],
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.categoriesDelete])

		const tenantContext = getTenantContext(requestContext)
		const ids = [...new Set(categoryIds.filter(Boolean))]
		const blocked = await this.findCategoryDeleteBlocks(
			tenantContext.tenantId,
			ids,
		)
		const deleted: string[] = []
		const blockedRows: Array<{ categoryId: string; reason: string }> = []

		for (const categoryId of ids) {
			const reason = blocked.get(categoryId)

			if (reason) {
				blockedRows.push({ categoryId, reason })

				continue
			}

			try {
				await this.documentController.deleteDocument(
					{ collectionName: COLLECTION_NAMES.CATEGORIES, id: categoryId },
					requestContext,
					Category,
				)

				deleted.push(categoryId)
			} catch {
				blockedRows.push({
					categoryId,
					reason: 'Category could not be deleted.',
				})
			}
		}

		if (deleted.length) {
			await this.invalidateCategoryCache(requestContext)
		}

		return { deleted, blocked: blockedRows }
	}
}
