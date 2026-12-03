import { useMemo } from 'react'
import {
	type ClassificationResource,
	useCreateCategoryMutation,
	useGetCategoriesQuery,
} from '../../api/apiStore'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { buildRoutePath } from '../../shared/routes'
import { SEE, type SeeId } from '../../shared/seeFlags'

/** One row of a Classifications tab, whatever the list (category, brand). */
export type ClassificationRow = {
	id: string
	name: string
	description?: string
	createdAt?: string
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

/** i18n keys of one tab; every tab has the same set. */
type ClassificationTexts = {
	pageTitle: string
	add: string
	name: string
	description: string
	createdAt: string
	productCount: string
	none: string
	delete: string
	deleteConfirm: string
	deleteSuccess: string
	deleteError: string
	deleteSelected: string
	deleteSelectedConfirm: string
	deleteSelectedSuccess: string
	moveAction: string
	moveTitle: string
	moveHint: string
	moveTarget: string
	moveConfirm: string
	moveSuccess: string
	movePartial: string
	moveError: string
}

type CreateClassificationTrigger = (body: {
	name: string
	description?: string
}) => { unwrap: () => Promise<unknown> }

/**
 * Everything that differs between the Classifications tabs. The screens (list, products of one entry,
 * move dialog) are shared and read only from here.
 */
export type ClassificationKind = {
	resource: ClassificationResource
	/** `GET /products` filter parameter */
	productFilter: 'category' | 'brand'
	/** product field changed by "Move to …" (bulk edit) */
	productField: 'categoryId' | 'brandId'
	routeById: (id: string) => string
	listBreadcrumb: BreadCrumbItem
	entryBreadcrumb: BreadCrumbItem
	seeAdd: SeeId
	seeDelete: SeeId
	texts: ClassificationTexts
	useRows: () => { rows: ClassificationRow[]; isLoading: boolean }
	useCreate: () => readonly [
		CreateClassificationTrigger,
		{ isLoading: boolean },
	]
}

const useCategoryRows = () => {
	const { data, isLoading } = useGetCategoriesQuery()
	const rows = useMemo(
		() =>
			(data ?? []).map(category => ({
				id: category.categoryId,
				name: category.name,
				description: category.description,
				createdAt: category.createdAt,
				isDeletable: category.isDeletable,
				deleteBlockReason: category.deleteBlockReason,
			})),
		[data],
	)

	return { rows, isLoading }
}

export const CATEGORY_KIND: ClassificationKind = {
	resource: 'categories',
	productFilter: 'category',
	productField: 'categoryId',
	routeById: buildRoutePath.categoryById,
	listBreadcrumb: BreadCrumbItem.CATEGORIES,
	entryBreadcrumb: BreadCrumbItem.CATEGORY,
	seeAdd: SEE.categoriesAdd,
	seeDelete: SEE.categoriesDelete,
	texts: {
		pageTitle: 'components.pageHeaders.categories',
		add: 'common.addCategory',
		name: 'category.list.name',
		description: 'category.list.description',
		createdAt: 'category.list.createdAt',
		productCount: 'category.list.productCount',
		none: 'category.noCategory',
		delete: 'category.deleteCategory',
		deleteConfirm: 'category.deleteCategoryConfirm',
		deleteSuccess: 'category.deleteCategorySuccess',
		deleteError: 'category.deleteCategoryError',
		deleteSelected: 'category.deleteSelected',
		deleteSelectedConfirm: 'category.deleteSelectedConfirm',
		deleteSelectedSuccess: 'category.deleteSelectedSuccess',
		moveAction: 'category.move.action',
		moveTitle: 'category.move.title',
		moveHint: 'category.move.hint',
		moveTarget: 'category.move.target',
		moveConfirm: 'category.move.confirm',
		moveSuccess: 'category.move.success',
		movePartial: 'category.move.partial',
		moveError: 'category.move.error',
	},
	useRows: useCategoryRows,
	useCreate: useCreateCategoryMutation,
}
