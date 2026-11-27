import {
	Checkbox,
	Divider,
	FormControl,
	FormLabel,
	Input,
	Radio,
	RadioGroup,
	Stack,
	Text,
	Textarea,
	VStack,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'

import { InvoicePrintFormat } from '../../shared/globalEnums'
import ImageUploadField from '../common/ImageUploadField'

export interface InvoiceBrandFormValues {
	displayName: string
	address: string
	phone: string
	email: string
	taxNumber: string
	logoUrl: string
	qrUrl: string
	footerNote: string
}

interface InvoiceSettingsProps {
	noMergeInvoiceLines: boolean
	allowOversell: boolean
	printFormat: InvoicePrintFormat
	brand: InvoiceBrandFormValues
	displayNameFallback?: string
	onNoMergeInvoiceLinesChange: (checked: boolean) => void
	onAllowOversellChange: (checked: boolean) => void
	onPrintFormatChange: (format: InvoicePrintFormat) => void
	onBrandChange: (field: keyof InvoiceBrandFormValues, value: string) => void
}

const InvoiceSettings = ({
	noMergeInvoiceLines,
	allowOversell,
	printFormat,
	brand,
	displayNameFallback,
	onNoMergeInvoiceLinesChange,
	onAllowOversellChange,
	onPrintFormatChange,
	onBrandChange,
}: InvoiceSettingsProps) => {
	const { t } = useTranslation()

	return (
		<VStack align="stretch" spacing={6} width="100%">
			<FormControl>
				<FormLabel fontWeight={600} mb={4}>
					{t('components.invoiceSettings.title')}
				</FormLabel>
				<Text fontSize="sm" color="gray.600" mb={4}>
					{t('components.invoiceSettings.description')}
				</Text>
				<VStack align="start" spacing={4}>
					<Checkbox
						isChecked={noMergeInvoiceLines}
						onChange={event =>
							onNoMergeInvoiceLinesChange(event.target.checked)
						}
					>
						{t('components.invoiceSettings.noMergeInvoiceLines')}
					</Checkbox>
					<Checkbox
						isChecked={allowOversell}
						onChange={event => onAllowOversellChange(event.target.checked)}
					>
						{t('components.invoiceSettings.allowOversell')}
					</Checkbox>
				</VStack>
			</FormControl>
			<FormControl>
				<FormLabel fontWeight={600} mb={2}>
					{t('components.invoiceSettings.printFormatTitle')}
				</FormLabel>
				<Text fontSize="sm" color="gray.600" mb={4}>
					{t('components.invoiceSettings.printFormatDescription')}
				</Text>
				<RadioGroup
					value={printFormat}
					onChange={value => onPrintFormatChange(value as InvoicePrintFormat)}
				>
					<Stack spacing={3}>
						<Radio value={InvoicePrintFormat.A4}>
							{t('components.invoiceSettings.printFormatA4')}
						</Radio>
						<Radio value={InvoicePrintFormat.RECEIPT_80MM}>
							{t('components.invoiceSettings.printFormatReceipt80mm')}
						</Radio>
					</Stack>
				</RadioGroup>
			</FormControl>
			<Divider
				sx={{
					my: 4,
					height: '0.2rem',
					border: 'none',
					backgroundColor: '#376288',
				}}
			/>

			<FormControl>
				<FormLabel fontWeight={600} mb={2}>
					{t('components.invoiceSettings.pdfHeaderTitle')}
				</FormLabel>
				<Text fontSize="sm" color="gray.600" mb={4}>
					{t('components.invoiceSettings.pdfHeaderDescription')}
				</Text>
				<VStack align="stretch" spacing={3}>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.displayName')}
						</FormLabel>
						<Input
							value={brand.displayName}
							onChange={event =>
								onBrandChange('displayName', event.target.value)
							}
							placeholder={
								displayNameFallback ||
								t('components.invoiceSettings.displayNamePlaceholder')
							}
						/>
					</FormControl>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.address')}
						</FormLabel>
						<Textarea
							value={brand.address}
							onChange={event => onBrandChange('address', event.target.value)}
							rows={2}
						/>
					</FormControl>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.phone')}
						</FormLabel>
						<Input
							value={brand.phone}
							onChange={event => onBrandChange('phone', event.target.value)}
						/>
					</FormControl>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.email')}
						</FormLabel>
						<Input
							type="email"
							value={brand.email}
							onChange={event => onBrandChange('email', event.target.value)}
						/>
					</FormControl>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.taxNumber')}
						</FormLabel>
						<Input
							value={brand.taxNumber}
							onChange={event => onBrandChange('taxNumber', event.target.value)}
						/>
					</FormControl>
					<ImageUploadField
						label={t('components.invoiceSettings.logoUrl')}
						hint={t('components.invoiceSettings.logoUrlHint')}
						value={brand.logoUrl}
						onChange={value => onBrandChange('logoUrl', value)}
					/>
					<ImageUploadField
						label={t('components.invoiceSettings.qrUrl')}
						hint={t('components.invoiceSettings.qrUrlHint')}
						value={brand.qrUrl}
						onChange={value => onBrandChange('qrUrl', value)}
					/>
					<FormControl>
						<FormLabel fontSize="sm">
							{t('components.invoiceSettings.footerNote')}
						</FormLabel>
						<Textarea
							value={brand.footerNote}
							onChange={event =>
								onBrandChange('footerNote', event.target.value)
							}
							rows={3}
						/>
					</FormControl>
				</VStack>
			</FormControl>
		</VStack>
	)
}

export default InvoiceSettings
