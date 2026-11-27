import { InvoiceStatus } from '../../shared/globalEnums'

/**
 * Creates a selling invoice and, when "Print after save" is on, prints it.
 * Call it synchronously from the click: the A4 window opens before the first
 * await, so popup blockers allow it. The sale is saved before printing starts,
 * so a print failure is reported through `onPrintFailed`, never thrown.
 */
export const createThenPrint = async ({
	status,
	isPrintAfterSave,
	openPrintWindow,
	create,
	print,
	onPrintFailed,
}: {
	status: InvoiceStatus
	isPrintAfterSave: boolean
	/** A4 only; returns null for the receipt or when the popup is blocked. */
	openPrintWindow: () => Window | null
	create: () => Promise<{ invoiceId: string }>
	print: (invoiceId: string, printWindow: Window | null) => Promise<void>
	onPrintFailed: (error: unknown) => void
}) => {
	// Hold and Save draft are not a finished sale: they never print.
	const shouldPrint = isPrintAfterSave && status !== InvoiceStatus.DRAFT
	const printWindow = shouldPrint ? openPrintWindow() : null

	let saved: { invoiceId: string }
	try {
		saved = await create()
	} catch (error) {
		printWindow?.close()
		throw error
	}

	const printJob = shouldPrint
		? print(saved.invoiceId, printWindow).catch(onPrintFailed)
		: Promise.resolve()

	return { invoiceId: saved.invoiceId, printJob }
}
