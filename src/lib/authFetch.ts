import { httpClient } from './httpClient'

export function authHeader(): Record<string, string> {
  const token = localStorage.getItem('voicebank.access_token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** `fetch` with the login token. An expired token is renewed once and the request repeated. */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...authHeader() } })

  const response = await send()
  if (response.status !== 401 || !localStorage.getItem('voicebank.refresh_token')) return response
  try {
    await httpClient.get('/auth/me') // httpClient refreshes the token on 401
  } catch {
    return response
  }
  return send()
}
