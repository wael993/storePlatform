import { ChevronDownIcon, TimeIcon } from '@chakra-ui/icons'
import {
	Badge,
	Box,
	Button,
	Flex,
	HStack,
	IconButton,
	Spinner,
	Table,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'

import {
	storeApi,
	useGetCurrencySettingsQuery,
	useGetProductMovementsQuery,
	type MovementInvoiceKind,
	type ProductMovementKind,
	type ProductMovementRow,
} from '../../api/apiStore'
import BuyingInvoiceDetailModal from '../BuyingInvoice/BuyingInvoiceDetailModal'
import InvoiceDetailModal from '../SellingInvoice/InvoiceDetailModal'
import WarehouseTransferDetailModal from './WarehouseTransferDetailModal'
import { formatDate } from '../../shared/dateUtils'
import { useIsOnline } from '../../shared/hooks/useIsOnline'
import { useSee } from '../../shared/hooks/useSee'
import { useWarehouseScope } from '../../shared/hooks/useWarehouseScope'
import { SEE } from '../../shared/seeFlags'
import { formatNumber } from '../../shared/utils'
import {
	INVOICE_KIND_BADGE,
	PAGE_COLORS,
	PAYMENT_TYPE_CONFIG,
	PaymentTypeIcon,
} from '../SellingInvoice/constants'
import {
	buildDisplayCurrencyOptions,
	getInvoicePdfCurrencyAmounts,
	roundDisplayAmount,
} from '../SellingInvoice/currencyDisplay'

// Selling / buying badges match the invoice pages; the rest get their own color.
const MOVEMENT_KIND_COLORS: Record<
	ProductMovementKind,
	{ bg: string; color: string }
> = {
	selling: INVOICE_KIND_BADGE.selling,
	buying: INVOICE_KIND_BADGE.buying,
	reversal: { bg: '#FEE2E2', color: '#DC2626' },
	transfer: { bg: '#DBEAFE', color: '#1D4ED8' },
	adjustment: { bg: '#F3E8FF', color: '#7C3AED' },
	opening: { bg: '#E0E7FF', color: '#3730A3' },
}

const COLUMN_KEYS = [
	'date',
	'movementType',
	'invoiceNumber',
	'party',
	'quantity',
	'unitPrice',
	'stockAfter',
	'stockValueAfter',
	'paymentType',
	'warehouse',
	'createdBy',
	'lastUpdate',
] as const

const NUMERIC_COLUMNS = new Set([
	'quantity',
	'unitPrice',
	'stockAfter',
	'stockValueAfter',
])

const EMPTY_CELL = '—'
// Rows without an invoice show an id's tail as a reference: the transfer's, else the moving's (count, deleted invoice).
const SHORT_REFERENCE_LENGTH = 8
const MAX_VISIBLE_PAGES = 5

const formatDateTime = (value: string) => {
	const date = new Date(value)
	const time = date.toLocaleTimeString([], {
		hour: '2-digit',
		minute: '2-digit',
	})

	return `${formatDate(date)} ${time}`
}

/** Same window as the invoice list pager: up to 5 page numbers around the current one. */
const visiblePageNumbers = (currentPage: number, totalPages: number) => {
	const end = Math.min(
		totalPages,
		Math.max(1, currentPage - 2) + MAX_VISIBLE_PAGES - 1,
	)
	const start = Math.max(1, end - MAX_VISIBLE_PAGES + 1)

	return Array.from({ length: end - start + 1 }, (_, index) => start + index)
}

const formatSignedQuantity = (quantity: number) =>
	`${quantity > 0 ? '+' : ''}${formatNumber(quantity) ?? quantity}`

/**
 * Unit price is stored in primary; show it in the invoice currency with the rate
 * saved on the invoice (same rate the invoice PDF uses for its lines).
 */
const formatUnitPrice = (row: ProductMovementRow, primaryLabel: string) => {
	if (row.unitPrice == null) return EMPTY_CELL

	const savedInvoiceCurrency = row.currencyAmounts?.find(
		amount => amount.currencyId === row.invoiceCurrencyId,
	)
	const displayCurrency =
		savedInvoiceCurrency ??
		row.currencyAmounts?.find(amount => amount.isPrimary)
	const { exchangeRate } = getInvoicePdfCurrencyAmounts(
		{ currencyAmounts: row.currencyAmounts },
		savedInvoiceCurrency?.currencyId ?? null,
		[],
	)
	const amount = formatNumber(roundDisplayAmount(row.unitPrice * exchangeRate))
	// rows without an invoice (transfer, count) hold primary amounts
	const label =
		displayCurrency?.internalCode || displayCurrency?.name || primaryLabel

	return `${amount ?? row.unitPrice} ${label}`.trim()
}

/** The invoice or warehouse transfer opened from a row. */
type OpenDetail = { kind: MovementInvoiceKind | 'transfer'; id: string }

const shortReference = (id: string) =>
	`#${id.slice(-SHORT_REFERENCE_LENGTH).toUpperCase()}`

const DetailLink = ({
	label,
	onClick,
}: {
	label: string
	onClick: () => void
}) => (
	<Button
		variant="link"
		color={PAGE_COLORS.primary}
		fontWeight={600}
		dir="ltr"
		onClick={onClick}
	>
		{label}
	</Button>
)

const InvoiceReferenceCell = ({
	row,
	onOpenDetail,
}: {
	row: ProductMovementRow
	onOpenDetail: (detail: OpenDetail) => void
}) => {
	const { t } = useTranslation()
	const { invoiceId, invoiceKind, invoiceNumber, transferId } = row

	if (invoiceId && invoiceKind) {
		return (
			<DetailLink
				label={invoiceNumber ?? EMPTY_CELL}
				onClick={() => onOpenDetail({ kind: invoiceKind, id: invoiceId })}
			/>
		)
	}

	if (transferId) {
		return (
			<DetailLink
				label={shortReference(transferId)}
				onClick={() => onOpenDetail({ kind: 'transfer', id: transferId })}
			/>
		)
	}

	if (invoiceNumber) return <>{invoiceNumber}</>

	if (row.movementKind === 'opening') {
		return (
			<TimeIcon
				color={PAGE_COLORS.muted}
				aria-label={t('components.product.movements.kinds.opening')}
			/>
		)
	}

	return (
		<Text as="span" color={PAGE_COLORS.muted} fontWeight={500} dir="ltr">
			{shortReference(row.stockMovingId)}
		</Text>
	)
}

const MovementRow = ({
	row,
	primaryLabel,
	onOpenDetail,
}: {
	row: ProductMovementRow
	primaryLabel: string
	onOpenDetail: (detail: OpenDetail) => void
}) => {
	const { t } = useTranslation()
	const colors = MOVEMENT_KIND_COLORS[row.movementKind]
	const paymentConfig =
		PAYMENT_TYPE_CONFIG[row.paymentType as keyof typeof PAYMENT_TYPE_CONFIG]

	return (
		<Tr
			_hover={{ bg: 'gray.50' }}
			borderBottom="1px solid"
			borderColor={PAGE_COLORS.border}
		>
			<Td color={PAGE_COLORS.muted} whiteSpace="nowrap">
				{formatDateTime(row.movedAt)}
			</Td>
			<Td>
				<Badge
					px={3}
					py={1}
					borderRadius="full"
					fontSize="xs"
					fontWeight={600}
					bg={colors.bg}
					color={colors.color}
					textTransform="none"
				>
					{t(`components.product.movements.kinds.${row.movementKind}`)}
				</Badge>
			</Td>
			<Td fontWeight={600} color="gray.900" whiteSpace="nowrap">
				<InvoiceReferenceCell row={row} onOpenDetail={onOpenDetail} />
			</Td>
			<Td color="gray.800" whiteSpace="nowrap">
				{row.partyName || EMPTY_CELL}
			</Td>
			<Td
				isNumeric
				fontWeight={600}
				color={row.quantity < 0 ? PAGE_COLORS.danger : PAGE_COLORS.success}
				dir="ltr"
			>
				{formatSignedQuantity(row.quantity)}
			</Td>
			<Td isNumeric color="gray.800" whiteSpace="nowrap">
				{formatUnitPrice(row, primaryLabel)}
			</Td>
			<Td isNumeric fontWeight={500} color="gray.900">
				{formatNumber(row.stockAfter) ?? row.stockAfter}
			</Td>
			<Td isNumeric color="gray.800" whiteSpace="nowrap">
				{row.stockValueAfter == null
					? EMPTY_CELL
					: `${formatNumber(roundDisplayAmount(row.stockValueAfter))} ${primaryLabel}`.trim()}
			</Td>
			<Td>
				{paymentConfig ? (
					<HStack spacing={1.5} color={paymentConfig.color}>
						<PaymentTypeIcon
							type={row.paymentType as keyof typeof PAYMENT_TYPE_CONFIG}
						/>
						<Text fontSize="sm" fontWeight={500} whiteSpace="nowrap">
							{t(paymentConfig.labelKey)}
						</Text>
					</HStack>
				) : (
					EMPTY_CELL
				)}
			</Td>
			<Td color="gray.800" whiteSpace="nowrap">
				{row.warehouseName ?? EMPTY_CELL}
			</Td>
			<Td color="gray.800" whiteSpace="nowrap">
				{row.createdByName || EMPTY_CELL}
			</Td>
			<Td color={PAGE_COLORS.muted} whiteSpace="nowrap">
				{formatDateTime(row.lastUpdatedAt)}
			</Td>
		</Tr>
	)
}

const MovementsCard = ({
	productId,
	warehouseKey,
}: {
	productId: string
	warehouseKey: string
}) => {
	const { t } = useTranslation()
	const isOnline = useIsOnline()
	const [page, setPage] = useState(1)
	const [openDetail, setOpenDetail] = useState<OpenDetail | null>(null)
	const [invoiceMode, setInvoiceMode] = useState<'view' | 'edit'>('view')
	const { canSee } = useSee()
	const canEditSelling = canSee(SEE.sellingInvoicesEdit)
	const canEditBuying = canSee(SEE.invoicesBuyingEdit)
	const { data: currencySettings } = useGetCurrencySettingsQuery(undefined, {
		refetchOnMountOrArgChange: false,
	})
	const primaryLabel =
		buildDisplayCurrencyOptions(currencySettings)[0]?.label ?? ''

	const dispatch = useDispatch()
	const { data, isFetching, isError } = useGetProductMovementsQuery(
		{ productId, page, warehouseKey },
		// fresh on every open: invoices elsewhere change the history
		{ skip: !isOnline, refetchOnMountOrArgChange: true },
	)
	const rows = data?.rows ?? []
	const totalPages = data
		? Math.max(1, Math.ceil(data.total / data.pageSize))
		: 1

	// history shrank under the open page (e.g. after a refetch): show the last page, not "empty"
	useEffect(() => {
		if (data && page > totalPages) setPage(totalPages)
	}, [data, page, totalPages])

	// An edit there changes stock. Invoice saves don't touch the 'product' tag, so reload it:
	// the product header (current stock) and this history both depend on it.
	const closeDetail = () => {
		setOpenDetail(null)
		setInvoiceMode('view')
		if (isOnline) dispatch(storeApi.util.invalidateTags(['product']))
	}

	const renderStateRow = (text: string) => (
		<Tr>
			<Td colSpan={COLUMN_KEYS.length} py={10} textAlign="center">
				<Text color={PAGE_COLORS.muted}>{text}</Text>
			</Td>
		</Tr>
	)

	const renderBody = () => {
		if (!isOnline)
			return renderStateRow(t('components.product.movements.onlineOnly'))
		if (isFetching && !data) {
			return (
				<Tr>
					<Td colSpan={COLUMN_KEYS.length} py={10} textAlign="center">
						<Spinner color={PAGE_COLORS.primary} />
					</Td>
				</Tr>
			)
		}
		if (isError)
			return renderStateRow(t('components.product.movements.loadFailed'))
		if (rows.length === 0)
			return renderStateRow(t('components.product.movements.empty'))

		return rows.map(row => (
			<MovementRow
				key={row.stockMovingId}
				row={row}
				primaryLabel={primaryLabel}
				onOpenDetail={setOpenDetail}
			/>
		))
	}

	return (
		<Box
			bg="white"
			borderRadius="xl"
			border="1px solid"
			borderColor={PAGE_COLORS.border}
			boxShadow={PAGE_COLORS.cardShadow}
			overflow="hidden"
		>
			<Box
				p={{ base: 4, md: 5 }}
				borderBottom="1px solid"
				borderColor={PAGE_COLORS.border}
			>
				<HStack spacing={2}>
					<Text fontSize="lg" fontWeight={700} color="gray.900">
						{t('components.product.movements.title')}
					</Text>
					{data ? (
						<Badge
							bg="#DBEAFE"
							color={PAGE_COLORS.primary}
							borderRadius="full"
							px={2.5}
							py={0.5}
							fontSize="xs"
							fontWeight={700}
						>
							{data.total}
						</Badge>
					) : null}
				</HStack>
			</Box>
			<Box overflowX="auto">
				<Table variant="simple" size="sm">
					<Thead bg="gray.50">
						<Tr>
							{COLUMN_KEYS.map(key => (
								<Th
									key={key}
									whiteSpace="nowrap"
									isNumeric={NUMERIC_COLUMNS.has(key)}
								>
									{t(`components.product.movements.columns.${key}`)}
								</Th>
							))}
						</Tr>
					</Thead>
					<Tbody>{renderBody()}</Tbody>
				</Table>
			</Box>
			{data && data.total > 0 ? (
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
						{t('components.product.movements.showing', {
							start: (page - 1) * data.pageSize + 1,
							end: Math.min(page * data.pageSize, data.total),
							total: data.total,
						})}
					</Text>
					<HStack spacing={1} justify={{ base: 'center', sm: 'flex-end' }}>
						<IconButton
							size="sm"
							variant="outline"
							aria-label={t('pagination.previous')}
							icon={<ChevronDownIcon transform="rotate(-90deg)" />}
							isDisabled={page <= 1 || isFetching}
							onClick={() => setPage(page - 1)}
							borderRadius="md"
							borderColor={PAGE_COLORS.border}
						/>
						{visiblePageNumbers(page, totalPages).map(pageNumber => (
							<Button
								key={pageNumber}
								size="sm"
								minW="2rem"
								borderRadius="md"
								variant={pageNumber === page ? 'solid' : 'outline'}
								bg={pageNumber === page ? PAGE_COLORS.primary : 'white'}
								color={pageNumber === page ? 'white' : PAGE_COLORS.muted}
								borderColor={
									pageNumber === page ? PAGE_COLORS.primary : PAGE_COLORS.border
								}
								isDisabled={isFetching}
								onClick={() => setPage(pageNumber)}
							>
								{pageNumber}
							</Button>
						))}
						<IconButton
							size="sm"
							variant="outline"
							aria-label={t('pagination.next')}
							icon={<ChevronDownIcon transform="rotate(90deg)" />}
							isDisabled={page >= totalPages || isFetching}
							onClick={() => setPage(page + 1)}
							borderRadius="md"
							borderColor={PAGE_COLORS.border}
						/>
					</HStack>
				</Flex>
			) : null}
			<InvoiceDetailModal
				isOpen={openDetail?.kind === 'selling'}
				invoiceId={openDetail?.kind === 'selling' ? openDetail.id : null}
				mode={invoiceMode}
				onClose={closeDetail}
				onSaved={closeDetail}
				onRequestEdit={
					canEditSelling ? () => setInvoiceMode('edit') : undefined
				}
			/>
			<BuyingInvoiceDetailModal
				isOpen={openDetail?.kind === 'buying'}
				buyingInvoiceId={openDetail?.kind === 'buying' ? openDetail.id : null}
				mode={invoiceMode}
				onClose={closeDetail}
				onSaved={closeDetail}
				onRequestEdit={canEditBuying ? () => setInvoiceMode('edit') : undefined}
			/>
			<WarehouseTransferDetailModal
				referenceId={openDetail?.kind === 'transfer' ? openDetail.id : null}
				isOpen={openDetail?.kind === 'transfer'}
				onClose={closeDetail}
			/>
		</Box>
	)
}

const ProductMovementsTable = ({ productId }: { productId: string }) => {
	const warehouseKey = useWarehouseScope().selectedWarehouseIds.join(',')

	// the top bar stays usable over the modal: a new warehouse scope starts again at page 1
	return (
		<MovementsCard
			key={`${productId}|${warehouseKey}`}
			productId={productId}
			warehouseKey={warehouseKey}
		/>
	)
}

export default ProductMovementsTable
