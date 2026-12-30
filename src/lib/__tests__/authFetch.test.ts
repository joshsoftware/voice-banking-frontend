import { afterEach, describe, expect, it, vi } from 'vitest'
import { authFetch } from '../authFetch'
import { httpClient } from '../httpClient'

describe('authFetch', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('sends the login token and keeps the other headers', async () => {
    localStorage.setItem('voicebank.access_token', 't1')
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)

    await authFetch('/api/balance', { headers: { 'Content-Type': 'application/json' } })

    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer t1',
    })
  })

  it('renews an expired token and repeats the request once', async () => {
    localStorage.setItem('voicebank.access_token', 'old')
    localStorage.setItem('voicebank.refresh_token', 'r')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(httpClient, 'get').mockImplementation(async () => {
      localStorage.setItem('voicebank.access_token', 'new')
      return {}
    })

    const response = await authFetch('/api/balance')

    expect(response.status).toBe(200)
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer new')
  })
})
