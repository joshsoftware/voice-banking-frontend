import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslation } from '@/i18n/LanguageHooks'
import { authApi } from '@/lib/authApi'

interface StepUpDialogProps {
  onConfirmed: () => void
  onClose: () => void
}

/** Texts a fresh code and confirms it, before the Voice ID can be changed. */
export function StepUpDialog({ onConfirmed, onClose }: StepUpDialogProps) {
  const { t } = useTranslation()
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const sent = useRef(false)

  const send = () => {
    setError('')
    authApi
      .sendOtp(localStorage.getItem('voicebank.mobile_number') ?? '')
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to send OTP'))
  }

  useEffect(() => {
    // Once per opening, also under StrictMode's double effects.
    if (sent.current) return
    sent.current = true
    send()
  }, [])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')
    try {
      await authApi.stepUp(otp)
      onConfirmed()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-6" role="dialog" aria-modal="true">
      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 text-center text-gray-900">
        <h2 className="text-lg font-semibold">{t('verifyOtp')}</h2>
        <p className="text-sm text-gray-600">{t('enterOtpInstruction')}</p>
        <input
          data-testid="step-up-otp"
          aria-label={t('enterOtpLabel')}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="h-12 w-full rounded-xl border border-gray-300 text-center text-2xl tracking-[0.4em] outline-none"
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="button" onClick={send} className="text-sm font-semibold underline">
          {t('resendOtp')}
        </button>
        <div className="flex gap-3">
          <Button type="button" variant="ghost" className="flex-1" onClick={onClose}>
            {t('back')}
          </Button>
          <Button type="submit" className="flex-1 border border-gray-300" disabled={isLoading || otp.length < 6}>
            {t('continue')}
          </Button>
        </div>
      </form>
    </div>
  )
}
