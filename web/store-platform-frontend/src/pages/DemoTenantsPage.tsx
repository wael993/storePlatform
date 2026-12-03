import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
	Alert,
	AlertDescription,
	AlertIcon,
	AlertTitle,
	Badge,
	Box,
	Button,
	Container,
	FormControl,
	FormErrorMessage,
	FormHelperText,
	FormLabel,
	Heading,
	IconButton,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Select,
	SimpleGrid,
	Stack,
	Table,
	TableContainer,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { DeleteIcon } from '@chakra-ui/icons'
import { useTranslation } from 'react-i18next'
import { businessDayKey } from 'store-domain'

import {
	useCreateDemoTenantMutation,
	useDeleteDemoTenantMutation,
	useGetDemoTenantsQuery,
} from '../api/apiStore'
import CustomBreadcrumb from '../components/CustomBreadcrumb'
import { formatRenewalDate } from '../components/SubscriptionRenewalBanner'
import { config } from '../config'
import { getTranslatedApiErrorMessage } from '../offline/getApiErrorMessage'
import { BreadCrumbItem } from '../shared/globalEnums'
import { generateBreadcrumbs } from '../shared/routes'

/** Same rules as the API (docs/backlog/demo-tenant.md). */
const DEMO_SHOP_TYPES: DemoShopType[] = [
	'clothing',
	'smoking',
	'electronics',
	'cosmetics',
	'minimarket',
	'phones',
]
const DEMO_TRIAL_DAYS = 7
// must not start or end with - : the code becomes the login email's domain (`owner@<code>.demo`)
const SHOP_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/
const SHOP_CODE_MAX_LENGTH = 30

const todayDayKey = () => businessDayKey(new Date(), config.businessTimeZone)

export const addDaysToDayKey = (dayKey: string, days: number): string => {
	const date = new Date(`${dayKey}T00:00:00Z`)

	date.setUTCDate(date.getUTCDate() + days)

	return date.toISOString().slice(0, 10)
}

/** "Abu Ali Shop" → "abu-ali-shop"; empty for a name without Latin letters (the superadmin types it). */
export const shopCodeFromName = (name: string): string =>
	name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, SHOP_CODE_MAX_LENGTH)
		.replace(/-+$/, '')

const createDemoSchema = (t: (key: string) => string) =>
	z.object({
		name: z.string().trim().min(1, t('demoTenants.validation.nameRequired')),
		shopCode: z
			.string()
			.regex(SHOP_CODE_PATTERN, t('demoTenants.validation.shopCode')),
		password: z
			.string()
			.min(8, t('addTenant.validation.passwordMinLength'))
			.regex(/[a-z]/, t('addTenant.validation.passwordLowercase'))
			.regex(/\d/, t('addTenant.validation.passwordNumber')),
		shopType: z.enum(DEMO_SHOP_TYPES as [DemoShopType, ...DemoShopType[]]),
		// YYYY-MM-DD strings compare in date order
		endsOn: z
			.string()
			.refine(
				endsOn => endsOn > todayDayKey(),
				t('demoTenants.validation.endsOnAfterToday'),
			),
	})

type DemoFormData = z.infer<ReturnType<typeof createDemoSchema>>

const defaultFormValues = (): DemoFormData => ({
	name: '',
	shopCode: '',
	password: '',
	shopType: 'clothing',
	endsOn: addDaysToDayKey(todayDayKey(), DEMO_TRIAL_DAYS),
})

type CreatedDemo = CreateDemoTenantResponse & { password: string }

const CreatedDemoBox = ({ created }: { created: CreatedDemo }) => {
	const { t, i18n } = useTranslation()
	const [isCopied, setIsCopied] = useState(false)
	const endsOn = formatRenewalDate(created.endsOn, i18n.language)
	const message = t('demoTenants.whatsAppMessage', {
		email: created.email,
		password: created.password,
		date: endsOn,
	})

	const copyMessage = async () => {
		await navigator.clipboard.writeText(message)
		setIsCopied(true)
	}

	return (
		<Alert status="success" borderRadius="md" alignItems="flex-start">
			<AlertIcon />
			<Stack gap={2} flex={1}>
				<AlertTitle>
					{t('demoTenants.createdTitle', { name: created.name })}
				</AlertTitle>
				<AlertDescription whiteSpace="pre-line" fontFamily="mono">
					{message}
				</AlertDescription>
				<Box>
					<Button size="sm" onClick={copyMessage}>
						{isCopied ? t('demoTenants.copied') : t('demoTenants.copy')}
					</Button>
				</Box>
			</Stack>
		</Alert>
	)
}

const DemoTenantForm = ({
	onCreated,
}: {
	onCreated: (created: CreatedDemo) => void
}) => {
	const { t } = useTranslation()
	const schema = useMemo(() => createDemoSchema(t), [t])
	const [createDemoTenant, { isLoading }] = useCreateDemoTenantMutation()
	const [serverError, setServerError] = useState('')
	const [isShopCodeEdited, setIsShopCodeEdited] = useState(false)
	const {
		register,
		handleSubmit,
		reset,
		setValue,
		watch,
		formState: { errors, isValid },
	} = useForm<DemoFormData>({
		resolver: zodResolver(schema),
		mode: 'onChange',
		defaultValues: defaultFormValues(),
	})
	const shopCode = watch('shopCode')

	const nameField = register('name', {
		onChange: event => {
			if (isShopCodeEdited) return

			setValue('shopCode', shopCodeFromName(event.target.value), {
				shouldValidate: true,
			})
		},
	})
	const shopCodeField = register('shopCode', {
		onChange: () => setIsShopCodeEdited(true),
	})

	const onSubmit = async (formData: DemoFormData) => {
		setServerError('')

		try {
			const created = await createDemoTenant(formData).unwrap()

			onCreated({ ...created, password: formData.password })
			reset(defaultFormValues())
			setIsShopCodeEdited(false)
		} catch (error: unknown) {
			setServerError(
				getTranslatedApiErrorMessage(error, t, t('demoTenants.createFailed')),
			)
		}
	}

	return (
		<Box borderWidth="1px" borderRadius="xl" p={6}>
			<form onSubmit={handleSubmit(onSubmit)}>
				<Stack gap={5}>
					{serverError ? (
						<Alert status="error" borderRadius="md">
							<AlertIcon />
							<AlertDescription>{serverError}</AlertDescription>
						</Alert>
					) : null}

					<SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
						<FormControl isRequired isInvalid={Boolean(errors.name)}>
							<FormLabel>{t('demoTenants.shopName')}</FormLabel>
							<Input {...nameField} />
							<FormErrorMessage>{errors.name?.message}</FormErrorMessage>
						</FormControl>

						<FormControl isRequired isInvalid={Boolean(errors.shopCode)}>
							<FormLabel>{t('demoTenants.shopCode')}</FormLabel>
							<Input dir="ltr" {...shopCodeField} />
							<FormHelperText dir="ltr">
								{t('demoTenants.loginPreview', {
									email: `owner@${shopCode || '…'}.demo`,
								})}
							</FormHelperText>
							<FormErrorMessage>{errors.shopCode?.message}</FormErrorMessage>
						</FormControl>

						<FormControl isRequired isInvalid={Boolean(errors.password)}>
							<FormLabel>{t('addTenant.temporaryPassword')}</FormLabel>
							<Input dir="ltr" {...register('password')} />
							<FormHelperText>{t('demoTenants.passwordHint')}</FormHelperText>
							<FormErrorMessage>{errors.password?.message}</FormErrorMessage>
						</FormControl>

						<FormControl isRequired>
							<FormLabel>{t('demoTenants.shopType')}</FormLabel>
							<Select
								{...register('shopType')}
								sx={{
									'& + div': {
										left: '0.75rem',
										right: 'auto',
									},
								}}
							>
								{DEMO_SHOP_TYPES.map(shopType => (
									<option key={shopType} value={shopType}>
										{t(`demoTenants.shopTypes.${shopType}`)}
									</option>
								))}
							</Select>
						</FormControl>

						<FormControl isRequired isInvalid={Boolean(errors.endsOn)}>
							<FormLabel>{t('demoTenants.endsOn')}</FormLabel>
							<Input type="date" {...register('endsOn')} />
							<FormErrorMessage>{errors.endsOn?.message}</FormErrorMessage>
						</FormControl>
					</SimpleGrid>

					<Button
						type="submit"
						colorScheme="blue"
						isLoading={isLoading}
						isDisabled={!isValid}
					>
						{t('demoTenants.create')}
					</Button>
				</Stack>
			</form>
		</Box>
	)
}

const DeleteDemoModal = ({
	demo,
	onClose,
}: {
	demo: DemoTenantSummary | null
	onClose: () => void
}) => {
	const { t } = useTranslation()
	const [typedName, setTypedName] = useState('')
	const [error, setError] = useState('')
	const [deleteDemoTenant, { isLoading }] = useDeleteDemoTenantMutation()

	const close = () => {
		setTypedName('')
		setError('')
		onClose()
	}

	const confirmDelete = async () => {
		if (!demo) return

		try {
			await deleteDemoTenant(demo.tenantId).unwrap()
			close()
		} catch (deleteError: unknown) {
			setError(
				getTranslatedApiErrorMessage(
					deleteError,
					t,
					t('demoTenants.deleteFailed'),
				),
			)
		}
	}

	return (
		<Modal isOpen={Boolean(demo)} onClose={close}>
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('demoTenants.deleteTitle')}</ModalHeader>
				<ModalCloseButton />
				<ModalBody>
					<Stack gap={3}>
						<Text>
							{t('demoTenants.deleteExplanation', { name: demo?.name ?? '' })}
						</Text>
						<Input
							value={typedName}
							onChange={event => setTypedName(event.target.value)}
							placeholder={demo?.name}
						/>
						{error ? <Text color="red.500">{error}</Text> : null}
					</Stack>
				</ModalBody>
				<ModalFooter gap={2}>
					<Button onClick={close}>{t('common.cancel')}</Button>
					<Button
						colorScheme="red"
						isLoading={isLoading}
						isDisabled={typedName !== demo?.name}
						onClick={confirmDelete}
					>
						{t('demoTenants.delete')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

const DaysLeftBadge = ({ remainingDays }: { remainingDays: number }) => {
	const { t } = useTranslation()

	if (remainingDays <= 0) {
		return <Badge colorScheme="red">{t('demoTenants.ended')}</Badge>
	}

	return (
		<Badge colorScheme={remainingDays <= 2 ? 'orange' : 'green'}>
			{t('demoTenants.daysLeft', { count: remainingDays })}
		</Badge>
	)
}

const DemoTenantsTable = ({
	onDelete,
}: {
	onDelete: (demo: DemoTenantSummary) => void
}) => {
	const { t, i18n } = useTranslation()
	const { data: demos = [], isLoading } = useGetDemoTenantsQuery()

	if (!isLoading && demos.length === 0) {
		return <Text color="gray.600">{t('demoTenants.empty')}</Text>
	}

	return (
		<TableContainer borderWidth="1px" borderRadius="xl">
			<Table size="sm">
				<Thead>
					<Tr>
						<Th>{t('demoTenants.shopType')}</Th>
						<Th>{t('demoTenants.shopName')}</Th>
						<Th>{t('demoTenants.login')}</Th>
						<Th>{t('demoTenants.endsOn')}</Th>
						<Th>{t('demoTenants.daysLeftTitle')}</Th>
						<Th />
					</Tr>
				</Thead>
				<Tbody>
					{demos.map(demo => (
						<Tr key={demo.tenantId}>
							<Td>{t(`demoTenants.shopTypes.${demo.shopType}`)}</Td>
							<Td>{demo.name}</Td>
							<Td dir="ltr">{demo.email}</Td>
							<Td>{formatRenewalDate(demo.endsOn, i18n.language)}</Td>
							<Td>
								<DaysLeftBadge remainingDays={demo.remainingDays} />
							</Td>
							<Td>
								<IconButton
									aria-label={t('demoTenants.delete')}
									icon={<DeleteIcon />}
									size="sm"
									colorScheme="red"
									variant="ghost"
									onClick={() => onDelete(demo)}
								/>
							</Td>
						</Tr>
					))}
				</Tbody>
			</Table>
		</TableContainer>
	)
}

const DemoTenantsPage = () => {
	const { t } = useTranslation()
	const breadcrumbs = generateBreadcrumbs()
	const [created, setCreated] = useState<CreatedDemo | null>(null)
	const [demoToDelete, setDemoToDelete] = useState<DemoTenantSummary | null>(
		null,
	)

	return (
		<Container maxW="6xl" py={10}>
			<Stack gap={6}>
				<CustomBreadcrumb items={breadcrumbs[BreadCrumbItem.DEMO_TENANTS]} />

				<Box>
					<Heading size="lg">{t('demoTenants.title')}</Heading>
					<Text color="gray.600">{t('demoTenants.description')}</Text>
				</Box>

				{created ? <CreatedDemoBox created={created} /> : null}

				<DemoTenantForm onCreated={setCreated} />

				<Heading size="md">{t('demoTenants.listTitle')}</Heading>
				<DemoTenantsTable onDelete={setDemoToDelete} />
			</Stack>

			<DeleteDemoModal
				demo={demoToDelete}
				onClose={() => setDemoToDelete(null)}
			/>
		</Container>
	)
}

export default DemoTenantsPage
