import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminLogin, getAdminToken } from '../adminApi'

describe('adminLogin', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    sessionStorage.clear()
  })

  it('keeps the token issued by the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"access_token":"a1"}')))
    expect(await adminLogin('admin', 'x')).toBe(true)
    expect(getAdminToken()).toBe('a1')
  })

  it('rejects a password the server refuses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
    expect(await adminLogin('admin', 'x')).toBe(false)
    expect(getAdminToken()).toBeNull()
  })
})
