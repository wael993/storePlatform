import { useMemo } from 'react'
import {
	type ClassificationResource,
	useCreateBrandMutation,
	useCreateCategoryMutation,
	useGetBrandsQuery,
	useCreateUnitMutation,
	useGetCategoriesQuery,
	useGetUnitsQuery,
} from '../../api/apiStore'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { buildRoutePath, fullPaths } from '../../shared/routes'
import { SEE, type SeeId } from '../../shared/seeFlags'

/** One row of a Classifications tab, whatever the list (category, brand, unit). */
export type ClassificationRow = {
	id: string
	name: string
	description?: string
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

/** i18n keys of one tab; every tab has the same set. */
type ClassificationTexts = {
	pageTitle: string
	tab: string
	add: string
	addError: string
	name: string
	/** none = the list has no description (units): no column, no field */
	description?: string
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
	productFilter: 'category' | 'brand' | 'unit'
	/** product field changed by "Move to …" (bulk edit) */
	productField: 'categoryId' | 'brandId' | 'unitId'
	/** the tab's own page */
	listPath: string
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

/** Category, brand and unit rows carry the same fields under their own id name. */
const toRows = <T extends Omit<ClassificationRow, 'id'>>(
	records: T[] | undefined,
	idOf: (record: T) => string,
): ClassificationRow[] =>
	(records ?? []).map(record => ({
		id: idOf(record),
		name: record.name,
		description: record.description,
		isDeletable: record.isDeletable,
		deleteBlockReason: record.deleteBlockReason,
	}))

const useCategoryRows = () => {
	const { data, isLoading } = useGetCategoriesQuery()
	const rows = useMemo(
		() => toRows(data, category => category.categoryId),
		[data],
	)

	return { rows, isLoading }
}

export const CATEGORY_KIND: ClassificationKind = {
	resource: 'categories',
	productFilter: 'category',
	productField: 'categoryId',
	listPath: fullPaths.CATEGORIES,
	routeById: buildRoutePath.categoryById,
	listBreadcrumb: BreadCrumbItem.CATEGORIES,
	entryBreadcrumb: BreadCrumbItem.CATEGORY,
	seeAdd: SEE.categoriesAdd,
	seeDelete: SEE.categoriesDelete,
	texts: {
		pageTitle: 'components.pageHeaders.classifications',
		tab: 'components.pageHeaders.categories',
		add: 'common.addCategory',
		addError: 'category.addError',
		name: 'category.list.name',
		description: 'category.list.description',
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

const useBrandRows = () => {
	const { data, isLoading } = useGetBrandsQuery()
	const rows = useMemo(() => toRows(data, brand => brand.brandId), [data])

	return { rows, isLoading }
}

export const BRAND_KIND: ClassificationKind = {
	resource: 'brands',
	productFilter: 'brand',
	productField: 'brandId',
	listPath: fullPaths.BRANDS,
	routeById: buildRoutePath.brandById,
	listBreadcrumb: BreadCrumbItem.BRANDS,
	entryBreadcrumb: BreadCrumbItem.BRAND,
	seeAdd: SEE.brandsAdd,
	seeDelete: SEE.brandsDelete,
	texts: {
		pageTitle: 'components.pageHeaders.classifications',
		tab: 'components.pageHeaders.brands',
		add: 'brand.add',
		addError: 'brand.addError',
		name: 'brand.list.name',
		description: 'brand.list.description',
		productCount: 'brand.list.productCount',
		none: 'brand.noBrand',
		delete: 'brand.deleteBrand',
		deleteConfirm: 'brand.deleteBrandConfirm',
		deleteSuccess: 'brand.deleteBrandSuccess',
		deleteError: 'brand.deleteBrandError',
		deleteSelected: 'brand.deleteSelected',
		deleteSelectedConfirm: 'brand.deleteSelectedConfirm',
		deleteSelectedSuccess: 'brand.deleteSelectedSuccess',
		moveAction: 'brand.move.action',
		moveTitle: 'brand.move.title',
		moveHint: 'brand.move.hint',
		moveTarget: 'brand.move.target',
		moveConfirm: 'brand.move.confirm',
		moveSuccess: 'brand.move.success',
		movePartial: 'brand.move.partial',
		moveError: 'brand.move.error',
	},
	useRows: useBrandRows,
	useCreate: useCreateBrandMutation,
}

const useUnitRows = () => {
	const { data, isLoading } = useGetUnitsQuery({})
	const rows = useMemo(() => toRows(data, unit => unit.unitId), [data])

	return { rows, isLoading }
}

export const UNIT_KIND: ClassificationKind = {
	resource: 'units',
	productFilter: 'unit',
	productField: 'unitId',
	listPath: fullPaths.UNITS,
	routeById: buildRoutePath.unitById,
	listBreadcrumb: BreadCrumbItem.UNITS,
	entryBreadcrumb: BreadCrumbItem.UNIT,
	seeAdd: SEE.unitsAdd,
	seeDelete: SEE.unitsDelete,
	texts: {
		pageTitle: 'components.pageHeaders.classifications',
		tab: 'components.pageHeaders.units',
		add: 'unit.add',
		addError: 'unit.addError',
		name: 'unit.list.name',
		productCount: 'unit.list.productCount',
		none: 'unit.noUnit',
		delete: 'unit.deleteUnit',
		deleteConfirm: 'unit.deleteUnitConfirm',
		deleteSuccess: 'unit.deleteUnitSuccess',
		deleteError: 'unit.deleteUnitError',
		deleteSelected: 'unit.deleteSelected',
		deleteSelectedConfirm: 'unit.deleteSelectedConfirm',
		deleteSelectedSuccess: 'unit.deleteSelectedSuccess',
		moveAction: 'unit.move.action',
		moveTitle: 'unit.move.title',
		moveHint: 'unit.move.hint',
		moveTarget: 'unit.move.target',
		moveConfirm: 'unit.move.confirm',
		moveSuccess: 'unit.move.success',
		movePartial: 'unit.move.partial',
		moveError: 'unit.move.error',
	},
	useRows: useUnitRows,
	useCreate: useCreateUnitMutation,
}

/** Tab order on the Classifications page. */
export const CLASSIFICATION_KINDS = [CATEGORY_KIND, BRAND_KIND, UNIT_KIND]
