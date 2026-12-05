import { OUTBOUND_API_BASE } from './constants'

export type RegisteredNumber = {
  mobile_number: string
  preferred_language: string
}

export type TestCallResult = {
  ok: boolean
  created: number
  considered: number
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${OUTBOUND_API_BASE}${path}`
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.detail || `Request failed (${response.status})`)
  }
  return response.json()
}

export const outboundApi = {
  /** Registered customers' mobile numbers, for the test-call picker. */
  async getRegisteredNumbers(): Promise<RegisteredNumber[]> {
    const data = await request<{ numbers: RegisteredNumber[] }>('/outbound/registered-numbers')
    return data.numbers
  },

  /** Dial one registered number right now with its real, current loan data. */
  async triggerTestCall(mobileNumber: string): Promise<TestCallResult> {
    return request<TestCallResult>('/outbound/test-call', {
      method: 'POST',
      body: JSON.stringify({ mobile_number: mobileNumber }),
    })
  },
}
