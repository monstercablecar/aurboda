// @vitest-environment jsdom
import axios, { AxiosError, AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, test, vi } from 'vitest'

import { API_URL } from '../config'
import { auth, logout } from './auth'
vi.hoisted(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
})
const originalAdapter = axios.defaults.adapter
const success = (config: InternalAxiosRequestConfig) => ({
  config,
  data: { success: true },
  headers: new AxiosHeaders(),
  status: 200,
  statusText: 'OK',
})
afterEach(() => {
  auth.value = {}
  axios.defaults.adapter = originalAdapter
  vi.restoreAllMocks()
})
test('real Axios response handling treats a successful old-session logout as success after local clearing', async () => {
  const requests: InternalAxiosRequestConfig[] = []
  const adapter: AxiosAdapter = async (config) => {
    requests.push(config)
    return success(config)
  }
  axios.defaults.adapter = adapter
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  auth.value = { user: 'alice', token: 'alice-token' }
  logout()
  expect(auth.value).toEqual({})
  await vi.waitFor(() => expect(requests.some((config) => config.url?.endsWith('/auth/logout'))).toBe(true))
  await new Promise((resolve) => setTimeout(resolve, 0))
  const request = requests.find((config) => config.url?.endsWith('/auth/logout'))!
  expect(request.url).toBe(`${API_URL}/auth/logout`)
  expect(request.headers.get('Authorization')).toBe('Bearer alice-token')
  expect(alert).not.toHaveBeenCalled()
})
test('actual network failure reports device-only signout without suppressing the error', async () => {
  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith('/auth/logout')) throw new AxiosError('offline', 'ERR_NETWORK', config)
    return success(config)
  }
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  auth.value = { user: 'alice', token: 'alice-token' }
  logout()
  await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining('could not revoke')))
})
test('a delayed revocation keeps captured server/bearer and cannot clear or warn over a newer login', async () => {
  let fail!: (error: Error) => void
  let sent: InternalAxiosRequestConfig | undefined
  axios.defaults.adapter = (config) => {
    if (!config.url?.endsWith('/auth/logout')) return Promise.resolve(success(config))
    sent = config
    return new Promise((_resolve, reject) => {
      fail = reject
    })
  }
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  auth.value = { user: 'alice', token: 'alice-token' }
  logout()
  auth.value = { user: 'bob', token: 'bob-token' }
  await vi.waitFor(() => expect(sent).toBeDefined())
  expect(sent!.url).toBe(`${API_URL}/auth/logout`)
  expect(sent!.headers.get('Authorization')).toBe('Bearer alice-token')
  fail(new AxiosError('offline', 'ERR_NETWORK', sent))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(auth.value.token).toBe('bob-token')
  expect(alert).not.toHaveBeenCalled()
})
