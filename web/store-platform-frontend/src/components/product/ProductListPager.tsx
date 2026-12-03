import { Button, HStack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'

interface ProductListPagerProps {
	/** zero-based */
	currentPage: number
	totalPages: number
	onPageChange: (page: number) => void
}

/** Previous / "page x of y" / next under a product list. Hidden when everything fits on one page. */
const ProductListPager = ({
	currentPage,
	totalPages,
	onPageChange,
}: ProductListPagerProps) => {
	const { t } = useTranslation()

	if (totalPages <= 1) return null

	return (
		<HStack justify="center" mt="2rem" gap="1rem">
			<Button
				onClick={() => onPageChange(Math.max(0, currentPage - 1))}
				isDisabled={currentPage === 0}
				size="sm"
			>
				{t('pagination.previous')}
			</Button>
			<Text fontSize="sm">
				{t('pagination.pageOf', {
					currentPage: currentPage + 1,
					totalPages,
				})}
			</Text>
			<Button
				onClick={() => onPageChange(Math.min(totalPages - 1, currentPage + 1))}
				isDisabled={currentPage >= totalPages - 1}
				size="sm"
			>
				{t('pagination.next')}
			</Button>
		</HStack>
	)
}

export default ProductListPager
