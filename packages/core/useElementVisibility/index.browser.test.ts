import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef, watch } from 'vue'
import { useElementVisibility } from './index'

vi.mock('../useIntersectionObserver', () => ({
  useIntersectionObserver: vi.fn((_target) => {
    const isActive = { value: true }
    return {
      isSupported: { value: true },
      isActive,
      pause: vi.fn(() => {
        isActive.value = false
      }),
      resume: vi.fn(() => {
        isActive.value = true
      }),
      stop: vi.fn(),
    }
  }),
}))

describe('useElementVisibility', () => {
  let el: HTMLDivElement

  beforeEach(() => {
    el = document.createElement('div')
  })

  it('should work when el is not an element', async () => {
    const visible = useElementVisibility(null)
    expect(visible.value).toBeFalsy()
  })

  it('should work when window is undefined', () => {
    // @ts-expect-error set window null
    const visible = useElementVisibility(el, { window: null })
    expect(visible.value).toBeFalsy()
  })

  it('should work when threshold is undefined', () => {
    // @ts-expect-error set threshold null
    const visible = useElementVisibility(el, { threshold: null })
    expect(visible.value).toBeFalsy()
  })

  it('should allow set initial value', () => {
    const visible = useElementVisibility(el, { initialValue: true })
    expect(visible.value).toBeTruthy()
  })

  describe('when internally using useIntersectionObserver', async () => {
    beforeAll(() => {
      vi.resetAllMocks()
    })

    const { useIntersectionObserver } = await import('../useIntersectionObserver')

    it('should call useIntersectionObserver internally', () => {
      expect(useIntersectionObserver).toHaveBeenCalledTimes(0)
      useElementVisibility(el)
      expect(useIntersectionObserver).toHaveBeenCalledTimes(1)
    })

    it('passes the given element to useIntersectionObserver', () => {
      useElementVisibility(el)
      expect(vi.mocked(useIntersectionObserver).mock.lastCall?.[0]).toBe(el)
    })

    it('passes a callback to useIntersectionObserver that sets visibility to false only when isIntersecting is false', () => {
      const isVisible = useElementVisibility(el)
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallbackWithIsIntersectingValue = (isIntersecting: boolean) => callback?.([{ isIntersecting, time: 1 } as IntersectionObserverEntry], {} as IntersectionObserver)

      // It should be false initially
      expect(isVisible.value).toBe(false)

      // It should still be false if the callback doesn't get an isIntersecting = true
      callMockCallbackWithIsIntersectingValue(false)
      expect(isVisible.value).toBe(false)

      // But it should become true if the callback gets an isIntersecting = true
      callMockCallbackWithIsIntersectingValue(true)
      expect(isVisible.value).toBe(true)

      // And it should become false again if isIntersecting = false
      callMockCallbackWithIsIntersectingValue(false)
      expect(isVisible.value).toBe(false)
    })

    it('should control visibility observer', () => {
      const visibilityState = useElementVisibility(el, { controls: true })
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallbackWithIsIntersectingValue = (isIntersecting: boolean) => callback?.([{ isIntersecting, time: 1 } as IntersectionObserverEntry], {} as IntersectionObserver)

      // It should be false initially
      expect(visibilityState.isVisible.value).toBe(false)

      // It should become true if the callback gets an isIntersecting = true
      callMockCallbackWithIsIntersectingValue(true)
      expect(visibilityState.isVisible.value).toBe(true)
    })

    it('returns a plain visibility ref when controls is not set', () => {
      const visible = useElementVisibility(el)
      expect(visible).toHaveProperty('value')
      expect(visible).not.toHaveProperty('isVisible')
      expect(visible).not.toHaveProperty('stop')
    })

    it('exposes the intersection observer controls when controls is true', () => {
      const controls = useElementVisibility(el, { controls: true })
      expect(controls).toHaveProperty('isVisible')
      expect(controls).toHaveProperty('isActive')
      expect(controls).toHaveProperty('isSupported')
      expect(controls.stop).toBeTypeOf('function')
      expect(controls.pause).toBeTypeOf('function')
      expect(controls.resume).toBeTypeOf('function')
    })

    it('uses the latest version of isIntersecting when multiple intersection entries are given', () => {
      const isVisible = useElementVisibility(el)
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallbackWithIsIntersectingValues = (...entries: { isIntersecting: boolean, time: number }[]) => {
        callback?.(entries as IntersectionObserverEntry[], {} as IntersectionObserver)
      }

      // It should be false initially
      expect(isVisible.value).toBe(false)

      // It should take the latest value of isIntersecting
      callMockCallbackWithIsIntersectingValues(
        { isIntersecting: false, time: 1 },
        { isIntersecting: false, time: 2 },
        { isIntersecting: true, time: 3 },
      )
      expect(isVisible.value).toBe(true)

      // It should take the latest even when entries are out of order
      callMockCallbackWithIsIntersectingValues(
        { isIntersecting: true, time: 1 },
        { isIntersecting: false, time: 3 },
        { isIntersecting: true, time: 2 },
      )

      expect(isVisible.value).toBe(false)
    })

    it('only marks the element visible after the configured intersection ratio is reached', () => {
      const isVisible = useElementVisibility(el, { threshold: 0.5 })
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallback = (isIntersecting: boolean, intersectionRatio: number, time: number) => {
        callback?.([{ isIntersecting, intersectionRatio, time } as IntersectionObserverEntry], {} as IntersectionObserver)
      }

      expect(isVisible.value).toBe(false)

      // A corner is visible, but not enough of the element to count as visible.
      callMockCallback(true, 0.1, 1)
      expect(isVisible.value).toBe(false)

      // Reaching the threshold marks it visible.
      callMockCallback(true, 0.5, 2)
      expect(isVisible.value).toBe(true)

      // Dropping below the threshold marks it invisible again.
      callMockCallback(true, 0.2, 3)
      expect(isVisible.value).toBe(false)

      // Leaving the viewport also marks it invisible.
      callMockCallback(false, 0, 4)
      expect(isVisible.value).toBe(false)
    })

    it('uses the latest resolved threshold when the threshold is reactive', () => {
      const threshold = shallowRef(0.5)
      const isVisible = useElementVisibility(el, { threshold })
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallback = (intersectionRatio: number, time: number) => {
        callback?.([{ isIntersecting: true, intersectionRatio, time } as IntersectionObserverEntry], {} as IntersectionObserver)
      }

      callMockCallback(0.6, 1)
      expect(isVisible.value).toBe(true)

      threshold.value = 1
      callMockCallback(0.6, 2)
      expect(isVisible.value).toBe(false)

      threshold.value = 0.5
      callMockCallback(0.6, 3)
      expect(isVisible.value).toBe(true)
    })

    it('ignores stale callbacks whose entries are older than the last applied state', () => {
      const isVisible = useElementVisibility(el, { threshold: 1 })
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallback = (isIntersecting: boolean, intersectionRatio: number, time: number) => {
        callback?.([{ isIntersecting, intersectionRatio, time } as IntersectionObserverEntry], {} as IntersectionObserver)
      }

      callMockCallback(true, 1, 2)
      expect(isVisible.value).toBe(true)

      callMockCallback(false, 0, 1)
      expect(isVisible.value).toBe(true)
    })

    it('applies all entries in a batch so fast scrolling does not skip visibility changes', () => {
      const isVisible = useElementVisibility(el, { threshold: 1 })
      const seen: boolean[] = []
      watch(isVisible, value => seen.push(value), { flush: 'sync' })

      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      callback?.([
        { isIntersecting: false, intersectionRatio: 0, time: 2 },
        { isIntersecting: true, intersectionRatio: 1, time: 1 },
      ] as IntersectionObserverEntry[], {} as IntersectionObserver)

      expect(seen).toEqual([true, false])
      expect(isVisible.value).toBe(false)
    })

    it('does not apply entries while the observer is paused', () => {
      const visibilityState = useElementVisibility(el, { controls: true, threshold: 1 })
      const callback = vi.mocked(useIntersectionObserver).mock.lastCall?.[1]
      const callMockCallback = (isIntersecting: boolean, intersectionRatio: number, time: number) => {
        callback?.([{ isIntersecting, intersectionRatio, time } as IntersectionObserverEntry], {} as IntersectionObserver)
      }

      callMockCallback(true, 1, 1)
      expect(visibilityState.isVisible.value).toBe(true)

      visibilityState.pause()
      expect(visibilityState.isActive.value).toBe(false)
      callMockCallback(false, 0, 2)
      expect(visibilityState.isVisible.value).toBe(true)

      visibilityState.resume()
      expect(visibilityState.isActive.value).toBe(true)
      callMockCallback(false, 0, 3)
      expect(visibilityState.isVisible.value).toBe(false)
    })

    it('passes the given window to useIntersectionObserver', () => {
      const mockWindow = {} as Window

      useElementVisibility(el, { window: mockWindow })
      expect(vi.mocked(useIntersectionObserver).mock.lastCall?.[2]?.window).toBe(mockWindow)
    })

    it('uses the given scrollTarget as the root element in useIntersectionObserver', () => {
      const mockScrollTarget = document.createElement('div')

      useElementVisibility(el, { scrollTarget: mockScrollTarget })
      expect(vi.mocked(useIntersectionObserver).mock.lastCall?.[2]?.root).toBe(mockScrollTarget)
    })
  })
})
