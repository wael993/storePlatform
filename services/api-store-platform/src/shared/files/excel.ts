import { Workbook, type Column } from 'exceljs'
import { DailyAction } from '../types/api'

type ExcelHeader = Partial<Column>

const parseNumber = (value?: string) => {
	if (!value) return ''

	const numberValue = Number(value)

	return Number.isNaN(numberValue) ? value : numberValue
}

export const generateDailyActionsExcel = (dailyActions: DailyAction[]) => {
	const workbook = new Workbook()
	const worksheet = workbook.addWorksheet('Daily Actions')
	const feeNumberFormat = '#,##0.00 "SYP"'

	const formatExcelRow = (row: Record<string, unknown>) => {
		const formattedObject: Record<string, unknown> = {}

		Object.keys(row).forEach(key => {
			formattedObject[key] = row[key] ?? ''
		})

		return formattedObject
	}

	const headers: ExcelHeader[] = [
		{ header: 'Entry Type', key: 'entryType', width: 20 },
		{ header: 'Product Name', key: 'productName', width: 20 },
		{ header: 'Expense Name', key: 'expenseName', width: 20 },
		{ header: 'Invoice Number', key: 'invoiceNumber', width: 20 },
		{ header: 'Invoice Date', key: 'invoiceDate', width: 20 },
		{ header: 'Supplier Name', key: 'supplierName', width: 20 },
		{ header: 'Customer Name', key: 'customerName', width: 20 },
		{ header: 'Currency Name', key: 'currencyName', width: 20 },
		{ header: 'Unit Name', key: 'unitName', width: 20 },
		{ header: 'Weight', key: 'weight', width: 20 },
		{
			header: 'Single Unit Price',
			key: 'singleUnitPrice',
			width: 20,
			style: {
				numFmt: feeNumberFormat,
			},
		},
		{
			header: 'Total Price',
			key: 'totalPrice',
			width: 20,
			style: {
				numFmt: feeNumberFormat,
			},
		},
	]

	worksheet.columns = headers

	const rows: Record<string, unknown>[] = []

	dailyActions.forEach(dailyAction => {
		const row = {
			entryType: dailyAction.entryType,
			productName: dailyAction.productName,
			expenseName: dailyAction.expenseName,
			invoiceNumber: dailyAction.invoiceNumber,
			invoiceDate: dailyAction.invoiceDate
				? new Date(dailyAction.invoiceDate)
				: undefined,
			supplierName: dailyAction.supplierName,
			customerName: dailyAction.customerName,
			currencyName: dailyAction.currencyName,
			unitName: dailyAction.unitName,
			weight: dailyAction.weight,
			singleUnitPrice: parseNumber(dailyAction.singleUnitPrice),
			totalPrice: parseNumber(dailyAction.totalPrice),
		}

		rows.push(formatExcelRow(row))
	})

	rows.forEach(row => {
		const excelRow = worksheet.addRow(row)

		excelRow.alignment = {
			wrapText: true,
			vertical: 'middle',
			horizontal: 'left',
		}
	})

	return workbook
}

export const STOCK_COUNT_EXCEL_LANGUAGES = ['en', 'ar', 'de'] as const
export type StockCountExcelLanguage =
	(typeof STOCK_COUNT_EXCEL_LANGUAGES)[number]

// The file is built here, so its headers are translated here (the web i18n files never reach the server).
const STOCK_COUNT_EXCEL_HEADERS: Record<
	StockCountExcelLanguage,
	{
		productName: string
		barcode: string
		countedQuantity: string
		expectedQuantity: string
		currentQuantity: string
		isMatch: string
		yes: string
		no: string
	}
> = {
	en: {
		productName: 'Product name',
		barcode: 'Barcode',
		countedQuantity: 'Count',
		expectedQuantity: 'Expected count',
		currentQuantity: 'Stock now',
		isMatch: 'Correct',
		yes: 'yes',
		no: 'no',
	},
	ar: {
		productName: 'اسم المنتج',
		barcode: 'الباركود',
		countedQuantity: 'العدد',
		expectedQuantity: 'العدد المتوقع',
		currentQuantity: 'الرصيد الآن',
		isMatch: 'مطابق',
		yes: 'نعم',
		no: 'لا',
	},
	de: {
		productName: 'Produktname',
		barcode: 'Barcode',
		countedQuantity: 'Gezählt',
		expectedQuantity: 'Erwartet',
		currentQuantity: 'Bestand jetzt',
		isMatch: 'Stimmt',
		yes: 'ja',
		no: 'nein',
	},
}

export const generateStockCountExcel = (
	lines: Array<{
		name: string | null
		barcode: string | null
		countedQuantity: number
		expectedQuantity: number
		currentQuantity: number
	}>,
	language: StockCountExcelLanguage,
) => {
	const labels = STOCK_COUNT_EXCEL_HEADERS[language]
	const workbook = new Workbook()
	const worksheet = workbook.addWorksheet('Stock count', {
		views: [{ rightToLeft: language === 'ar' }],
	})

	worksheet.columns = [
		{ header: labels.productName, key: 'productName', width: 32 },
		{ header: labels.barcode, key: 'barcode', width: 20 },
		{ header: labels.countedQuantity, key: 'countedQuantity', width: 14 },
		{ header: labels.expectedQuantity, key: 'expectedQuantity', width: 14 },
		{ header: labels.currentQuantity, key: 'currentQuantity', width: 14 },
		{ header: labels.isMatch, key: 'isMatch', width: 10 },
	]

	for (const line of lines) {
		worksheet.addRow({
			productName: line.name ?? '',
			barcode: line.barcode ?? '',
			countedQuantity: line.countedQuantity,
			expectedQuantity: line.expectedQuantity,
			currentQuantity: line.currentQuantity,
			isMatch:
				line.countedQuantity === line.expectedQuantity ? labels.yes : labels.no,
		})
	}

	return workbook
}
