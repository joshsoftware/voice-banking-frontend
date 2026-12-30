/**
 * AES-256-GCM encryption of request and response bodies, on top of HTTPS.
 *
 * Installed over `window.fetch`, so existing calls need no change. Off unless
 * VITE_PAYLOAD_ENCRYPTION=true. The protocol is documented in the backend's
 * core/payload_middleware.py.
 */
import { API_BASE, AUTH_API_BASE, JAVA_API_BASE, OUTBOUND_API_BASE, VOICEPRINT_API_BASE } from './constants'

export const PAYLOAD_ENCRYPTION_ENABLED = import.meta.env.VITE_PAYLOAD_ENCRYPTION === 'true'

const ENCRYPTED_TYPE = 'application/x-vb-encrypted'

// Everything sent to our backend is encrypted, including calls added later. These are the only
// exceptions. Keep in step with _PLAIN in the backend's core/payload_middleware.py.
const PLAIN_PATHS = new RegExp(
  '(?:' +
    [
      '/api/crypto/public-key',
      '/api/feedback/[^/]+/image',
      // cleanup sent while a page is closing, too late to encrypt
      '/sessions/[^/]+/cancel',
      '/enrollment/[^/]+/cancel',
    ].join('|') +
    ')$',
)

function mayBePlain(url: URL, method: string): boolean {
  if (PLAIN_PATHS.test(url.pathname)) return true
  if (method === 'DELETE') return /\/(?:sessions|enrollment)\/[^/]+$/.test(url.pathname)
  // The app's own files, served by the web server rather than the API.
  return method === 'GET' && (url.pathname === '/' || /^\/assets\/|\.[A-Za-z0-9]+$/.test(url.pathname))
}

interface Options {
  /** Origins that are our own backend. Nothing is encrypted for any other origin. */
  origins: string[]
  /** `keyId:base64(SPKI)`. When set, the public key is not fetched from the server. */
  pinnedKey?: string
}

interface ServerKey {
  keyId: string
  key: CryptoKey
}

const toBase64 = (data: ArrayBuffer | Uint8Array): string => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const utf8 = (text: string) => new TextEncoder().encode(text)

export function createEncryptedFetch(plainFetch: typeof fetch, options: Options): typeof fetch {
  const serverKeys = new Map<string, Promise<ServerKey>>()
  let session: Promise<{ key: CryptoKey; raw: ArrayBuffer }> | null = null
  let clockOffset = 0

  const importServerKey = async (keyId: string, spki: string): Promise<ServerKey> => ({
    keyId,
    key: await crypto.subtle.importKey('spki', fromBase64(spki), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, [
      'encrypt',
    ]),
  })

  const serverKey = (origin: string): Promise<ServerKey> => {
    let pending = serverKeys.get(origin)
    if (!pending) {
      pending = (async () => {
        if (options.pinnedKey) {
          const [keyId, spki] = options.pinnedKey.split(':')
          return importServerKey(keyId, spki)
        }
        const res = await plainFetch(`${origin}/api/crypto/public-key`, { cache: 'no-store' })
        if (!res.ok) throw new TypeError('Failed to fetch the encryption key')
        const body = (await res.json()) as { keyId: string; publicKey: string }
        return importServerKey(body.keyId, body.publicKey)
      })()
      // A failed fetch must not be remembered.
      pending.catch(() => serverKeys.delete(origin))
      serverKeys.set(origin, pending)
    }
    return pending
  }

  // One AES key per page load, held only in memory.
  const sessionKey = () => {
    session ??= (async () => {
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
      return { key, raw: await crypto.subtle.exportKey('raw', key) }
    })()
    return session
  }

  async function send(request: Request, url: URL, body: ArrayBuffer | null): Promise<{ res: Response; nonce: string }> {
    const [server, aes] = await Promise.all([serverKey(url.origin), sessionKey()])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const nonce = toBase64(iv)
    const ts = String(Date.now() + clockOffset)
    const originalType = request.headers.get('content-type') ?? ''
    const path = decodeURIComponent(url.pathname)

    const headers = new Headers(request.headers)
    headers.set('X-Enc', 'v1')
    headers.set(
      'X-Enc-Key',
      `${server.keyId}.${toBase64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, server.key, aes.raw))}`,
    )
    headers.set('X-Enc-Nonce', nonce)
    headers.set('X-Enc-Ts', ts)
    headers.set('X-Enc-Type', originalType)

    let sealed: ArrayBuffer | undefined
    if (body && body.byteLength > 0) {
      const additionalData = utf8(`req|${request.method}|${path}|${ts}|${originalType}`)
      sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, aes.key, body)
      headers.set('Content-Type', ENCRYPTED_TYPE)
    } else {
      headers.delete('Content-Type')
    }

    const res = await plainFetch(url.href, {
      method: request.method,
      headers,
      body: sealed,
      signal: request.signal,
      credentials: request.credentials,
      keepalive: request.keepalive,
      cache: 'no-store',
    })
    return { res, nonce }
  }

  async function open(res: Response, method: string, url: URL, nonce: string): Promise<Response> {
    const type = res.headers.get('content-type') ?? ''
    if (!type.startsWith(ENCRYPTED_TYPE)) {
      // A successful reply must be encrypted. Errors from a proxy or the middleware are not.
      if (res.ok && res.status !== 204) throw new TypeError('Failed to fetch: the reply was not encrypted')
      return res
    }
    const data = new Uint8Array(await res.arrayBuffer())
    const additionalData = utf8(`res|${method}|${decodeURIComponent(url.pathname)}|${res.status}|${nonce}`)
    const { key } = await sessionKey()
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.subarray(0, 12), additionalData },
      key,
      data.subarray(12),
    )
    const headers = new Headers(res.headers)
    headers.delete('content-length')
    const original = decodeURIComponent(type.split('orig=')[1] ?? '')
    if (original) headers.set('content-type', original)
    else headers.delete('content-type')
    return new Response(plain, { status: res.status, statusText: res.statusText, headers })
  }

  return async (input, init) => {
    const href = input instanceof Request ? input.url : String(input)
    const url = new URL(href, window.location.href)
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    const isWeb = url.protocol === 'http:' || url.protocol === 'https:'
    if (!isWeb || !options.origins.includes(url.origin) || mayBePlain(url, method)) {
      return plainFetch(input, init)
    }
    if (!globalThis.crypto?.subtle) {
      throw new Error('This browser cannot encrypt data here. Open the app over HTTPS.')
    }

    const request = new Request(input instanceof Request ? input : url.href, init)
    const body = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer()

    let { res, nonce } = await send(request, url, body)
    // The server refused before doing anything, so it is safe to correct and send once more.
    if ((res.status === 400 || res.status === 409) && !res.headers.get('content-type')?.startsWith(ENCRYPTED_TYPE)) {
      const problem = await res.clone().json().catch(() => null)
      const code: string | undefined = problem?.error?.code
      if (code === 'ENC_UNKNOWN_KEY' || code === 'ENC_STALE') {
        if (code === 'ENC_UNKNOWN_KEY') serverKeys.delete(url.origin)
        else clockOffset = problem.error.serverTime - Date.now()
        ;({ res, nonce } = await send(request, url, body))
      }
    }
    return open(res, request.method, url, nonce)
  }
}

export function installPayloadEncryption(): void {
  if (!PAYLOAD_ENCRYPTION_ENABLED) return
  const origins = [API_BASE, AUTH_API_BASE, JAVA_API_BASE, OUTBOUND_API_BASE, VOICEPRINT_API_BASE].map(
    (base) => new URL(base || '/', window.location.href).origin,
  )
  window.fetch = createEncryptedFetch(window.fetch.bind(window), {
    origins: [...new Set(origins)],
    pinnedKey: import.meta.env.VITE_PAYLOAD_PUBLIC_KEY || undefined,
  })
}
