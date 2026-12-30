import { useRef, useState } from 'react'
import { authFetch } from '@/lib/authFetch'
import { API_BASE } from '@/lib/constants'
import { useTranslation } from '@/i18n/LanguageHooks'

interface FeedbackModalProps {
  username: string
  email: string
  sessionId: string | null
  deviceId: string
  onClose: () => void
}

export function FeedbackModal({ username, email, sessionId, deviceId, onClose }: FeedbackModalProps) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    username,
    email,
    description: '',
  })
  const [image, setImage] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))
    if (e.target.name === 'description' && error === t('feedbackErrorDescription')) {
      setError(null)
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImage(e.target.files?.[0] ?? null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.description.trim()) {
      setError(t('feedbackErrorDescription'))
      return
    }
    if (!sessionId) {
      setError(t('feedbackErrorSession'))
      return
    }
    if (!image) {
      setError(t('feedbackErrorScreenshot'))
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const base = (API_BASE || '').replace(/\/+$/, '')
      const fd = new FormData()
      fd.append('username', form.username)
      fd.append('email', form.email)
      fd.append('session_id', sessionId)
      fd.append('device_id', deviceId)
      fd.append('description', form.description)
      fd.append('image', image)

      const res = await authFetch(`${base}/api/feedback`, { method: 'POST', body: fd })

      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        const msg =
          (body as { detail?: string; message?: string }).detail ||
          (body as { message?: string }).message ||
          `Request failed (${res.status})`
        throw new Error(msg)
      }

      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        {success ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <div className="grid size-14 place-items-center rounded-full bg-green-100">
              <svg
                className="size-7 text-green-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-base font-semibold text-gray-900">{t('feedbackSuccessTitle')}</p>
            <p className="text-sm text-gray-500">{t('feedbackSuccessMessage')}</p>
            <button
              type="button"
              data-testid="feedback-done-btn"
              onClick={onClose}
              className="mt-2 w-full rounded-xl bg-[var(--color-brand-900,#1a237e)] py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
            >
              {t('feedbackDone')}
            </button>
          </div>
        ) : (
          <>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">{t('feedbackModalTitle')}</h2>
              <button
                type="button"
                data-testid="feedback-close-btn"
                aria-label="Close"
                onClick={onClose}
                className="grid size-8 place-items-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <svg
                  className="size-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-gray-600" htmlFor="fb-username">
                  {t('feedbackNameLabel')}
                </label>
                <input
                  id="fb-username"
                  data-testid="feedback-username-input"
                  name="username"
                  type="text"
                  value={form.username}
                  onChange={handleChange}
                  required
                  className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none ring-0 focus:border-[var(--color-brand-900,#1a237e)] focus:ring-1 focus:ring-[var(--color-brand-900,#1a237e)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-gray-600" htmlFor="fb-email">
                  {t('feedbackEmailLabel')}
                </label>
                <input
                  id="fb-email"
                  data-testid="feedback-email-input"
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  required
                  className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none ring-0 focus:border-[var(--color-brand-900,#1a237e)] focus:ring-1 focus:ring-[var(--color-brand-900,#1a237e)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-gray-600" htmlFor="fb-description">
                  {t('feedbackDescriptionLabel')} <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="fb-description"
                  data-testid="feedback-description-textarea"
                  name="description"
                  rows={3}
                  value={form.description}
                  onChange={handleChange}
                  required
                  aria-required="true"
                  aria-invalid={error === t('feedbackErrorDescription')}
                  placeholder={t('feedbackDescriptionPlaceholder')}
                  className="resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none ring-0 focus:border-[var(--color-brand-900,#1a237e)] focus:ring-1 focus:ring-[var(--color-brand-900,#1a237e)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-gray-600">
                  {t('feedbackScreenshotLabel')} <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2.5 text-sm text-gray-500 transition-colors hover:border-gray-400 hover:bg-gray-50"
                >
                  <svg
                    className="size-4 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.5}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                  <span className="truncate">
                    {image ? image.name : t('feedbackAttachImage')}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  data-testid="feedback-screenshot-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>

              {error && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
              )}

              <button
                type="submit"
                data-testid="feedback-submit-btn"
                disabled={submitting}
                className="mt-1 w-full rounded-xl bg-[var(--color-brand-900,#1a237e)] py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {submitting ? t('feedbackSubmitting') : t('feedbackSubmitButton')}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
