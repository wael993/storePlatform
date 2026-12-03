import {
	Box,
	Button,
	Checkbox,
	Flex,
	Grid,
	HStack,
	Icon,
	IconButton,
	Input,
	Spinner,
	Text,
	Textarea,
	VStack,
} from '@chakra-ui/react'
import { AddIcon, CloseIcon } from '@chakra-ui/icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
	useGetCustomerNamesQuery,
	useGetInvoiceSettingsQuery,
	useGetPartnerNamesQuery,
	useGetProjectsQuery,
	useGetSupplierNamesQuery,
	useGetSellingInvoiceQuery,
	usePostSellingInvoiceMutation,
	useUpdateSellingInvoiceMutation,
} from '../../api/apiStore'
import { useUser } from '../../shared/hooks/useUser'
import { getTenantActions } from '../../shared/utils'
import { useWarehouseScope } from '../../shared/hooks/useWarehouseScope'
import { useSee } from '../../shared/hooks/useSee'
import { SEE } from '../../shared/seeFlags'
import {
	InvoicePaymentType,
	InvoiceStatus,
	PricingLabelsType,
} from '../../shared/globalEnums'
import { findOversellLines, type CashTenderInput } from 'store-domain'
import { requestInsufficientStockConfirmation } from '../../offline/insufficientStockConfirmation'
import { getTranslatedApiErrorMessage } from '../../offline/getApiErrorMessage'
import useCustomToast from '../common/CustomToast'
import { defaultInvoiceCashAccountType, PAGE_COLORS } from './constants'
import { calculateInvoiceTotals } from './invoiceCalculations'
import {
	applyInvoiceLevelDiscount,
	clearInvoiceDiscountFields,
	getInvoiceDiscountSettings,
} from './invoiceDiscountDraft'
import EditableDiscountField from './EditableDiscountField'
import {
	buildInvoiceRequestBody,
	mapApiInvoiceToDraft,
	type ApiSellingInvoice,
} from './invoiceApiMappers'
import { createInvoiceDraft, WALK_IN_CUSTOMER_ID } from './invoiceDraftSessions'
import { buildEntryPartyOptions } from './utils'
import InvoiceLineItemsTable from './InvoiceLineItemsTable'
import InvoiceProductSearch from './InvoiceProductSearch'
import { useInventoryByProductId } from './useInventoryByProductId'
import {
	addProductToLineItems,
	syncLineItemCostReferences,
} from './productLineItem'
import { useProductCatalog } from './useProductCatalog'
import type {
	SellingInvoiceDraft,
	SellingInvoiceLineItem,
	SellingInvoicePaymentType,
} from './types'
import { useInvoiceDisplayCurrency } from './useInvoiceDisplayCurrency'
import CurrencyAmountTooltip from './CurrencyAmountTooltip'
import InvoicePaidSection from './InvoicePaidSection'
import DropdownLabel from '../DropdownLabel'
import { AsDollarSignIcon } from '../../icons/DollarSign'
import { AsPauseIcon } from '../../icons/Pause'
import { AsSaveIcon } from '../icons/Save'
import { AsPriceTagIcon } from '../../shared/icons/PriceTag'
import { AsDocumentIcon } from '../../shared/icons/Document'
import { AsEditIcon } from '../../shared/icons/Edit'
import DatePickerLabel from '../common/DatePickerLabel'
import {
	formatDateInputValue,
	parseDateInputValue,
} from '../../shared/dateUtils'
import { AsCreditCardIcon } from '../../icons/CreditCard'
import { InvoicePrintFormat } from '../../shared/globalEnums'
import { openInvoicePrintWindow } from './invoiceDocumentActions'
import { useInvoiceDocumentExport } from './useInvoiceDocumentExport'
import { createThenPrint } from './createThenPrint'

export type InvoicePanelMode = 'create' | 'view' | 'edit'

const PRINT_AFTER_SAVE_STORAGE_KEY = 'sellingInvoice.printAfterSave'

const readPrintAfterSave = () => {
	try {
		return window.localStorage.getItem(PRINT_AFTER_SAVE_STORAGE_KEY) === 'true'
	} catch {
		return false
	}
}

const storePrintAfterSave = (isEnabled: boolean) => {
	try {
		window.localStorage.setItem(PRINT_AFTER_SAVE_STORAGE_KEY, String(isEnabled))
	} catch {
		// Blocked storage: the choice still holds until the page reloads.
	}
}

export interface InvoiceDraftTab {
	id: string
	label: string
}

interface NewSellingInvoicePanelProps {
	isActive: boolean
	onClose: () => void
	onSaved?: () => void
	nextInvoiceNumber?: number
	initialProductSearch?: string
	initialPricingLabels?: PricingLabelsType
	mode?: InvoicePanelMode
	invoiceId?: string
	invoice?: ApiSellingInvoice
	onRequestEdit?: () => void
	/** Controlled draft for multi-tab create sessions */
	draft?: SellingInvoiceDraft
	onDraftChange?: (
		updater:
			| SellingInvoiceDraft
			| ((current: SellingInvoiceDraft) => SellingInvoiceDraft),
	) => void
	draftTabs?: InvoiceDraftTab[]
	activeDraftTabId?: string
	onSelectDraftTab?: (tabId: string) => void
	onCloseDraftTab?: (tabId: string) => void
	onAddDraftTab?: () => void
	customers?: CustomerName[]
	initialCustomerId?: string
	initialCustomerName?: string
	initialProjectId?: string
}

const PaymentTypeButton = ({
	type,
	label,
	icon,
	isActive,
	onClick,
	isDisabled = false,
}: {
	type: SellingInvoicePaymentType
	label: string
	icon: React.ReactNode
	isActive: boolean
	onClick: (type: SellingInvoicePaymentType) => void
	isDisabled?: boolean
}) => {
	const activeStyles = {
		[InvoicePaymentType.CASH]: {
			bg: '#DCFCE7',
			color: '#15803D',
			borderColor: '#86EFAC',
		},
		[InvoicePaymentType.CARD]: {
			bg: '#DBEAFE',
			color: '#2563EB',
			borderColor: '#93C5FD',
		},
		[InvoicePaymentType.CREDIT]: {
			bg: '#FFEDD5',
			color: '#C2410C',
			borderColor: '#FDBA74',
		},
	}[type]

	return (
		<Button
			flex={1}
			variant="outline"
			leftIcon={icon as React.ReactElement}
			size="sm"
			fontWeight={600}
			borderRadius="lg"
			bg={isActive ? activeStyles.bg : 'white'}
			color={isActive ? activeStyles.color : PAGE_COLORS.muted}
			borderColor={isActive ? activeStyles.borderColor : PAGE_COLORS.border}
			onClick={() => onClick(type)}
			isDisabled={isDisabled}
		>
			{label}
		</Button>
	)
}

const panelStyles = {
	root: {
		display: 'flex',
		flexDirection: 'column',
		height: '100%',
		minH: '0',
		bg: 'white',
		borderRadius: 'xl',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		boxShadow: PAGE_COLORS.cardShadow,
		overflow: 'hidden',
	},
	header: {
		alignItems: 'center',
		justifyContent: 'space-between',
		px: { base: '4', md: '5' },
		py: '4',
		borderBottom: '1px solid',
		borderColor: PAGE_COLORS.border,
		flexShrink: '0',
		bg: 'white',
	},
	body: {
		flex: '1',
		minH: '0',
		overflowY: 'auto',
		px: { base: '4', md: '5' },
		py: '5',
		display: 'flex',
		flexDirection: 'column',
		gap: '5',
	},
} satisfies StylesObject

const NewSellingInvoicePanel = ({
	isActive,
	onClose,
	onSaved,
	nextInvoiceNumber = 1,
	initialProductSearch = '',
	initialPricingLabels = PricingLabelsType.RETAIL_PRICE,
	mode = 'create',
	invoiceId,
	invoice,
	onRequestEdit,
	draft: controlledDraft,
	onDraftChange,
	draftTabs = [],
	activeDraftTabId,
	onSelectDraftTab,
	onCloseDraftTab,
	onAddDraftTab,
	customers: customersProp,
	initialCustomerId,
	initialCustomerName,
	initialProjectId,
}: NewSellingInvoicePanelProps) => {
	const { t } = useTranslation()
	const showToast = useCustomToast()
	const { user } = useUser()
	const { canSee } = useSee()
	const canAddSelling = canSee(SEE.sellingInvoicesSellingButton)
	const canEditInvoiceDiscount = canSee(SEE.invoicesInvoiceDiscount)
	const isView = mode === 'view'
	const { data: fetchedCustomers = [] } = useGetCustomerNamesQuery(undefined, {
		skip: isView || customersProp !== undefined,
		refetchOnMountOrArgChange: false,
	})
	const { data: partySuppliers = [], isLoading: isSuppliersLoading } =
		useGetSupplierNamesQuery(undefined, {
			skip: !isActive || isView,
			refetchOnMountOrArgChange: false,
		})
	const { data: partyPartners = [], isLoading: isPartnersLoading } =
		useGetPartnerNamesQuery(undefined, {
			skip: !isActive || isView,
			refetchOnMountOrArgChange: false,
		})
	const { data: projects = [], isLoading: isProjectsLoading } =
		useGetProjectsQuery(undefined, {
			// the server answers 403 without the tenant's Projects page or the role's projects SEE
			skip:
				!isActive ||
				isView ||
				!getTenantActions(user?.accessiblePages).isTenantProjectsEnabled ||
				!canSee(SEE.projects),
			refetchOnMountOrArgChange: false,
		})
	const { data: invoiceSettings } = useGetInvoiceSettingsQuery(undefined, {
		skip: !isActive || isView,
		refetchOnMountOrArgChange: false,
	})
	const inventoryByProductId = useInventoryByProductId(isActive && !isView)
	const customers = customersProp ?? fetchedCustomers
	const [postSellingInvoice, { isLoading: isCreating }] =
		usePostSellingInvoiceMutation()
	const [updateSellingInvoice, { isLoading: isUpdating }] =
		useUpdateSellingInvoiceMutation()
	const [saveError, setSaveError] = useState<string | null>(null)
	const [isPrintAfterSave, setIsPrintAfterSave] = useState(readPrintAfterSave)
	const { printInvoice, printFormat } = useInvoiceDocumentExport()
	const isReadOnly = mode === 'view'
	const isExistingInvoice = mode === 'view' || mode === 'edit'
	const isSaving = isCreating || isUpdating
	const isControlledCreate =
		mode === 'create' && Boolean(controlledDraft && onDraftChange)

	const {
		data: fetchedInvoice,
		isLoading: isLoadingInvoice,
		isError: isInvoiceError,
	} = useGetSellingInvoiceQuery(invoiceId ?? '', {
		skip: !isActive || !invoiceId || !isExistingInvoice || invoice != null,
	})
	const existingInvoice = invoice ?? fetchedInvoice

	const salesPerson = [user?.firstName, user?.lastName]
		.filter(Boolean)
		.join(' ')

	const [internalDraft, setInternalDraft] = useState<SellingInvoiceDraft>(() =>
		invoice
			? mapApiInvoiceToDraft(
					invoice,
					t('components.sellingInvoices.drawer.walkInCustomer'),
				)
			: createInvoiceDraft(salesPerson || user?.email || 'User', {
					pricingLabels: initialPricingLabels,
					customerId: initialCustomerId,
					customerName: initialCustomerName,
				}),
	)

	const draft =
		isControlledCreate && controlledDraft ? controlledDraft : internalDraft
	const setDraft =
		isControlledCreate && onDraftChange ? onDraftChange : setInternalDraft
	const { products: catalogProducts } = useProductCatalog()
	const { operationalWarehouseId, isOperational } = useWarehouseScope()

	useEffect(() => {
		// An existing invoice keeps the warehouse it was posted in; the backend rejects
		// a change, so following the picker here would just make the invoice unsavable.
		if (isExistingInvoice) return
		if (!isOperational || !operationalWarehouseId) return
		if (draft.warehouseId === operationalWarehouseId) return

		setDraft(current =>
			current.warehouseId === operationalWarehouseId
				? current
				: { ...current, warehouseId: operationalWarehouseId },
		)
	}, [
		draft.warehouseId,
		operationalWarehouseId,
		isOperational,
		isExistingInvoice,
		setDraft,
	])

	const {
		options: displayCurrencyOptions,
		displayCurrencyId,
		setDisplayCurrencyId,
		formatAmount,
		hasCurrencyOptions,
		currencySettings,
	} = useInvoiceDisplayCurrency()

	useEffect(() => {
		if (!isActive || isExistingInvoice || isControlledCreate) return

		setCashTendered(null)
		setInternalDraft(
			createInvoiceDraft(salesPerson || user?.email || 'User', {
				pricingLabels: initialPricingLabels,
				invoiceNumber: nextInvoiceNumber,
				customerId: initialCustomerId,
				customerName:
					initialCustomerName ||
					t('components.sellingInvoices.drawer.walkInCustomer'),
				warehouseId: operationalWarehouseId ?? '',
			}),
		)
		setSaveError(null)
	}, [
		isActive,
		isExistingInvoice,
		isControlledCreate,
		initialPricingLabels,
		initialCustomerId,
		initialCustomerName,
		nextInvoiceNumber,
		salesPerson,
		user?.email,
		t,
		operationalWarehouseId,
	])

	useEffect(() => {
		if (!isActive || !isExistingInvoice || !existingInvoice) return

		setCashTendered(null)
		setInternalDraft(
			mapApiInvoiceToDraft(
				existingInvoice,
				t('components.sellingInvoices.drawer.walkInCustomer'),
			),
		)
		setSaveError(null)
	}, [isActive, isExistingInvoice, existingInvoice, t])

	useEffect(() => {
		if (isReadOnly || catalogProducts.length === 0) return

		setDraft(current => {
			const lineItems = syncLineItemCostReferences(
				current.lineItems,
				catalogProducts,
				displayCurrencyOptions,
			)
			return lineItems === current.lineItems
				? current
				: { ...current, lineItems }
		})
	}, [catalogProducts, displayCurrencyOptions, isReadOnly, setDraft])

	useEffect(() => {
		if (!isControlledCreate) return
		setSaveError(null)
	}, [isControlledCreate, controlledDraft?.invoiceId])

	const totals = useMemo(
		() =>
			calculateInvoiceTotals(
				draft.lineItems,
				getInvoiceDiscountSettings(draft),
			),
		[
			draft.lineItems,
			draft.useInvoiceDiscount,
			draft.invoiceDiscount,
			draft.invoiceDiscountIsPercent,
		],
	)

	const [cashTendered, setCashTendered] = useState<number | null>(null)
	const [cashTenders, setCashTenders] = useState<CashTenderInput[] | null>(null)
	const [cashAccountType, setCashAccountType] = useState(() =>
		defaultInvoiceCashAccountType(draft.paymentType),
	)

	useEffect(() => {
		if (isReadOnly || draft.paymentType !== InvoicePaymentType.CASH) return

		setCashTendered(null)
		setCashTenders(null)
		setDraft(current => ({
			...current,
			paidAmount: calculateInvoiceTotals(
				current.lineItems,
				getInvoiceDiscountSettings(current),
			).grandTotal,
		}))
	}, [
		draft.lineItems,
		draft.paymentType,
		draft.useInvoiceDiscount,
		draft.invoiceDiscount,
		draft.invoiceDiscountIsPercent,
		isReadOnly,
		setDraft,
	])

	// A line of 0 would be refused by the server (quantity must be greater than 0).
	const hasSavableLines =
		draft.lineItems.length > 0 &&
		draft.lineItems.every(item => item.quantity > 0)

	const isPayedButtonDisabled =
		!hasSavableLines ||
		(draft.customerId === WALK_IN_CUSTOMER_ID &&
			(draft.paymentType === InvoicePaymentType.CREDIT ||
				totals.grandTotal > draft.paidAmount))

	const customerOptions = useMemo(
		(): DropdownOption[] => [
			{
				value: WALK_IN_CUSTOMER_ID,
				label: t('components.sellingInvoices.drawer.walkInCustomer'),
			},
			...buildEntryPartyOptions(
				partyPartners,
				customers.map(customer => ({
					id: customer.customerId,
					name: customer.name,
				})),
				partySuppliers.map(supplier => ({
					id: supplier.supplierId,
					name: supplier.name,
				})),
			),
			...(initialProjectId &&
			initialCustomerName &&
			!projects.some(project => project.projectId === initialProjectId)
				? [{ value: initialProjectId, label: initialCustomerName }]
				: []),
			...projects.map(project => ({
				value: project.projectId,
				label: project.name,
			})),
		],
		[
			customers,
			initialCustomerName,
			initialProjectId,
			partyPartners,
			partySuppliers,
			projects,
			t,
		],
	)

	const handleAddProduct = (product: Product) => {
		setDraft(current => ({
			...current,
			lineItems: addProductToLineItems(current.lineItems, product, 'selling', {
				noMergeInvoiceLines: invoiceSettings?.noMergeInvoiceLines ?? false,
				currencyOptions: displayCurrencyOptions,
				pricingLabels: current.pricingLabels,
			}),
		}))
	}

	const handleUpdateItem = (
		id: string,
		updates: Partial<SellingInvoiceLineItem>,
	) => {
		setDraft(current => {
			const clearsInvoiceDiscount =
				'discount' in updates || 'discountIsPercent' in updates

			return {
				...current,
				...(clearsInvoiceDiscount ? clearInvoiceDiscountFields() : {}),
				lineItems: current.lineItems.map(item =>
					item.id === id ? { ...item, ...updates } : item,
				),
			}
		})
	}

	const handleInvoiceDiscountEdit = (
		discount: number,
		discountIsPercent: boolean,
	) => {
		const invoiceDiscountFields = applyInvoiceLevelDiscount(
			discount,
			discountIsPercent,
		)

		setDraft(current => ({
			...current,
			...invoiceDiscountFields,
			lineItems: invoiceDiscountFields.useInvoiceDiscount
				? current.lineItems.map(item => ({
						...item,
						discount: 0,
						discountIsPercent: true,
					}))
				: current.lineItems,
		}))
	}

	const handleRemoveItem = (id: string) => {
		setDraft(current => ({
			...current,
			lineItems: current.lineItems.filter(item => item.id !== id),
		}))
	}

	const handleCustomerChange = (customerId: string) => {
		const customer = customerOptions.find(option => option.value === customerId)

		setDraft(current => ({
			...current,
			customerId,
			customerName: customer?.label ?? current.customerName,
		}))
	}

	const handlePaymentTypeChange = (paymentType: SellingInvoicePaymentType) => {
		setCashTendered(null)
		setCashTenders(null)
		setCashAccountType(defaultInvoiceCashAccountType(paymentType))
		setDraft(current => ({
			...current,
			paymentType,
			paidAmount:
				paymentType === InvoicePaymentType.CASH ||
				paymentType === InvoicePaymentType.CARD
					? totals.grandTotal
					: 0,
		}))
	}

	const openA4PrintWindow = () => {
		if (printFormat !== InvoicePrintFormat.A4) return null
		try {
			return openInvoicePrintWindow()
		} catch {
			// Popup blocked: printInvoice tries again after the save and reports it.
			return null
		}
	}

	const warnPrintAfterSaveFailed = (error: unknown) => {
		console.error('Print after save failed', error)
		showToast({
			title: t('components.sellingInvoices.drawer.printAfterSaveFailed'),
			status: 'warning',
			duration: 6000,
		})
	}

	const handleSaveInvoice = async (status: InvoiceStatus) => {
		if (!hasSavableLines || isReadOnly) return

		if (mode !== 'edit') {
			if (!isOperational || !operationalWarehouseId || !draft.warehouseId) {
				setSaveError(t('components.topBar.warehouseScopePostingBlocked'))
				return
			}
		}

		setSaveError(null)

		try {
			const shouldCheckOversell =
				status !== InvoiceStatus.DRAFT && status !== InvoiceStatus.CANCELLED

			if (
				shouldCheckOversell &&
				mode !== 'edit' &&
				invoiceSettings?.allowOversell !== true &&
				inventoryByProductId.size > 0
			) {
				const availableByProductId = new Map(
					draft.lineItems.map(item => [
						item.productId,
						inventoryByProductId.get(item.productId) ?? 0,
					]),
				)
				const oversell = findOversellLines(
					draft.lineItems,
					availableByProductId,
					false,
				)

				if (oversell.length > 0) {
					await requestInsufficientStockConfirmation(oversell)
					return
				}
			}

			const selectedProject =
				projects.find(project => project.projectId === draft.customerId) ??
				(initialProjectId && draft.customerId === initialProjectId
					? { projectId: initialProjectId, name: draft.customerName }
					: undefined)
			const body = {
				...buildInvoiceRequestBody(draft, status, currencySettings, {
					invoiceCurrencyId: displayCurrencyId,
					cashAccountType,
					cashTenders,
				}),
				...(selectedProject
					? {
							projectId: selectedProject.projectId,
							customerId: undefined,
							customerName: selectedProject.name,
						}
					: initialProjectId
						? { projectId: initialProjectId }
						: {}),
			}

			if (mode === 'edit') {
				await updateSellingInvoice({
					invoiceId: draft.invoiceId,
					body,
				}).unwrap()
			} else {
				// No await before this when stock is fine: still inside the click.
				// A short-stock stop above returns first, so it never opens a blank tab.
				await createThenPrint({
					status,
					isPrintAfterSave,
					openPrintWindow: openA4PrintWindow,
					create: () => postSellingInvoice(body).unwrap(),
					print: (invoiceId, printWindow) =>
						printInvoice(invoiceId, 'selling', printWindow),
					onPrintFailed: warnPrintAfterSaveFailed,
				})
			}

			showToast({
				title: t('components.sellingInvoices.drawer.saveSuccess'),
				status: 'success',
				duration: 3000,
			})
			onSaved?.()
			// Create multi-draft: onSaved removes this tab and shows the next one.
			// Calling onClose here would hit stale draft state and open the discard dialog.
			if (mode !== 'create') {
				onClose()
			}
		} catch (error) {
			const apiError = error as {
				data?: { message?: string; code?: string; errorCode?: string }
			}
			if (apiError.data?.code === 'INSUFFICIENT_STOCK_CANCELLED') return

			const message = apiError.data?.message ?? ''
			if (message.startsWith('Insufficient stock')) {
				setSaveError(message)
				return
			}

			setSaveError(
				getTranslatedApiErrorMessage(
					error,
					t,
					t('components.sellingInvoices.drawer.saveFailed'),
				),
			)
		}
	}

	const isPrimarySaveDisabled =
		mode === 'edit'
			? !hasSavableLines ||
				(draft.paymentType === InvoicePaymentType.CREDIT &&
					draft.customerId === WALK_IN_CUSTOMER_ID)
			: isPayedButtonDisabled

	const handlePayAndSave = () => {
		if (draft.paymentType === InvoicePaymentType.CREDIT) {
			void handleSaveInvoice(InvoiceStatus.CONFIRMED)
			return
		}

		void handleSaveInvoice(
			draft.paidAmount + 0.009 >= totals.grandTotal
				? InvoiceStatus.PAID
				: InvoiceStatus.PARTIAL,
		)
	}

	const payAndSaveRef = useRef(handlePayAndSave)
	payAndSaveRef.current = handlePayAndSave

	useEffect(() => {
		if (!isActive) return

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'F10') {
				if (mode !== 'create' || !onAddDraftTab) return
				event.preventDefault()
				onAddDraftTab()
				return
			}

			if (event.key !== 'F12') return
			if (isReadOnly || isSaving || isPrimarySaveDisabled) return

			event.preventDefault()
			payAndSaveRef.current()
		}

		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [
		isActive,
		mode,
		onAddDraftTab,
		isReadOnly,
		isSaving,
		isPrimarySaveDisabled,
	])

	const panelTitleKey =
		mode === 'view'
			? 'components.sellingInvoices.drawer.viewTitle'
			: mode === 'edit'
				? 'components.sellingInvoices.drawer.editTitle'
				: draft.pricingLabels === PricingLabelsType.WHOLESALE_PRICE
					? 'components.sellingInvoices.newWholesaleInvoice'
					: draft.pricingLabels === PricingLabelsType.SEMI_WHOLESALE_PRICE
						? 'components.sellingInvoices.newSemiWholesaleInvoice'
						: 'components.sellingInvoices.drawer.title'

	if (!isActive) return null

	if (isExistingInvoice && isLoadingInvoice) {
		return (
			<Box sx={panelStyles.root}>
				<Flex justify="center" align="center" flex={1} py={16}>
					<Spinner color={PAGE_COLORS.primary} />
				</Flex>
			</Box>
		)
	}

	if (isExistingInvoice && (isInvoiceError || !existingInvoice)) {
		return (
			<Box sx={panelStyles.root}>
				<Flex sx={panelStyles.header}>
					<Text fontSize={{ base: 'lg', md: 'xl' }} fontWeight={700}>
						{t(panelTitleKey)}
					</Text>
					<IconButton
						aria-label={t('components.sellingInvoices.drawer.close')}
						icon={<CloseIcon boxSize={3} />}
						variant="ghost"
						size="sm"
						onClick={onClose}
					/>
				</Flex>
				<Flex justify="center" align="center" flex={1} py={16}>
					<Text color={PAGE_COLORS.danger}>
						{t('components.sellingInvoices.drawer.loadFailed')}
					</Text>
				</Flex>
			</Box>
		)
	}

	return (
		<Box sx={panelStyles.root}>
			<Flex sx={panelStyles.header}>
				<HStack spacing={2} align="center" minW={0} flex={1}>
					<Text
						fontSize={{ base: 'lg', md: 'xl' }}
						fontWeight={700}
						noOfLines={1}
					>
						{t(panelTitleKey)}{' '}
						<Text as="span" color={PAGE_COLORS.primary}>
							#{draft.invoiceNumber}
						</Text>
					</Text>
					{mode === 'create' && onAddDraftTab && (
						<IconButton
							aria-label={t('components.sellingInvoices.drawer.newDraftTab')}
							icon={<AddIcon boxSize={2.5} />}
							size="xs"
							variant="outline"
							borderRadius="md"
							borderColor={PAGE_COLORS.border}
							color={PAGE_COLORS.primary}
							flexShrink={0}
							onClick={onAddDraftTab}
						/>
					)}
				</HStack>
				<HStack spacing={1}>
					{mode === 'view' && onRequestEdit && (
						<IconButton
							aria-label={t('components.sellingInvoices.actions.edit')}
							icon={
								<Icon as={AsEditIcon} color={PAGE_COLORS.primary} boxSize={5} />
							}
							variant="ghost"
							size="sm"
							onClick={onRequestEdit}
						/>
					)}
					<IconButton
						aria-label={t('components.sellingInvoices.drawer.close')}
						icon={<CloseIcon boxSize={3} />}
						variant="ghost"
						size="sm"
						onClick={onClose}
					/>
				</HStack>
			</Flex>

			{mode === 'create' && draftTabs.length > 0 && (
				<HStack
					px={{ base: 4, md: 5 }}
					py={2}
					spacing={2}
					overflowX="auto"
					borderBottom="1px solid"
					borderColor={PAGE_COLORS.border}
					bg="gray.50"
				>
					{draftTabs.map(tab => {
						const isActiveTab = tab.id === activeDraftTabId
						return (
							<HStack
								key={tab.id}
								as="button"
								type="button"
								spacing={1}
								px={3}
								py={1.5}
								borderRadius="md"
								border="1px solid"
								borderColor={
									isActiveTab ? PAGE_COLORS.primary : PAGE_COLORS.border
								}
								bg={isActiveTab ? 'white' : 'transparent'}
								color={isActiveTab ? PAGE_COLORS.primary : PAGE_COLORS.muted}
								fontSize="sm"
								fontWeight={isActiveTab ? 600 : 500}
								flexShrink={0}
								onClick={() => onSelectDraftTab?.(tab.id)}
								_hover={{ bg: 'white', borderColor: PAGE_COLORS.primary }}
							>
								<Text as="span">{tab.label}</Text>
								{draftTabs.length > 1 && onCloseDraftTab && (
									<Box
										as="span"
										role="button"
										aria-label={t(
											'components.sellingInvoices.drawer.closeDraftTab',
										)}
										display="inline-flex"
										alignItems="center"
										justifyContent="center"
										boxSize={4}
										borderRadius="sm"
										onClick={(event: { stopPropagation: () => void }) => {
											event.stopPropagation()
											onCloseDraftTab(tab.id)
										}}
										_hover={{ bg: 'gray.200' }}
									>
										<CloseIcon boxSize={2} />
									</Box>
								)}
							</HStack>
						)
					})}
				</HStack>
			)}

			<Box sx={panelStyles.body}>
				<Grid
					templateColumns={{
						base: '1fr',
						md: 'repeat(2, 1fr)',
						'2xl': 'repeat(4, 1fr)',
					}}
					gap={3}
				>
					<DatePickerLabel
						label={t('components.sellingInvoices.drawer.invoiceDate')}
						onChange={date =>
							setDraft(current => ({
								...current,
								invoiceDate: date
									? formatDateInputValue(date)
									: current.invoiceDate,
							}))
						}
						defaultDate={parseDateInputValue(draft.invoiceDate)}
					/>
					<Box>
						<Text
							fontSize="xs"
							fontWeight={600}
							color={PAGE_COLORS.muted}
							mb={3.5}
						>
							{t('components.sellingInvoices.drawer.invoiceTime')}
						</Text>
						<Input
							type="time"
							value={draft.invoiceTime}
							onChange={event =>
								setDraft(current => ({
									...current,
									invoiceTime: event.target.value,
								}))
							}
							backgroundColor={PAGE_COLORS.border}
							disabled
							borderRadius="none"
							borderColor={PAGE_COLORS.border}
						/>
					</Box>
					<DropdownLabel
						label={t('components.sellingInvoices.drawer.salesPerson')}
						options={[{ label: draft.salesPerson, value: draft.salesPerson }]}
						selectedOptions={[
							{ label: draft.salesPerson, value: draft.salesPerson },
						]}
						onSelect={values =>
							setDraft(current => ({
								...current,
								salesPerson: values[0] ?? current.salesPerson,
							}))
						}
						placeholder={t('components.sellingInvoices.drawer.salesPerson')}
						isSingle
						isSearchable
						isDisabled
						customStyles={{
							dropdownContainer: {
								width: '100%',
							},
							dropdownMenu: {
								mt: '0.4rem',
								borderRadius: 'none',
								width: '100%',
							},
							dropdownPlaceholder: {
								width: '100%',
							},
						}}
					/>

					<DropdownLabel
						label={t('components.sellingInvoices.drawer.customer')}
						options={customerOptions}
						selectedOptions={[
							{ label: draft.customerName, value: draft.customerId },
						]}
						onSelect={values => handleCustomerChange(values[0] ?? '')}
						placeholder={t('components.sellingInvoices.drawer.customer')}
						isSingle
						isSearchable
						isDisabled={isReadOnly}
						isLoading={
							isPartnersLoading || isSuppliersLoading || isProjectsLoading
						}
						customStyles={{
							dropdownContainer: {
								width: '100%',
							},
							dropdownMenu: {
								mt: '0.4rem',
								borderRadius: 'none',
								width: '100%',
							},
							dropdownPlaceholder: {
								width: '100%',
							},
						}}
					/>
				</Grid>

				<Box>
					<Text fontSize="xs" fontWeight={600} color={PAGE_COLORS.muted} mb={2}>
						{t('components.sellingInvoices.drawer.paymentType')}
					</Text>
					<HStack spacing={2}>
						<PaymentTypeButton
							type={InvoicePaymentType.CASH}
							label={t('components.sellingInvoices.paymentType.cash')}
							icon={<AsDollarSignIcon fill="none" />}
							isActive={draft.paymentType === InvoicePaymentType.CASH}
							onClick={handlePaymentTypeChange}
							isDisabled={isReadOnly}
						/>
						<PaymentTypeButton
							type={InvoicePaymentType.CARD}
							label={t('components.sellingInvoices.paymentType.card')}
							icon={<AsCreditCardIcon />}
							isActive={draft.paymentType === InvoicePaymentType.CARD}
							onClick={handlePaymentTypeChange}
							isDisabled={isReadOnly}
						/>
						<PaymentTypeButton
							type={InvoicePaymentType.CREDIT}
							label={t('components.sellingInvoices.paymentType.credit')}
							icon={<AsPriceTagIcon fill="none" />}
							isActive={draft.paymentType === InvoicePaymentType.CREDIT}
							onClick={handlePaymentTypeChange}
							isDisabled={isReadOnly}
						/>
					</HStack>
				</Box>

				{!isReadOnly && draft.paymentType !== InvoicePaymentType.CREDIT && (
					<Box maxW={{ base: '100%', md: '20rem' }}>
						<DropdownLabel
							label={t('components.sellingInvoices.entries.toAccount')}
							options={[
								{
									value: 'daily_cash',
									label: t('dashboard.cashAccounts.dailyCash'),
								},
								{
									value: 'cash_reserve',
									label: t('dashboard.cashAccounts.cashReserve'),
								},
								{
									value: 'online',
									label: t('dashboard.cashAccounts.online'),
								},
							]}
							selectedOptions={[
								{
									value: cashAccountType,
									label: t(
										cashAccountType === 'online'
											? 'dashboard.cashAccounts.online'
											: cashAccountType === 'cash_reserve'
												? 'dashboard.cashAccounts.cashReserve'
												: 'dashboard.cashAccounts.dailyCash',
									),
								},
							]}
							onSelect={values => setCashAccountType(values[0] ?? 'daily_cash')}
							placeholder={t('components.sellingInvoices.entries.toAccount')}
							isSingle
							isSearchable={false}
							customStyles={{
								dropdownContainer: { width: '100%' },
								dropdownMenu: {
									mt: '0.4rem',
									borderRadius: 'none',
									width: '100%',
								},
								dropdownPlaceholder: { width: '100%' },
							}}
						/>
					</Box>
				)}

				{!isReadOnly && canAddSelling && (
					<Box>
						<InvoiceProductSearch
							onAddProduct={handleAddProduct}
							initialSearch={initialProductSearch}
							autoFocus={isActive && mode === 'create'}
						/>
					</Box>
				)}

				<InvoiceLineItemsTable
					lineItems={draft.lineItems}
					onUpdateItem={handleUpdateItem}
					onRemoveItem={handleRemoveItem}
					formatAmount={formatAmount}
					displayCurrencyId={displayCurrencyId}
					currencyOptions={displayCurrencyOptions}
					isReadOnly={isReadOnly}
					invoiceKind="selling"
					pricingLabels={draft.pricingLabels}
				/>

				{hasCurrencyOptions && (
					<Box maxW={{ base: '100%', md: '20rem' }}>
						<DropdownLabel
							label={t('components.sellingInvoices.drawer.displayCurrency')}
							options={displayCurrencyOptions.map(option => ({
								label: `${option.name} (${option.label})`,
								value: option.currencyId,
							}))}
							selectedOptions={
								displayCurrencyId
									? displayCurrencyOptions
											.filter(option => option.currencyId === displayCurrencyId)
											.map(option => ({
												label: `${option.name} (${option.label})`,
												value: option.currencyId,
											}))
									: []
							}
							onSelect={values => setDisplayCurrencyId(values[0] ?? null)}
							placeholder={t(
								'components.sellingInvoices.drawer.displayCurrency',
							)}
							isSingle
							isSearchable={false}
							customStyles={{
								dropdownContainer: { width: '100%' },
								dropdownMenu: {
									mt: '0.4rem',
									borderRadius: 'none',
									width: '100%',
								},
								dropdownPlaceholder: { width: '100%' },
							}}
						/>
					</Box>
				)}

				<Grid
					templateColumns={{ base: '1fr', lg: '1.2fr 1fr 1fr' }}
					gap={4}
					mt="auto"
					pt={2}
				>
					<Box
						bg="gray.50"
						borderRadius="lg"
						p={4}
						border="1px solid"
						borderColor={PAGE_COLORS.border}
					>
						{mode === 'create' ? (
							<Checkbox
								mb={3}
								isChecked={isPrintAfterSave}
								onChange={event => {
									setIsPrintAfterSave(event.target.checked)
									storePrintAfterSave(event.target.checked)
								}}
							>
								{t('components.sellingInvoices.drawer.printAfterSave')}
							</Checkbox>
						) : null}

						{/* TODO: Update the note section to use the new note component */}

						<Text fontSize="sm" fontWeight={600} color="gray.700" mb={2}>
							{t('components.sellingInvoices.drawer.additionalInfo')}
						</Text>
						<Textarea
							value={draft.note}
							onChange={event =>
								setDraft(current => ({
									...current,
									note: event.target.value,
								}))
							}
							placeholder={t(
								'components.sellingInvoices.drawer.notePlaceholder',
							)}
							borderRadius="lg"
							borderColor={PAGE_COLORS.border}
							rows={3}
							isReadOnly={isReadOnly}
						/>
					</Box>

					<Box
						bg="gray.50"
						borderRadius="lg"
						p={4}
						border="1px solid"
						borderColor={PAGE_COLORS.border}
					>
						<VStack align="stretch" spacing={2}>
							<Flex justify="space-between">
								<Text fontSize="sm" color={PAGE_COLORS.muted}>
									{t('components.sellingInvoices.drawer.subtotal')}
								</Text>
								<CurrencyAmountTooltip
									amount={totals.subtotal}
									displayText={formatAmount(totals.subtotal)}
									options={displayCurrencyOptions}
									displayCurrencyId={displayCurrencyId}
									fontWeight={500}
								/>
							</Flex>
							<Flex justify="space-between">
								<Text fontSize="sm" color={PAGE_COLORS.muted}>
									{t('components.sellingInvoices.drawer.discount')}
								</Text>
								{isReadOnly || !canEditInvoiceDiscount ? (
									<CurrencyAmountTooltip
										amount={totals.discount}
										displayText={formatAmount(totals.discount)}
										options={displayCurrencyOptions}
										displayCurrencyId={displayCurrencyId}
										fontWeight={500}
									/>
								) : (
									<EditableDiscountField
										discount={
											draft.useInvoiceDiscount
												? draft.invoiceDiscount
												: totals.discount
										}
										discountIsPercent={
											draft.useInvoiceDiscount
												? draft.invoiceDiscountIsPercent
												: false
										}
										discountAmount={totals.discount}
										formatAmount={formatAmount}
										fontWeight={500}
										currencyOptions={displayCurrencyOptions}
										displayCurrencyId={displayCurrencyId}
										onSave={handleInvoiceDiscountEdit}
									/>
								)}
							</Flex>
							<Flex justify="space-between">
								<Text fontSize="sm" color={PAGE_COLORS.muted}>
									{t('components.sellingInvoices.drawer.tax')}
								</Text>
								<CurrencyAmountTooltip
									amount={totals.tax}
									displayText={formatAmount(totals.tax)}
									options={displayCurrencyOptions}
									displayCurrencyId={displayCurrencyId}
									fontWeight={500}
								/>
							</Flex>
							<Box
								borderTop="1px solid"
								borderColor={PAGE_COLORS.border}
								pt={2}
							>
								<Flex justify="space-between" align="center">
									<Text fontWeight={700}>
										{t('components.sellingInvoices.drawer.grandTotal')}
									</Text>
									<CurrencyAmountTooltip
										amount={totals.grandTotal}
										displayText={formatAmount(totals.grandTotal)}
										options={displayCurrencyOptions}
										displayCurrencyId={displayCurrencyId}
										fontSize="2xl"
										fontWeight={700}
										color={PAGE_COLORS.primary}
									/>
								</Flex>
							</Box>
						</VStack>
					</Box>

					<InvoicePaidSection
						paidLabel={t('components.sellingInvoices.drawer.paidAmount')}
						changeLabel={t('components.sellingInvoices.drawer.change')}
						options={displayCurrencyOptions}
						displayCurrencyId={displayCurrencyId}
						grandTotal={totals.grandTotal}
						paidAmount={draft.paidAmount}
						cashTendered={cashTendered}
						isEditable={
							!isReadOnly && draft.paymentType !== InvoicePaymentType.CREDIT
						}
						onSettlement={(paidAmount, nextCashTendered, tenders) => {
							setCashTendered(nextCashTendered)
							setCashTenders(tenders)
							setDraft(current => ({ ...current, paidAmount }))
						}}
					/>
				</Grid>

				{saveError && (
					<Text fontSize="sm" color={PAGE_COLORS.danger}>
						{saveError}
					</Text>
				)}

				{!isReadOnly && (
					<Flex
						gap={3}
						pt={2}
						pb={1}
						direction={{ base: 'column', sm: 'row' }}
						flexShrink={0}
					>
						{mode === 'edit' ? (
							<>
								<Button
									variant="outline"
									borderRadius="lg"
									borderColor={PAGE_COLORS.border}
									flex={{ base: 1, sm: 'none' }}
									onClick={onClose}
								>
									{t('common.cancel')}
								</Button>
								<Button
									rightIcon={
										<Icon
											as={AsSaveIcon}
											fill="none"
											color={PAGE_COLORS.cardShadow}
											boxSize={5}
										/>
									}
									bg={PAGE_COLORS.primary}
									color="white"
									borderRadius="lg"
									fontWeight={600}
									flex={1}
									_hover={{ bg: '#1D4ED8' }}
									isDisabled={
										!hasSavableLines ||
										(draft.paymentType === InvoicePaymentType.CREDIT &&
											draft.customerId === WALK_IN_CUSTOMER_ID)
									}
									isLoading={isSaving}
									onClick={handlePayAndSave}
								>
									{t('components.sellingInvoices.drawer.saveChanges')}
								</Button>
							</>
						) : (
							<>
								<Button
									variant="outline"
									leftIcon={
										<Icon
											as={AsDocumentIcon}
											color={PAGE_COLORS.primary}
											boxSize={5}
										/>
									}
									borderRadius="lg"
									borderColor={PAGE_COLORS.border}
									flex={{ base: 1, sm: 'none' }}
									onClick={() => handleSaveInvoice(InvoiceStatus.DRAFT)}
									isLoading={isSaving}
									isDisabled={!hasSavableLines}
								>
									{t('components.sellingInvoices.drawer.saveDraft')}
								</Button>
								<Button
									variant="outline"
									leftIcon={
										<Icon
											as={AsPauseIcon}
											color={PAGE_COLORS.primary}
											boxSize={5}
										/>
									}
									borderRadius="lg"
									borderColor={PAGE_COLORS.border}
									flex={{ base: 1, sm: 'none' }}
									onClick={() => handleSaveInvoice(InvoiceStatus.DRAFT)}
									isLoading={isSaving}
									isDisabled={!hasSavableLines}
								>
									{t('components.sellingInvoices.drawer.holdInvoice')}
								</Button>
								<HStack spacing={0} flex={1}>
									<Button
										bg={PAGE_COLORS.primary}
										color="white"
										borderRadius="lg"
										fontWeight={600}
										flex={1}
										_hover={{ bg: '#1D4ED8' }}
										isDisabled={isPayedButtonDisabled}
										isLoading={isSaving}
										onClick={handlePayAndSave}
										rightIcon={
											<Icon
												as={AsSaveIcon}
												fill="none"
												color={PAGE_COLORS.cardShadow}
												boxSize={5}
											/>
										}
									>
										{draft.paymentType === InvoicePaymentType.CASH
											? t('components.sellingInvoices.drawer.payCashAndSave')
											: draft.paymentType === InvoicePaymentType.CARD
												? t('components.sellingInvoices.drawer.payCardAndSave')
												: t(
														'components.sellingInvoices.drawer.saveCreditInvoice',
													)}
									</Button>
								</HStack>
							</>
						)}
					</Flex>
				)}
			</Box>
		</Box>
	)
}

export default NewSellingInvoicePanel
