const TITLE_KEYS = [
	'invoiceNumber',
	'name',
	'productName',
	'customerName',
	'supplierName',
	'partnerName',
] as const

const titleText = (value: unknown): string => {
	if (typeof value === 'string') return value.trim()
	if (typeof value === 'number' && Number.isFinite(value)) return String(value)
	return ''
}

export const outboxEntryTitle = (payload: unknown): string => {
	if (!payload || typeof payload !== 'object') return ''

	const record = payload as Record<string, unknown>

	for (const key of TITLE_KEYS) {
		const text = titleText(record[key])
		if (text) return text
	}

	return ''
}
