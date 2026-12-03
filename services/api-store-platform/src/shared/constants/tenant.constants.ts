export const TENANT_STATUS = {
	ACTIVE: 'active',
	INACTIVE: 'inactive',
} as const

export type TenantStatus = (typeof TENANT_STATUS)[keyof typeof TENANT_STATUS]

/** Shop types a demo tenant can be created from (docs/backlog/demo-tenant.md). */
export const DEMO_SHOP_TYPE = {
	CLOTHING: 'clothing',
	SMOKING: 'smoking',
	ELECTRONICS: 'electronics',
	COSMETICS: 'cosmetics',
	MINIMARKET: 'minimarket',
	PHONES: 'phones',
} as const

export type DemoShopType = (typeof DEMO_SHOP_TYPE)[keyof typeof DEMO_SHOP_TYPE]

/** Demo tenants and their owners live under `<code>.demo`; real tenants may not use it. */
export const DEMO_DOMAIN_SUFFIX = '.demo'

/** The one login of a demo shop. */
export const demoOwnerEmail = (domain: string) => `owner@${domain}`

/** Default trial length; the superadmin can pick another end date. */
export const DEMO_TRIAL_DAYS = 7

/** Shop code: the demo's domain (`<code>.demo`) and login (`owner@<code>.demo`). */
// must not start or end with - : such a domain fails the email check at login
export const DEMO_SHOP_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/
