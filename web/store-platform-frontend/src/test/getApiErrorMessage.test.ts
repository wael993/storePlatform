import i18next from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'

import en from '../i18n/en/translation.json'
import { getTranslatedApiErrorMessage } from '../offline/getApiErrorMessage'

const i18n = i18next.createInstance()
const FALLBACK = 'Failed to save invoice. Please try again.'

const apiError = (data: Record<string, unknown>) => ({ status: 400, data })

describe('getTranslatedApiErrorMessage', () => {
	beforeAll(async () => {
		await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
	})

	it('shows the translated text for a known error code, not the English server message', () => {
		const error = apiError({
			errorCode: 'FIELD_IN_NOT_VALID_FORMAT',
			message:
				'Invoice validation failed: items.0.quantity: Path `quantity` (0) is less than minimum allowed value',
		})

		expect(getTranslatedApiErrorMessage(error, i18n.t, FALLBACK)).toBe(
			en.apiErrors.FIELD_IN_NOT_VALID_FORMAT,
		)
	})

	it('keeps the server message for a code without a translation', () => {
		const error = apiError({
			errorCode: 'SOME_NEW_CODE',
			message: 'Insufficient stock for X',
		})

		expect(getTranslatedApiErrorMessage(error, i18n.t, FALLBACK)).toBe(
			'Insufficient stock for X',
		)
	})

	it('falls back when there is neither code nor message', () => {
		expect(getTranslatedApiErrorMessage(apiError({}), i18n.t, FALLBACK)).toBe(
			FALLBACK,
		)
	})
})
