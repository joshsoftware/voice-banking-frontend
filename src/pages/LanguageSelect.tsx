import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MobileContainer } from '@/components/ui/mobile-container'
import { ArrowLeftIcon } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { languagesForProfile, type LanguageId } from '@/i18n/languages'
import { isIndiaVoiceProfile } from '@/lib/constants'
import { useLanguage, useTranslation } from '@/i18n/LanguageHooks'
import { useAuth, canEnterListening } from '@/contexts/AuthContext'
import { authApi } from '@/lib/authApi'
import { getActiveCustomer } from '@/lib/customerData'


export default function LanguageSelect() {
  const navigate = useNavigate()
  const { setLanguage, language } = useLanguage()
  const { t } = useTranslation()
  const {
    mobileNumber,
    isNewUser,
    setPreferredLanguage,
    isVoiceprintRegistered,
    voiceRegistrationSkipped,
    user,
  } = useAuth()

  const languageOptions = useMemo(
    () => languagesForProfile(isIndiaVoiceProfile()),
    [],
  )
  const [selected, setSelected] = useState<LanguageId>(
    languageOptions.some((option) => option.id === language) ? language : 'en',
  )
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const selectedId = useMemo(() => selected, [selected])

  const handleContinue = async () => {
    // Persist language to backend (use the actual login phone with country code)
    if (mobileNumber) {
      setIsSaving(true)
      setError('')
      try {
        await authApi.setLanguage(mobileNumber, selected)
        // Update both i18n and auth contexts
        setLanguage(selected)
        setPreferredLanguage(selected)

        const customer = getActiveCustomer()
        const voiceOk = canEnterListening({
          isVoiceprintRegistered,
          voiceRegistrationSkipped,
          customerId: user?.customer_id || customer?.customer_id,
        })

        // First-time onboarding: new user who has not registered or skipped voice yet → voice registration.
        if (isNewUser && !voiceOk) {
          navigate('/voice-registration', { replace: true })
        } else {
          navigate('/listening', { replace: true })
        }
      } catch (err) {
        console.error('Failed to save language preference:', err)
        setError(err instanceof Error ? err.message : 'Failed to save language')
      } finally {
        setIsSaving(false)
      }
    } else {
      // No mobile number available (shouldn't happen) — just navigate with local state
      setLanguage(selected)
      setPreferredLanguage(selected)
      navigate('/listening', { replace: true })
    }
  }

  return (
    <MobileContainer gradient={false}>
      <div className="flex h-full min-h-screen flex-col bg-[var(--color-surface-app)] px-6 pb-10 pt-6 text-[var(--color-brand-900)] md:min-h-[var(--device-height)]">
        {/* Top bar — only show back button for returning users (not first-time) */}
        <div className="flex items-center justify-between">
          {!isNewUser ? (
            <button
              type="button"
              data-testid="language-back-btn"
              onClick={() => navigate('/home')}
              className="inline-flex items-center gap-2 text-base font-medium text-[var(--color-brand-900)] transition-opacity hover:opacity-80"
            >
              <ArrowLeftIcon className="text-[var(--color-brand-900)]" />
              <span>{t('back')}</span>
            </button>
          ) : (
            <div />
          )}
          <div />
        </div>

        {/* Title */}
        <div className="mx-auto w-full max-w-[360px] pt-8">
          <h1 className="text-center text-2xl font-bold">{t('selectLanguage')}</h1>

          {/* Language grid */}
          <div className="mt-7 grid grid-cols-2 gap-4">
            {languageOptions.map((opt) => {
              const isSelected = opt.id === selectedId
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`language-select-btn-${opt.id}`}
                  onClick={() => {
                    setSelected(opt.id)
                    setLanguage(opt.id)
                  }}
                  className={[
                    'relative flex h-[86px] flex-col items-center justify-center rounded-2xl border px-4 text-center transition-colors',
                    isSelected
                      ? 'border-[var(--color-brand-500)] bg-[rgba(32,114,178,0.08)]'
                      : 'border-gray-200 bg-white',
                  ].join(' ')}
                  aria-pressed={isSelected}
                >
                  {isSelected && (
                    <div className="absolute right-3 top-3 grid size-6 place-items-center rounded-full bg-[var(--color-brand-500)] text-white">
                      ✓
                    </div>
                  )}
                  <div className="text-base font-semibold leading-tight">{opt.label}</div>
                  <div className="mt-1 text-[11px] font-medium leading-4 text-gray-500">{opt.subtitle}</div>
                </button>
              )
            })}
          </div>

          {/* Error message */}
          {error && <p className="mt-3 text-center text-sm text-red-500">{error}</p>}
        </div>

        {/* Bottom action */}
        <div className="mt-auto pt-10 relative z-10">
          <Button
            type="button"
            data-testid="language-continue-btn"
            variant="primary"
            className="h-16 w-full rounded-full bg-[var(--color-brand-500)] text-white shadow-[var(--shadow-card)] hover:bg-[var(--color-brand-400)] relative z-10"
            onClick={handleContinue}
            disabled={isSaving}
          >
            {isSaving ? 'Saving...' : t('continue')}
          </Button>
        </div>
      </div>
    </MobileContainer>
  )
}

