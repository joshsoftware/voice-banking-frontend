---
name: voice-banking-frontend
description: >
  Project map and conventions for voice-banking-frontend (React 19 + Vite + TypeScript + Tailwind 4 +
  TanStack Query + Pipecat WebRTC client). Use when adding pages, components, hooks, API clients in
  src/lib, contexts, i18n strings, PWA behaviour, or anything touching the voice session, microphone,
  OTP/auth flow, or the admin screens.
---

# voice-banking-frontend — Project Conventions

## Stack
React 19, Vite, TypeScript (strict, `tsc -b`), Tailwind CSS 4, React Router 7, TanStack Query 5,
`@pipecat-ai/client-react` + `small-webrtc-transport`, Vitest + Testing Library.

## Commands
`npm run dev` · `npm run build` (runs `generate-audio` first) · `npm run lint` · `npm test` (vitest run)

## Layout (actual)
| Path | Holds |
|---|---|
| `src/pages/` | Route screens (Welcome, LanguageSelect, OtpVerification, Home, Listening, VoiceRegistration, Profile, Admin*) |
| `src/components/{home,voice-registration,admin,pwa,ui}` | UI by area; shared primitives in `ui/` |
| `src/contexts/` | `AuthContext`, `AdminContext`, `VoiceSessionContext` |
| `src/hooks/` | `useSmallWebRTC`, `useMicLevel` (tests in `hooks/__tests__`) |
| `src/lib/` | API clients (`authApi`, `balanceApi`, `feedbackApi`, `voiceprintApi`, `outboundApi`), `httpClient`, WebRTC helpers (`customTransport`, `webrtcOfferRetry`, `rawMic*`) |
| `src/i18n/` | `LanguageProvider`, `translations.ts`, `languages.ts` |

## Rules
1. All network calls go through `src/lib/httpClient.ts` and a typed `*Api.ts`; components never call `fetch` directly.
2. Server state via TanStack Query (see `tanstack-services`, `query-client-setup`); session/auth state via the existing contexts. Do not introduce a new state library without asking.
3. Every user-visible string goes in `src/i18n/translations.ts` for every supported language; never hardcode.
4. Tokens: do not persist new secrets in `localStorage`; follow what `AuthContext` already does and flag deviations.
5. PII/financial values: display masked (see `bfsi-pii-field`); never `console.log` tokens, OTPs, account numbers or transcripts.
6. Microphone and WebRTC code must clean up on unmount (tracks stopped, connections closed, listeners removed). Cover with tests in `hooks/__tests__`.
7. Mobile-first PWA: test on narrow viewports; keep offline fallback (`public/offline.html`, `components/pwa`) working.
8. No `dangerouslySetInnerHTML`. Strict TS: no `any` without a comment.

## Imported skills (from joshsoftware/react-ai-skills)
They were written for a fuller BFSI starter (axios, Zustand, `src/features/*`). Here the real stack is
`httpClient` + contexts + `src/pages`. When a skill conflicts with this file, **this file wins**.
