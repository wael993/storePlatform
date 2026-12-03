import { Tab, TabList, Tabs } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
	CATEGORY_KIND,
	CLASSIFICATION_KINDS,
	type ClassificationKind,
} from './classificationKinds'
import { useCanOpenEntries } from './useCanOpenEntries'
import { useCanOpenProducts } from './useCanOpenProducts'

/**
 * Categories | Brands | Units | Expense types. Each tab is its own route, so links and bookmarks keep working.
 * Brands and units are read with the products right, expense types with the entries right (as on the server).
 */
const ClassificationTabs = ({ current }: { current: ClassificationKind }) => {
	const { t } = useTranslation()
	const navigate = useNavigate()
	const canOpenProducts = useCanOpenProducts()
	const canOpenEntries = useCanOpenEntries()
	const kinds = CLASSIFICATION_KINDS.filter(kind => {
		if (kind === CATEGORY_KIND) return true

		return kind.products ? canOpenProducts : canOpenEntries
	})

	if (kinds.length < 2) return null

	return (
		<Tabs
			index={kinds.indexOf(current)}
			onChange={index => navigate(kinds[index].listPath)}
			paddingX="1rem"
			marginBottom="1rem"
		>
			<TabList>
				{kinds.map(kind => (
					<Tab key={kind.resource}>{t(kind.texts.tab)}</Tab>
				))}
			</TabList>
		</Tabs>
	)
}

export default ClassificationTabs
