import { describe, expect, it, vi } from 'vitest'

import { createThenPrint } from '../components/SellingInvoice/createThenPrint'
import { InvoiceStatus } from '../shared/globalEnums'

const setup = (
	overrides: Partial<Parameters<typeof createThenPrint>[0]> = {},
) => {
	const printWindow = { close: vi.fn() } as unknown as Window
	const args = {
		status: InvoiceStatus.PAID,
		isPrintAfterSave: true,
		openPrintWindow: vi.fn(() => printWindow),
		create: vi.fn(async () => ({ invoiceId: 'inv-1' })),
		print: vi.fn(async () => undefined),
		onPrintFailed: vi.fn(),
		...overrides,
	}
	return { args, printWindow }
}

describe('createThenPrint', () => {
	it('prints a finished sale in the window opened before the save', async () => {
		const { args, printWindow } = setup()

		const { printJob } = await createThenPrint(args)
		await printJob

		expect(args.print).toHaveBeenCalledWith('inv-1', printWindow)
	})

	it('never prints a draft or held invoice, and opens no window for it', async () => {
		const { args } = setup({ status: InvoiceStatus.DRAFT })

		const { printJob } = await createThenPrint(args)
		await printJob

		expect(args.openPrintWindow).not.toHaveBeenCalled()
		expect(args.print).not.toHaveBeenCalled()
	})

	it('closes the print window and prints nothing when the save fails', async () => {
		const { args, printWindow } = setup({
			create: vi.fn(async () => {
				throw new Error('Insufficient stock')
			}),
		})

		await expect(createThenPrint(args)).rejects.toThrow('Insufficient stock')

		expect(printWindow.close).toHaveBeenCalled()
		expect(args.print).not.toHaveBeenCalled()
	})

	it('keeps the sale saved when printing fails and reports the print failure', async () => {
		const printError = new Error('Popup blocked')
		const { args } = setup({
			print: vi.fn(async () => {
				throw printError
			}),
		})

		const { invoiceId, printJob } = await createThenPrint(args)
		await printJob

		expect(invoiceId).toBe('inv-1')
		expect(args.onPrintFailed).toHaveBeenCalledWith(printError)
	})
})
