import { ProductState } from './globalEnums'

export const PRODUCT_LIST_WIDTHS_MAP_IN_REM = {
	CHECKBOX: 2,
	NAME: 15,
	LATIN_NAME: 8,
	BARCODE: 10,
	INTERNAL_CODE: 7,
	PRODUCT_FACTORY_CODE: 8,
	BRAND: 6,
	CATEGORY_NAME: 7,
	PRICE_BUY: 8,
	PRICE_SELL: 8,
	WHOLESALE_PRICE: 8,
	SEMI_WHOLESALE_PRICE: 8,
	CURRENCY: 5,
	TAX_RATE: 5,
	UNIT: 5,
	STOCK_QUANTITY: 8,
	STOCK_MIN_QUANTITY: 8,
	SUPPLIER_NAME: 8,
	LOCATION_WAREHOUSE: 8,
	LOCATION_SHELF: 8,
	START_DATE: 6.5,
	STATUS: 5,
	STICKY_RIGHT: 15,
	DISCOUNT: 8,
	COLOR: 6,
	SIZE: 5,
	WEIGHT: 5,
	LENGTH: 5,
	WIDTH: 5,
	HEIGHT: 5,
	FLAVOR: 6,
	DESCRIPTION: 10,
} as const

export const PARTNER_LIST_WIDTHS_MAP_IN_REM = {
	CHECKBOX: 2,
	NAME: 12,
	INTERNAL_CODE: 12,
	CREATED_AT: 10,
	STICKY_RIGHT: 15,
} as const
export const SUPPLIER_LIST_WIDTHS_MAP_IN_REM = {
	CHECKBOX: 2,
	NAME: 12,
	INTERNAL_CODE: 12,
	TOTAL_PAYABLE: 10,
	STICKY_RIGHT: 15,
} as const

export const CUSTOMER_LIST_WIDTHS_MAP_IN_REM = {
	CHECKBOX: 2,
	NAME: 12,
	INTERNAL_CODE: 12,
	TOTAL_RECEIVABLE: 10,
	STICKY_RIGHT: 15,
} as const

export const CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM = {
	CHECKBOX: 2,
	NAME: 12,
	DESCRIPTION: 16,
	PRODUCT_COUNT: 8,
	CREATED_AT: 10,
	STICKY_RIGHT: 15,
} as const

export const LIST_INTERNAL_ONLY_COLUMNS: string[] = ['SUPPLIER']

export const PRODUCT_STATE_CONFIG: ProductStateMap = {
	[ProductState.ACTIVE]: {
		translationKey: 'components.product.states.active',
		color: '#36CE4E',
	},
	[ProductState.INACTIVE]: {
		translationKey: 'components.product.states.inactive',
		color: '#C7C7C7',
	},
	[ProductState.READY_FOR_RESTOCK]: {
		translationKey: 'components.product.states.readyForRestock',
		color: '#F0BB35',
	},

	[ProductState.OUT_OF_STOCK]: {
		translationKey: 'components.product.states.outOfStock',
		color: '#E45151',
	},

	[ProductState.DRAFT]: {
		translationKey: 'components.product.states.draft',
		color: '#FFFFFF',
	},
}

export const productStatusState = (status?: string) =>
	status === ProductState.INACTIVE
		? PRODUCT_STATE_CONFIG[ProductState.INACTIVE]
		: PRODUCT_STATE_CONFIG[ProductState.ACTIVE]

export const productCircleState = (
	status?: string,
	discount?: number | null,
) => {
	if (status === ProductState.INACTIVE) {
		return PRODUCT_STATE_CONFIG[ProductState.INACTIVE]
	}

	if (typeof discount === 'number' && discount !== 0) {
		return { color: '#F0BB35', translationKey: 'common.discount' as const }
	}

	return PRODUCT_STATE_CONFIG[ProductState.ACTIVE]
}
