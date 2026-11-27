import { escapeHtml } from '../../shared/printHtml'
import { compareLanguage } from '../../shared/utils'
import { publicFontUrl } from './InvoicePdfDocument'
import {
	EMPTY_CELL_LABEL,
	isDraftOrCancelled,
	type InvoiceDocumentLine,
	type InvoiceDocumentModel,
} from './invoiceDocumentModel'

/** Printable width of an 80 mm roll (576 dots at 203 dpi). */
const RECEIPT_PRINTABLE_WIDTH_MM = 72

// Thermal printers are black only: no greys or backgrounds (except the watermark), 12px minimum.
// No @page size: the roll's length comes from the printer driver.
const receiptStyles = () => `
@font-face{font-family:'ReceiptArabic';src:url('${publicFontUrl('NotoNaskhArabic-Regular.ttf')}');font-weight:400}
@font-face{font-family:'ReceiptArabic';src:url('${publicFontUrl('NotoNaskhArabic-Bold.ttf')}');font-weight:700}
@page{margin:0}
html{background:#fff}
html,body{margin:0;padding:0;color:#000}
body{position:relative;width:${RECEIPT_PRINTABLE_WIDTH_MM}mm;margin:0 auto;padding:3mm 0 6mm;font:12px/1.35 'ReceiptArabic',Arial,sans-serif}
.center{text-align:center}
.store{font-size:16px;font-weight:700}
.pre{white-space:pre-line}
.logo{display:block;max-width:40mm;max-height:20mm;margin:0 auto 2mm}
.qr{display:block;width:28mm;height:28mm;margin:2mm auto}
hr{border:0;border-top:1px dashed #000;margin:2mm 0}
.row{display:flex;justify-content:space-between;gap:2mm}
.row span:last-child{white-space:nowrap}
.item{margin-bottom:1.5mm}
.item-name{font-weight:700}
.grand{font-size:16px;font-weight:700}
/* Draft/cancelled, same look as the A4 watermark (font, weight, angle), in a
   light grey (18% opacity: thermal dithering prints grey darker than on screen); the one exception to black-only. Size: see
   watermarkFontSize. Behind the text: z-index -1, and body has no own background. */
.watermark{position:absolute;top:50%;left:50%;z-index:-1;transform:translate(-50%,-50%) rotate(-28deg);font-family:'ReceiptArabic',Arial,sans-serif;font-weight:700;white-space:nowrap;color:#000;opacity:.18}
`

const WATERMARK_MAX_FONT_PX = 80
// ≈ 72 mm of tilted width in px: a word of n letters gets this / n px.
const WATERMARK_WIDTH_BUDGET_PX = 480

/** As big as the roll allows: "Draft" fills the width, "Cancelled" still fits. */
const watermarkFontSize = (word: string) =>
	Math.min(
		WATERMARK_MAX_FONT_PX,
		Math.floor(WATERMARK_WIDTH_BUDGET_PX / Math.max(word.length, 1)),
	)

const row = (label: string, value: string, className = '') =>
	`<div class="row ${className}"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`

const optionalRow = (label: string, value?: string) =>
	value ? row(label, value) : ''

const lineHtml = (line: InvoiceDocumentLine, model: InvoiceDocumentModel) => {
	const quantity = `${line.quantity} ${line.unit}`.trim()
	const discountRow =
		line.discountLabel === EMPTY_CELL_LABEL
			? ''
			: row(model.labels.discount, line.discountLabel)

	return `<div class="item"><div class="item-name">${escapeHtml(line.name)}</div>${row(
		`${quantity} × ${model.formatAmount(line.unitPrice)}`,
		model.formatAmount(line.lineTotal),
	)}${discountRow}</div>`
}

const headerHtml = (model: InvoiceDocumentModel) => {
	const { brand, labels } = model
	const logo = brand.logoUrl
		? `<img class="logo" src="${escapeHtml(brand.logoUrl)}" alt="">`
		: ''
	const address = brand.address
		? `<div class="pre">${escapeHtml(brand.address)}</div>`
		: ''
	const phone = brand.phone
		? `<div>${escapeHtml(`${labels.phone}: ${brand.phone}`)}</div>`
		: ''
	const email = brand.email
		? `<div>${escapeHtml(`${labels.email}: ${brand.email}`)}</div>`
		: ''
	const taxNumber = brand.taxNumber
		? `<div>${escapeHtml(`${labels.taxNumber}: ${brand.taxNumber}`)}</div>`
		: ''

	return `<div class="center">${logo}<div class="store">${escapeHtml(brand.displayName)}</div>${address}${phone}${email}${taxNumber}</div>`
}

const totalsHtml = (model: InvoiceDocumentModel) => {
	const { labels, formatAmount } = model
	const grandTotal = `${formatAmount(model.grandTotal)} ${model.currencyLabel}`

	return [
		row(labels.subtotal, formatAmount(model.subtotal)),
		model.discount > 0
			? row(labels.invoiceDiscount, formatAmount(model.discount))
			: '',
		model.tax > 0 ? row(labels.tax, formatAmount(model.tax)) : '',
		row(labels.grandTotal, grandTotal.trim(), 'grand'),
		row(labels.paid, formatAmount(model.paid)),
		model.due > 0 ? row(labels.due, formatAmount(model.due)) : '',
		row(labels.paymentType, model.paymentTypeLabel),
	].join('')
}

const footerHtml = (model: InvoiceDocumentModel) => {
	const { brand } = model
	const notes = model.notes
		? `<div class="pre">${escapeHtml(model.notes)}</div><hr>`
		: ''
	const qr = brand.qrUrl
		? `<img class="qr" src="${escapeHtml(brand.qrUrl)}" alt="">`
		: ''
	const footerNote = brand.footerNote
		? `<div class="center pre">${escapeHtml(brand.footerNote)}</div>`
		: ''

	return `${notes}${qr}${footerNote}`
}

/** 80 mm thermal receipt for one invoice, as a full HTML document to print. */
export const buildInvoiceReceiptHtml = (
	model: InvoiceDocumentModel,
	language: string,
) => {
	const { isArabic } = compareLanguage(language)
	const { labels } = model
	const lines = model.lines.map(line => lineHtml(line, model)).join('')
	const watermark = isDraftOrCancelled(model.status)
		? `<div class="watermark" style="font-size:${watermarkFontSize(model.statusLabel)}px" aria-hidden="true">${escapeHtml(model.statusLabel)}</div>`
		: ''

	return `<!DOCTYPE html><html lang="${escapeHtml(language)}" dir="${isArabic ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(model.invoiceNumber)}</title><style>${receiptStyles()}</style></head><body>
${watermark}${headerHtml(model)}<hr>
${row(labels.invoiceNumber, model.invoiceNumber)}
${row(labels.date, `${model.invoiceDate} ${model.invoiceTime}`)}
${row(labels.status, model.statusLabel)}
${row(labels.billTo, model.partyName)}
${optionalRow(labels.salesPerson, model.salesPerson)}<hr>
${lines}<hr>
${totalsHtml(model)}<hr>
${footerHtml(model)}
</body></html>`
}
