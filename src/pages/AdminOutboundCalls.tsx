import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdmin } from '@/contexts/AdminContext'
import { outboundApi } from '@/lib/outboundApi'
import type { RegisteredNumber } from '@/lib/outboundApi'
import { Button } from '@/components/ui/button'

type CallState = 'idle' | 'calling' | 'success' | 'error'

export default function AdminOutboundCalls() {
  const { isAdminAuthenticated, logout } = useAdmin()
  const navigate = useNavigate()
  const [numbers, setNumbers] = useState<RegisteredNumber[]>([])
  const [selected, setSelected] = useState('')
  const [manualNumber, setManualNumber] = useState('')
  const [loadingNumbers, setLoadingNumbers] = useState(true)
  const [state, setState] = useState<CallState>('idle')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!isAdminAuthenticated) {
      navigate('/admin/login')
    }
  }, [isAdminAuthenticated, navigate])

  useEffect(() => {
    outboundApi
      .getRegisteredNumbers()
      .then((list) => {
        setNumbers(list)
        if (list.length > 0) setSelected(list[0].mobile_number)
      })
      .catch(() => {
        // Picker is a convenience; the manual field still works without it.
      })
      .finally(() => setLoadingNumbers(false))
  }, [])

  const handleLogout = () => {
    logout()
    navigate('/admin/login')
  }

  const handleCall = async () => {
    const target = (manualNumber || selected).trim()
    if (!target) {
      setState('error')
      setMessage('Pick a registered number or type one in.')
      return
    }
    setState('calling')
    setMessage('')
    try {
      const result = await outboundApi.triggerTestCall(target)
      setState('success')
      setMessage(
        `Dialling now: ${result.created} loan${result.created === 1 ? '' : 's'} queued, ` +
          `${result.considered} call${result.considered === 1 ? '' : 's'} originated.`,
      )
    } catch (err) {
      setState('error')
      setMessage(err instanceof Error ? err.message : 'Failed to trigger the call.')
    }
  }

  return (
    <div className="min-h-screen bg-[var(--color-surface-bg)]">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-gradient-to-r from-[var(--color-brand-500)] via-[var(--color-brand-700)] to-[var(--color-brand-800)] px-4 py-4 shadow-lg backdrop-blur-lg sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">Outbound Call Testing</h1>
            <p className="text-xs text-white/70 sm:text-sm">Manually trigger an EMI reminder call</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              data-testid="admin-feedback-nav-btn"
              onClick={() => navigate('/admin/feedback')}
              className="bg-white/20 hover:bg-white/30 text-white border border-white/30 text-sm"
              size="sm"
            >
              Feedback
            </Button>
            <Button
              data-testid="admin-logout-btn"
              onClick={handleLogout}
              className="bg-white/20 hover:bg-white/30 text-white border border-white/30 text-sm"
              size="sm"
            >
              Logout
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-gradient-to-br from-[var(--color-brand-900)]/50 to-[var(--color-brand-800)]/50 p-6 backdrop-blur-sm border border-white/10">
          <p className="mb-5 text-sm text-white/70">
            Dials the number right now with its real, current loan data from the bank — skips the
            normal 1-2 day reminder window, so you don't have to wait for a due date to test the call.
          </p>

          <label className="mb-2 block text-sm font-medium text-white/80">
            Registered number
          </label>
          <select
            data-testid="outbound-number-select"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            disabled={loadingNumbers || numbers.length === 0}
            className="mb-4 w-full rounded-lg bg-[var(--color-brand-900)]/60 border border-white/20 px-3 py-2.5 text-white outline-none focus:border-[var(--color-brand-400)] disabled:opacity-50"
          >
            {numbers.length === 0 ? (
              <option>{loadingNumbers ? 'Loading…' : 'No registered numbers found'}</option>
            ) : (
              numbers.map((n) => (
                <option key={n.mobile_number} value={n.mobile_number} className="text-black">
                  {n.mobile_number} ({n.preferred_language})
                </option>
              ))
            )}
          </select>

          <label className="mb-2 block text-sm font-medium text-white/80">
            Or enter a number manually
          </label>
          <input
            data-testid="outbound-manual-number"
            type="tel"
            placeholder="9876543210"
            value={manualNumber}
            onChange={(e) => setManualNumber(e.target.value)}
            className="mb-6 w-full rounded-lg bg-[var(--color-brand-900)]/40 border border-white/20 px-3 py-2.5 text-white placeholder:text-white/40 outline-none focus:border-[var(--color-brand-400)]"
          />

          <Button
            data-testid="outbound-trigger-call-btn"
            onClick={handleCall}
            disabled={state === 'calling'}
            size="lg"
            className="w-full"
          >
            {state === 'calling' ? 'Dialling…' : 'Give Call Now'}
          </Button>

          {message && (
            <div
              className={`mt-4 rounded-lg p-3 text-sm ${
                state === 'error'
                  ? 'bg-red-500/20 border border-red-500/30 text-red-200'
                  : 'bg-green-500/20 border border-green-500/30 text-green-200'
              }`}
            >
              {message}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
