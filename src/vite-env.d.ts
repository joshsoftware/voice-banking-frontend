/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  /** `true` encrypts request and response bodies; the backend must have PAYLOAD_ENCRYPTION on. */
  readonly VITE_PAYLOAD_ENCRYPTION?: string
  /** Optional `keyId:base64(SPKI)` to pin the server's public key. */
  readonly VITE_PAYLOAD_PUBLIC_KEY?: string
  readonly VITE_VOICEPRINT_API_BASE?: string
  readonly VITE_AUTH_API_BASE?: string
  readonly VITE_JAVA_API_BASE?: string
  readonly VITE_JAVA_BACKEND?: string
  /** `3` = images-only enrollment; `6` (default) = 2 images + 4 questions */
  readonly VITE_ENROLLMENT_TOTAL_STEPS?: '3' | '6'
  /** `true` to show Improve voice ID / follow-up enrollment UI */
  readonly VITE_ENABLE_VOICE_FOLLOWUP?: string
  /** `true` to turn off browser noiseSuppression on STT, enrollment, and verification mics */
  readonly VITE_DISABLE_BROWSER_NOISE_CANCELLATION?: string
  /** ms between uploads of the enrollment mic stream (250-2000, default 1500) */
  readonly VITE_RAWMIC_FLUSH_MS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
