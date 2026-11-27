import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { printHtmlInHiddenFrame } from '../shared/printHtml'

let appended: HTMLIFrameElement[] = []

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

/** jsdom cannot print: give the frame a fake window with ready fonts, then fire its load. */
const loadFrame = async (frame: HTMLIFrameElement) => {
	const print = vi.fn()
	Object.defineProperty(frame, 'contentWindow', {
		value: { print, focus: vi.fn(), addEventListener: vi.fn() },
	})
	Object.defineProperty(frame, 'contentDocument', {
		value: { fonts: { ready: Promise.resolve() }, images: [] },
	})
	await frame.onload?.call(frame, new Event('load'))
	return print
}

beforeEach(() => {
	appended = []
	vi.spyOn(document.body, 'appendChild').mockImplementation(node => {
		const frame = node as HTMLIFrameElement
		vi.spyOn(frame, 'remove')
		appended.push(frame)
		return node
	})
})

afterEach(() => {
	vi.useRealTimers()
	vi.restoreAllMocks()
})

describe('printHtmlInHiddenFrame', () => {
	it('prints two quick jobs one after another, each in its own frame', async () => {
		const first = printHtmlInHiddenFrame('<p>receipt</p>')
		const second = printHtmlInHiddenFrame('<p>label</p>')
		await flush()

		expect(appended).toHaveLength(1)
		const firstPrint = await loadFrame(appended[0])
		await first
		await flush()

		expect(appended).toHaveLength(2)
		const secondPrint = await loadFrame(appended[1])
		await second

		expect(firstPrint).toHaveBeenCalledOnce()
		expect(secondPrint).toHaveBeenCalledOnce()
		// the second print did not tear down the first frame
		expect(appended[0].remove).not.toHaveBeenCalled()
	})

	it('gives up on a frame that never loads and still runs the next print', async () => {
		vi.useFakeTimers()
		const stuck = printHtmlInHiddenFrame('<p>never loads</p>')
		const stuckResult = expect(stuck).rejects.toThrow(
			'Print frame did not load',
		)
		const next = printHtmlInHiddenFrame('<p>next</p>')
		await vi.advanceTimersByTimeAsync(0)

		await vi.advanceTimersByTimeAsync(10_000)
		await stuckResult

		expect(appended[0].remove).toHaveBeenCalled()
		expect(appended).toHaveLength(2)
		const nextPrint = await loadFrame(appended[1])
		await next

		expect(nextPrint).toHaveBeenCalledOnce()
	})
})
