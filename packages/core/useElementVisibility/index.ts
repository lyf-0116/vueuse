import type { ShallowRef } from 'vue'
import type { ConfigurableWindow } from '../_configurable'
import type { MaybeComputedElementRef } from '../unrefElement'
import type { UseIntersectionObserverOptions, UseIntersectionObserverReturn } from '../useIntersectionObserver'
import { watchOnce } from '@vueuse/shared'
import { shallowRef, toValue } from 'vue'
import { defaultWindow } from '../_configurable'
import { useIntersectionObserver } from '../useIntersectionObserver'

export interface UseElementVisibilityOptions<Controls extends boolean = false> extends ConfigurableWindow, Pick<UseIntersectionObserverOptions, 'rootMargin' | 'threshold'> {
  /**
   * Initial value.
   *
   * @default false
   */
  initialValue?: boolean
  /**
   * The element that is used as the viewport for checking visibility of the target.
   */
  scrollTarget?: UseIntersectionObserverOptions['root']
  /**
   * Stop tracking when element visibility changes for the first time
   *
   * @default false
   */
  once?: boolean
  /**
   * Expose more controls
   *
   * @default false
   */
  controls?: Controls
}

export type UseElementVisibilityReturn<Controls extends boolean = false>
  = Controls extends true
    ? UseElementVisibilityReturnWithControls
    : ShallowRef<boolean>

export interface UseElementVisibilityReturnWithControls extends UseIntersectionObserverReturn {
  isVisible: ShallowRef<boolean>
}

function resolveThreshold(threshold: number | number[] | null | undefined): number {
  if (Array.isArray(threshold))
    return threshold.length ? Math.min(...threshold) : 0
  return threshold ?? 0
}

function isEntryVisible(entry: IntersectionObserverEntry, threshold: number | number[] | null | undefined): boolean {
  if (!entry.isIntersecting)
    return false

  const thresholdValue = resolveThreshold(threshold)
  return thresholdValue <= 0 || entry.intersectionRatio >= thresholdValue
}

/**
 * Tracks the visibility of an element within the viewport.
 *
 * @see https://vueuse.org/useElementVisibility
 */
export function useElementVisibility(
  element: MaybeComputedElementRef,
  options?: UseElementVisibilityOptions<false>,
): UseElementVisibilityReturn<false>
export function useElementVisibility(
  element: MaybeComputedElementRef,
  options?: UseElementVisibilityOptions<true>,
): UseElementVisibilityReturn<true>
export function useElementVisibility(
  element: MaybeComputedElementRef,
  options: UseElementVisibilityOptions<boolean> = {},
): UseElementVisibilityReturn<boolean> {
  const {
    window = defaultWindow,
    scrollTarget,
    threshold = 0,
    rootMargin,
    once = false,
    initialValue = false,
  } = options
  const isVisible = shallowRef(initialValue)

  let latestEntryTime = 0

  const observerController = useIntersectionObserver(
    element,
    (intersectionObserverEntries) => {
      if (!observerController.isActive.value)
        return

      // Apply every entry in chronological order so a target that enters and
      // leaves within one batch still emits its visible state.
      const entries = intersectionObserverEntries
        .map(entry => ({ entry, time: entry.time ?? 0 }))
        .sort((a, b) => a.time - b.time)

      for (const { entry, time } of entries) {
        if (time < latestEntryTime)
          continue

        latestEntryTime = time
        isVisible.value = isEntryVisible(entry, toValue(threshold))
      }
    },
    {
      root: scrollTarget,
      window,
      threshold,
      rootMargin,
    },
  )

  if (once)
    watchOnce(isVisible, () => observerController.stop())

  return options.controls
    ? { ...observerController, isVisible }
    : isVisible
}
