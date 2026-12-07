import type { ShallowRef } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { defineComponent, shallowRef, useTemplateRef } from 'vue'
import { useElementVisibility } from './index'

describe('useElementVisibility threshold', () => {
  beforeEach(() => {
    window.scrollTo(0, 0)
  })

  it('only reports a target as visible once it reaches the configured threshold', async () => {
    let isVisible: ShallowRef<boolean>

    const Component = defineComponent({
      template: `
        <div class="spacer" style="height: calc(100vh + 50px);"></div>
        <div ref="target-node" style="height: 100px;">Target Node</div>
      `,
      setup() {
        const target = useTemplateRef<HTMLElement>('target-node')
        isVisible = useElementVisibility(target, { threshold: 1 })
      },
    })

    await page.render(Component)

    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(false)
    })

    // Half of the target is visible, but the threshold requires all of it.
    window.scrollTo(0, 100)
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(false)
    })

    // The whole target is visible.
    window.scrollTo(0, 200)
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(true)
    })

    // Scrolling back leaves only part of the target visible.
    window.scrollTo(0, 100)
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(false)
    })
  })

  it('follows a reactive threshold when it changes', async () => {
    let isVisible: ShallowRef<boolean>
    const threshold = shallowRef(0.5)

    const Component = defineComponent({
      template: `
        <div class="spacer" style="height: calc(100vh + 50px);"></div>
        <div ref="target-node" style="height: 100px;">Target Node</div>
      `,
      setup() {
        const target = useTemplateRef<HTMLElement>('target-node')
        isVisible = useElementVisibility(target, { threshold })
      },
    })

    await page.render(Component)

    // Half of the target is visible.
    window.scrollTo(0, 100)
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(true)
    })

    threshold.value = 0.75
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(false)
    })

    threshold.value = 0.25
    await vi.waitFor(() => {
      expect(isVisible!.value).toBe(true)
    })
  })
})
