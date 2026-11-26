import type { FetchBaseQueryError } from '@reduxjs/toolkit/query'
import type { TFunction } from 'i18next'

export const getApiErrorMessage = (
	apiError: unknown,
	fallback: string,
): string => {
	if (!apiError) return fallback

	const errorObj = apiError as FetchBaseQueryError & {
		data?: { message?: string }
		error?: string
	}

	if (errorObj.status === 'FETCH_ERROR') {
		return fallback
	}

	if (typeof errorObj.data === 'object' && errorObj.data?.message) {
		return errorObj.data.message
	}

	if (typeof errorObj.error === 'string' && errorObj.error.trim()) {
		return errorObj.error
	}

	return fallback
}

/**
 * User text for an API error: the `apiErrors.<errorCode>` translation when the server
 * sent a code that has one (the English `message` is for logs), else as `getApiErrorMessage`.
 */
export const getTranslatedApiErrorMessage = (
	apiError: unknown,
	t: TFunction,
	fallback: string,
): string => {
	const message = getApiErrorMessage(apiError, fallback)
	const errorCode = (apiError as { data?: { errorCode?: unknown } } | null)
		?.data?.errorCode

	if (typeof errorCode !== 'string' || !errorCode) return message

	return t(`apiErrors.${errorCode}`, { defaultValue: message })
}
