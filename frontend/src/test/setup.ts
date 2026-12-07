import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, vi } from 'vitest'
import '../i18n'
import { resetOutboxForTests } from '../features/workout/offline'
import { resetCsrfForTests } from '../lib/api'
import { resetIdbForTests } from '../lib/idb'

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
  resetCsrfForTests()
  // A fresh IndexedDB per test (offline plan, session draft, outbox).
  globalThis.indexedDB = new IDBFactory()
  resetIdbForTests()
  resetOutboxForTests()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
