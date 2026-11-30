import {
	InvoicePaymentStatus,
	InvoicePaymentType,
	InvoiceStatus,
	InvoiceUiStatus,
} from './globalEnums'

export const today = new Date()

/** Invoices in these statuses never count toward a customer or supplier balance (Node sums and SQL totals). */
export const BALANCE_EXCLUDED_INVOICE_STATUSES: readonly string[] = [
	InvoiceStatus.DRAFT,
	InvoiceStatus.CANCELLED,
	InvoiceStatus.VOID,
]

export const mapInvoiceFiltersToUiStatus = (
	invoice: Record<string, unknown>,
): string => {
	if (invoice.status === InvoiceStatus.DRAFT) return InvoiceUiStatus.DRAFT

	if (invoice.status === InvoiceStatus.CANCELLED) {
		return InvoiceUiStatus.CANCELLED
	}

	if (invoice.status === InvoiceStatus.PAID) return InvoiceUiStatus.PAID

	if (invoice.status === InvoiceStatus.PARTIAL) return InvoiceUiStatus.PARTIAL

	if (
		invoice.paymentType === InvoicePaymentType.CREDIT &&
		invoice.paymentStatus !== InvoicePaymentStatus.PAID
	) {
		return InvoiceUiStatus.CREDIT
	}

	if (invoice.paymentStatus === InvoicePaymentStatus.PARTIAL) {
		return InvoiceUiStatus.PARTIAL
	}

	return String(invoice.status ?? InvoiceStatus.CONFIRMED)
}
