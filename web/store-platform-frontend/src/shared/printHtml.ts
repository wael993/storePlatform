export const escapeHtml = (value: string) =>
	value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')

const IMAGE_WAIT_MS = 3_000
const FRAME_LOAD_TIMEOUT_MS = 10_000
const FRAME_CLEANUP_MS = 60_000

// One print at a time: a second click must not tear down a frame still printing.
let printQueue: Promise<unknown> = Promise.resolve()

const waitForImages = (doc: Document) =>
	Promise.all(
		Array.from(doc.images, image =>
			image.complete
				? Promise.resolve()
				: new Promise<void>(resolve => {
						image.addEventListener('load', () => resolve(), { once: true })
						// A broken logo/QR must not block the print: drop it and go on.
						image.addEventListener(
							'error',
							() => {
								image.remove()
								resolve()
							},
							{ once: true },
						)
					}),
		),
	)

const withTimeout = (promise: Promise<unknown>, ms: number) =>
	Promise.race([
		promise,
		new Promise<void>(resolve => window.setTimeout(resolve, ms)),
	])

const printInOwnFrame = (html: string) =>
	new Promise<void>((resolve, reject) => {
		const iframe = document.createElement('iframe')
		let cleanupTimeout: number | undefined
		const removeFrame = () => {
			window.clearTimeout(cleanupTimeout)
			iframe.remove()
		}
		// Without this, a frame that never loads would stall every later print.
		const loadTimeout = window.setTimeout(() => {
			removeFrame()
			reject(new Error('Print frame did not load'))
		}, FRAME_LOAD_TIMEOUT_MS)

		iframe.setAttribute('aria-hidden', 'true')
		iframe.style.position = 'fixed'
		iframe.style.width = '0'
		iframe.style.height = '0'
		iframe.style.border = '0'
		iframe.srcdoc = html

		iframe.onload = async () => {
			window.clearTimeout(loadTimeout)
			const printWindow = iframe.contentWindow
			const doc = iframe.contentDocument
			if (!printWindow || !doc) {
				removeFrame()
				reject(new Error('Print frame failed to load'))
				return
			}

			try {
				// Printing before fonts/images load gives the wrong font or blank logo.
				await withTimeout(
					Promise.all([doc.fonts.ready, waitForImages(doc)]),
					IMAGE_WAIT_MS,
				)
				cleanupTimeout = window.setTimeout(removeFrame, FRAME_CLEANUP_MS)
				printWindow.addEventListener('afterprint', removeFrame)
				printWindow.focus()
				printWindow.print()
				resolve()
			} catch (error) {
				removeFrame()
				reject(error)
			}
		}

		document.body.appendChild(iframe)
	})

/**
 * Prints a full HTML document from a hidden iframe: no popup, no new tab, and
 * no user-gesture requirement, so it also works after an async save.
 */
export const printHtmlInHiddenFrame = (html: string) => {
	const job = printQueue.then(() => printInOwnFrame(html))
	// A failed print must not block the next one.
	printQueue = job.catch(() => undefined)
	return job
}
