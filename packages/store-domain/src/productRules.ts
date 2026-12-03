export const PRODUCT_NAME_MAX_LENGTH = 100

/**
 * `GET /products?category=` / `?brand=` value for products without one. Category and brand ids are
 * generated ids, so this value never collides with a real one.
 */
export const NO_VALUE_FILTER = '__none__'

/** Missing, empty or only spaces: the product has no category (or brand). */
export const isBlankId = (id?: string | null): boolean => !id?.trim()
