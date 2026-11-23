import { useRef } from 'react'
import {
	Box,
	Button,
	Flex,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Spinner,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { compareLanguage } from '../../shared/utils'
import { useSelector } from 'react-redux'
import LabelPreview from './LabelPreview'
import {
	useGetInvoiceSettingsQuery,
	useGetLabelTemplatesQuery,
} from '../../api/apiStore'
import {
	pickDefaultTemplate,
	resolveLabelValues,
} from '../../shared/labelTemplate'
import { RootState } from '../../store/store'
import { escapeHtml, printHtmlInHiddenFrame } from '../../shared/printHtml'

interface PrintBarcodeModalProps {
	product: Product
	barcode: string
	isOpen: boolean
	onClose: () => void
}

const PrintBarcodeModal = ({
	product,
	barcode,
	isOpen,
	onClose,
}: PrintBarcodeModalProps) => {
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const tenantName = useSelector(
		(state: RootState) => state.user.user?.tenantName ?? '',
	)
	const { data: invoiceSettings, isFetching: isInvoiceFetching } =
		useGetInvoiceSettingsQuery(undefined, {
			skip: !isOpen,
		})
	const { data: templatesData, isFetching } = useGetLabelTemplatesQuery(
		undefined,
		{ skip: !isOpen },
	)
	const previewRef = useRef<HTMLDivElement | null>(null)

	const template = pickDefaultTemplate(templatesData?.data ?? [])
	const values = resolveLabelValues({
		product,
		barcode,
		storeName: invoiceSettings?.displayName?.trim() || tenantName,
		storeLogo: invoiceSettings?.logoUrl ?? '',
	})

	const print = () => {
		const markup = previewRef.current?.innerHTML
		const widthMm = Number(template.layout.width)
		const heightMm = Number(template.layout.height)
		if (
			!markup ||
			!Number.isFinite(widthMm) ||
			!Number.isFinite(heightMm) ||
			widthMm <= 0 ||
			heightMm <= 0
		) {
			return
		}

		const title = escapeHtml(t('components.product.printBarcode'))
		void printHtmlInHiddenFrame(`<!DOCTYPE html><html><head><title>${title}</title><style>
html,body{margin:0;width:${widthMm}mm;height:${heightMm}mm}
svg{width:100%;height:100%;display:block}
@page{size:${widthMm}mm ${heightMm}mm ${widthMm >= heightMm ? 'landscape' : 'portrait'};margin:0}
</style></head><body>${markup}</body></html>`)
	}

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered>
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('components.product.printBarcode')}</ModalHeader>
				<ModalCloseButton
					sx={{
						left: isArabic ? '0.4rem' : 'auto',
						right: isArabic ? 'auto' : '0.4rem',
						marginRight: 0,
					}}
				/>
				<ModalBody>
					<Flex direction="column" align="center" py={4}>
						{isFetching && !templatesData ? (
							<Spinner />
						) : (
							<Box ref={previewRef}>
								<LabelPreview layout={template.layout} values={values} />
							</Box>
						)}
					</Flex>
				</ModalBody>
				<ModalFooter>
					<Button
						onClick={print}
						isDisabled={
							!barcode ||
							(isFetching && !templatesData) ||
							(isInvoiceFetching && !invoiceSettings)
						}
					>
						{t('components.product.print')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

export default PrintBarcodeModal
