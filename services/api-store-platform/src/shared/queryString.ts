/** A query parameter as one string; arrays and nested objects (`?a=1&a=2`, `?a[b]=1`) count as missing. */
export const queryString = (value: unknown): string | undefined =>
	typeof value === 'string' ? value : undefined
