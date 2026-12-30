import { adminFetch } from './adminApi'
import { OUTBOUND_API_BASE } from './constants'

export type RegisteredNumber = {
  mobile_number: string
  preferred_language: string
}

export type TestCallResult = {
  ok: boolean
  created: number
  considered: number
  /** What became of the call: answered, completed, no_answer, failed, busy, skipped. */
  status?: string | null
  reason?: string | null
}

export type CallOutcome = { ok: boolean; message: string }

export function describeTestCall(result: TestCallResult): CallOutcome {
  if (result.considered === 0) {
    return { ok: false, message: 'No call placed: there is no upcoming unpaid EMI for this number.' }
  }
  const reason = result.reason ? ` (${result.reason})` : ''
  switch (result.status) {
    case 'no_answer':
      return { ok: false, message: `The call was not answered or did not connect${reason}.` }
    case 'busy':
    case 'failed':
      return { ok: false, message: `The call failed${reason}.` }
    case 'skipped':
      return { ok: false, message: `No call placed${reason}.` }
    default:
      return { ok: true, message: 'The call was answered. The EMI reminder is being played.' }
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${OUTBOUND_API_BASE}${path}`
  const response = await adminFetch(url, {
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
