import { Button, Flex, Input, Text } from '@chakra-ui/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../shared/utils'
import { PAGE_COLORS } from '../SellingInvoice/constants'
import { countSubmitLabel, parseCountedQuantity } from './stockCountRules'

interface StockCountEntryFormProps {
	expectedQuantity: number
	initialCount: number
	isSaving: boolean
	isDisabled: boolean
	onSave: (countedQuantity: number) => void
}

const StockCountEntryForm = ({
	expectedQuantity,
	initialCount,
	isSaving,
	isDisabled,
	onSave,
}: StockCountEntryFormProps) => {
	const { t } = useTranslation()
	const inputRef = useRef<HTMLInputElement>(null)
	const [countText, setCountText] = useState(String(initialCount))

	useEffect(() => {
		// After the search's own 100ms refocus, so the count field keeps the cursor.
		const timer = setTimeout(() => {
			inputRef.current?.focus()
			inputRef.current?.select()
		}, 150)

		return () => clearTimeout(timer)
	}, [])

	const countedQuantity = parseCountedQuantity(countText)
	const isInvalid = countText.trim() !== '' && countedQuantity === null

	const handleSubmit = (event: FormEvent) => {
		event.preventDefault()
		if (countedQuantity === null) return

		onSave(countedQuantity)
	}

	return (
		<form onSubmit={handleSubmit}>
			<Text fontSize="sm" color={PAGE_COLORS.muted} mb={2}>
				{t('stockCount.expected')}: {formatNumber(expectedQuantity)}
			</Text>
			<Flex gap={2} align="flex-start">
				<Input
					ref={inputRef}
					value={countText}
					onChange={event => setCountText(event.target.value)}
					inputMode="numeric"
					autoComplete="off"
					aria-label={t('stockCount.count')}
					isInvalid={isInvalid}
					isDisabled={isDisabled}
					bg="white"
					maxW="10rem"
				/>
				<Button
					type="submit"
					colorScheme="blue"
					isLoading={isSaving}
					isDisabled={isDisabled || countedQuantity === null}
				>
					{countSubmitLabel(countText, expectedQuantity) === 'correct'
						? t('stockCount.correct')
						: t('stockCount.save')}
				</Button>
			</Flex>
			{isInvalid ? (
				<Text fontSize="sm" color={PAGE_COLORS.danger} mt={1}>
					{t('stockCount.wholeNumberOnly')}
				</Text>
			) : null}
		</form>
	)
}

export default StockCountEntryForm
