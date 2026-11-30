# Implementation Plan: Mobile Map — Nearby Repair Garages

**Branch**: `feature/mobile-map-garage-nearby` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/023-mobile-map-garage-nearby/spec.md`

## Summary

Add a Map tab to the rider mobile app. The rider's position and nearby repair garages are rendered on an interactive map, with a garage list beneath it.

- **Backend (`apps/api`)** gains a read-only nearby-garage endpoint that calls Google Places API (New) Nearby Search, normalizes the result into a provider-neutral shape, caches it for 10 minutes, rate-limits per rider, and merges the project's own mechanic markers into the same response. The Places API key stays backend-only.
- **Mobile (`apps/mobile`)** gains the map library dependency, a Map tab route, a permission/location hook, and the map + bottom-sheet garage list UI built entirely on the existing design tokens.

The web console (`apps/web`) is not touched.

## Technical Context

**Language/Version**: TypeScript 6.0.3 (mobile), TypeScript/Next.js (API)

**Primary Dependencies**:
- `apps/api`: Next.js route handlers, Zod, PostgreSQL via `PostgresUnitOfWork`
- `apps/mobile`: Expo SDK 57.0.28, React Native 0.86.3, Expo Router 57, NativeWind 4.2.7, `expo-location` ~57.0.21 (already installed), `react-native-maps` 1.27.2 (**new**)

**Storage**: None for this feature. Garage results live in an in-process backend cache with a 10-minute TTL. Rider coordinates are never persisted. In-house mechanic markers are read from the existing `mechanic_profiles` table.

**Testing**:
- API: Vitest (unit + route tests) — `pnpm.cmd run test`
- Mobile: Node test runner (`.test.mts`) — `pnpm.cmd --dir apps/mobile run test`
- Typecheck/lint: `pnpm.cmd run typecheck`, `pnpm.cmd run typecheck:mobile`, `pnpm.cmd run lint:mobile`

**Target Platform**: Android (primary, native project committed). iOS supported through the same library's Apple Maps provider, but no iOS native project exists in this repo.

**Project Type**: Mobile app + backend API (monorepo, `apps/mobile` + `apps/api`)

**Performance Goals**:
- Map tab first paint within 2s of permission grant
- Garage list within 1.5s of the backend request (cache hit ~50ms)
- Backend p95 for a cache-miss provider call under 4s (provider timeout 3s)

**Constraints**:
- Provider request count must stay under a provider-side daily quota so cost stays flat
- The Places API key must never reach the mobile bundle
- Every new UI element must use existing design tokens and work in light + dark mode
- All mobile dependency installs go through `pnpm.cmd --dir apps/mobile add ...`

**Scale/Scope**: 1 backend endpoint, 1 mobile tab, ~1 new mobile screen + ~4 new mobile components, 0 database migrations.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Advisory output**: Not applicable — the feature is read-only place discovery, no AI or quote output. FR-022 forbids quote/payment creation.
- **Backend ownership**: Not applicable — no AI path. The provider adapter follows the existing `route-eta` pattern: backend-owned, provider-neutral interface, controlled error mapping.
- **Secret isolation**: PASS — FR-009. The Places API key lives only in backend env config. The Maps SDK key is a client key by Google's design, restricted by package name + signing fingerprint, and is never a secret. Verified by a dedicated grep gate.
- **Vietnamese behavior**: PASS — every rider-facing string in the mobile UI is Vietnamese; the backend returns provider-neutral data and Vietnamese error messages.
- **Dangerous override**: Not applicable — no diagnosis path.
- **Validated JSON**: PASS — FR-011. Provider responses are parsed with Zod before use; malformed payloads become a controlled response.
- **Safe fallback**: PASS — FR-007 / FR-020. Provider failure yields a designed "not configured" / "try again later" state, never a blank screen.
- **Backend scope**: PASS — one read-only endpoint. No new workflow, no new persistence, no migration.
- **Excluded scope**: PASS — FR-021 forbids web changes. No refunds, settlement, inventory, odometer reminders, live dispatch/tracking UI, chatbot/voice rewrites, or AI-initiated booking.
- **Workflow integrity**: PASS — the endpoint is read-only and does not touch service requests, assignments, quotes, or payments. Authentication and rider-role checks are enforced per request.
- **Required tests**: PASS — authorization (rider-only), provider failure mapping, cache/dedup, rate limit, radius/coord validation, and mobile permission-state tests are all in the task list.

**Complexity note**: The feature deliberately does NOT add a database table for garages. That keeps it out of migration scope and keeps results fresh. Trade-off: no offline/history access, which is out of scope anyway.

## Project Structure

### Documentation (this feature)

```text
specs/023-mobile-map-garage-nearby/
├── spec.md                       # User requirements (created above)
├── plan.md                       # This file
├── research.md                   # Phase 0: provider/pricing/library findings
├── data-model.md                 # Phase 1: entities + response shapes
├── quickstart.md                 # Phase 1: setup + verification steps
├── contracts/
│   └── nearby-garages.openapi.yaml
├── checklists/
│   └── requirements.md           # Spec quality checklist
└── tasks.md                      # Phase 2: task breakdown (4 tickets)
```

### Source Code

```text
apps/api/
├── app/api/v1/places/nearby/route.ts          # NEW thin route
├── src/features/places/
│   ├── places.types.ts                         # NEW response contracts
│   ├── places.schemas.ts                       # NEW Zod request/query schemas
│   ├── places.provider.ts                      # NEW provider-neutral interface + error type
│   ├── google-places.provider.ts               # NEW Google Places (New) adapter
│   ├── places.service.ts                       # NEW orchestration: cache + rate limit + merge
│   ├── places.cache.ts                         # NEW TTL cache with single-flight dedup
│   ├── places.route-handlers.ts                # NEW route orchestration
│   └── __tests__/
│       ├── google-places.provider.test.ts      # NEW
│       ├── places.service.test.ts              # NEW
│       └── places.routes.test.ts               # NEW
└── .env.example                                # MODIFIED: GOOGLE_PLACES_* vars

apps/mobile/
├── app.config.ts                               # MODIFIED: react-native-maps plugin + Google Maps key
├── app/rider/(tabs)/map.tsx                    # NEW Map tab screen
├── app/rider/(tabs)/_layout.tsx                # MODIFIED: add map tab (middle position)
├── src/lib/
│   ├── places-service.ts                       # NEW backend client wrapper
│   ├── map-permissions.ts                      # NEW permission state machine
│   └── map-directions.ts                       # NEW maps deep-link builder
├── src/hooks/
│   └── use-nearby-garages.ts                   # NEW data hook
├── src/components/map/
│   ├── map-permission-gate.tsx                 # NEW permission/guidance screen
│   ├── garage-map.tsx                          # NEW map surface + markers
│   ├── garage-sheet.tsx                        # NEW bottom sheet list
│   └── garage-card.tsx                         # NEW list entry card
├── .env.example                                # MODIFIED: EXPO_PUBLIC_GOOGLE_MAPS_API_KEY
└── src/lib/__tests__/
    ├── map-permissions.test.mts                # NEW
    ├── map-directions.test.mts                 # NEW
    └── places-service.test.mts                 # NEW
```

**Structure Decision**: The monorepo keeps three independent apps. This feature adds a self-contained vertical slice: one backend feature folder (`apps/api/src/features/places/`) mirroring the existing `route-eta` folder, and one mobile screen folder (`apps/mobile/app/rider/(tabs)/map.tsx`) with its components under `apps/mobile/src/components/map/`. `apps/web` is untouched — no nav entry, no API wrapper, no page.

## Design System (from `/ui-ux-pro-max`)

**Detected stack**: React Native (Expo) — the skill's `react-native` stack guidance applies.

**Style**: Minimalism & Swiss — clean, high-contrast, geometric, spacious. Dark mode supported.

**Applied rules**:
- **Maps → Map Text Alternative** (Critical): the map surface MUST have an accessible label and the list below is the text equivalent. → FR-024.
- **Maps → Symbology Not Color Alone** (High): each marker category MUST carry a distinct icon, not only a distinct color. → FR-025. CareOnRoad mechanic marker uses a wrench/shield icon in the brand color; garage marker uses a wrench icon in the accent color.
- **Maps → Cluster Dense Map Points** (Medium): the result count is capped so markers never overlap into an unreadable mass.
- **Navigation → Bottom nav ≤5**: violated by explicit owner decision (6 tabs). Recorded in Assumptions.
- **Native → Handle permissions**: check-then-request, never assume granted. → FR-004.
- **Lists → FlatList for long lists**: the garage list uses `FlatList`, not a `ScrollView` map, per the "ScrollView with map" anti-pattern.
- **Touch**: all interactive targets ≥44×44, press feedback via scale transform (existing project pattern in `AppHeader`).
- **Dark mode**: the existing `useThemeColors()` / `themePalettes` runtime hex tokens are used for every icon; NativeWind class tokens for every container.

**Motion**: Subtle (motion dial 3/10). Sheet expand/collapse uses `Animated` with `useNativeDriver: true`. No decorative animation.

**Density**: Standard (6/10) — matches the existing app's spacing scale.

## Key Design Decisions

### D1 — Backend proxy, not direct client call
The Places API key is a billable server credential. A proxy gives us cache, rate limit, and a stable normalized contract. It also matches the existing `route-eta` provider pattern in this codebase. Cost: one extra network hop, mitigated by the 10-minute cache.

### D2 — Google Places API (New), Nearby Search
Legacy Places cannot be enabled for new cloud projects as of October 2026, so Places API (New) is the only option. `POST /v1/places:searchNearby` with `includedTypes: ["car_repair"]` (the only Table A type covering repair shops; `motorcycle_repair` does not exist) and a circular `locationRestriction`.

### D3 — Field mask = Enterprise, with a provider-side daily quota as a hard cost ceiling
`rating`, `userRatingCount`, `currentOpeningHours`, `nationalPhoneNumber` are all Enterprise trigger fields. The Enterprise SKU has a 1,000/month free cap and $35/1,000 after. Google's own guidance: divide the monthly free cap by 31 and set that as the daily quota. **32/day ⇒ 992/month ⇒ bill is $0 permanently.** The provider rejects over-quota requests rather than billing them, so the cost ceiling is enforced by Google, not by us.

We deliberately do NOT request `reviews`/`reviewSummary` — that would escalate to the Enterprise + Atmosphere SKU at $40/1,000 for data the UI does not use.

### D4 — Cache by search cell, 10-minute TTL, single-flight
Key = rounded lat/lng cell (≈111m at 3 decimal places) + radius bucket. Rider pans 20m → same cell → cache hit → zero provider requests. Concurrent identical requests share one in-flight promise.

### D5 — Merge in-house mechanics into the same response
`mechanic_profiles` already carries `latest_location`, `is_available`, `rating_avg`, `rating_count`. Merging them gives the rider the CareOnRoad network for free, and the response stays one round trip.

### D6 — `react-native-maps`, not `expo-maps`
Expo SDK 57 officially recommends `react-native-maps@1.27.2`, and it **is included in Expo Go** — the existing dev build keeps working. `expo-maps` is alpha in SDK 57, requires a fresh development build, and rejects React components as custom markers (we need a custom marker design). Config plugin `react-native-maps` with `androidGoogleMapsApiKey`.

### D7 — Bottom sheet with two snap positions, no new dependency
Repo already has `react-native-gesture-handler` and `react-native-reanimated`, but a full bottom-sheet library is unnecessary for two snap points. Implemented with `Animated` + `PanResponder`, avoiding a new dependency per the repo's "do not install new dependencies without asking" rule.

### D8 — "Search this area" instead of free pan-follow
Auto-searching on every pan would burn provider quota. Instead the rider explicitly taps "Tìm lại khu vực này" to re-run the search for the visible centre.

### D9 — Graceful "not configured" state, tab always visible
The Places key is not provisioned yet. Hiding the tab would require a rebuild to enable it. The tab stays visible and shows a clear "feature is being configured" state with a retry action. This is FR-007 / FR-020.

### D10 — Directions via `google.navigation:` with `mode=d`, web fallback
Android's maps application offers `driving`/`bicycling`/`transit` but no `motorcycle` navigation mode. `mode=d` is the reliable choice; a web URL fallback covers devices without a maps application.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Places key not provisioned | Tab shows "not configured" | Designed state (D9); no build needed to enable later |
| Provider quota exhausted | Empty result | Quota exceeded is mapped to a distinct "try again later" state, not an empty list |
| Rider pans during an in-flight search | Stale results overwrite fresh | Request-sequence guard in the mobile hook; only the latest request may commit results |
| Provider returns duplicate garages across cells | Duplicate list rows | Dedupe by provider place id on the backend |
| `car_repair` misses pure motorcycle shops | Fewer results | Acceptable — Google's taxonomy has no motorcycle type; the in-house CareOnRoad markers (D5) cover that need |
| Maps SDK key restricted to the wrong SHA-1 | Blank map on device | The key setup guide in `quickstart.md` lists both debug and release fingerprints |
| Six-tab bar crowds icons | Smaller tap targets | Labels kept short; icons sized to the existing tab bar metrics |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Six rider tabs | Owner decision: map must be one tap away | Hiding another tab would remove an existing agreed entry point; the user explicitly accepted 6 tabs |
| New in-process cache in the API | Provider request dedup and cost control | The existing `route-eta.cache.ts` pattern already does exactly this; reusing the pattern is simpler than a DB table |
