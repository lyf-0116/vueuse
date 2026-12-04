import type { Awaitable, StorageLikeAsync } from '@vueuse/core'
import { createEventHook, useStorage, useStorageAsync } from '@vueuse/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref as deepRef } from 'vue'

const KEY = 'custom-key'
const KEY2 = 'custom-key2'
const asyncDelay = 10
const localStorage = globalThis.localStorage

class AsyncStubStorage implements StorageLikeAsync {
  getItem(key: string): Awaitable<string | null> {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve(localStorage.getItem(key))
      }, asyncDelay)
    })
  }

  removeItem(key: string): Awaitable<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        localStorage.removeItem(key)
        resolve()
      }, asyncDelay)
    })
  }

  setItem(key: string, value: string): Awaitable<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        localStorage.setItem(key, value)
        resolve()
      }, asyncDelay)
    })
  }
}

describe('useStorageAsync', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('onReady', async () => {
    localStorage.setItem(KEY, 'CurrentValue')

    const loaded = createEventHook()
    const promise = new Promise<string>((resolve) => {
      loaded.on(resolve)
    })

    const storage = useStorageAsync(
      KEY,
      '',
      new AsyncStubStorage(),
      {
        onReady(value) {
          loaded.trigger(value)
        },
      },
    )

    expect(storage.value).toBe('')
    vi.waitFor(async () => {
      await expect(promise).resolves.toBe('CurrentValue')
    })
  })

  it('onReadyByPromise', async () => {
    localStorage.setItem(KEY2, 'AnotherValue')

    const storage = useStorageAsync(
      KEY2,
      '',
      new AsyncStubStorage(),
    )

    expect(storage.value).toBe('')

    vi.waitFor(async () => {
      const result = await storage
      expect(result.value).toBe('AnotherValue')
    })
  })

  it('updates on native storage events', async () => {
    const data = useStorageAsync(KEY, 'default')
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(data.value).toBe('default')

    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: KEY, newValue: 'updated' }))
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(data.value).toBe('updated')
  })

  it('resets to the default value when the storage is cleared', async () => {
    localStorage.setItem(KEY, 'stored')
    const data = useStorageAsync(KEY, 'default')
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(data.value).toBe('stored')

    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: null }))
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(data.value).toBe('default')
  })

  it('updates on key change', async () => {
    localStorage.setItem(KEY2, 'other')
    const key = deepRef(KEY)
    const data = useStorageAsync(key, 'default', new AsyncStubStorage())
    await vi.advanceTimersByTimeAsync(asyncDelay * 2)
    expect(data.value).toBe('default')

    key.value = KEY2
    await vi.advanceTimersByTimeAsync(asyncDelay * 2)
    expect(data.value).toBe('other')
  })

  it('does not overwrite a newer value with the stale default', async () => {
    const data = useStorageAsync(KEY, 'default', new AsyncStubStorage())
    data.value = 'new'
    await vi.advanceTimersByTimeAsync(asyncDelay * 6)
    expect(data.value).toBe('new')
    expect(localStorage.getItem(KEY)).toBe('new')
  })

  it('syncs between instances sharing a custom async storage', async () => {
    const storage = new AsyncStubStorage()
    const data1 = useStorageAsync(KEY, 'a', storage)
    const data2 = useStorageAsync(KEY, 'a', storage)
    await vi.advanceTimersByTimeAsync(asyncDelay * 2)

    data1.value = 'b'
    await vi.advanceTimersByTimeAsync(asyncDelay * 4)
    expect(data1.value).toBe('b')
    expect(data2.value).toBe('b')
  })

  it('syncs with useStorage on the same page', async () => {
    const syncState = useStorage(KEY, 0)
    const asyncState = useStorageAsync(KEY, 0)
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(asyncState.value).toBe(0)

    syncState.value = 1
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(asyncState.value).toBe(1)

    asyncState.value = 2
    await vi.advanceTimersByTimeAsync(asyncDelay)
    expect(syncState.value).toBe(2)
  })
})
