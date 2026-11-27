// Same precision as invoices and stock moves: fractions allowed, never zero.
export const parseTransferQty = (quantityText: string): number =>
	quantityText.trim() === '' ? Number.NaN : Number(quantityText)

export const isTransferQtyValid = (
	quantity: number,
	sourceQty: number,
): boolean => Number.isFinite(quantity) && quantity > 0 && quantity <= sourceQty
