import {
	Badge,
	Box,
	Button,
	Flex,
	HStack,
	Icon,
	IconButton,
	Input,
	InputGroup,
	InputLeftElement,
	Menu,
	MenuButton,
	MenuItem,
	MenuItemOption,
	MenuList,
	MenuOptionGroup,
	Spinner,
	Table,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { ChevronDownIcon } from '@chakra-ui/icons'
import dayjs from 'dayjs'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { businessDayKey } from 'store-domain'

import {
	useDeleteDailyActionMutation,
	useDeleteWarehouseTransferMutation,
	useGetBuyingInvoicesQuery,
	useGetDailyActionsQuery,
	useGetSellingInvoicesQuery,
	useGetWarehouseTransfersQuery,
	useLazyGetWarehouseTransferQuery,
} from '../../api/apiStore'
import ConfirmationDialog from '../ConfirmationDialog'
import useCustomToast from '../common/CustomToast'
import WarehouseTransferDetailModal from '../product/WarehouseTransferDetailModal'
import {
	downloadWarehouseTransfer,
	printWarehouseTransfer,
} from '../product/warehouseTransferDocument'
import { openInvoicePrintWindow } from './invoiceDocumentActions'
import { mapApiBuyingInvoiceToTableRow } from '../BuyingInvoice/buyingInvoiceApiMappers'
import { SortIcon } from '../icons/Sort'
import {
	INVOICES_PER_PAGE,
	ENTRY_KIND_BADGE,
	INVOICE_KIND_BADGE,
	PAGE_COLORS,
	PAYMENT_TYPE_CONFIG,
	PaymentTypeIcon,
	STATUS_CONFIG,
	ACTION_TYPE_FILTER_OPTIONS,
	ACTION_TYPE_LABEL_KEYS,
	PERIOD_PRESETS,
	STATUS_FILTER_OPTIONS,
	type ActionsPeriod,
} from './constants'
import {
	mapDailyActionsToEntryTableRows,
	mapWarehouseTransfersToTableRows,
	getDailyActionId,
	type InvoiceTableRow,
} from './entryTableMappers'
import {
	mapApiInvoiceToSellingInvoice,
	type ApiSellingInvoice,
} from './invoiceApiMappers'
import { normalizeSearchQuery } from './productSearch'
import type {
	SellingInvoiceSortKey,
	SellingInvoiceStatus,
	SortDirection,
} from './types'
import {
	filterTableRows,
	getPeriodRange,
	getRowTimestamp,
	sortTableRows,
	typesAllowStatusFilter,
} from './utils'
import { useInvoiceDisplayCurrency } from './useInvoiceDisplayCurrency'
import { AsSearchIcon } from '../../icons/Search'
import { AsWatcherEyeIcon } from '../../shared/icons/WatcherEye'
import { AsThreeDotsIcon } from '../../shared/icons/ThreeDots'
import { AsEditIcon } from '../../shared/icons/Edit'
import { AsTrashIcon } from '../../icons/Trash'
import { AsPrintIcon } from '../../icons/Print'
import { AsDownloadIcon } from '../../icons/Download'
import { useSee } from '../../shared/hooks/useSee'
import { SEE } from '../../shared/seeFlags'
import useAllowedActions from '../../shared/hooks/useAllowedActions'
import DatePickerLabel from '../common/DatePickerLabel'
import { datePickerStyles } from '../../theme/styles'
import CurrencyAmountTooltip from './CurrencyAmountTooltip'
import {
	convertEntryAmountToPrimary,
	formatEntryAmountForDisplay,
	formatInvoiceAmountForDisplay,
} from './currencyDisplay'
import { useInvoiceDocumentExport } from './useInvoiceDocumentExport'
import { compareLanguage } from '../../shared/utils'
import { formatBusinessDate, parseDateInputValue } from '../../shared/dateUtils'
import { config } from '../../config'

interface InvoiceTableSectionProps {
	onViewInvoice: (invoiceId: string, kind: 'selling' | 'buying') => void
	onEditInvoice: (invoiceId: string, kind: 'selling' | 'buying') => void
	onDeleteInvoice: (invoiceId: string, kind: 'selling' | 'buying') => void
	onViewEntry?: (entry: DailyAction) => void
	onEditEntry?: (entry: DailyAction) => void
	showBuyingInvoices?: boolean
	showSellingInvoices?: boolean
	showEntries?: boolean
}

const filterDatePickerStyles = {
	...datePickerStyles,
	dateInput: {
		...datePickerStyles.dateInput,
		color: PAGE_COLORS.muted,
		backgroundColor: PAGE_COLORS.cardShadow,
	},
}

/** Dropdown with checkboxes; nothing picked = all. */
const MultiSelectFilter = ({
	label,
	allLabel,
	options,
	value,
	onChange,
}: {
	label: string
	allLabel: string
	options: Array<{ value: string; label: string }>
	value: string[]
	onChange: (value: string | string[]) => void
}) => {
	const isFiltering = value.length > 0
	const selectedLabel =
		value.length === 1
			? options.find(option => option.value === value[0])?.label
			: String(value.length)

	return (
		<Menu closeOnSelect={false}>
			<MenuButton
				as={Button}
				size="sm"
				variant="outline"
				rightIcon={<ChevronDownIcon />}
				borderRadius="lg"
				borderColor={isFiltering ? PAGE_COLORS.primary : PAGE_COLORS.border}
				color={isFiltering ? PAGE_COLORS.primary : 'gray.800'}
				fontWeight={600}
				bg="white"
			>
				{label}: {isFiltering ? selectedLabel : allLabel}
			</MenuButton>
			<MenuList zIndex={2}>
				<MenuOptionGroup type="checkbox" value={value} onChange={onChange}>
					{options.map(option => (
						<MenuItemOption key={option.value} value={option.value}>
							{option.label}
						</MenuItemOption>
					))}
				</MenuOptionGroup>
			</MenuList>
		</Menu>
	)
}

// The business day (what the API calls today), not this device's day.
const businessToday = () =>
	parseDateInputValue(businessDayKey(new Date(), config.businessTimeZone))

const StatusBadge = ({ status }: { status: SellingInvoiceStatus }) => {
	const { t } = useTranslation()
	const config = STATUS_CONFIG[status]

	return (
		<Badge
			px={3}
			py={1}
			borderRadius="full"
			fontSize="xs"
			fontWeight={600}
			bg={config.bg}
			color={config.color}
			textTransform="none"
		>
			{t(config.labelKey)}
		</Badge>
	)
}

const InvoiceTableSection = ({
	onViewInvoice,
	onEditInvoice,
	onDeleteInvoice,
	onViewEntry,
	onEditEntry,
	showBuyingInvoices = false,
	showSellingInvoices = false,
	showEntries = false,
}: InvoiceTableSectionProps) => {
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const { canSee } = useSee()
	const { canEditStockQuantity } = useAllowedActions()
	const canDeleteEntry = canSee(SEE.invoicesEntriesDelete)
	const canEditEntry = canSee(SEE.invoicesEntriesEdit)
	const showToast = useCustomToast()
	const searchInputRef = useRef<HTMLInputElement>(null)
	const { isExporting, printInvoice, downloadInvoice } =
		useInvoiceDocumentExport()

	const [entryPendingDelete, setEntryPendingDelete] = useState<string | null>(
		null,
	)
	const [transferPendingDelete, setTransferPendingDelete] = useState<
		string | null
	>(null)
	const [transferDetailId, setTransferDetailId] = useState<string | null>(null)
	const [transferDetailEdit, setTransferDetailEdit] = useState(false)
	const [deleteDailyAction, { isLoading: isDeletingEntry }] =
		useDeleteDailyActionMutation()
	const [deleteWarehouseTransfer, { isLoading: isDeletingTransfer }] =
		useDeleteWarehouseTransferMutation()
	const [fetchWarehouseTransfer] = useLazyGetWarehouseTransferQuery()
	const [exportingTransferId, setExportingTransferId] = useState<string | null>(
		null,
	)

	const exportWarehouseTransfer = async (
		referenceId: string,
		mode: 'print' | 'download',
	) => {
		let printWindow: Window | null = null

		try {
			// Opened before the await, so popup blockers still allow the print window.
			// Throws when blocked, which the catch below turns into a toast.
			printWindow = mode === 'print' ? openInvoicePrintWindow() : null
			setExportingTransferId(referenceId)
			const detail = await fetchWarehouseTransfer(referenceId).unwrap()
			const title = t('components.product.warehouseTransfer.detailTitle')
			if (printWindow) {
				printWarehouseTransfer(detail, title, printWindow)
			} else {
				downloadWarehouseTransfer(detail, title)
			}
		} catch {
			printWindow?.close()
			showToast({
				status: 'error',
				description: t('components.product.warehouseTransfer.error'),
			})
		} finally {
			setExportingTransferId(null)
		}
	}

	const [tableSearch, setTableSearch] = useState('')
	const [typeFilters, setTypeFilters] = useState<string[]>([])
	const [statusFilters, setStatusFilters] = useState<string[]>([])
	const [currentPage, setCurrentPage] = useState(1)
	const [sortKey, setSortKey] = useState<SellingInvoiceSortKey>('invoiceNumber')
	const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
	const [period, setPeriod] = useState<ActionsPeriod>('today')
	const [dateRange, setDateRange] = useState(() =>
		getPeriodRange('today', businessToday()),
	)

	const activeSearch = tableSearch.trim() || undefined

	// a search looks through every day, so the period is not sent
	const dateFromKey = activeSearch
		? undefined
		: dayjs(dateRange.dateFrom).format('YYYY-MM-DD')
	const dateToKey = activeSearch
		? undefined
		: dayjs(dateRange.dateTo).format('YYYY-MM-DD')
	const showsSeveralDays = !dateFromKey || dateFromKey !== dateToKey

	// status is filtered here (multi-select), not by the API (one status only)
	const queryParams = {
		searchText: activeSearch,
		issuedDateFrom: dateFromKey,
		issuedDateTo: dateToKey,
	}

	const entryQueryParams = {
		searchText: activeSearch,
		entryType: ['RECEIPT_ENTRY', 'PAYMENT_ENTRY', 'EXPENSE_ENTRY'],
		invoiceDateFrom: dateFromKey,
		invoiceDateTo: dateToKey,
	}

	const {
		data: invoicesResponse,
		isLoading: isLoadingSelling,
		isFetching: isFetchingSelling,
	} = useGetSellingInvoicesQuery(queryParams, {
		skip: !showSellingInvoices,
		refetchOnMountOrArgChange: false,
	})

	const {
		data: buyingInvoicesResponse,
		isLoading: isLoadingBuying,
		isFetching: isFetchingBuying,
	} = useGetBuyingInvoicesQuery(queryParams, {
		skip: !showBuyingInvoices,
		refetchOnMountOrArgChange: false,
	})

	const {
		data: dailyActions = [],
		isLoading: isLoadingEntries,
		isFetching: isFetchingEntries,
	} = useGetDailyActionsQuery(entryQueryParams, {
		skip: !showEntries,
		refetchOnMountOrArgChange: false,
	})

	const {
		data: warehouseTransfers = [],
		isLoading: isLoadingTransfers,
		isFetching: isFetchingTransfers,
	} = useGetWarehouseTransfersQuery(
		{
			invoiceDateFrom: dateFromKey,
			invoiceDateTo: dateToKey,
		},
		// Movements are part of Today's Actions, so they follow the same permission.
		{ skip: !showEntries, refetchOnMountOrArgChange: false },
	)

	const isLoading =
		(showSellingInvoices && isLoadingSelling) ||
		(showBuyingInvoices && isLoadingBuying) ||
		(showEntries && (isLoadingEntries || isLoadingTransfers))
	const isFetching =
		(showSellingInvoices && isFetchingSelling) ||
		(showBuyingInvoices && isFetchingBuying) ||
		(showEntries && (isFetchingEntries || isFetchingTransfers))

	const { options: displayCurrencyOptions, displayCurrencyId } =
		useInvoiceDisplayCurrency()

	const tableRows = useMemo((): InvoiceTableRow[] => {
		const selling = showSellingInvoices
			? (invoicesResponse?.invoices ?? []).map(invoice => ({
					...mapApiInvoiceToSellingInvoice(invoice as ApiSellingInvoice),
					kind: 'selling' as const,
				}))
			: []
		const buying = showBuyingInvoices
			? (buyingInvoicesResponse?.invoices ?? []).map(invoice => ({
					...mapApiBuyingInvoiceToTableRow(invoice),
					kind: 'buying' as const,
				}))
			: []
		const entries = showEntries
			? mapDailyActionsToEntryTableRows(dailyActions)
			: []
		const search = activeSearch?.toLowerCase()
		const transfers = (
			showEntries
				? mapWarehouseTransfersToTableRows(warehouseTransfers, isArabic)
				: []
		).filter(
			row =>
				!search ||
				row.productSummary.toLowerCase().includes(search) ||
				row.customerLabel.toLowerCase().includes(search) ||
				row.fromWarehouseName.toLowerCase().includes(search) ||
				row.toWarehouseName.toLowerCase().includes(search),
		)

		return [...selling, ...buying, ...entries, ...transfers]
	}, [
		invoicesResponse?.invoices,
		buyingInvoicesResponse?.invoices,
		dailyActions,
		warehouseTransfers,
		showBuyingInvoices,
		showSellingInvoices,
		showEntries,
		activeSearch,
	])

	const filteredRows = useMemo(
		(): InvoiceTableRow[] =>
			filterTableRows(tableRows, {
				types: typeFilters,
				statuses: statusFilters,
			}),
		[tableRows, typeFilters, statusFilters],
	)

	const sortedRows = useMemo(
		(): InvoiceTableRow[] =>
			sortTableRows(filteredRows, sortKey, sortDirection),
		[filteredRows, sortKey, sortDirection],
	)

	const totalCount = filteredRows.length

	const paginatedRows = useMemo(() => {
		const start = (currentPage - 1) * INVOICES_PER_PAGE
		return sortedRows.slice(start, start + INVOICES_PER_PAGE)
	}, [sortedRows, currentPage])

	const totalPages = Math.max(1, Math.ceil(totalCount / INVOICES_PER_PAGE))
	const startIndex =
		totalCount === 0 ? 0 : (currentPage - 1) * INVOICES_PER_PAGE + 1
	const endIndex = Math.min(currentPage * INVOICES_PER_PAGE, totalCount)

	const pageNumbers = useMemo(() => {
		const pages: number[] = []
		const maxVisible = 5
		let start = Math.max(1, currentPage - 2)
		const end = Math.min(totalPages, start + maxVisible - 1)

		if (end - start < maxVisible - 1) {
			start = Math.max(1, end - maxVisible + 1)
		}

		for (let page = start; page <= end; page += 1) {
			pages.push(page)
		}

		return pages
	}, [currentPage, totalPages])

	const submitTableSearch = () => {
		setTableSearch(normalizeSearchQuery(searchInputRef.current?.value ?? ''))
		setCurrentPage(1)
	}

	const handleSearchKeyDown = (
		event: React.KeyboardEvent<HTMLInputElement>,
	) => {
		if (event.key !== 'Enter') return

		event.preventDefault()
		submitTableSearch()
	}

	const handlePeriodChange = (nextPeriod: Exclude<ActionsPeriod, 'custom'>) => {
		setPeriod(nextPeriod)
		setDateRange(getPeriodRange(nextPeriod, businessToday()))
		setCurrentPage(1)
	}

	const handleDateFromChange = (date: Date | undefined) => {
		if (!date) return
		setPeriod('custom')
		setDateRange(range => ({ ...range, dateFrom: date }))
		setCurrentPage(1)
	}

	const handleDateToChange = (date: Date | undefined) => {
		if (!date) return
		setPeriod('custom')
		setDateRange(range => ({ ...range, dateTo: date }))
		setCurrentPage(1)
	}

	const handleTypeFiltersChange = (value: string | string[]) => {
		setTypeFilters(Array.isArray(value) ? value : [value])
		setCurrentPage(1)
	}

	const handleStatusFiltersChange = (value: string | string[]) => {
		setStatusFilters(Array.isArray(value) ? value : [value])
		setCurrentPage(1)
	}

	// over several days the time alone is ambiguous; the date is the business day, like the period
	const formatRowTime = (row: InvoiceTableRow): string =>
		showsSeveralDays
			? `${formatBusinessDate(new Date(getRowTimestamp(row)))} ${row.time}`
			: row.time

	const handleSortChange = (key: SellingInvoiceSortKey) => {
		if (sortKey === key) {
			setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))
			return
		}

		setSortKey(key)
		setSortDirection('desc')
	}

	const findDailyActionById = (entryId: string) =>
		dailyActions.find(action => getDailyActionId(action) === entryId)

	const handleDeleteEntryRequest = (entryId: string) => {
		setEntryPendingDelete(entryId)
	}

	const handleConfirmDeleteEntry = async () => {
		if (!entryPendingDelete) return

		try {
			await deleteDailyAction([entryPendingDelete]).unwrap()
			showToast({
				status: 'success',
				description: t(
					'components.daily.confirmations.deleteDailyActionSuccess',
				),
			})
		} catch {
			showToast({
				status: 'error',
				description: t('components.daily.confirmations.deleteDailyActionError'),
			})
		} finally {
			setEntryPendingDelete(null)
		}
	}

	const handleConfirmDeleteTransfer = async () => {
		if (!transferPendingDelete) return

		try {
			await deleteWarehouseTransfer(transferPendingDelete).unwrap()
			showToast({
				status: 'success',
				description: t('components.product.warehouseTransfer.deleteSuccess'),
			})
			if (transferDetailId === transferPendingDelete) {
				setTransferDetailId(null)
				setTransferDetailEdit(false)
			}
		} catch (error) {
			const err = error as { data?: { message?: string } }
			showToast({
				status: 'error',
				description:
					err.data?.message ||
					t('components.product.warehouseTransfer.deleteError'),
			})
		} finally {
			setTransferPendingDelete(null)
		}
	}

	// a role only filters by the kinds of rows it can see
	const visibleTypeOptions = ACTION_TYPE_FILTER_OPTIONS.filter(type => {
		if (type === 'selling') return showSellingInvoices
		if (type === 'buying') return showBuyingInvoices

		return showEntries
	})
	const showsStatusFilter = typesAllowStatusFilter(typeFilters)

	const showInitialLoader =
		isLoading &&
		!invoicesResponse &&
		(!showBuyingInvoices || !buyingInvoicesResponse)
	const showRefetchOverlay = isFetching && !showInitialLoader

	return (
		<Box
			bg="white"
			borderRadius="xl"
			border="1px solid"
			borderColor={PAGE_COLORS.border}
			boxShadow={PAGE_COLORS.cardShadow}
			overflow="hidden"
			minHeight={'25rem'}
			position="relative"
		>
			<Box
				p={{ base: 4, md: 5 }}
				borderBottom="1px solid"
				borderColor={PAGE_COLORS.border}
			>
				<Flex
					direction={{ base: 'column', lg: 'row' }}
					gap={4}
					justify="space-between"
					align={{ base: 'stretch', lg: 'center' }}
					mb={4}
				>
					<HStack spacing={2}>
						<Text fontSize="lg" fontWeight={700} color="gray.900">
							{t('components.sellingInvoices.todaysActions')}
						</Text>
						<Badge
							bg="#DBEAFE"
							color={PAGE_COLORS.primary}
							borderRadius="full"
							px={2.5}
							py={0.5}
							fontSize="xs"
							fontWeight={700}
						>
							{totalCount}
						</Badge>
					</HStack>

					<Flex
						gap={2}
						align="center"
						justify={{ base: 'stretch', lg: 'flex-end' }}
					>
						<InputGroup maxW={{ base: '100%', md: '16rem' }} size="sm">
							<InputLeftElement
								h="full"
								cursor="pointer"
								onClick={submitTableSearch}
								aria-label={t('components.sellingInvoices.searchPlaceholder')}
							>
								<Icon
									as={AsSearchIcon}
									color={PAGE_COLORS.primary}
									boxSize={5}
								/>
							</InputLeftElement>
							<Input
								ref={searchInputRef}
								defaultValue={tableSearch}
								onKeyDown={handleSearchKeyDown}
								placeholder={t('components.sellingInvoices.searchPlaceholder')}
								borderRadius="lg"
								bg="gray.50"
								border="1px solid"
								borderColor={PAGE_COLORS.border}
								pl={10}
								autoComplete="off"
								spellCheck={false}
							/>
						</InputGroup>
					</Flex>
				</Flex>

				<Flex gap={3} flexWrap="wrap" align="center">
					<Menu>
						<MenuButton
							as={Button}
							size="sm"
							variant="outline"
							rightIcon={<ChevronDownIcon />}
							borderRadius="lg"
							borderColor={PAGE_COLORS.border}
							color="gray.800"
							fontWeight={600}
							bg="white"
						>
							{t('components.sellingInvoices.filters.period')}:{' '}
							{t(`components.sellingInvoices.filters.periods.${period}`)}
						</MenuButton>
						<MenuList zIndex={2}>
							<MenuOptionGroup
								type="radio"
								value={period}
								onChange={value =>
									handlePeriodChange(value as Exclude<ActionsPeriod, 'custom'>)
								}
							>
								{PERIOD_PRESETS.map(preset => (
									<MenuItemOption key={preset} value={preset}>
										{t(`components.sellingInvoices.filters.periods.${preset}`)}
									</MenuItemOption>
								))}
							</MenuOptionGroup>
						</MenuList>
					</Menu>
					<HStack spacing={2}>
						<Text fontSize="sm" color={PAGE_COLORS.muted}>
							{t('common.from')}
						</Text>
						<DatePickerLabel
							label=""
							onChange={handleDateFromChange}
							defaultDate={dateRange.dateFrom}
							maxDate={dateRange.dateTo}
							styles={filterDatePickerStyles}
						/>
					</HStack>
					<HStack spacing={2}>
						<Text fontSize="sm" color={PAGE_COLORS.muted}>
							{t('common.to')}
						</Text>
						<DatePickerLabel
							label=""
							onChange={handleDateToChange}
							defaultDate={dateRange.dateTo}
							minDate={dateRange.dateFrom}
							styles={filterDatePickerStyles}
						/>
					</HStack>
					<MultiSelectFilter
						label={t('components.sellingInvoices.filters.type')}
						allLabel={t('components.sellingInvoices.status.all')}
						options={visibleTypeOptions.map(type => ({
							value: type,
							label: t(ACTION_TYPE_LABEL_KEYS[type]),
						}))}
						value={typeFilters}
						onChange={handleTypeFiltersChange}
					/>
					{showsStatusFilter && (
						<MultiSelectFilter
							label={t('components.sellingInvoices.filters.status')}
							allLabel={t('components.sellingInvoices.status.all')}
							options={STATUS_FILTER_OPTIONS.map(status => ({
								value: status,
								label: t(`components.sellingInvoices.status.${status}`),
							}))}
							value={statusFilters}
							onChange={handleStatusFiltersChange}
						/>
					)}
				</Flex>
			</Box>

			{showInitialLoader ? (
				<Flex justify="center" py={10}>
					<Spinner color={PAGE_COLORS.primary} />
				</Flex>
			) : (
				<>
					{showRefetchOverlay && (
						<Flex
							position="absolute"
							inset={0}
							align="center"
							justify="center"
							bg="whiteAlpha.700"
							zIndex={1}
							pointerEvents="none"
						>
							<Spinner color={PAGE_COLORS.primary} size="sm" />
						</Flex>
					)}

					<Box overflowX="auto">
						<Table variant="simple" size="sm">
							<Thead bg="gray.50">
								<Tr>
									<Th
										cursor="pointer"
										onClick={() => handleSortChange('invoiceNumber')}
										whiteSpace="nowrap"
									>
										<HStack spacing={1}>
											<Text>#</Text>
											<SortIcon
												boxSize={3}
												color={
													sortKey === 'invoiceNumber'
														? PAGE_COLORS.primary
														: PAGE_COLORS.muted
												}
												transform={
													sortKey === 'invoiceNumber' &&
													sortDirection === 'desc'
														? 'rotate(180deg)'
														: undefined
												}
											/>
										</HStack>
									</Th>
									<Th
										cursor="pointer"
										onClick={() => handleSortChange('time')}
										whiteSpace="nowrap"
									>
										<HStack spacing={1}>
											<Text>
												{t('components.sellingInvoices.columns.time')}
											</Text>
											<SortIcon
												boxSize={3}
												color={
													sortKey === 'time'
														? PAGE_COLORS.primary
														: PAGE_COLORS.muted
												}
												transform={
													sortKey === 'time' && sortDirection === 'desc'
														? 'rotate(180deg)'
														: undefined
												}
											/>
										</HStack>
									</Th>
									<Th whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.customer')}
									</Th>
									<Th whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.status')}
									</Th>
									<Th whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.paymentType')}
									</Th>
									<Th isNumeric whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.items')}
									</Th>
									<Th isNumeric whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.total')}
									</Th>
									<Th isNumeric whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.paid')}
									</Th>
									<Th isNumeric whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.due')}
									</Th>
									<Th whiteSpace="nowrap">
										{t('components.sellingInvoices.columns.actions')}
									</Th>
								</Tr>
							</Thead>
							<Tbody>
								{paginatedRows.length === 0 ? (
									<Tr>
										<Td colSpan={10} py={10} textAlign="center">
											<Text color={PAGE_COLORS.muted}>
												{t('components.sellingInvoices.empty')}
											</Text>
										</Td>
									</Tr>
								) : (
									paginatedRows.map(row => {
										if (row.kind === 'transfer') {
											return (
												<Tr
													key={`transfer-${row.id}`}
													_hover={{ bg: 'gray.50' }}
													borderBottom="1px solid"
													borderColor={PAGE_COLORS.border}
												>
													<Td fontWeight={600} color="gray.900">
														<Badge
															px={2.5}
															py={0.5}
															borderRadius="md"
															fontSize="xs"
															fontWeight={700}
															bg="#EEF2FF"
															color="#4338CA"
															textTransform="none"
															title={t(
																'components.product.warehouseTransfer.movement',
															)}
														>
															{t(
																'components.product.warehouseTransfer.movement',
															)}
														</Badge>
													</Td>
													<Td color={PAGE_COLORS.muted} whiteSpace="nowrap">
														{formatRowTime(row)}
													</Td>
													<Td color="gray.800" whiteSpace="nowrap">
														{row.customerLabel}
													</Td>
													<Td color="gray.800">{row.productSummary}</Td>
													<Td color={PAGE_COLORS.muted}>—</Td>
													<Td isNumeric color="gray.800">
														{row.totalQuantity}
													</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td>
														<HStack spacing={1}>
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.view',
																)}
																icon={
																	<Icon
																		as={AsWatcherEyeIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																onClick={() => {
																	setTransferDetailEdit(false)
																	setTransferDetailId(row.id)
																}}
															/>
															{row.editable && canEditStockQuantity ? (
																<>
																	<IconButton
																		size="xs"
																		variant="ghost"
																		aria-label={t(
																			'components.sellingInvoices.actions.edit',
																		)}
																		icon={
																			<Icon
																				as={AsEditIcon}
																				color={PAGE_COLORS.primary}
																				boxSize={4}
																			/>
																		}
																		onClick={() => {
																			setTransferDetailEdit(true)
																			setTransferDetailId(row.id)
																		}}
																	/>
																	<IconButton
																		size="xs"
																		variant="ghost"
																		aria-label={t(
																			'components.sellingInvoices.actions.delete',
																		)}
																		icon={
																			<Icon
																				as={AsTrashIcon}
																				fill="none"
																				color={PAGE_COLORS.danger}
																				boxSize={5}
																			/>
																		}
																		onClick={() =>
																			setTransferPendingDelete(row.id)
																		}
																	/>
																</>
															) : null}
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.print',
																)}
																isDisabled={exportingTransferId === row.id}
																icon={
																	<Icon
																		as={AsPrintIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																onClick={() => {
																	void exportWarehouseTransfer(row.id, 'print')
																}}
															/>
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.download',
																)}
																isDisabled={exportingTransferId === row.id}
																icon={
																	<Icon
																		as={AsDownloadIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																onClick={() => {
																	void exportWarehouseTransfer(
																		row.id,
																		'download',
																	)
																}}
															/>
															<Menu>
																<MenuButton
																	as={IconButton}
																	size="xs"
																	variant="ghost"
																	aria-label={t(
																		'components.sellingInvoices.actions.more',
																	)}
																	icon={
																		<Icon
																			as={AsThreeDotsIcon}
																			color={PAGE_COLORS.primary}
																			boxSize={5}
																		/>
																	}
																	color={PAGE_COLORS.muted}
																/>
																<MenuList>
																	<MenuItem
																		onClick={() => {
																			setTransferDetailEdit(false)
																			setTransferDetailId(row.id)
																		}}
																	>
																		{t(
																			'components.sellingInvoices.actions.view',
																		)}
																	</MenuItem>
																	{row.editable && canEditStockQuantity ? (
																		<MenuItem
																			onClick={() => {
																				setTransferDetailEdit(true)
																				setTransferDetailId(row.id)
																			}}
																		>
																			{t(
																				'components.sellingInvoices.actions.edit',
																			)}
																		</MenuItem>
																	) : null}
																	{row.editable && canEditStockQuantity ? (
																		<MenuItem
																			onClick={() =>
																				setTransferPendingDelete(row.id)
																			}
																			color={PAGE_COLORS.danger}
																		>
																			{t(
																				'components.sellingInvoices.actions.delete',
																			)}
																		</MenuItem>
																	) : null}
																	<MenuItem
																		isDisabled={exportingTransferId === row.id}
																		onClick={() => {
																			void exportWarehouseTransfer(
																				row.id,
																				'print',
																			)
																		}}
																	>
																		{t(
																			'components.sellingInvoices.actions.print',
																		)}
																	</MenuItem>
																	<MenuItem
																		isDisabled={exportingTransferId === row.id}
																		onClick={() => {
																			void exportWarehouseTransfer(
																				row.id,
																				'download',
																			)
																		}}
																	>
																		{t(
																			'components.sellingInvoices.actions.download',
																		)}
																	</MenuItem>
																</MenuList>
															</Menu>
														</HStack>
													</Td>
												</Tr>
											)
										}

										if (row.kind === 'entry') {
											const entryBadge = ENTRY_KIND_BADGE[row.entrySubType]
											const entryPrimaryAmount = convertEntryAmountToPrimary(
												row.amount,
												row.currencyId,
												displayCurrencyOptions,
											)
											const entryDisplayText = formatEntryAmountForDisplay(
												row.amount,
												row.currencyId,
												displayCurrencyId,
												displayCurrencyOptions,
											)

											return (
												<Tr
													key={`entry-${row.id}`}
													_hover={{ bg: 'gray.50' }}
													borderBottom="1px solid"
													borderColor={PAGE_COLORS.border}
												>
													<Td fontWeight={600} color="gray.900">
														<Badge
															px={2.5}
															py={0.5}
															borderRadius="md"
															fontSize="xs"
															fontWeight={700}
															bg={entryBadge.bg}
															color={entryBadge.color}
															textTransform="none"
															title={t(entryBadge.labelKey)}
														>
															{t(entryBadge.labelKey)}
														</Badge>
													</Td>
													<Td color={PAGE_COLORS.muted} whiteSpace="nowrap">
														{formatRowTime(row)}
													</Td>
													<Td color="gray.800" whiteSpace="nowrap">
														{row.entityName}
													</Td>
													<Td color={PAGE_COLORS.muted}>—</Td>
													<Td color={PAGE_COLORS.muted}>—</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td isNumeric fontWeight={500} color="gray.900">
														<CurrencyAmountTooltip
															amount={entryPrimaryAmount}
															displayText={entryDisplayText}
															options={displayCurrencyOptions}
															displayCurrencyId={displayCurrencyId}
															fontWeight={500}
															color="gray.900"
														/>
													</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td isNumeric color={PAGE_COLORS.muted}>
														—
													</Td>
													<Td>
														<HStack spacing={1}>
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.view',
																)}
																icon={
																	<Icon
																		as={AsWatcherEyeIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																color={PAGE_COLORS.muted}
																onClick={() => {
																	const entry = findDailyActionById(row.id)
																	if (entry) onViewEntry?.(entry)
																}}
															/>
															{canEditEntry ? (
																<IconButton
																	size="xs"
																	variant="ghost"
																	aria-label={t(
																		'components.sellingInvoices.actions.edit',
																	)}
																	icon={
																		<Icon
																			as={AsEditIcon}
																			color={PAGE_COLORS.primary}
																			boxSize={5}
																		/>
																	}
																	color={PAGE_COLORS.muted}
																	onClick={() => {
																		const entry = findDailyActionById(row.id)
																		if (entry) onEditEntry?.(entry)
																	}}
																/>
															) : null}
															{canDeleteEntry ? (
																<IconButton
																	size="xs"
																	variant="ghost"
																	aria-label={t(
																		'components.sellingInvoices.actions.delete',
																	)}
																	icon={
																		<Icon
																			as={AsTrashIcon}
																			fill="none"
																			color={PAGE_COLORS.danger}
																			boxSize={5}
																		/>
																	}
																	color={PAGE_COLORS.muted}
																	onClick={() =>
																		handleDeleteEntryRequest(row.id)
																	}
																/>
															) : null}
															<Menu>
																<MenuButton
																	as={IconButton}
																	size="xs"
																	variant="ghost"
																	aria-label={t(
																		'components.sellingInvoices.actions.more',
																	)}
																	icon={
																		<Icon
																			as={AsThreeDotsIcon}
																			color={PAGE_COLORS.primary}
																			boxSize={5}
																		/>
																	}
																	color={PAGE_COLORS.muted}
																/>
																<MenuList>
																	<MenuItem
																		onClick={() => {
																			const entry = findDailyActionById(row.id)
																			if (entry) onViewEntry?.(entry)
																		}}
																	>
																		{t(
																			'components.sellingInvoices.actions.view',
																		)}
																	</MenuItem>
																	{canEditEntry ? (
																		<MenuItem
																			onClick={() => {
																				const entry = findDailyActionById(
																					row.id,
																				)
																				if (entry) onEditEntry?.(entry)
																			}}
																		>
																			{t(
																				'components.sellingInvoices.actions.edit',
																			)}
																		</MenuItem>
																	) : null}
																	{canDeleteEntry ? (
																		<MenuItem
																			onClick={() =>
																				handleDeleteEntryRequest(row.id)
																			}
																			color={PAGE_COLORS.danger}
																		>
																			{t(
																				'components.sellingInvoices.actions.delete',
																			)}
																		</MenuItem>
																	) : null}
																</MenuList>
															</Menu>
														</HStack>
													</Td>
												</Tr>
											)
										}

										const invoice = row
										const canDeleteInvoice =
											invoice.kind === 'buying'
												? canSee(SEE.invoicesBuyingDelete)
												: canSee(SEE.sellingInvoicesDelete)
										const canEditInvoice =
											invoice.kind === 'buying'
												? canSee(SEE.invoicesBuyingEdit)
												: canSee(SEE.sellingInvoicesEdit)
										const paymentConfig =
											PAYMENT_TYPE_CONFIG[invoice.paymentType]
										const kindBadge = INVOICE_KIND_BADGE[invoice.kind]

										return (
											<Tr
												key={`${invoice.kind}-${invoice.id}`}
												_hover={{ bg: 'gray.50' }}
												borderBottom="1px solid"
												borderColor={PAGE_COLORS.border}
											>
												<Td fontWeight={600} color="gray.900">
													<Badge
														px={2.5}
														py={0.5}
														borderRadius="md"
														fontSize="sm"
														fontWeight={700}
														bg={kindBadge.bg}
														color={kindBadge.color}
														textTransform="none"
														title={t(kindBadge.labelKey)}
													>
														{invoice.invoiceNumber}
													</Badge>
												</Td>
												<Td color={PAGE_COLORS.muted} whiteSpace="nowrap">
													{formatRowTime(invoice)}
												</Td>
												<Td color="gray.800" whiteSpace="nowrap">
													{invoice.customerName}
												</Td>
												<Td>
													<StatusBadge status={invoice.status} />
												</Td>
												<Td>
													<HStack spacing={1.5} color={paymentConfig.color}>
														<PaymentTypeIcon type={invoice.paymentType} />
														<Text
															fontSize="sm"
															fontWeight={500}
															whiteSpace="nowrap"
														>
															{t(paymentConfig.labelKey)}
														</Text>
													</HStack>
												</Td>
												<Td isNumeric color="gray.800">
													{invoice.itemCount}
												</Td>
												<Td isNumeric fontWeight={500} color="gray.900">
													<CurrencyAmountTooltip
														amount={invoice.total}
														displayText={formatInvoiceAmountForDisplay(
															invoice.currencyAmounts,
															'amount',
															displayCurrencyId,
															invoice.total,
															displayCurrencyOptions,
														)}
														options={displayCurrencyOptions}
														displayCurrencyId={displayCurrencyId}
														savedCurrencyAmounts={invoice.currencyAmounts}
														savedAmountField="amount"
														fontWeight={500}
														color="gray.900"
													/>
												</Td>
												<Td isNumeric color="gray.800">
													<CurrencyAmountTooltip
														amount={invoice.paid}
														displayText={formatInvoiceAmountForDisplay(
															invoice.currencyAmounts,
															'paidAmount',
															displayCurrencyId,
															invoice.paid,
															displayCurrencyOptions,
														)}
														options={displayCurrencyOptions}
														displayCurrencyId={displayCurrencyId}
														savedCurrencyAmounts={invoice.currencyAmounts}
														savedAmountField="paidAmount"
														fontWeight={400}
														color="gray.800"
													/>
												</Td>
												<Td isNumeric>
													<CurrencyAmountTooltip
														amount={invoice.due}
														displayText={formatInvoiceAmountForDisplay(
															invoice.currencyAmounts,
															'remainingAmount',
															displayCurrencyId,
															invoice.due,
															displayCurrencyOptions,
														)}
														options={displayCurrencyOptions}
														displayCurrencyId={displayCurrencyId}
														savedCurrencyAmounts={invoice.currencyAmounts}
														savedAmountField="remainingAmount"
														fontWeight={invoice.due > 0 ? 600 : 400}
														color={
															invoice.due > 0 ? PAGE_COLORS.danger : 'gray.800'
														}
													/>
												</Td>
												<Td>
													<HStack spacing={1}>
														<IconButton
															size="xs"
															variant="ghost"
															aria-label={t(
																'components.sellingInvoices.actions.view',
															)}
															icon={
																<Icon
																	as={AsWatcherEyeIcon}
																	color={PAGE_COLORS.primary}
																	boxSize={5}
																/>
															}
															color={PAGE_COLORS.muted}
															onClick={() =>
																onViewInvoice(invoice.id, invoice.kind)
															}
														/>
														{canEditInvoice ? (
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.edit',
																)}
																icon={
																	<Icon
																		as={AsEditIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																color={PAGE_COLORS.muted}
																onClick={() =>
																	onEditInvoice(invoice.id, invoice.kind)
																}
															/>
														) : null}
														{canDeleteInvoice ? (
															<IconButton
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.delete',
																)}
																icon={
																	<Icon
																		as={AsTrashIcon}
																		fill="none"
																		color={PAGE_COLORS.danger}
																		boxSize={5}
																	/>
																}
																color={PAGE_COLORS.muted}
																onClick={() =>
																	onDeleteInvoice(invoice.id, invoice.kind)
																}
															/>
														) : null}
														<IconButton
															size="xs"
															variant="ghost"
															aria-label={t(
																'components.sellingInvoices.actions.print',
															)}
															isDisabled={isExporting}
															icon={
																<Icon
																	as={AsPrintIcon}
																	color={PAGE_COLORS.primary}
																	boxSize={5}
																/>
															}
															color={PAGE_COLORS.muted}
															onClick={() =>
																printInvoice(invoice.id, invoice.kind)
															}
														/>
														<IconButton
															size="xs"
															variant="ghost"
															aria-label={t(
																'components.sellingInvoices.actions.download',
															)}
															isDisabled={isExporting}
															icon={
																<Icon
																	as={AsDownloadIcon}
																	color={PAGE_COLORS.primary}
																	boxSize={5}
																/>
															}
															color={PAGE_COLORS.muted}
															onClick={() =>
																downloadInvoice(invoice.id, invoice.kind)
															}
														/>
														<Menu>
															<MenuButton
																as={IconButton}
																size="xs"
																variant="ghost"
																aria-label={t(
																	'components.sellingInvoices.actions.more',
																)}
																icon={
																	<Icon
																		as={AsThreeDotsIcon}
																		color={PAGE_COLORS.primary}
																		boxSize={5}
																	/>
																}
																color={PAGE_COLORS.muted}
															/>
															<MenuList>
																<MenuItem
																	onClick={() =>
																		onViewInvoice(invoice.id, invoice.kind)
																	}
																>
																	{t('components.sellingInvoices.actions.view')}
																</MenuItem>
																{canEditInvoice ? (
																	<MenuItem
																		onClick={() =>
																			onEditInvoice(invoice.id, invoice.kind)
																		}
																	>
																		{t(
																			'components.sellingInvoices.actions.edit',
																		)}
																	</MenuItem>
																) : null}
																{canDeleteInvoice ? (
																	<MenuItem
																		onClick={() =>
																			onDeleteInvoice(invoice.id, invoice.kind)
																		}
																		color={PAGE_COLORS.danger}
																	>
																		{t(
																			'components.sellingInvoices.actions.delete',
																		)}
																	</MenuItem>
																) : null}
																<MenuItem
																	isDisabled={isExporting}
																	onClick={() =>
																		printInvoice(invoice.id, invoice.kind)
																	}
																>
																	{t(
																		'components.sellingInvoices.actions.print',
																	)}
																</MenuItem>
																<MenuItem
																	isDisabled={isExporting}
																	onClick={() =>
																		downloadInvoice(invoice.id, invoice.kind)
																	}
																>
																	{t(
																		'components.sellingInvoices.actions.download',
																	)}
																</MenuItem>
															</MenuList>
														</Menu>
													</HStack>
												</Td>
											</Tr>
										)
									})
								)}
							</Tbody>
						</Table>
					</Box>

					<Flex
						p={4}
						direction={{ base: 'column', sm: 'row' }}
						justify="space-between"
						align={{ base: 'stretch', sm: 'center' }}
						gap={3}
						borderTop="1px solid"
						borderColor={PAGE_COLORS.border}
					>
						<Text fontSize="sm" color={PAGE_COLORS.muted}>
							{t('components.sellingInvoices.pagination.showing', {
								start: startIndex,
								end: endIndex,
								total: totalCount,
							})}
						</Text>

						<HStack spacing={1} justify={{ base: 'center', sm: 'flex-end' }}>
							<IconButton
								size="sm"
								variant="outline"
								aria-label={t('pagination.previous')}
								icon={<ChevronDownIcon transform="rotate(-90deg)" />}
								isDisabled={currentPage <= 1}
								onClick={() => setCurrentPage(currentPage - 1)}
								borderRadius="md"
								borderColor={PAGE_COLORS.border}
							/>
							{pageNumbers.map(page => (
								<Button
									key={page}
									size="sm"
									minW="2rem"
									borderRadius="md"
									variant={page === currentPage ? 'solid' : 'outline'}
									bg={page === currentPage ? PAGE_COLORS.primary : 'white'}
									color={page === currentPage ? 'white' : PAGE_COLORS.muted}
									borderColor={
										page === currentPage
											? PAGE_COLORS.primary
											: PAGE_COLORS.border
									}
									onClick={() => setCurrentPage(page)}
								>
									{page}
								</Button>
							))}
							<IconButton
								size="sm"
								variant="outline"
								aria-label={t('pagination.next')}
								icon={<ChevronDownIcon transform="rotate(90deg)" />}
								isDisabled={currentPage >= totalPages}
								onClick={() => setCurrentPage(currentPage + 1)}
								borderRadius="md"
								borderColor={PAGE_COLORS.border}
							/>
						</HStack>
					</Flex>
				</>
			)}
			<ConfirmationDialog
				isOpen={Boolean(entryPendingDelete)}
				onClose={() => setEntryPendingDelete(null)}
				onConfirm={handleConfirmDeleteEntry}
				header={t('components.daily.confirmations.deleteDailyAction')}
				body={t(
					'components.daily.confirmations.deleteDailyActionConfirmationBody',
				)}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={t('common.delete')}
				isConfirmationButtonLoading={isDeletingEntry}
			/>
			<ConfirmationDialog
				isOpen={Boolean(transferPendingDelete)}
				onClose={() => setTransferPendingDelete(null)}
				onConfirm={handleConfirmDeleteTransfer}
				header={t('components.product.warehouseTransfer.deleteConfirm')}
				body={t('components.product.warehouseTransfer.deleteConfirmBody')}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={t('common.delete')}
				isConfirmationButtonLoading={isDeletingTransfer}
			/>
			<WarehouseTransferDetailModal
				referenceId={transferDetailId}
				isOpen={Boolean(transferDetailId)}
				initialEdit={transferDetailEdit}
				onClose={() => {
					setTransferDetailId(null)
					setTransferDetailEdit(false)
				}}
			/>
		</Box>
	)
}

export default InvoiceTableSection
