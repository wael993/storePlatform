import { useEffect, useState } from 'react'
import { Box, Flex, Heading, Spinner } from '@chakra-ui/react'
import { Outlet, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { NO_VALUE_FILTER } from 'store-domain'
import { useGetProductsQuery } from '../../api/apiStore'
import { useSettings } from '../../shared/context/SettingsContext'
import { generateBreadcrumbs } from '../../shared/routes'
import CustomBreadcrumb from '../CustomBreadcrumb'
import { ListColumnConfigProvider } from '../list/columnConfig/ListColumnConfigProvider'
import ProductListPager from '../product/ProductListPager'
import ProductTableWithActionBar from '../product/table/ProductTableWithActionBar'
import { useProductColumnCatalog } from '../product/table/productColumns'
import type { ProductGroupingKind } from './classificationKinds'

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

/** Products of one category / brand (or of none): the Products table with a fixed filter. */
const ClassificationProductsPage = ({
	kind,
}: {
	kind: ProductGroupingKind
}) => {
	const { t } = useTranslation()
	const { id = '' } = useParams()
	const { productsPerPage } = useSettings()
	const [currentPage, setCurrentPage] = useState(0)
	const productColumnCatalog = useProductColumnCatalog()

	const { rows } = kind.useRows()
	const { data: response, isLoading } = useGetProductsQuery({
		[kind.products.filter]: [id],
		limit: productsPerPage,
		offset: currentPage * productsPerPage,
	})

	const name =
		id === NO_VALUE_FILTER
			? t(kind.products.texts.none)
			: (rows.find(row => row.id === id)?.name ?? '')
	const totalPages = Math.ceil((response?.totalCount ?? 0) / productsPerPage)
	// moving products away can empty the last page: step back to the new last one
	useEffect(() => {
		if (totalPages > 0 && currentPage >= totalPages)
			setCurrentPage(totalPages - 1)
	}, [currentPage, totalPages])

	const breadCrumbItems = generateBreadcrumbs({
		id,
		name,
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
						items={breadCrumbItems[kind.entryBreadcrumb]}
					/>
				</Box>
				<Heading sx={styles.title} variant={'h5'}>
					{name}
				</Heading>

				{isLoading && <Spinner />}
				<Box sx={styles.divider} />

				<ProductTableWithActionBar
					products={(response?.products ?? []) as Product[]}
					isLoading={isLoading}
					moveFrom={{ kind, id }}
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

export default ClassificationProductsPage
