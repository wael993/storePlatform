import { createLogger, format, transports } from 'winston'
import { config } from '../../config/config'
import { TransformableInfo } from 'logform'

const { combine, timestamp, printf } = format

// Only ids and technical values from the 2nd logger argument reach the line. Names, emails,
// user agents and error details (stack, pg `detail`) can hold personal data and stay out.
const PRINTED_META_KEY = /^(ip|quantity|sessionsRevoked|status)$|(Id|Ip)$/

const formatMeta = (info: TransformableInfo): string =>
	Object.entries(info)
		.filter(
			([key, value]) =>
				PRINTED_META_KEY.test(key) &&
				['string', 'number', 'boolean'].includes(typeof value),
		)
		.map(([key, value]) => `${key}=${String(value)}`)
		.join(' ')

// one readable line per entry: "2026-11-20 08:53:58 INFO  [STORAGE] (E123) message userId=… ip=…"
export const formatLogLine = (info: TransformableInfo): string => {
	const { level, message, errorCode, timestamp: logTimestamp, entity } = info

	return [
		logTimestamp,
		level.toUpperCase().padEnd(5),
		entity ? `[${entity}]` : '',
		errorCode ? `(${errorCode})` : '',
		message,
		formatMeta(info),
	]
		.filter(Boolean)
		.join(' ')
}

const printFn = printf(formatLogLine)
const logFormat = combine(
	timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
	printFn,
	config.environment === 'dev' ? format.colorize() : format.uncolorize(),
)
const consoleTransports = [
	new transports.Console({
		format: logFormat,
	}),
]

const logger = createLogger({
	level: config.logLevel.toLowerCase(),
	format: logFormat,
	defaultMeta: { service: 'api-marketing-platform' },
	silent: process.env.NODE_ENV === 'test',
	transports: consoleTransports,
})

export enum EntityType {
	AUTHORIZATION = 'AUTHORIZATION',
	STORAGE = 'STORAGE_SERVICE',
	DATABASE = 'DATABASE',
	PRODUCTS = 'PRODUCTS',
	API = 'API',
}

export default logger
