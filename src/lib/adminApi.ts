import { AUTH_API_BASE, appPath } from './constants'

const TOKEN_KEY = 'voicebank.admin_token'

export function getAdminToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function clearAdminToken(): void {
  sessionStorage.removeItem(TOKEN_KEY)
}

/** The server checks the password; only the token it returns is kept in the browser. */
export async function adminLogin(username: string, password: string): Promise<boolean> {
  const response = await fetch(`${AUTH_API_BASE}/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (response.status === 401) return false
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.detail || 'Admin login is unavailable')
  }
  const data = (await response.json()) as { access_token: string }
  sessionStorage.setItem(TOKEN_KEY, data.access_token)
  return true
}

/** `fetch` with the admin token. An expired token sends the admin back to the login page. */
export async function adminFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${getAdminToken() ?? ''}` },
  })
  if (response.status === 401) {
    clearAdminToken()
    window.location.assign(appPath('/admin/login'))
  }
  return response
}
