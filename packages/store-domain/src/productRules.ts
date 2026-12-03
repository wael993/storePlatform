export const PRODUCT_NAME_MAX_LENGTH = 100

/**
 * `GET /products?category=` value for products without a category. Category ids are generated ids,
 * so this value never collides with a real one.
 */
export const NO_CATEGORY_FILTER_VALUE = '__none__'

export const hasNoCategory = (categoryId?: string | null): boolean =>
	!categoryId?.trim()
