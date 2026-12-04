import type { StorageLike, StorageLikeAsync } from '../ssr-handlers'

export const customStorageEventName = 'vueuse-storage'

export interface StorageEventLike {
  storageArea: StorageLike | null
  key: StorageEvent['key']
  oldValue: StorageEvent['oldValue']
  newValue: StorageEvent['newValue']
  /**
   * Sequence number of the write that dispatched the event.
   *
   * Only same-document custom events carry it, native cross-tab
   * `storage` events solely provide the old/new values.
   */
  id?: number
}

let storageWriteId = 0

/**
 * Sequence numbers let same-document listeners recognize their own writes.
 */
export function nextStorageWriteId(): number {
  storageWriteId += 1
  return storageWriteId
}

export type StorageWriteAction = 'remove' | 'set' | 'none'

/**
 * Decide how a serialized value should be persisted: `null` removes the key
 * and unchanged values skip the write entirely.
 */
export function resolveStorageWriteAction(serialized: string | null, oldValue: string | null): StorageWriteAction {
  if (serialized == null)
    return 'remove'
  return serialized === oldValue ? 'none' : 'set'
}

export interface StorageEventActionContext {
  storage: unknown
  key: string
  /**
   * Sequence number of the last write dispatched by this instance.
   */
  writeId: number
  /**
   * Current data, serialized. Only meaningful for events without an `id`.
   */
  serializedData: string
}

export type StorageEventAction = 'ignore' | 'reset' | 'update'

/**
 * Decide how an incoming storage event should be handled.
 *
 * Same-document custom events are recognized by their sequence number, while
 * cross-tab native `storage` events only carry the old/new values, which are
 * compared against the current serialized data. Both are accepted as evidence
 * to detect (and ignore) writes dispatched by this very instance.
 */
export function resolveStorageEventAction(event: StorageEventLike, context: StorageEventActionContext): StorageEventAction {
  if (event.storageArea !== context.storage)
    return 'ignore'
  if (event.key == null)
    return 'reset'
  if (event.key !== context.key)
    return 'ignore'
  if (event.newValue != null) {
    if (event.id != null)
      return event.id === context.writeId ? 'ignore' : 'update'
    return event.newValue === context.serializedData ? 'ignore' : 'update'
  }
  return 'update'
}

export interface ResolveStorageValueOptions<T> {
  /**
   * Whether the raw value comes from a storage event. Defaults are only
   * merged into values read directly from the storage.
   */
  isEvent: boolean
  rawInit: T
  type: string
  mergeDefaults: boolean | ((storageValue: T, defaults: T) => T)
}

/**
 * Merge a value read from the storage with the default value.
 */
export function mergeStorageDefaults<T>(value: T, options: ResolveStorageValueOptions<T>): T {
  const { rawInit, type, mergeDefaults } = options
  if (typeof mergeDefaults === 'function')
    return mergeDefaults(value, rawInit)
  if (type === 'object' && !Array.isArray(value))
    return { ...rawInit as any, ...value }
  return value
}

/**
 * Resolve a raw storage value into the actual data. `parse` deserializes
 * string values and is only called when needed.
 */
export function resolveStorageValue<T>(
  rawValue: string | null,
  parse: (raw: string) => T,
  options: ResolveStorageValueOptions<T>,
): T {
  if (rawValue == null)
    return options.rawInit
  if (!options.isEvent && options.mergeDefaults)
    return mergeStorageDefaults(parse(rawValue), options)
  if (typeof rawValue !== 'string')
    return rawValue as T
  return parse(rawValue)
}

/**
 * Whether the default value should be persisted for a missing key.
 */
export function shouldWriteStorageDefault(rawValue: string | null, writeDefaults: boolean, rawInit: unknown): boolean {
  return rawValue == null && writeDefaults && rawInit != null
}

/**
 * Dispatch an event to communicate a write within the same document.
 */
export function dispatchStorageWriteEvent(
  window: Window | undefined,
  storage: StorageLike | StorageLikeAsync,
  event: { key: string, oldValue: string | null, newValue: string | null, id: number },
): void {
  if (!window)
    return
  const payload = {
    key: event.key,
    oldValue: event.oldValue,
    newValue: event.newValue,
    storageArea: storage as Storage,
  }
  // We also use a CustomEvent since StorageEvent cannot
  // be constructed with a non-built-in storage area
  window.dispatchEvent(storage instanceof Storage
    ? new StorageEvent('storage', payload)
    : new CustomEvent<StorageEventLike>(customStorageEventName, {
        detail: { ...payload, id: event.id },
      }))
}
