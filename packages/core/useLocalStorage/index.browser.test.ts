import { setSSRHandler, useLocalStorage } from '@vueuse/core'
import { afterEach, describe, expect, it } from 'vitest'

const KEY = 'custom-key'

describe('useLocalStorage', () => {
  afterEach(() => {
    localStorage.clear()
    setSSRHandler('getDefaultStorage', undefined as any)
  })

  it('uses localStorage by default', () => {
    const data = useLocalStorage(KEY, 'a')
    expect(data.value).toBe('a')
    expect(localStorage.getItem(KEY)).toBe('a')
  })

  it('resolves the storage through the SSR handler', () => {
    const storageState = new Map<string, string>()
    const storage = {
      getItem: (key: string) => storageState.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageState.set(key, value)
      },
      removeItem: (key: string) => {
        storageState.delete(key)
      },
    }
    setSSRHandler('getDefaultStorage', () => storage)

    const data = useLocalStorage(KEY, 'a')
    expect(data.value).toBe('a')
    expect(storageState.get(KEY)).toBe('a')
    expect(localStorage.getItem(KEY)).toBe(null)
  })
})
