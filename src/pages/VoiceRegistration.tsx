import { StepUpDialog } from '@/components/voice-registration/StepUpDialog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MobileContainer } from '@/components/ui/mobile-container'
import { MicIcon, VolumeIcon } from '@/components/ui/icons'
import { Button } from '@/components/ui/button'
import { Waveform } from '@/components/ui/waveform'
import { ImageDescribeSheet, type ImageDescribeSheetState } from '@/components/voice-registration/ImageDescribeSheet'
import { VoiceRegistrationSuccess } from '@/components/voice-registration/VoiceRegistrationSuccess'
import { useMicLevel } from '@/hooks/useMicLevel'
import {
  API_BASE,
  ENROLLMENT_IMAGE_COUNT,
  ENROLLMENT_QUESTION_COUNT,
  ENROLLMENT_TOTAL_STEPS,
  micAudioConstraint,
  VOICEPRINT_API_BASE,
  isIndiaVoiceProfile,
} from '@/lib/constants'
import {
  ensureSpeechVoicesLoaded,
  getImageAudioUrl,
  isAudioPlaying,
  isLanguageSupported,
  playAudioUrl,
  speakText,
  stopSpeech,
} from '@/lib/speech'
import {
  pickRandomRegistrationImages,
  type VoiceRegistrationImageItem,
} from '@/data/voiceRegistrationImages'
import {
  pickRegistrationQuestions,
  type VoiceRegistrationQuestion,
} from '@/data/voiceRegistrationQuestions'
import { useLanguage, useTranslation } from '@/i18n/LanguageHooks'
import type { LanguageId } from '@/i18n/languages'
import { allowVoiceSkip, disallowVoiceSkip, getActiveCustomer, markVoiceRegistered } from '@/lib/customerData'
import { useAuth } from '@/contexts/AuthContext'
import { getDeviceId } from '@/lib/device'
import { isRawMicEnabled, setRawCaptureTarget } from '@/lib/rawMic'
import { fetchWithOfferRetry } from '@/lib/webrtcOfferRetry'

type Phase = 'consent' | 'imageChallenge' | 'success'
// Two long picture descriptions anchor the voiceprint; four short answers match real in-call turns.
type RegistrationStep =
  | { kind: 'image'; image: VoiceRegistrationImageItem }
  | { kind: 'question'; question: VoiceRegistrationQuestion }
const IMAGE_RECORD_SECONDS = 15
const QUESTION_RECORD_SECONDS = 8
const recordSecondsFor = (step: RegistrationStep | undefined) =>
  step?.kind === 'question' ? QUESTION_RECORD_SECONDS : IMAGE_RECORD_SECONDS
const FALLBACK_ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
const NO_VOICE_WARNING_DELAY_MS = 2500
const normalizeBase = (url: string) => url.replace(/\/+$/, '')
// Voice registration must keep enrollment + WebRTC on the SAME backend host.
// If VOICEPRINT_API_BASE is configured, use it as primary to avoid cross-host session mismatch.
const getRegistrationBackendBase = () => normalizeBase(VOICEPRINT_API_BASE || API_BASE)
const getVoiceRtcBase = () => {
  const base = getRegistrationBackendBase()
  return isIndiaVoiceProfile() ? `${base}/in` : base
}

function stopMediaStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

export default function VoiceRegistration() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  // Follow-up session on a later day for an already-registered user: strengthens the existing voiceprint.
  const isFollowup = searchParams.get('mode') === 'followup'
  const [followupSessions, setFollowupSessions] = useState<{ current: number; total: number } | null>(null)
  const [followupRejected, setFollowupRejected] = useState(false)
  const { refreshActiveCustomer, skipVoiceRegistration, user } = useAuth()
  const { language } = useLanguage()
  const { t } = useTranslation()
  const activeCustomer = getActiveCustomer() || (user ?? null)
  const [phase, setPhase] = useState<Phase>('consent')
  const [consent, setConsent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [enrollmentSessionId, setEnrollmentSessionId] = useState<string | null>(null)
  const [rtcSessionId, setRtcSessionId] = useState<string | null>(null)
  const [micStream, setMicStream] = useState<MediaStream | null>(null)
  const [micError, setMicError] = useState<string | null>(null)
  const [needsStepUp, setNeedsStepUp] = useState(false)
  const [submitLoading, setSubmitLoading] = useState(false)
  const [enrollError, setEnrollError] = useState<string | null>(null)
  const [isRtcReady, setIsRtcReady] = useState(false)
  const [audioSupportMessage, setAudioSupportMessage] = useState<string | null>(null)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [showAudioFailedPopup, setShowAudioFailedPopup] = useState(false)
  const [isPlayingAudio, setIsPlayingAudio] = useState(false)

  const pcRef = useRef<RTCPeerConnection | null>(null)
  const pcIdRef = useRef<string | null>(null)
  const enrollmentSessionIdRef = useRef<string | null>(null)
  const rtcSessionIdRef = useRef<string | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const connectingRtcRef = useRef(false)
  const negotiatingRef = useRef(false)
  const hasNegotiatedRef = useRef(false)
  const imageFinalizeLockRef = useRef(false)
  const sessionStepsRef = useRef<RegistrationStep[]>([])

  const [sessionSteps, setSessionSteps] = useState<RegistrationStep[]>([])
  const [stepIndex, setStepIndex] = useState(0)
  const [sheetState, setSheetState] = useState<ImageDescribeSheetState>('micIdle')
  const [countdown, setCountdown] = useState(3)
  const [recordProgress, setRecordProgress] = useState(0)
  const [showNoVoiceDetected, setShowNoVoiceDetected] = useState(false)
  const countdownToRecordingRef = useRef(false)
  const speechDetectedDuringRecordingRef = useRef(false)

  const micActiveImage = useMicLevel(
    phase === 'imageChallenge' && sheetState === 'recording' ? micStream : null
  )

  // Consent was already given at the first enrollment, so follow-up sessions don't ask again.
  const canStart = useMemo(() => (consent || isFollowup) && !loading, [consent, isFollowup, loading])

  useEffect(() => {
    micStreamRef.current = micStream
  }, [micStream])

  useEffect(() => {
    enrollmentSessionIdRef.current = enrollmentSessionId
  }, [enrollmentSessionId])

  useEffect(() => {
    rtcSessionIdRef.current = rtcSessionId
  }, [rtcSessionId])

  const notifyBackendSessionCleanup = useCallback(() => {
    const sid = rtcSessionIdRef.current
    const enrollSid = enrollmentSessionIdRef.current
    const backendBase = getRegistrationBackendBase()
    const token = localStorage.getItem('voicebank.access_token')
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    if (enrollSid) {
      fetch(`${backendBase}/enrollment/${enrollSid}/cancel`, {
        method: 'POST',
        headers,
        keepalive: true,
      }).catch((e) => console.debug('Failed to notify enrollment cancel:', e))
    }
    if (sid) {
      fetch(`${getVoiceRtcBase()}/sessions/${sid}`, {
        method: 'DELETE',
        headers,
        keepalive: true,
      }).catch((e) => console.debug('Failed to notify session delete:', e))
    }
  }, [])

  const disconnectRtc = useCallback(() => {
    setRawCaptureTarget(null)
    notifyBackendSessionCleanup()
    stopMediaStream(micStreamRef.current)
    micStreamRef.current = null
    setMicStream(null)
    if (pcRef.current) {
      pcRef.current.close()
      pcRef.current = null
    }
    pcIdRef.current = null
    hasNegotiatedRef.current = false
    negotiatingRef.current = false
    setIsRtcReady(false)
  }, [notifyBackendSessionCleanup])

  useEffect(() => {
    return () => {
      disconnectRtc()
      stopSpeech()
    }
  }, [disconnectRtc])

  useEffect(() => {
    if (!audioSupportMessage) return
    const id = window.setTimeout(() => setAudioSupportMessage(null), 3200)
    return () => window.clearTimeout(id)
  }, [audioSupportMessage])

  const waitForIceGathering = useCallback((pc: RTCPeerConnection) => {
    if (pc.iceGatheringState === 'complete') return Promise.resolve()
    return new Promise<void>((resolve) => {
      let tid: ReturnType<typeof setTimeout>
      const cleanup = () => {
        clearTimeout(tid)
        pc.removeEventListener('icegatheringstatechange', onStateChange)
      }
      const onStateChange = () => {
        if (pc.iceGatheringState === 'complete') {
          cleanup()
          resolve()
        }
      }
      pc.addEventListener('icegatheringstatechange', onStateChange)
      tid = window.setTimeout(() => {
        cleanup()
        resolve()
      }, 8000)
      if (pc.iceGatheringState === 'complete') {
        cleanup()
        resolve()
      }
    })
  }, [])

  const negotiate = useCallback(async () => {
    const pc = pcRef.current
    const sid = rtcSessionIdRef.current
    const enrollmentSid = enrollmentSessionIdRef.current
    const backendBase = getVoiceRtcBase()
    if (!pc || !sid) return

    if (hasNegotiatedRef.current) return
    if (negotiatingRef.current) return
    if (pc.signalingState !== 'stable') return

    negotiatingRef.current = true
    try {
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await waitForIceGathering(pc)
      const accessToken = localStorage.getItem('voicebank.access_token')
      const offerRes = await fetchWithOfferRetry(
        `${backendBase}/sessions/${sid}/api/offer`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            sdp: pc.localDescription?.sdp,
            type: pc.localDescription?.type,
            pc_id: pcIdRef.current,
            config: { data_channel_enabled: true },
            request_data: enrollmentSid
              ? {
                  enrollment_session_id: enrollmentSid,
                  session_id: enrollmentSid,
                  device_id: getDeviceId(),
                  customer_id: activeCustomer?.voice_customer_id ?? activeCustomer?.customer_id,
                  base_customer_id: activeCustomer?.base_customer_id ?? activeCustomer?.customer_id,
                  auth_session_id: localStorage.getItem('voicebank.auth_session_id') ?? '',
                }
              : undefined,
          }),
        },
        { maxAttempts: 4 },
      )
      const answer = await offerRes.json()
      if (answer.pc_id || answer.pcId) {
        pcIdRef.current = answer.pc_id || answer.pcId
      }
      if ((pc.signalingState as string) === 'closed') return
      await pc.setRemoteDescription(new RTCSessionDescription(answer))
      hasNegotiatedRef.current = true
    } finally {
      negotiatingRef.current = false
    }
  }, [waitForIceGathering])

  const startEnrollmentRealtime = useCallback(async () => {
    if (connectingRtcRef.current) return
    if (pcRef.current && enrollmentSessionIdRef.current && rtcSessionIdRef.current) return
    connectingRtcRef.current = true
    setMicError(null)
    try {
      const backendBase = getRegistrationBackendBase()
      const startPayload = {
        customer_id: activeCustomer?.voice_customer_id ?? activeCustomer?.customer_id ?? 'test-user',
        device_id: getDeviceId(),
        customer_name: activeCustomer?.name ?? '',
        total_steps: sessionStepsRef.current.length || ENROLLMENT_TOTAL_STEPS,
        mode: isFollowup ? 'followup' : 'initial',
      }
      // Support both backend mounting styles:
      // 1) <base>/start
      // 2) <base>/enrollment/start
      const startCandidates = [`${backendBase}/start`, `${backendBase}/enrollment/start`]
      let startEnrollmentPayload: { session_id?: string; status?: string; [k: string]: unknown } | null = null
      let startEnrollmentError: string | null = null
      const registrationToken = localStorage.getItem('voicebank.access_token')
      for (const url of startCandidates) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            ...(registrationToken ? { 'Authorization': `Bearer ${registrationToken}` } : {})
          },
          body: JSON.stringify(startPayload),
        })
        if (res.ok) {
          const payload = (await res.json().catch(() => ({}))) as {
            session_id?: string
            status?: string
            sessionId?: string
            iceConfig?: unknown
          }
          // Avoid accidentally accepting WebRTC `/start` response.
          const looksLikeEnrollmentStart =
            payload.status === 'started' ||
            (typeof payload.session_id === 'string' && !payload.sessionId && !payload.iceConfig)

          if (looksLikeEnrollmentStart) {
            startEnrollmentPayload = payload
            break
          }

          startEnrollmentError =
            'Received WebRTC /start response while expecting enrollment session start.'
          continue
        }
        const err = await res.json().catch(() => ({}))
        const detail = (err as { detail?: string }).detail
        if (res.status === 403 && detail === 'STEP_UP_REQUIRED') {
          setNeedsStepUp(true)
          throw new Error(t('enterOtpInstruction'))
        }
        if (res.status === 400 && detail?.toLowerCase().includes('already registered')) {
          // User is already enrolled but was routed here due to stale state.
          // Mark as registered and redirect to the listening page.
          if (activeCustomer?.customer_id) {
            markVoiceRegistered(activeCustomer.customer_id)
          }
          refreshActiveCustomer()
          navigate('/listening', { replace: true })
          return
        }
        if (res.status !== 404) {
          throw new Error(detail || `Enrollment start failed (${res.status})`)
        }
        // Keep last 404 detail so user sees whether it is path-missing vs session issue.
        if (detail) {
          startEnrollmentError = detail
        }
      }
      if (!startEnrollmentPayload) {
        const hint =
          startEnrollmentError ?? 'Enrollment start endpoint not found. Checked /start and /enrollment/start.'
        throw new Error(hint)
      }
      const enrollmentId = startEnrollmentPayload.session_id
      if (!enrollmentId) {
        throw new Error('Enrollment start succeeded but no session_id was returned.')
      }
      setEnrollmentSessionId(enrollmentId)
      enrollmentSessionIdRef.current = enrollmentId

      const rtcAccessToken = localStorage.getItem('voicebank.access_token')
      const voiceRtcBase = getVoiceRtcBase()
      const startRtc = await fetch(`${voiceRtcBase}/start`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(rtcAccessToken ? { 'Authorization': `Bearer ${rtcAccessToken}` } : {})
        },
        body: JSON.stringify({
          session_id: enrollmentId,
          device_id: getDeviceId(),
          customer_id: activeCustomer?.voice_customer_id ?? activeCustomer?.customer_id,
          base_customer_id: activeCustomer?.base_customer_id ?? activeCustomer?.customer_id,
          auth_session_id: localStorage.getItem('voicebank.auth_session_id') ?? '',
        }),
      })
      if (!startRtc.ok) throw new Error(`/start failed: ${startRtc.status}`)
      const rtc = await startRtc.json()
      const sid: string = rtc.sessionId
      const iceServers: RTCIceServer[] = rtc.iceConfig?.iceServers?.length
        ? rtc.iceConfig.iceServers
        : FALLBACK_ICE_SERVERS
      setRtcSessionId(sid)
      rtcSessionIdRef.current = sid
      setRawCaptureTarget(isRawMicEnabled() ? `${voiceRtcBase}/sessions/${sid}/raw-capture` : null)

      const pc = new RTCPeerConnection({ iceServers })
      pcRef.current = pc

      let stream: MediaStream
      try {
        // stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream = await navigator.mediaDevices.getUserMedia({ audio: micAudioConstraint() })
        const track = stream.getAudioTracks()[0]
        if (track) {
          console.log('[enrollment] mic settings', track.getSettings())
        }
      } catch (mediaError) {
        // Handle getUserMedia specific errors
        if (mediaError instanceof DOMException) {
          if (mediaError.name === 'NotAllowedError') {
            throw new Error(t('micPermissionDenied') + '. ' + t('micPermissionInstructions'))
          } else if (mediaError.name === 'NotFoundError') {
            throw new Error(t('micNotFound'))
          } else {
            throw new Error(t('micAccessError'))
          }
        }
        throw new Error(t('micAccessError'))
      }
      micStreamRef.current = stream
      setMicStream(stream)
      stream.getTracks().forEach((t) => pc.addTrack(t, stream))

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') setIsRtcReady(true)
        if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
          setIsRtcReady(false)
        }
      }

      pc.onnegotiationneeded = () => {
        void negotiate().catch((e) => setMicError(e instanceof Error ? e.message : 'Negotiation failed'))
      }
      // negotiate() runs from onnegotiationneeded after addTrack — do not call manually.
    } catch (e) {
      disconnectRtc()
      setMicError(e instanceof Error ? e.message : 'Could not initialize voice enrollment.')
      throw e
    } finally {
      connectingRtcRef.current = false
    }
  }, [disconnectRtc, negotiate, isFollowup, t])

  useEffect(() => {
    if (phase !== 'imageChallenge') return
    stopSpeech()
    setIsPlayingAudio(false)
    setSheetState('micIdle')
    setCountdown(3)
    setRecordProgress(0)
    setShowNoVoiceDetected(false)
    speechDetectedDuringRecordingRef.current = false
    imageFinalizeLockRef.current = false
    countdownToRecordingRef.current = false
  }, [stepIndex, phase])

  // Tells the backend this step's recording starts now, so its buffer drops earlier audio
  // (e.g. the question being read aloud). Non-fatal: the backend falls back to its old window.
  const beginBackendStep = useCallback(async (stepNumber: number) => {
    const sid = enrollmentSessionIdRef.current
    if (!sid) return
    const accessToken = localStorage.getItem('voicebank.access_token')
    try {
      const res = await fetch(
        `${getRegistrationBackendBase()}/enrollment/${encodeURIComponent(sid)}/begin-step`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({ step_index: stepNumber }),
        },
      )
      if (!res.ok) console.warn('Enrollment begin-step failed:', res.status)
    } catch (e) {
      console.warn('Enrollment begin-step error:', e)
    }
  }, [])

  useEffect(() => {
    if (sheetState !== 'countdown' || countdown > 0) return
    if (countdownToRecordingRef.current) return
    countdownToRecordingRef.current = true
    void (async () => {
      try {
        if (!pcRef.current || !micStreamRef.current) {
          await startEnrollmentRealtime()
        }
        stopSpeech()
        setIsPlayingAudio(false)
        await beginBackendStep(stepIndex + 1)
        setRecordProgress(0)
        setShowNoVoiceDetected(false)
        speechDetectedDuringRecordingRef.current = false
        imageFinalizeLockRef.current = false
        setSheetState('recording')
      } catch {
        setSheetState('micIdle')
        setCountdown(3)
        countdownToRecordingRef.current = false
      }
    })()
  }, [sheetState, countdown, startEnrollmentRealtime, beginBackendStep, stepIndex])

  useEffect(() => {
    if (sheetState !== 'countdown' || countdown <= 0) return
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [sheetState, countdown])

  useEffect(() => {
    if (sheetState !== 'recording') return
    if (micActiveImage) {
      speechDetectedDuringRecordingRef.current = true
      setShowNoVoiceDetected(false)
    }
  }, [sheetState, micActiveImage])

  useEffect(() => {
    if (sheetState !== 'recording') {
      setShowNoVoiceDetected(false)
      return
    }
    const id = window.setTimeout(() => {
      if (!speechDetectedDuringRecordingRef.current) {
        setShowNoVoiceDetected(true)
      }
    }, NO_VOICE_WARNING_DELAY_MS)
    return () => window.clearTimeout(id)
  }, [sheetState])

  const currentStep = sessionSteps[stepIndex]
  const currentRecordSeconds = recordSecondsFor(currentStep)

  useEffect(() => {
    if (sheetState !== 'recording') return
    const id = window.setInterval(() => {
      setRecordProgress((p) => {
        if (p >= 100) return 100
        const n = p + 1
        if (n >= 100 && !imageFinalizeLockRef.current) {
          imageFinalizeLockRef.current = true
          if (!speechDetectedDuringRecordingRef.current) {
            setShowAudioFailedPopup(true)
            setSheetState('micIdle')
            setCountdown(3)
            countdownToRecordingRef.current = false
            return 0
          }
          setSheetState('review')
        }
        return n
      })
    }, (currentRecordSeconds * 1000) / 100) // 100 ticks per recording (15s picture, 8s answer)
    return () => clearInterval(id)
  }, [sheetState, t, currentRecordSeconds])

  const leaveFollowup = () => {
    disconnectRtc()
    stopSpeech()
    navigate('/listening', { replace: true })
  }

  const skipForNow = async () => {
    if (isFollowup) {
      leaveFollowup()
      return
    }
    try {
      await skipVoiceRegistration()
    } catch (err) {
      // Fall back to local skip so the user is not trapped if the API is briefly down.
      console.error('Failed to persist voice skip:', err)
      const customerId = activeCustomer?.customer_id || user?.customer_id
      if (customerId) {
        allowVoiceSkip(customerId)
      }
    }
    disconnectRtc()
    stopSpeech()
    refreshActiveCustomer()
    navigate('/listening', { replace: true })
  }

  const cancelRegistration = async () => {
    if (isFollowup) {
      setShowCancelConfirm(false)
      leaveFollowup()
      return
    }
    disconnectRtc()
    stopSpeech()
    setShowCancelConfirm(false)
    setEnrollmentSessionId(null)
    setRtcSessionId(null)
    enrollmentSessionIdRef.current = null
    rtcSessionIdRef.current = null
    sessionStepsRef.current = []
    setSessionSteps([])
    setStepIndex(0)
    setSheetState('micIdle')
    setCountdown(3)
    setRecordProgress(0)
    setShowNoVoiceDetected(false)
    setEnrollError(null)
    setMicError(null)
    setAudioSupportMessage(null)
    countdownToRecordingRef.current = false
    imageFinalizeLockRef.current = false
    speechDetectedDuringRecordingRef.current = false
    try {
      await skipVoiceRegistration()
    } catch (err) {
      console.error('Failed to persist voice skip on cancel:', err)
      const customerId = activeCustomer?.customer_id || user?.customer_id
      if (customerId) {
        allowVoiceSkip(customerId)
      }
    }
    refreshActiveCustomer()
    navigate('/listening', { replace: true })
  }

  const activeCustomerId = activeCustomer?.customer_id
  const beginImageChallenge = useCallback(() => {
    const steps: RegistrationStep[] = [
      ...pickRandomRegistrationImages(ENROLLMENT_IMAGE_COUNT, activeCustomerId).map(
        (image): RegistrationStep => ({ kind: 'image', image }),
      ),
      ...pickRegistrationQuestions(ENROLLMENT_QUESTION_COUNT, activeCustomerId).map(
        (question): RegistrationStep => ({ kind: 'question', question }),
      ),
    ]
    sessionStepsRef.current = steps
    setSessionSteps(steps)
    stopSpeech()
    setStepIndex(0)
    setSheetState('micIdle')
    setCountdown(3)
    setRecordProgress(0)
    setShowNoVoiceDetected(false)
    countdownToRecordingRef.current = false
    setEnrollError(null)
    setPhase('imageChallenge')
  }, [activeCustomerId])

  const goToImageChallenge = () => {
    beginImageChallenge()
  }

  async function handleStartRegistration() {
    if (!canStart) return
    setLoading(true)
    setMicError(null)
    try {
      // Test microphone access early to provide immediate feedback
      // const testStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const testStream = await navigator.mediaDevices.getUserMedia({ audio: micAudioConstraint() })
      // Stop the test stream immediately since we just wanted to check permission
      stopMediaStream(testStream)
      beginImageChallenge()
    } catch (e) {
      if (e instanceof DOMException) {
        if (e.name === 'NotAllowedError') {
          setMicError(t('micPermissionDenied') + '. ' + t('micPermissionInstructions'))
        } else if (e.name === 'NotFoundError') {
          setMicError(t('micNotFound'))
        } else {
          setMicError(t('micAccessError'))
        }
      } else {
        setMicError(t('micAccessError'))
      }
    } finally {
      setLoading(false)
    }
  }

  const speakLocalized = async (texts: Record<LanguageId, string>) => {
    try {
      await ensureSpeechVoicesLoaded()
      if (language !== 'en' && !isLanguageSupported(language)) {
        setAudioSupportMessage(t('voiceRegistrationAudioLanguageUnsupported'))
        speakText(texts.en, 'en', () => setIsPlayingAudio(false))
        return
      }
      speakText(texts[language] || texts.en, language, () => setIsPlayingAudio(false))
    } catch {
      setIsPlayingAudio(false)
    }
  }

  const playStepPrompt = async () => {
    const step = sessionSteps[stepIndex]
    if (!step) return

    if (isPlayingAudio || isAudioPlaying()) {
      stopSpeech()
      setIsPlayingAudio(false)
      return
    }

    setAudioSupportMessage(null)
    setIsPlayingAudio(true)

    if (step.kind === 'question') {
      await speakLocalized(step.question.prompts)
      return
    }

    const item = step.image
    const audioUrl = getImageAudioUrl(item.id, language)
    playAudioUrl(
      audioUrl,
      () => {
        setIsPlayingAudio(false)
      },
      // Fallback to browser speech synthesis if static audio is unavailable
      () => speakLocalized(item.spokenDescriptions),
    )
  }

  const handleTapImageMic = () => {
    stopSpeech()
    setIsPlayingAudio(false)
    setEnrollError(null)
    setShowNoVoiceDetected(false)
    countdownToRecordingRef.current = false
    setCountdown(3)
    setSheetState('countdown')
  }

  const handleRerecord = () => {
    stopSpeech()
    setIsPlayingAudio(false)
    imageFinalizeLockRef.current = false
    setRecordProgress(0)
    setShowNoVoiceDetected(false)
    setShowAudioFailedPopup(false)
    setEnrollError(null)
    countdownToRecordingRef.current = false
    setSheetState('micIdle')
    setCountdown(3)
  }

  const handleImageSubmit = async () => {
    if (submitLoading) return
    if (!enrollmentSessionIdRef.current) {
      setEnrollError('Enrollment session is not active. Tap mic again to start.')
      return
    }
    stopSpeech()
    setIsPlayingAudio(false)
    setSubmitLoading(true)
    setEnrollError(null)
    try {
      const backendBase = getRegistrationBackendBase()
      const sid = encodeURIComponent(enrollmentSessionIdRef.current)
      const accessToken = localStorage.getItem('voicebank.access_token')
      const res = await fetch(`${backendBase}/enrollment/${sid}/submit-step`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          step_index: stepIndex + 1,
          step_kind: currentStep?.kind ?? 'image',
          capture_seconds: currentRecordSeconds,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        const detail = (err as { detail?: string }).detail
        console.warn('Enrollment submit-step failed:', detail || res.status)
        if (isFollowup && res.status === 400 && stepIndex >= sessionSteps.length - 1) {
          // The whole session didn't sound like the saved voiceprint; the backend discarded it.
          setFollowupRejected(true)
          return
        }
        setShowAudioFailedPopup(true)
        return
      }
      const data = await res.json()
      if (data.status === 'session_added') {
        setFollowupSessions({ current: data.sessions_completed, total: data.max_sessions })
      }
      if (data.status === 'enrolled' || data.status === 'session_added' || stepIndex >= sessionSteps.length - 1) {
        setEnrollError(null)  // Clear any previous errors on success
        setPhase('success')
      } else {
        setEnrollError(null)  // Clear errors when moving to next step
        setStepIndex((i) => i + 1)
      }
    } catch (e) {
      console.warn('Enrollment submit-step error:', e)
      setShowAudioFailedPopup(true)
    } finally {
      setSubmitLoading(false)
    }
  }

  async function handleStartBanking() {
    if (activeCustomer?.customer_id) {
      markVoiceRegistered(activeCustomer.customer_id)
      disallowVoiceSkip(activeCustomer.customer_id)
    }
    disconnectRtc()
    stopSpeech()
    refreshActiveCustomer()
    // Defer navigation to allow React state to update
    setTimeout(() => {
      navigate('/listening', { replace: true })
    }, 100)
  }

  const isQuestionStep = currentStep?.kind === 'question'

  return (
    <MobileContainer gradient={false}>
      <div
        className={`relative flex h-full min-h-screen flex-col overflow-hidden bg-[var(--color-surface-app)] text-[var(--color-brand-900)] md:h-[var(--device-height)] md:min-h-[var(--device-height)] ${
          phase === 'imageChallenge' ? 'pb-0' : 'px-5 pb-2 pt-4'
        }`}
      >
        {phase === 'success' && isFollowup ? (
          <div
            data-testid="voice-followup-success"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-5 pb-6 pt-6 text-center"
          >
            <div className="grid size-[68px] place-items-center rounded-full bg-[rgba(32,114,178,0.12)] text-3xl text-[var(--color-brand-500)]">
              ✓
            </div>
            <h1 className="text-2xl font-bold text-[var(--color-brand-900)]">{t('voiceFollowupSuccessTitle')}</h1>
            {followupSessions ? (
              <p className="text-sm text-[var(--color-text-muted-1)]">
                {t('voiceFollowupSuccessBody', followupSessions)}
              </p>
            ) : null}
            <Button
              type="button"
              onClick={leaveFollowup}
              className="mt-2 h-14 w-full max-w-[320px] rounded-full text-base font-semibold"
            >
              {t('voiceFollowupBackToBanking')}
            </Button>
          </div>
        ) : phase === 'success' ? (
          <div className="flex min-h-0 flex-1 flex-col px-5 pb-6 pt-6">
            <VoiceRegistrationSuccess
              onStartBanking={handleStartBanking}
              isSubmitting={submitLoading}
              error={enrollError}
            />
          </div>
        ) : phase === 'imageChallenge' ? (
          <div className="relative flex min-h-0 flex-1 flex-col px-5 pt-4">
            <button
              type="button"
              data-testid="voice-registration-cancel-btn"
              onClick={() => setShowCancelConfirm(true)}
              className="absolute left-5 top-4 z-10 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-[var(--color-brand-600)] shadow-[var(--shadow-mute)] transition-colors hover:bg-white"
            >
              {t('voiceRegistrationCancel')}
            </button>
            <div className="shrink-0 text-center">
              <h1 className="text-xl font-bold leading-snug text-[var(--color-brand-900)]">
                {t('voiceRegistrationSetupPrefix')}{' '}
              </h1>
              <h1 className="text-xl font-bold leading-snug text-[var(--color-brand-900)]">
                <span className="text-[var(--color-brand-500)]">
                  {t(isQuestionStep ? 'voiceRegistrationSetupHighlightQuestion' : 'voiceRegistrationSetupHighlight')}
                </span>
              </h1>
              <p className="mt-2 text-sm text-[var(--color-text-muted-2)]">
                {t(isQuestionStep ? 'voiceRegistrationAnswerInstruction' : 'voiceRegistrationSpeakDurationInstruction')}
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-muted-3)]">
                {t('voiceRegistrationStepXOfY', {
                  current: stepIndex + 1,
                  total: sessionSteps.length,
                })}
              </p>
            </div>

            <div className="relative mx-auto mt-4 flex min-h-0 w-full max-w-[320px] flex-1 flex-col pb-[220px]">
              <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-card)]">
                {currentStep?.kind === 'image' ? (
                  <img
                    src={currentStep.image.src}
                    alt=""
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                ) : null}
                {currentStep?.kind === 'question' ? (
                  <div
                    data-testid="voice-registration-question"
                    className="flex h-full w-full items-center justify-center px-6 py-16 text-center"
                  >
                    <p className="text-xl font-semibold leading-snug text-[var(--color-brand-900)] text-balance">
                      {currentStep.question.prompts[language] || currentStep.question.prompts.en}
                    </p>
                  </div>
                ) : null}
                <button
                  type="button"
                  data-testid="voice-registration-play-audio-btn"
                  aria-label={t(isQuestionStep ? 'voiceRegistrationPlayQuestion' : 'voiceRegistrationPlayImageDescription')}
                  onClick={() => void playStepPrompt()}
                  className={`absolute right-3 top-3 grid size-10 place-items-center rounded-full shadow-[var(--shadow-mute)] transition-all active:scale-95 ${
                    isPlayingAudio
                      ? 'bg-[var(--color-brand-500)] text-white shadow-md'
                      : 'bg-white text-[var(--color-brand-500)] hover:bg-slate-50'
                  }`}
                >
                  <VolumeIcon className="size-5" />
                </button>
                {audioSupportMessage ? (
                  <div className="absolute left-3 right-3 top-16 rounded-2xl bg-[var(--color-brand-900)]/92 px-4 py-3 text-center text-xs font-semibold leading-snug text-white shadow-lg">
                    {audioSupportMessage}
                  </div>
                ) : null}
              </div>
            </div>

            <ImageDescribeSheet
              state={sheetState}
              countdown={countdown}
              recordProgress={recordProgress}
              micActive={micActiveImage}
              noVoiceDetected={showNoVoiceDetected}
              onTapMic={handleTapImageMic}
              onRerecord={handleRerecord}
              onSubmit={() => void handleImageSubmit()}
              isSubmitting={submitLoading}
            />
            {micError || enrollError ? (
              <div className="mx-auto mt-3 max-w-[320px] rounded-xl bg-red-50 px-4 py-3 text-center">
                <p className="text-sm font-semibold leading-snug text-red-700">{micError || enrollError}</p>
              </div>
            ) : null}
            {!isRtcReady && enrollmentSessionId ? (
              <p className="mx-auto mt-1 max-w-[320px] text-center text-[11px] text-[var(--color-text-muted-2)]">
                {t('voiceRegistrationConnectingSession')}
              </p>
            ) : null}
          </div>
        ) : (
          <>
            <div className="mt-1 flex shrink-0 flex-col items-center px-1">
              <div className="grid size-[68px] place-items-center rounded-full bg-[rgba(32,114,178,0.12)] text-[var(--color-brand-500)]">
                <MicIcon className="h-10 w-10" />
              </div>
              <h1 className="mt-3 text-center text-2xl font-bold leading-snug tracking-tight text-[var(--color-brand-900)] text-balance">
                {t(isFollowup ? 'voiceFollowupIntroTitle' : 'voiceRegistrationEnableTitle')}
              </h1>
              <p className="mt-1.5 max-w-[340px] text-center text-sm font-medium leading-snug text-[var(--color-text-muted-1)] text-balance">
                {t(isFollowup ? 'voiceFollowupIntroSubtitle' : 'voiceRegistrationEnableSubtitle')}
              </p>
            </div>

            {phase === 'consent' ? (
              <div className="mx-auto mt-4 flex min-h-0 w-full max-w-[320px] flex-1 flex-col px-5">
                <div className="flex min-h-0 flex-1 flex-col rounded-2xl bg-white px-4 py-5 shadow-[var(--shadow-card)]">
                  <div className="flex min-h-0 flex-1 flex-col justify-evenly gap-4 text-[var(--color-brand-900)]">
                    <div className="flex gap-3">
                      <div className="grid size-7 shrink-0 place-items-center rounded-full bg-[rgba(32,114,178,0.1)] text-sm leading-none text-[var(--color-brand-500)]">
                        🛡
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold leading-snug text-[var(--color-brand-900)]">
                          {t('voiceRegistrationBenefitSecurityTitle')}
                        </div>
                        <p className="mt-0.5 text-xs leading-[1.35] text-[var(--color-text-muted-1)]">
                          {t('voiceRegistrationBenefitSecurityDesc')}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="grid size-7 shrink-0 place-items-center rounded-full bg-[rgba(32,114,178,0.1)] text-sm leading-none text-[var(--color-brand-500)]">
                        ⚡
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold leading-snug text-[var(--color-brand-900)]">
                          {t('voiceRegistrationBenefitQuickTitle')}
                        </div>
                        <p className="mt-0.5 text-xs leading-[1.35] text-[var(--color-text-muted-1)]">
                          {t('voiceRegistrationBenefitQuickDesc')}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="grid size-7 shrink-0 place-items-center rounded-full bg-[rgba(32,114,178,0.1)] text-sm leading-none text-[var(--color-brand-500)]">
                        ✓
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold leading-snug text-[var(--color-brand-900)]">
                          {t('voiceRegistrationBenefitStepsTitle', { count: ENROLLMENT_TOTAL_STEPS })}
                        </div>
                        <p className="mt-0.5 text-xs leading-[1.35] text-[var(--color-text-muted-1)]">
                          {ENROLLMENT_QUESTION_COUNT > 0
                            ? t('voiceRegistrationBenefitStepsDesc', {
                                images: ENROLLMENT_IMAGE_COUNT,
                                questions: ENROLLMENT_QUESTION_COUNT,
                              })
                            : t('voiceRegistrationBenefitStepsDescImagesOnly', {
                                images: ENROLLMENT_IMAGE_COUNT,
                              })}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mx-auto mt-4 flex min-h-0 w-full max-w-[320px] flex-1 flex-col px-5">
                <div className="flex min-h-0 flex-1 flex-col rounded-2xl bg-white px-4 py-5 shadow-[var(--shadow-card)]">
                  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4">
                    <div className="h-0.5 w-10 rounded-full bg-black/25" />
                    <p className="text-center text-sm font-semibold text-[var(--color-brand-500)]">{t('voiceRegistrationSpeaking')}</p>
                    <p className="max-w-[260px] text-center text-[10px] leading-tight text-[var(--color-text-muted-2)]">
                      {t('voiceRegistrationSpeakingHint')}
                    </p>
                    <Waveform active={false} className="origin-center scale-90" />
                  </div>
                </div>
              </div>
            )}

            {phase === 'consent' && !isFollowup ? (
              <label className="mx-auto mt-5 flex w-full max-w-[320px] shrink-0 items-start gap-3 px-5 text-xs leading-snug text-[var(--color-brand-900)]">
                <input
                  type="checkbox"
                  data-testid="voice-registration-consent-checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 rounded border-[#9bb0c7]"
                />
                <span className="text-pretty">
                  {t('voiceRegistrationConsentPrefix')} <strong>{t('voiceRegistrationConsentVoiceData')}</strong>{' '}
                  {t('voiceRegistrationConsentFor')} <strong>{t('voiceRegistrationConsentAuthentication')}</strong>.{' '}
                  {t('voiceRegistrationConsentRecordings')} <strong>{t('voiceRegistrationConsentSecurelyStored')}</strong>{' '}
                  {t('voiceRegistrationConsentVerificationOnly')}
                </span>
              </label>
            ) : null}

            <div className="mx-auto mt-5 w-full max-w-[320px] shrink-0 space-y-3 px-5 pb-1">
              {phase === 'consent' ? (
                <Button
                  type="button"
                  data-testid="voice-registration-start-btn"
                  onClick={handleStartRegistration}
                  disabled={!canStart}
                  className="h-14 w-full rounded-full text-base font-semibold disabled:bg-[#c8d4e2] disabled:text-white"
                >
                  {loading
                    ? t('voiceRegistrationStarting')
                    : t(isFollowup ? 'voiceFollowupStartCta' : 'voiceRegistrationStartCta')}
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={goToImageChallenge}
                  variant="primary"
                  className="h-14 w-full rounded-full text-base font-semibold"
                >
                  {t('voiceRegistrationContinueDescribe')}
                </Button>
              )}
              {phase === 'consent' && micError ? (
                <div className="rounded-xl bg-red-50 px-4 py-3 text-center">
                  <p className="text-sm font-semibold leading-snug text-red-700">{micError}</p>
                </div>
              ) : null}

              <button
                type="button"
                data-testid="voice-registration-skip-btn"
                onClick={skipForNow}
                className="w-full pb-0.5 text-center text-base font-medium text-[var(--color-text-muted-1)]"
              >
                {t(isFollowup ? 'voiceFollowupNotNow' : 'voiceRegistrationSkipForNow')}
              </button>
            </div>
          </>
        )}
        {followupRejected ? (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-6 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-followup-rejected-title"
          >
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
              <h2 id="voice-followup-rejected-title" className="text-lg font-bold text-[var(--color-brand-900)]">
                {t('voiceFollowupRejectedTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted-2)]">
                {t('voiceFollowupRejectedBody')}
              </p>
              <button
                type="button"
                data-testid="voice-followup-rejected-ok"
                onClick={leaveFollowup}
                className="mt-6 h-12 w-full rounded-full bg-[var(--color-brand-500)] text-sm font-semibold text-white shadow-md transition-colors hover:opacity-95"
              >
                {t('voiceFollowupBackToBanking')}
              </button>
            </div>
          </div>
        ) : null}
        {showAudioFailedPopup ? (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-6 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-registration-audio-failed-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) handleRerecord()
            }}
          >
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
              <h2
                id="voice-registration-audio-failed-title"
                className="text-lg font-bold text-[var(--color-brand-900)]"
              >
                {t('voiceRegistrationAudioFailedTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted-2)]">
                {t('voiceRegistrationAudioFailedMessage')}
              </p>
              <button
                type="button"
                data-testid="voice-registration-audio-failed-rerecord"
                onClick={handleRerecord}
                className="mt-6 h-12 w-full rounded-full bg-[var(--color-brand-500)] text-sm font-semibold text-white shadow-md transition-colors hover:opacity-95"
              >
                {t('voiceRegistrationRerecord')}
              </button>
            </div>
          </div>
        ) : null}
        {showCancelConfirm ? (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-6 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-registration-cancel-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCancelConfirm(false)
            }}
          >
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
              <h2 id="voice-registration-cancel-title" className="text-lg font-bold text-[var(--color-brand-900)]">
                {t('voiceRegistrationCancelConfirmTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted-2)]">
                {t('voiceRegistrationCancelConfirmMessage')}
              </p>
              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowCancelConfirm(false)}
                  className="h-12 flex-1 rounded-full bg-[var(--color-surface-app)] text-sm font-semibold text-[var(--color-brand-900)] transition-colors hover:bg-gray-200"
                >
                  {t('voiceRegistrationCancelConfirmContinue')}
                </button>
                <button
                  type="button"
                  onClick={cancelRegistration}
                  className="h-12 flex-1 rounded-full bg-red-600 text-sm font-semibold text-white shadow-md transition-colors hover:bg-red-700"
                >
                  {t('voiceRegistrationCancelConfirmQuit')}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {needsStepUp && (
        <StepUpDialog
          onClose={() => setNeedsStepUp(false)}
          onConfirmed={() => {
            // Tapping the mic again now starts the enrollment.
            setNeedsStepUp(false)
            setMicError(null)
          }}
        />
      )}
    </MobileContainer>
  )
}
