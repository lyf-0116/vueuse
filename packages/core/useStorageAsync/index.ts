import type { Awaitable, RemovableRef } from '@vueuse/shared'
import type { MaybeRefOrGetter } from 'vue'
import type { StorageLikeAsync } from '../ssr-handlers'
import type { SerializerAsync, StorageEventLike, UseStorageOptions } from '../useStorage'
import type { StorageEventAction } from '../useStorage/shared'
import { tryOnMounted, watchPausable } from '@vueuse/shared'
import { computed, ref as deepRef, nextTick, shallowRef, toValue, watch } from 'vue'
import { defaultWindow } from '../_configurable'
import { getSSRHandler } from '../ssr-handlers'
import { useEventListener } from '../useEventListener'
import { StorageSerializers } from '../useStorage'
import { guessSerializerType } from '../useStorage/guess'
import {
  customStorageEventName,
  dispatchStorageWriteEvent,
  nextStorageWriteId,
  resolveStorageEventAction,
  resolveStorageValue,
  resolveStorageWriteAction,
  shouldWriteStorageDefault,
} from '../useStorage/shared'

export interface UseStorageAsyncOptions<T> extends Omit<UseStorageOptions<T>, 'serializer'> {
  /**
   * Custom data serialization
   */
  serializer?: SerializerAsync<T>

  /**
   * On first value loaded hook.
   */
  onReady?: (value: T) => void
}

export function useStorageAsync(key: MaybeRefOrGetter<string>, initialValue: MaybeRefOrGetter<string>, storage?: StorageLikeAsync, options?: UseStorageAsyncOptions<string>): RemovableRef<string> & Promise<RemovableRef<string>>
export function useStorageAsync(key: MaybeRefOrGetter<string>, initialValue: MaybeRefOrGetter<boolean>, storage?: StorageLikeAsync, options?: UseStorageAsyncOptions<boolean>): RemovableRef<boolean> & Promise<RemovableRef<boolean>>
export function useStorageAsync(key: MaybeRefOrGetter<string>, initialValue: MaybeRefOrGetter<number>, storage?: StorageLikeAsync, options?: UseStorageAsyncOptions<number>): RemovableRef<number> & Promise<RemovableRef<number>>
export function useStorageAsync<T>(key: MaybeRefOrGetter<string>, initialValue: MaybeRefOrGetter<T>, storage?: StorageLikeAsync, options?: UseStorageAsyncOptions<T>): RemovableRef<T> & Promise<RemovableRef<T>>
export function useStorageAsync<T = unknown>(key: MaybeRefOrGetter<string>, initialValue: MaybeRefOrGetter<null>, storage?: StorageLikeAsync, options?: UseStorageAsyncOptions<T>): RemovableRef<T> & Promise<RemovableRef<T>>

/**
 * Reactive Storage with async support.
 *
 * @see https://vueuse.org/useStorageAsync
 * @param key
 * @param initialValue
 * @param storage
 * @param options
 */
export function useStorageAsync<T extends(string | number | boolean | object | null)>(
  key: MaybeRefOrGetter<string>,
  initialValue: MaybeRefOrGetter<T>,
  storage: StorageLikeAsync | undefined,
  options: UseStorageAsyncOptions<T> = {},
): RemovableRef<T> & Promise<RemovableRef<T>> {
  const {
    flush = 'pre',
    deep = true,
    listenToStorageChanges = true,
    writeDefaults = true,
    mergeDefaults = false,
    shallow,
    window = defaultWindow,
    eventFilter,
    onError = (e) => {
      console.error(e)
    },
    onReady,
    initOnMounted,
  } = options

  const data = (shallow ? shallowRef : deepRef)(toValue(initialValue)) as RemovableRef<T>
  const keyComputed = computed<string>(() => toValue(key))

  if (!storage) {
    try {
      storage = getSSRHandler('getDefaultStorageAsync', () => defaultWindow?.localStorage)()
    }
    catch (e) {
      onError(e)
    }
  }

  const rawInit: T = toValue(initialValue)
  const type = guessSerializerType<T>(rawInit)
  const serializer = options.serializer ?? StorageSerializers[type]

  let resolvePromise!: (value: RemovableRef<T>) => void
  const promise = new Promise<RemovableRef<T>>((resolve) => {
    resolvePromise = resolve
  })

  // Serializes async storage operations, so a stale default value can never
  // be persisted after a newer one and overwrite it
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(task: () => Awaitable<T>): Promise<T> {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  let lastWriteId = 0
  // Increased by every local write, so the initial read can tell whether the
  // value was changed while it was still in flight
  let localRevision = 0

  let pauseWatch = () => {}
  let resumeWatch = () => {}

  function notifyReady() {
    onReady?.(data.value)
    resolvePromise(data)
  }

  function write(v: unknown): Promise<void> {
    return enqueue(async () => {
      try {
        const oldValue = await storage!.getItem(keyComputed.value)
        const serialized = v == null ? null : await serializer.write(v as any)
        const action = resolveStorageWriteAction(serialized, oldValue)

        if (action === 'remove') {
          lastWriteId = nextStorageWriteId()
          dispatchStorageWriteEvent(window, storage!, { key: keyComputed.value, oldValue, newValue: null, id: lastWriteId })
          await storage!.removeItem(keyComputed.value)
        }
        else if (action === 'set') {
          await storage!.setItem(keyComputed.value, serialized!)
          lastWriteId = nextStorageWriteId()
          dispatchStorageWriteEvent(window, storage!, { key: keyComputed.value, oldValue, newValue: serialized, id: lastWriteId })
        }
      }
      catch (e) {
        onError(e)
      }
    })
  }

  async function persistDefault(): Promise<void> {
    await storage!.setItem(keyComputed.value, await serializer.write(rawInit))
  }

  async function update(event?: StorageEventLike): Promise<void> {
    if (!storage)
      return

    if (event) {
      let action: StorageEventAction
      try {
        action = resolveStorageEventAction(event, {
          storage,
          key: keyComputed.value,
          writeId: lastWriteId,
          serializedData: event.id == null ? await serializer.write(data.value) : '',
        })
      }
      catch (e) {
        onError(e)
        return
      }

      if (action === 'ignore')
        return

      if (action === 'reset') {
        data.value = rawInit
        return
      }
    }

    try {
      if (event) {
        const parsed = event.newValue != null ? await serializer.read(event.newValue) : undefined
        const value = resolveStorageValue(event.newValue, () => parsed as T, {
          isEvent: true,
          rawInit,
          type,
          mergeDefaults,
        })
        pauseWatch()
        data.value = value
        if (shouldWriteStorageDefault(event.newValue, writeDefaults, rawInit))
          enqueue(persistDefault).catch(onError)
      }
      else {
        // The read and the default persistence are queued as a single
        // operation, so a stale default can never overwrite a newer value
        const revision = localRevision
        await enqueue(async () => {
          const rawValue = await storage!.getItem(keyComputed.value)
          const parsed = rawValue != null ? await serializer.read(rawValue) : undefined
          const value = resolveStorageValue(rawValue, () => parsed as T, {
            isEvent: false,
            rawInit,
            type,
            mergeDefaults,
          })
          if (shouldWriteStorageDefault(rawValue, writeDefaults, rawInit))
            await persistDefault()
          if (revision === localRevision) {
            pauseWatch()
            data.value = value
            nextTick(resumeWatch)
          }
        })
      }
    }
    catch (e) {
      onError(e)
    }
    finally {
      if (event)
        nextTick(resumeWatch)
    }
  }

  if (storage) {
    const pausable = watchPausable(
      data,
      (newValue) => {
        localRevision += 1
        write(newValue)
      },
      { flush, deep, eventFilter },
    )
    pauseWatch = pausable.pause
    resumeWatch = pausable.resume

    watch(keyComputed, () => update(), { flush })

    let firstMounted = false
    const onStorageEvent = (ev: StorageEvent): void => {
      if (initOnMounted && !firstMounted)
        return
      update(ev)
    }
    const onStorageCustomEvent = (ev: CustomEvent<StorageEventLike>): void => {
      if (initOnMounted && !firstMounted)
        return
      update(ev.detail)
    }

    /**
     * The custom event is needed for same-document syncing when using custom
     * storage backends, but it doesn't work across different documents.
     */
    if (window && listenToStorageChanges) {
      if (storage instanceof Storage)
        useEventListener(window, 'storage', onStorageEvent, { passive: true })
      else
        useEventListener(window, customStorageEventName, onStorageCustomEvent)
    }

    if (initOnMounted) {
      tryOnMounted(() => {
        firstMounted = true
        update().then(notifyReady)
      })
    }
    else {
      update().then(notifyReady)
    }
  }
  else {
    notifyReady()
  }

  Object.assign(data, {
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
  })

  return data as RemovableRef<T> & Promise<RemovableRef<T>>
}
