import { useEffect, useState } from 'react'
import { Box, Flex, Heading, Spinner } from '@chakra-ui/react'
import { Outlet, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { NO_CATEGORY_FILTER_VALUE } from 'store-domain'
import { useGetCategoriesQuery, useGetProductsQuery } from '../../api/apiStore'
import { useSettings } from '../../shared/context/SettingsContext'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { generateBreadcrumbs } from '../../shared/routes'
import CustomBreadcrumb from '../CustomBreadcrumb'
import { ListColumnConfigProvider } from '../list/columnConfig/ListColumnConfigProvider'
import ProductListPager from '../product/ProductListPager'
import ProductTableWithActionBar from '../product/table/ProductTableWithActionBar'
import { useProductColumnCatalog } from '../product/table/productColumns'

const styles = {
	wrapper: {
		width: '100%',
		flexDir: 'column',
		paddingBottom: '1rem',
	},
	title: {
		fontSize: '1.5rem',
		fontWeight: 700,
		marginTop: '0.4rem',
		marginBottom: { base: '1.5rem', md: '4rem' },
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		paddingX: '1rem',
	},
	divider: {
		borderBottom: '1px solid #EAEAEA',
		marginTop: '1px',
	},
} satisfies StylesObject

/** One category's products (or those without a category): the Products table with a fixed category filter. */
const CategoryProductsPage = () => {
	const { t } = useTranslation()
	const { categoryId = '' } = useParams()
	const { productsPerPage } = useSettings()
	const [currentPage, setCurrentPage] = useState(0)
	const productColumnCatalog = useProductColumnCatalog()

	const { data: categories = [] } = useGetCategoriesQuery()
	const { data: response, isLoading } = useGetProductsQuery({
		category: [categoryId],
		limit: productsPerPage,
		offset: currentPage * productsPerPage,
	})

	const isNoCategory = categoryId === NO_CATEGORY_FILTER_VALUE
	const categoryName = isNoCategory
		? t('category.noCategory')
		: (categories.find(category => category.categoryId === categoryId)?.name ??
			'')
	const totalPages = Math.ceil((response?.totalCount ?? 0) / productsPerPage)
	// moving products away can empty the last page: step back to the new last one
	useEffect(() => {
		if (totalPages > 0 && currentPage >= totalPages)
			setCurrentPage(totalPages - 1)
	}, [currentPage, totalPages])

	const breadCrumbItems = generateBreadcrumbs({
		id: categoryId,
		name: categoryName,
	})

	return (
		<ListColumnConfigProvider
			listType="products"
			catalog={productColumnCatalog}
		>
			<Flex sx={styles.wrapper}>
				<Box paddingX="1rem">
					<CustomBreadcrumb
						marginTop="2rem"
						items={breadCrumbItems[BreadCrumbItem.CATEGORY]}
					/>
				</Box>
				<Heading sx={styles.title} variant={'h5'}>
					{categoryName}
				</Heading>

				{isLoading && <Spinner />}
				<Box sx={styles.divider} />

				<ProductTableWithActionBar
					products={(response?.products ?? []) as Product[]}
					isLoading={isLoading}
					moveFromCategoryId={categoryId}
				/>

				{!isLoading && (
					<ProductListPager
						currentPage={currentPage}
						totalPages={totalPages}
						onPageChange={setCurrentPage}
					/>
				)}
				<Outlet />
			</Flex>
		</ListColumnConfigProvider>
	)
}

export default CategoryProductsPage
