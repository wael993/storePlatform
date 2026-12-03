import {
	Box,
	Button,
	Flex,
	Heading,
	HStack,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Text,
	Textarea,
	useDisclosure,
	VStack,
} from '@chakra-ui/react'
import { useState } from 'react'
import { AddSquareIcon } from '../icons/AddSquare'
import { useTranslation } from 'react-i18next'
import { compareLanguage } from '../../shared/utils'
import { hoverFocusActiveButtonStyles } from '../../theme/styles'
import { generateBreadcrumbs } from '../../shared/routes'
import CustomBreadcrumb from '../CustomBreadcrumb'
import ClassificationListWithActionBar from './list/ClassificationListWithActionBar'
import ClassificationProductCountLink from './ClassificationProductCountLink'
import type { ClassificationKind } from './classificationKinds'
import { NO_VALUE_FILTER } from 'store-domain'
import { useSee } from '../../shared/hooks/useSee'

const fullWidth = '100%'

const styles = {
	wrapper: {
		width: fullWidth,
		flexDir: 'column',
		paddingBottom: '1rem',
	},
	header: {
		flexDir: 'column',
		width: fullWidth,
		paddingX: '1rem',
	},
	title: {
		fontSize: '1.5rem',
		fontWeight: 700,
		marginTop: '0.4rem',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		display: 'block',
		whiteSpace: 'nowrap',
		paddingX: '1rem',
	},
	divider: {
		borderBottom: '1px solid #EAEAEA}',
		marginTop: '1px',
		marginRight: {
			base: '0',
			md: '0.5rem',
			xl: '0.5rem',
		},
	},
	addButton: {
		...hoverFocusActiveButtonStyles,
		gap: '0.25rem',
	},
	addButtonText: {
		fontSize: '0.875rem',
		fontWeight: 700,
		color: '#1E1E1E',
	},
} satisfies StylesObject

type FormData = {
	name: string
	description: string
}

/** One Classifications tab: the list with add, rename, delete and product counts. */
const ClassificationPage = ({ kind }: { kind: ClassificationKind }) => {
	const [formData, setFormData] = useState<FormData>({
		name: '',
		description: '',
	})
	const breadCrumbItems = generateBreadcrumbs()
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const { canSee } = useSee()
	const { isOpen, onOpen, onClose } = useDisclosure()

	const { rows, isLoading: isRowsLoading } = kind.useRows()
	const [createRow, { isLoading: isCreating }] = kind.useCreate()

	const handleCreate = async () => {
		await createRow({
			name: formData.name.trim(),
			description: formData.description.trim() || undefined,
		}).unwrap()
		setFormData({ name: '', description: '' })
		onClose()
	}

	return (
		<Flex sx={styles.wrapper}>
			<Flex sx={styles.header}>
				<CustomBreadcrumb
					marginTop="2rem"
					items={breadCrumbItems[kind.listBreadcrumb]}
				/>
			</Flex>

			<HStack
				justify="space-between"
				mb={{ base: '1.5rem', md: '4rem' }}
				flexWrap={{ base: 'wrap', md: 'nowrap' }}
				gap={{ base: 3, md: 0 }}
			>
				<Heading sx={styles.title} variant={'h5'}>
					{t(kind.texts.pageTitle)}
				</Heading>
				{canSee(kind.seeAdd) && (
					<Button
						leftIcon={<AddSquareIcon />}
						onClick={onOpen}
						sx={styles.addButton}
						variant="ghost"
					>
						<Text sx={styles.addButtonText}>{t(kind.texts.add)}</Text>
					</Button>
				)}
			</HStack>

			{isRowsLoading && <Spinner />}
			<Box sx={styles.divider} />
			<Box paddingX="1rem" paddingY="0.75rem">
				<ClassificationProductCountLink
					kind={kind}
					id={NO_VALUE_FILTER}
					label={t(kind.texts.none)}
				/>
			</Box>

			<ClassificationListWithActionBar
				kind={kind}
				rows={rows}
				isLoading={isRowsLoading}
			/>

			<Modal isOpen={isOpen} onClose={onClose} isCentered size="lg">
				<ModalOverlay />
				<ModalContent>
					<ModalHeader>{t(kind.texts.add)}</ModalHeader>
					<ModalCloseButton
						size="lg"
						sx={{
							left: isArabic ? '0.4rem' : 'auto',
							right: isArabic ? 'auto' : '0.4rem',
							marginRight: 0,
						}}
					/>
					<ModalBody pb={6}>
						<VStack align="stretch" spacing={4}>
							<Input
								placeholder={t(kind.texts.name)}
								value={formData.name}
								onChange={event =>
									setFormData(prev => ({ ...prev, name: event.target.value }))
								}
							/>
							<Textarea
								placeholder={t(kind.texts.description)}
								value={formData.description}
								onChange={event =>
									setFormData(prev => ({
										...prev,
										description: event.target.value,
									}))
								}
							/>
							<Button
								colorScheme="blue"
								isLoading={isCreating}
								isDisabled={!formData.name.trim()}
								onClick={handleCreate}
							>
								{t('common.save')}
							</Button>
						</VStack>
					</ModalBody>
				</ModalContent>
			</Modal>
		</Flex>
	)
}

export default ClassificationPage
