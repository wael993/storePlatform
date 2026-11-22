import {
	Alert,
	AlertIcon,
	Box,
	Button,
	Flex,
	Heading,
	Spinner,
	Text,
	useDisclosure,
} from '@chakra-ui/react'
import dayjs from 'dayjs'
import { useEffect, useState, type ReactNode } from 'react'
import { useDispatch } from 'react-redux'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import {
	storeApi,
	useCloseStockCountMutation,
	useExportStockCountExcelMutation,
	useGetStockCountQuery,
	useLazyGetStockCountProductQuery,
	useRemoveStockCountLineMutation,
	useSaveStockCountLineMutation,
	useStartStockCountMutation,
	type StockCountLine,
	type StockCountPage as StockCountSheet,
} from '../../api/apiStore'
import { getApiErrorMessage } from '../../offline/getApiErrorMessage'
import { getIsOnline, subscribeConnectivity } from '../../offline/connectivity'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { useWarehouseScope } from '../../shared/hooks/useWarehouseScope'
import { generateBreadcrumbs } from '../../shared/routes'
import { downloadBlob } from '../../shared/utils'
import { pageContentMinHeight } from '../../theme/layout'
import CustomBreadcrumb from '../CustomBreadcrumb'
import useCustomToast from '../common/CustomToast'
import InvoiceProductSearch from '../SellingInvoice/InvoiceProductSearch'
import StockCountCloseDialog from './StockCountCloseDialog'
import StockCountEntryForm from './StockCountEntryForm'
import StockCountLineModal from './StockCountLineModal'
import StockCountLinesTable from './StockCountLinesTable'
import StockCountSummaryCards from './StockCountSummaryCards'

/** A matched product that is not on the sheet yet. */
interface PendingEntry {
	productId: string
	name: string
	expectedQuantity: number
}

const STOCK_COUNT_UNSCANNED_CHANGED = 'STOCK_COUNT_UNSCANNED_CHANGED'
const STOCK_COUNT_EXPECTED_CHANGED = 'STOCK_COUNT_EXPECTED_CHANGED'

const apiErrorCode = (error: unknown): string | undefined =>
	(error as { data?: { errorCode?: string } } | null)?.data?.errorCode

const stockCountErrorMessage = (error: unknown, t: TFunction): string => {
	const fallback = getApiErrorMessage(error, t('stockCount.errors.generic'))
	const errorCode = apiErrorCode(error)
	if (!errorCode) return fallback

	return t(`stockCount.errors.${errorCode}`, { defaultValue: fallback })
}

const useIsOnline = () => {
	const [isOnline, setIsOnline] = useState(getIsOnline)
	useEffect(() => subscribeConnectivity(setIsOnline), [])
	return isOnline
}

const totalPagesOf = (count: StockCountSheet) =>
	Math.max(1, Math.ceil(count.totals.productCount / count.pageSize))

const StockCountWorkspace = ({
	isOnline,
	warehouseId,
}: {
	isOnline: boolean
	warehouseId: string | null
}) => {
	const { t, i18n } = useTranslation()
	const showToast = useCustomToast()
	const closeDialog = useDisclosure()
	const dispatch = useDispatch()
	const [page, setPage] = useState(1)
	const [pendingEntry, setPendingEntry] = useState<PendingEntry | null>(null)
	const [editingLine, setEditingLine] = useState<StockCountLine | null>(null)
	const [searchFocusNonce, setSearchFocusNonce] = useState(0)

	// fresh on every visit: sales elsewhere change "stock now"
	const { data, isLoading, isError, refetch } = useGetStockCountQuery(
		{ page, warehouseId },
		{
			refetchOnMountOrArgChange: true,
		},
	)
	const [startCount, { isLoading: isStarting }] = useStartStockCountMutation()
	const [lookupProduct] = useLazyGetStockCountProductQuery()
	const [saveLine, { isLoading: isSaving }] = useSaveStockCountLineMutation()
	const [removeLine] = useRemoveStockCountLineMutation()
	const [closeCount, { isLoading: isClosing }] = useCloseStockCountMutation()
	const [exportExcel, { isLoading: isExporting }] =
		useExportStockCountExcelMutation()

	const count = data?.count ?? null
	const isDisabled = !isOnline

	useEffect(() => {
		if (!count) return
		const totalPages = totalPagesOf(count)
		if (page > totalPages) setPage(totalPages)
	}, [count, page])

	const showError = (error: unknown) =>
		showToast({
			status: 'error',
			description: stockCountErrorMessage(error, t),
		})

	const handleStart = async () => {
		try {
			await startCount().unwrap()
		} catch (error) {
			showError(error)
		}
	}

	const handleProductMatch = (product: Product) =>
		openProduct(product.productId, product.name)

	/** Existing line → edit popup; otherwise the count form with today's stock as expected. */
	const openProduct = async (productId: string, name: string) => {
		if (!count) return

		try {
			const { line, currentQuantity } = await lookupProduct({
				countId: count.countId,
				productId,
			}).unwrap()

			setPendingEntry(null)
			if (line) {
				setEditingLine(line)
				return
			}
			setPendingEntry({ productId, name, expectedQuantity: currentQuantity })
		} catch (error) {
			showError(error)
		}
	}

	const saveCount = async (
		entry: { productId: string; name: string; expectedQuantity: number },
		countedQuantity: number,
	) => {
		if (!count) return false

		try {
			await saveLine({
				countId: count.countId,
				productId: entry.productId,
				countedQuantity,
				expectedQuantity: entry.expectedQuantity,
			}).unwrap()
			setSearchFocusNonce(nonce => nonce + 1)
			return true
		} catch (error) {
			showError(error)

			// stock moved while the form was open: reopen it with today's expected, confirm again
			if (apiErrorCode(error) === STOCK_COUNT_EXPECTED_CHANGED) {
				setEditingLine(null)
				void openProduct(entry.productId, entry.name)
			}

			return false
		}
	}

	const handleSavePendingEntry = async (countedQuantity: number) => {
		if (!pendingEntry) return
		if (!(await saveCount(pendingEntry, countedQuantity))) return

		setPendingEntry(null)
		// Lines are newest first, so the saved line is on page 1.
		setPage(1)
	}

	const handleSaveEditedLine = async (
		line: StockCountLine,
		countedQuantity: number,
	) => {
		const entry = { ...line, name: line.name ?? '' }

		if (await saveCount(entry, countedQuantity)) setEditingLine(null)
	}

	const handleRemoveLine = async (line: StockCountLine) => {
		if (!count) return

		try {
			await removeLine({
				countId: count.countId,
				productId: line.productId,
			}).unwrap()
		} catch (error) {
			showError(error)
		}
	}

	const handleExport = async (countId: string) => {
		try {
			const blob = await exportExcel({ countId, lang: i18n.language }).unwrap()
			downloadBlob(blob, `stock-count-${dayjs().format('YYYY-MM-DD')}.xlsx`)
		} catch (error) {
			showError(error)
		}
	}

	const handleFinish = async (
		apply: boolean,
		unscannedFingerprint?: string,
	) => {
		if (!count) return

		try {
			const closed = await closeCount({
				countId: count.countId,
				apply,
				unscannedFingerprint,
			}).unwrap()
			closeDialog.onClose()
			setPendingEntry(null)
			setPage(1)
			// what the server did, not the button: after a lost reply the other button may have closed it
			showToast({
				status: 'success',
				description:
					closed.status === 'applied'
						? t('stockCount.appliedSuccess')
						: t('stockCount.closedSuccess'),
			})
		} catch (error) {
			showError(error)

			// the server refused a stale number: the open dialog shows the new one, confirm again
			if (apiErrorCode(error) === STOCK_COUNT_UNSCANNED_CHANGED) {
				dispatch(storeApi.util.invalidateTags(['stock-count']))
			}
		}
	}

	if (isLoading) {
		return (
			<Flex justify="center" py={16}>
				<Spinner />
			</Flex>
		)
	}

	if (isError && !data) {
		return (
			<Flex direction="column" align="center" gap={3} py={12}>
				<Text color="red.500">{t('stockCount.errors.generic')}</Text>
				<Button size="sm" onClick={() => refetch()} isDisabled={isDisabled}>
					{t('common.retry')}
				</Button>
			</Flex>
		)
	}

	if (!count) {
		const lastClosed = data?.lastClosed ?? null

		return (
			<Flex direction="column" align="flex-start" gap={4}>
				<Text color="gray.600">{t('stockCount.startHint')}</Text>
				<Flex gap={2} flexWrap="wrap">
					<Button
						colorScheme="blue"
						onClick={handleStart}
						isLoading={isStarting}
						isDisabled={isDisabled}
					>
						{t('stockCount.start')}
					</Button>
					{lastClosed ? (
						<Button
							variant="outline"
							onClick={() => handleExport(lastClosed.countId)}
							isLoading={isExporting}
							isDisabled={isDisabled}
						>
							{t('stockCount.exportLast')}
						</Button>
					) : null}
				</Flex>
			</Flex>
		)
	}

	return (
		<>
			<StockCountSummaryCards totals={count.totals} />

			<Flex gap={2} flexWrap="wrap" mb={4}>
				<Button
					variant="outline"
					onClick={() => handleExport(count.countId)}
					isLoading={isExporting}
					isDisabled={isDisabled}
				>
					{t('stockCount.exportExcel')}
				</Button>
				<Button
					colorScheme="blue"
					onClick={closeDialog.onOpen}
					isDisabled={isDisabled}
				>
					{t('stockCount.inventoryDone')}
				</Button>
			</Flex>

			{isOnline ? (
				<Box mb={4}>
					<InvoiceProductSearch
						includeAllProducts
						onAddProduct={handleProductMatch}
						focusNonce={searchFocusNonce}
					/>
				</Box>
			) : null}

			{pendingEntry ? (
				<Box
					mb={6}
					p={4}
					bg="white"
					borderRadius="lg"
					border="1px solid"
					borderColor="blue.200"
				>
					<Text fontWeight={700} mb={2}>
						{pendingEntry.name}
					</Text>
					<StockCountEntryForm
						key={`${pendingEntry.productId}:${pendingEntry.expectedQuantity}`}
						expectedQuantity={pendingEntry.expectedQuantity}
						initialCount={pendingEntry.expectedQuantity}
						isSaving={isSaving}
						isDisabled={isDisabled}
						onSave={handleSavePendingEntry}
					/>
				</Box>
			) : null}

			<StockCountLinesTable
				lines={count.lines}
				page={page}
				totalPages={totalPagesOf(count)}
				isDisabled={isDisabled}
				onPageChange={setPage}
				onEditLine={setEditingLine}
				onRemoveLine={handleRemoveLine}
			/>

			<StockCountLineModal
				line={editingLine}
				isSaving={isSaving}
				isDisabled={isDisabled}
				onClose={() => setEditingLine(null)}
				onSave={handleSaveEditedLine}
			/>
			<StockCountCloseDialog
				isOpen={closeDialog.isOpen}
				isClosing={isClosing}
				countId={count?.countId ?? ''}
				onClose={closeDialog.onClose}
				onFinish={handleFinish}
			/>
		</>
	)
}

const StockCountPage = () => {
	const { t } = useTranslation()
	const { isOperational, operationalWarehouseId } = useWarehouseScope()
	const isOnline = useIsOnline()
	const breadCrumbItems = generateBreadcrumbs()

	const renderBody = (): ReactNode => {
		if (!isOperational) {
			return (
				<Alert status="info" borderRadius="md">
					<AlertIcon />
					{t('stockCount.needsOneWarehouse')}
				</Alert>
			)
		}

		return (
			<>
				{isOnline ? null : (
					<Alert status="warning" borderRadius="md" mb={4}>
						<AlertIcon />
						{t('stockCount.needsConnection')}
					</Alert>
				)}
				{/* new warehouse = fresh screen: a half-typed line must not land on the other count */}
				<StockCountWorkspace
					key={operationalWarehouseId}
					isOnline={isOnline}
					warehouseId={operationalWarehouseId}
				/>
			</>
		)
	}

	return (
		<Flex flexDir="column" pb={4} minH={pageContentMinHeight}>
			<Flex flexDir="column" px={4}>
				<CustomBreadcrumb
					marginTop="2rem"
					items={breadCrumbItems[BreadCrumbItem.STOCK_COUNT]}
				/>
			</Flex>
			<Heading
				fontSize="1.5rem"
				fontWeight={700}
				mt="0.4rem"
				px={{ base: 4, md: 8 }}
				mb={{ base: 4, md: 6 }}
			>
				{t('stockCount.title')}
			</Heading>
			<Box px={{ base: 4, md: 8 }} flex="1">
				{renderBody()}
			</Box>
		</Flex>
	)
}

export default StockCountPage
