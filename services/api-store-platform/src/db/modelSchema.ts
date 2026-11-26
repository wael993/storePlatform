import { randomBytes } from 'crypto'
import { validate as isUuid } from 'uuid'

import { ERROR_CODES } from '../shared/errorCodes'

/**
 * Write rules for documents (trim, defaults, enums, min/max, required, unknown fields dropped).
 * Same definition syntax and behavior as the Mongoose subset the models used before PG-MIG-6,
 * so `src/models/*` kept their field definitions. Postgres owns indexes and uniqueness; the
 * ETL mapping (`docRows.ts`) turns the built document into rows. An option this file does
 * not know throws when the model loads, so a rule is never silently ignored.
 */

export type Doc = Record<string, unknown>

const MIXED = Symbol('Mixed')
const OBJECT_ID = Symbol('ObjectId')

type Rule<T> = T | [T, string]

type Rules = {
	required?: Rule<boolean>
	enum?: readonly string[]
	min?: Rule<number>
	max?: Rule<number>
	minlength?: Rule<number>
	maxlength?: Rule<number>
	match?: Rule<RegExp>
	trim?: boolean
	lowercase?: boolean
	uppercase?: boolean
	validate?: { validator: (value: never) => boolean; message: string }
	default?: unknown
}

type Scalar = 'string' | 'number' | 'date' | 'boolean' | 'mixed' | 'objectId'

type Field =
	| { kind: Scalar; rules: Rules }
	| { kind: 'embedded'; schema: Schema; rules: Rules }
	| { kind: 'array'; of: Field; rules: Rules }
	| { kind: 'map'; of: Field; rules: Rules }
	| { kind: 'nested'; fields: Map<string, Field> }

const KNOWN_RULES = new Set<string>([
	'required',
	'enum',
	'min',
	'max',
	'minlength',
	'maxlength',
	'match',
	'trim',
	'lowercase',
	'uppercase',
	'validate',
	'default',
])
// Mongo-only options: Postgres has the indexes and unique constraints.
const IGNORED_OPTIONS = new Set([
	'type',
	'of',
	'index',
	'unique',
	'sparse',
	'ref',
	'immutable',
	'auto',
])

const SCALARS = new Map<unknown, Scalar>([
	[String, 'string'],
	[Number, 'number'],
	[Date, 'date'],
	[Boolean, 'boolean'],
	[MIXED, 'mixed'],
	[OBJECT_ID, 'objectId'],
])

const isPlainObject = (value: unknown): value is Doc =>
	typeof value === 'object' &&
	value !== null &&
	Object.getPrototypeOf(value) === Object.prototype

const parseRules = (options: Doc, path: string): Rules => {
	for (const key of Object.keys(options)) {
		if (!KNOWN_RULES.has(key) && !IGNORED_OPTIONS.has(key)) {
			throw new Error(`modelSchema: unsupported option "${key}" at ${path}`)
		}
	}

	return options as Rules
}

const parseType = (type: unknown, rules: Rules, path: string): Field => {
	const scalar = SCALARS.get(type)

	if (scalar) return { kind: scalar, rules }

	if (type instanceof Schema) return { kind: 'embedded', schema: type, rules }

	// `{ type: { name: String } }` is a subdocument, like `{ type: new Schema({ name: String }) }`
	if (isPlainObject(type)) {
		return { kind: 'embedded', schema: new Schema(type), rules }
	}

	if (Array.isArray(type)) {
		const item = type[0] ?? MIXED
		// `[{ name: String }]` is an array of subdocuments, like `[new Schema({ name: String })]`
		const of = isFieldDefinition(item)
			? parseField(item, path)
			: {
					kind: 'embedded' as const,
					schema: new Schema(item as Doc),
					rules: {},
				}

		return { kind: 'array', of, rules }
	}

	throw new Error(`modelSchema: unsupported type at ${path}`)
}

/**
 * A type, or `{ type, ...rules }`; anything else is a plain object of nested fields.
 * `{ type: { type: String } }` is a nested field named `type` (Mongoose's rule).
 */
const isFieldDefinition = (definition: unknown) =>
	!isPlainObject(definition) ||
	('type' in definition &&
		!(isPlainObject(definition.type) && 'type' in definition.type))

const parseField = (definition: unknown, path: string): Field => {
	if (!isPlainObject(definition)) return parseType(definition, {}, path)

	if (!isFieldDefinition(definition)) {
		return { kind: 'nested', fields: parseFields(definition, `${path}.`) }
	}

	const rules = parseRules(definition, path)

	if (definition.type === Map) {
		return { kind: 'map', of: parseField(definition.of, `${path}.*`), rules }
	}

	return parseType(definition.type, rules, path)
}

const parseFields = (definition: Doc, prefix: string) =>
	new Map(
		Object.entries(definition).map(([name, value]) => [
			name,
			parseField(value, `${prefix}${name}`),
		]),
	)

export type SchemaOptions = {
	timestamps?: boolean
	_id?: boolean
	versionKey?: boolean
	collection?: string
}

export class Schema {
	static readonly Types = { Mixed: MIXED, ObjectId: OBJECT_ID }

	readonly fields: Map<string, Field>
	readonly hasTimestamps: boolean
	/** Mongoose gives every (sub)document an ObjectId `_id` unless `_id: false` or defined. */
	readonly generatesId: boolean

	constructor(definition: Doc, options: SchemaOptions = {}) {
		const { _id, ...fields } = definition
		const isIdDisabled = options._id === false || _id === false

		this.fields = parseFields(_id === false ? fields : definition, '')
		this.hasTimestamps = options.timestamps === true
		this.generatesId = !isIdDisabled && !this.fields.has('_id')

		if (this.hasTimestamps) {
			this.fields.set('createdAt', { kind: 'date', rules: {} })
			this.fields.set('updatedAt', { kind: 'date', rules: {} })
		}
	}

	/** Adds fields to every document of the schema (the tenant + audit fields). */
	add(definition: Doc) {
		for (const [name, field] of parseFields(definition, '')) {
			const existing = this.fields.get(name)

			// Mongoose keeps a typed field over an added nested one (Report's string `updatedBy`)
			if (field.kind === 'nested' && existing && existing.kind !== 'nested') {
				continue
			}

			// Report stores `createdBy` as a plain user id; the added audit subdocument must not replace it
			if (field.kind === 'embedded' && existing?.kind === 'string') {
				continue
			}

			this.fields.set(name, field)
		}
	}
}

export type Model = { readonly modelName: string; readonly schema: Schema }

const models = new Map<string, Model>()

export const defineModel = (modelName: string, schema: Schema): Model => {
	if (models.has(modelName)) {
		throw new Error(`modelSchema: model ${modelName} defined twice`)
	}

	const model = { modelName, schema }

	models.set(modelName, model)

	return model
}

export const modelNames = () => [...models.keys()]

/** 24-hex id in ObjectId layout (seconds, then random), so ids sort by creation like before. */
export const newObjectId = () =>
	Math.floor(Date.now() / 1000)
		.toString(16)
		.padStart(8, '0') + randomBytes(8).toString('hex')

export const isObjectId = (value: unknown): value is string =>
	typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value)

// ---- casting (Mongoose 8 rules) -------------------------------------------------------------

class CastError extends Error {}

const castFailed = (value: unknown, kind: string): never => {
	throw new CastError(
		`Cast to ${kind} failed for value ${JSON.stringify(value)} (type ${typeof value})`,
	)
}

const castString = (value: unknown): string => {
	if (typeof value === 'string') return value

	if (
		isPlainObject(value) &&
		typeof (value as { _id?: unknown })._id === 'string'
	) {
		return (value as { _id: string })._id
	}

	if (
		typeof value === 'number' ||
		typeof value === 'boolean' ||
		typeof value === 'bigint' ||
		value instanceof Date
	) {
		return String(value)
	}

	return castFailed(value, 'string')
}

const castNumber = (value: unknown): number | null => {
	if (value === '') return null

	const number =
		typeof value === 'string' || typeof value === 'boolean'
			? Number(value)
			: value

	if (typeof number !== 'number' || Number.isNaN(number)) {
		return castFailed(value, 'Number')
	}

	return number
}

const castDate = (value: unknown): Date | null => {
	if (value === '') return null

	if (typeof value === 'boolean') return castFailed(value, 'date')

	const date =
		value instanceof Date ? value : new Date(value as string | number)

	if (Number.isNaN(date.valueOf())) return castFailed(value, 'date')

	return date
}

const TRUE_VALUES = new Set<unknown>([true, 'true', 1, '1', 'yes'])
const FALSE_VALUES = new Set<unknown>([false, 'false', 0, '0', 'no'])

const castBoolean = (value: unknown): boolean => {
	if (TRUE_VALUES.has(value)) return true

	if (FALSE_VALUES.has(value)) return false

	return castFailed(value, 'Boolean')
}

const castObjectId = (value: unknown): string =>
	isObjectId(value) ? value.toLowerCase() : castFailed(value, 'ObjectId')

const applyStringRules = (value: string, rules: Rules) => {
	let next = value

	if (rules.trim) next = next.trim()

	if (rules.lowercase) next = next.toLowerCase()

	if (rules.uppercase) next = next.toUpperCase()

	return next
}

const castScalar = (kind: Scalar, value: unknown, rules: Rules): unknown => {
	switch (kind) {
		case 'string':
			return applyStringRules(castString(value), rules)
		case 'number':
			return castNumber(value)
		case 'date':
			return castDate(value)
		case 'boolean':
			return castBoolean(value)
		case 'objectId':
			return castObjectId(value)
		case 'mixed':
			return value
	}
}

// ---- building ------------------------------------------------------------------------------

/** `cast`: the value has the wrong type (always reported); `rule`: a validator failed. */
type Issue = { path: string; message: string; kind: 'cast' | 'rule' }

type BuildContext = {
	issues: Issue[]
	readonly now: Date
	readonly isNew: boolean
}

const defaultOf = (field: Field): unknown => {
	if (field.kind === 'nested') return {}

	const value = field.rules.default

	if (typeof value === 'function') return value()

	if (
		value === undefined &&
		!('default' in field.rules) &&
		field.kind === 'array'
	) {
		return []
	}

	return isPlainObject(value) || Array.isArray(value)
		? structuredClone(value)
		: value
}

/** Map keys: Mongo refused `$…` and dotted keys, so Mongoose did too. */
const mapEntries = (value: unknown): [string, unknown][] => {
	if (value === '') return []

	if (!(value instanceof Map) && !isPlainObject(value)) {
		return castFailed(value, 'Map')
	}

	const entries = Object.entries(
		value instanceof Map ? Object.fromEntries(value) : value,
	)

	if (entries.some(([key]) => key.startsWith('$') || key.includes('.'))) {
		return castFailed(value, 'Map')
	}

	return entries
}

const buildArray = (
	of: Field,
	value: unknown,
	path: string,
	context: BuildContext,
) => {
	const items = Array.isArray(value) ? value : [value]

	// a subdocument array with a non-object item fails as a whole, at the array's path
	if (
		of.kind === 'embedded' &&
		items.some(item => item !== null && !isPlainObject(item))
	) {
		return castFailed(value, 'Array of documents')
	}

	return items.map((item, index) =>
		buildValue(of, item, `${path}.${index}`, context),
	)
}

const buildValue = (
	field: Field,
	input: unknown,
	path: string,
	context: BuildContext,
): unknown => {
	const value = input === undefined ? defaultOf(field) : input

	if (value === undefined || value === null) return value

	try {
		switch (field.kind) {
			case 'nested':
				return buildFields(field.fields, value as Doc, `${path}.`, context)
			case 'embedded':
				return buildSchema(field.schema, value, path, context)
			case 'array':
				return buildArray(field.of, value, path, context)
			case 'map':
				return Object.fromEntries(
					mapEntries(value).map(([key, item]) => [
						key,
						buildValue(field.of, item, `${path}.${key}`, context),
					]),
				)

			default:
				return castScalar(field.kind, value, field.rules)
		}
	} catch (error) {
		if (!(error instanceof CastError)) throw error

		context.issues.push({
			path,
			message: `${error.message} at path "${path}"`,
			kind: 'cast',
		})

		return undefined
	}
}

const buildFields = (
	fields: Map<string, Field>,
	input: Doc,
	prefix: string,
	context: BuildContext,
): Doc => {
	if (!isPlainObject(input)) {
		return castFailed(input, 'Object')
	}

	const output: Doc = {}

	for (const [name, field] of fields) {
		const value = buildValue(field, input[name], `${prefix}${name}`, context)

		if (value !== undefined) output[name] = value
	}

	return output
}

const buildSchema = (
	schema: Schema,
	input: unknown,
	path: string,
	context: BuildContext,
): Doc => {
	const source = input as Doc
	const prefix = path ? `${path}.` : ''
	const output = buildFields(schema.fields, source, prefix, context)

	// rows the SQL stock code creates (inventory) carry a UUID id, not an ObjectId
	if (schema.generatesId && isUuid(source._id)) {
		output._id = source._id
	} else if (schema.generatesId) {
		output._id = buildValue(
			{ kind: 'objectId', rules: { default: newObjectId } },
			source._id ?? undefined,
			`${prefix}_id`,
			context,
		)
	}

	if (schema.hasTimestamps && context.isNew) {
		for (const name of ['createdAt', 'updatedAt']) {
			if (output[name] !== undefined && output[name] !== null) continue

			// like Mongoose's $set: the fresh timestamp replaces a value that failed to cast
			output[name] = context.now
			context.issues = context.issues.filter(
				issue => issue.path !== `${prefix}${name}`,
			)
		}
	}

	return output
}

/** `{ 'price.retailPrice': 5 }` → `{ price: { retailPrice: 5 } }`, merged into the rest. */
const expandDottedKeys = (input: Doc): Doc => {
	const output: Doc = {}

	for (const [key, value] of Object.entries(input)) {
		const parts = key.split('.')
		let target = output

		for (const part of parts.slice(0, -1)) {
			target[part] = isPlainObject(target[part]) ? { ...target[part] } : {}
			target = target[part] as Doc
		}

		target[parts[parts.length - 1]] = value
	}

	return output
}

// ---- validation ----------------------------------------------------------------------------

const ruleValue = <T>(rule: Rule<T>): [T, string | undefined] =>
	Array.isArray(rule) && rule.length === 2 && typeof rule[1] === 'string'
		? [rule[0] as T, rule[1]]
		: [rule as T, undefined]

const isPresent = (field: Field, value: unknown) => {
	switch (field.kind) {
		case 'string':
			return typeof value === 'string' && value.length > 0
		case 'number':
			return typeof value === 'number'
		case 'date':
			return value instanceof Date
		case 'boolean':
			return value === true || value === false

		default:
			return value !== undefined && value !== null
	}
}

const firstFailure = (
	field: Field,
	value: unknown,
	path: string,
): string | undefined => {
	if (field.kind === 'nested') return undefined

	const { rules } = field
	const shown = `${String(value)}`

	if (rules.required !== undefined) {
		const [required, message] = ruleValue(rules.required)

		if (required && !isPresent(field, value)) {
			return message ?? `Path \`${path}\` is required.`
		}
	}

	if (value === undefined || value === null) return undefined

	if (rules.enum && !rules.enum.includes(value as string)) {
		return `\`${shown}\` is not a valid enum value for path \`${path}\`.`
	}

	if (rules.min !== undefined && typeof value === 'number') {
		const [min, message] = ruleValue(rules.min)

		if (value < min) {
			return (
				message ??
				`Path \`${path}\` (${shown}) is less than minimum allowed value (${min}).`
			)
		}
	}

	if (rules.max !== undefined && typeof value === 'number') {
		const [max, message] = ruleValue(rules.max)

		if (value > max) {
			return (
				message ??
				`Path \`${path}\` (${shown}) is more than maximum allowed value (${max}).`
			)
		}
	}

	if (typeof value === 'string') {
		if (rules.minlength !== undefined) {
			const [minlength, message] = ruleValue(rules.minlength)

			if (value.length < minlength) {
				return message ?? `Path \`${path}\` is shorter than ${minlength}.`
			}
		}

		if (rules.maxlength !== undefined) {
			const [maxlength, message] = ruleValue(rules.maxlength)

			if (value.length > maxlength) {
				return message ?? `Path \`${path}\` is longer than ${maxlength}.`
			}
		}

		if (rules.match !== undefined && value !== '') {
			const [pattern, message] = ruleValue(rules.match)

			pattern.lastIndex = 0

			if (!pattern.test(value)) {
				return message ?? `Path \`${path}\` is invalid (${shown}).`
			}
		}
	}

	if (rules.validate && !rules.validate.validator(value as never)) {
		return rules.validate.message
	}

	return undefined
}

const validateFields = (
	fields: Map<string, Field>,
	doc: Doc,
	prefix: string,
	issues: Issue[],
) => {
	for (const [name, field] of fields) {
		validateValue(field, doc[name], `${prefix}${name}`, issues)
	}
}

const validateValue = (
	field: Field,
	value: unknown,
	path: string,
	issues: Issue[],
) => {
	const failure = firstFailure(field, value, path)

	if (failure) issues.push({ path, message: failure, kind: 'rule' })

	if (value === undefined || value === null) return

	if (field.kind === 'nested') {
		validateFields(field.fields, value as Doc, `${path}.`, issues)
	} else if (field.kind === 'embedded') {
		validateFields(field.schema.fields, value as Doc, `${path}.`, issues)
	} else if (field.kind === 'array') {
		;(value as unknown[]).forEach((item, index) =>
			validateValue(field.of, item, `${path}.${index}`, issues),
		)
	} else if (field.kind === 'map') {
		for (const [key, item] of Object.entries(value as Doc)) {
			validateValue(field.of, item, `${path}.${key}`, issues)
		}
	}
}

export class ValidationError extends Error {
	readonly name = 'ValidationError'
	// a write the model rejects is bad input (like InvalidParameterError), not a conflict;
	// without these every route answered its default status (409) with GLOBAL_UNKNOWN_ERROR
	readonly httpStatus = 400
	readonly errorCode = ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT

	constructor(
		modelName: string,
		readonly issues: Issue[],
	) {
		super(
			`${modelName} validation failed: ${issues
				.map(issue => `${issue.path}: ${issue.message}`)
				.join(', ')}`,
		)
	}
}

const isEmptyObject = (value: unknown) =>
	isPlainObject(value) && !Object.keys(value).length

const minimizeValue = (field: Field, value: unknown): unknown => {
	switch (field.kind) {
		case 'nested':
			return minimizeFields(field.fields, value as Doc)
		case 'embedded':
			return minimizeFields(field.schema.fields, value as Doc)
		case 'array':
			return (value as unknown[]).map(item =>
				item === null || item === undefined
					? item
					: minimizeValue(field.of, item),
			)
		case 'mixed':
			return minimizeMixed(value)

		default:
			return value
	}
}

const minimizeMixed = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(minimizeMixed)

	if (!isPlainObject(value)) return value

	return Object.fromEntries(
		Object.entries(value)
			.map(([key, item]) => [key, minimizeMixed(item)])
			.filter(([, item]) => !isEmptyObject(item)),
	)
}

/**
 * Mongoose's `minimize`, after validation: empty nested objects, empty Mixed objects and empty
 * optional subdocuments leave the stored document; required subdocuments and array items stay.
 */
const minimizeFields = (fields: Map<string, Field>, doc: Doc): Doc => {
	const output: Doc = { ...doc }

	for (const [name, field] of fields) {
		const value = doc[name]

		if (value === undefined || value === null) continue

		const next = minimizeValue(field, value)
		const isRequired =
			field.kind !== 'nested' && ruleValue(field.rules.required ?? false)[0]

		if (isEmptyObject(next) && field.kind !== 'map' && !isRequired) {
			delete output[name]
		} else {
			output[name] = next
		}
	}

	return output
}

const valueAt = (doc: Doc, path: string): unknown =>
	path
		.split('.')
		.reduce<unknown>(
			(value, part) => (isPlainObject(value) ? value[part] : undefined),
			doc,
		)

const fieldAt = (schema: Schema, path: string): Field | undefined => {
	let fields = schema.fields
	let field: Field | undefined

	for (const part of path.split('.')) {
		field = fields.get(part)

		if (field?.kind === 'nested') fields = field.fields
		else if (field?.kind === 'embedded') fields = field.schema.fields
		else fields = new Map()
	}

	return field
}

/**
 * Builds the document to store: casts, trims, fills defaults, drops unknown fields, mints
 * `_id`s, then validates. `onlyPaths` (updates) validates just those paths and their children,
 * so old records with a since-added required field stay editable. Throws `ValidationError`.
 */
export const buildDocument = (
	model: Model,
	payload: Doc,
	options: { isNew: boolean; onlyPaths?: string[] },
): Doc => {
	const context: BuildContext = {
		issues: [],
		now: new Date(),
		isNew: options.isNew,
	}
	const input = expandDottedKeys(payload)
	const document = buildSchema(model.schema, input, '', context)

	validateFields(model.schema.fields, document, '', context.issues)

	// like Mongoose: a listed subdocument or array checks all its children, a listed nested
	// object only the children the input sets
	const isChecked = (path: string) =>
		!options.onlyPaths ||
		options.onlyPaths.some(
			only =>
				path === only ||
				(path.startsWith(`${only}.`) &&
					(fieldAt(model.schema, only)?.kind !== 'nested' ||
						valueAt(input, path) !== undefined)),
		)
	const issues = context.issues.filter(
		issue => issue.kind === 'cast' || isChecked(issue.path),
	)

	if (issues.length) throw new ValidationError(model.modelName, issues)

	return minimizeFields(model.schema.fields, document)
}
