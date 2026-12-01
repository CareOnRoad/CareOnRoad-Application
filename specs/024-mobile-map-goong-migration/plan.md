# Implementation Plan: Migrate Map Tab to Goong Maps

**Branch**: `feature/mobile-map-goong-migration` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/024-mobile-map-goong-migration/spec.md`

## Summary

Replace the Google Maps / Google Places stack behind the rider Map tab with Goong Maps.

- **Backend (`apps/api`)** gains a Goong provider that implements the existing `PlacesProvider` interface using Goong Autocomplete + Place Detail, plus a new read-only directions route that calls Goong Directions and returns a decoded polyline. The Google adapter stays in the tree as a non-default fallback so the switch is reversible.
- **Mobile (`apps/mobile`)** swaps `react-native-maps` + `PROVIDER_GOOGLE` for `@maplibre/maplibre-react-native` rendering Goong's official vector styles, switches to the theme-aware style URL, and consumes the new capability-based garage contract and the new directions route.

`apps/web` is not touched. The `route-eta` feature and `GOOGLE_ROUTES_API_KEY` are not touched.

## Technical Context

**Language/Version**: TypeScript 6.0.3 (mobile), TypeScript / Next.js (API)

**Primary Dependencies**:
- `apps/api`: Next.js route handlers, Zod, PostgreSQL via `PostgresUnitOfWork` — unchanged.
- `apps/mobile`: Expo SDK 57.0.28, React Native 0.86.3, `newArchEnabled=true`, `@maplibre/maplibre-react-native` **11.5.2** (**new**), `expo-dev-client` ~57.0.20 (already installed), `react-native-reanimated` 4.5.1 + `react-native-gesture-handler` ~2.32.0 (already installed, reused for the sheet).

**Storage**: None. No migration. Directions results live in a new in-process TTL cache.

**Testing**:
- API: Vitest — `pnpm.cmd run test`
- Mobile: Node test runner (`.test.mts`) — `pnpm.cmd --dir apps/mobile run test`
- Typecheck / lint: `pnpm.cmd run typecheck`, `pnpm.cmd run typecheck:mobile`, `pnpm.cmd run lint:mobile`
- Native gate: `pnpm.cmd run check:mobile-native-sync`

**Target Platform**: Android (primary, native project committed). No iOS native project exists in this repo; the MapLibre config plugin is still registered so a future `ios/` prebuild would be correct.

**Project Type**: Mobile app + backend API (monorepo, `apps/api` + `apps/mobile`)

**Performance Goals**:
- Map tab first paint within 2s of permission grant
- Garage list within 1.5s of the backend request (cache hit ~50ms)
- Backend p95 for a cache-miss provider call under 6s (3 autocomplete calls in parallel + up to 5 detail calls, provider timeout 3s each)

**Constraints**:
- Provider request count must stay inside Goong's 30.000/month REST allowance
- `GOONG_API_KEY` must never reach the mobile bundle
- Every new UI element must use existing design tokens and work in light + dark mode
- All mobile dependency installs go through `pnpm.cmd --dir apps/mobile add ...`
- `apps/mobile/android` stays committed; nothing may depend on `expo prebuild` running

**Scale/Scope**: 1 swapped backend provider, 1 new backend route, 1 swapped mobile map component, 1 new mobile directions hook, 0 database migrations.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **Advisory output**: Not applicable — read-only place discovery.
- **Backend ownership**: PASS — Goong adapter follows the existing `route-eta` / `places` provider pattern: backend-owned, provider-neutral interface, controlled error mapping.
- **Secret isolation**: PASS — FR-003, FR-020. `GOONG_API_KEY` is backend-only. `EXPO_PUBLIC_GOONG_MAPTILES_KEY` is a client-side tile key that Goong itself requires in map-view URLs, protected by Goong's own key restriction; it is not a secret and never reaches the backend.
- **Vietnamese behavior**: PASS — every rider-facing string is Vietnamese; provider-neutral data; Vietnamese provider messages.
- **Dangerous override**: Not applicable.
- **Validated JSON**: PASS — FR-009, FR-010. Goong payloads are parsed with Zod; malformed payloads become a controlled response.
- **Safe fallback**: PASS — FR-011, FR-031. Provider failure and "not configured" both yield designed states, never a blank screen; mock mode keeps the UI verifiable.
- **Backend scope**: PASS — one swapped provider + one read-only route. No workflow, no persistence, no migration.
- **Excluded scope**: PASS — FR-017, FR-018, FR-038. `route-eta`, `apps/web`, and the workflow state machine are untouched.
- **Workflow integrity**: PASS — the feature creates no service request, assignment, quote, or payment.
- **Required tests**: PASS — provider parsing/failure mapping, cache/dedup, rate limit, radius/coord validation, polyline decoding, mock mode, capability-based contract, mobile config gate, and directions URL building are all in the task list.

**Complexity note**: The feature deliberately does NOT add a database table. Search results stay ephemeral. Trade-off: no offline/history access, which is out of scope.

## Project Structure

### Documentation (this feature)

```text
specs/024-mobile-map-goong-migration/
├── spec.md                       # User requirements
├── plan.md                       # This file
├── research.md                   # Phase 0: Goong API + MapLibre findings
├── data-model.md                 # Phase 1: entities + response shapes
├── quickstart.md                 # Phase 1: setup + verification steps
├── contracts/
│   ├── nearby-garages.openapi.yaml
│   └── place-directions.openapi.yaml
├── checklists/
│   └── requirements.md           # Spec quality checklist
└── tasks.md                      # Phase 2: task breakdown
```

### Source Code

```text
apps/api/
├── app/api/v1/places/nearby/route.ts          # unchanged
├── app/api/v1/places/directions/route.ts     # NEW thin route
├── src/features/places/
│   ├── places.types.ts                         # MODIFIED: capability-based garage contract
│   ├── places.schemas.ts                       # MODIFIED: Goong response schemas
│   ├── places.provider.ts                      # MODIFIED: provider source union
│   ├── places.service.ts                       # MODIFIED: capability-based mapping
│   ├── places.cache.ts                         # unchanged
│   ├── places.route-handlers.ts                # MODIFIED: factory + directions wiring
│   ├── goong-places.provider.ts                # NEW Goong Autocomplete + Place Detail adapter
│   ├── goong-places.mock.provider.ts          # NEW mock provider (dữ liệu mẫu định vị quanh rider)
│   ├── goong-directions.provider.ts            # NEW Goong Directions adapter
│   ├── places-directions.service.ts            # NEW directions orchestration + cache
│   ├── polyline.ts                             # NEW encoded-polyline decoder (pure)
│   └── __tests__/
│       ├── goong-places.provider.test.ts       # NEW
│       ├── goong-directions.provider.test.ts   # NEW
│       ├── polyline.test.ts                    # NEW
│       ├── places-directions.service.test.ts   # NEW
│       ├── places.service.test.ts              # MODIFIED
│       ├── places.routes.test.ts               # MODIFIED
│       └── places.service.failure-cache.test.ts # MODIFIED
├── .env.example                                # MODIFIED: GOONG_* vars
└── scripts/audit-goong-key-leak.cjs            # NEW: greps for key leakage

apps/mobile/
├── package.json                                # MODIFIED: add @maplibre/maplibre-react-native
├── app.config.ts                               # MODIFIED: MapLibre plugin + Goong tile key
├── app/rider/(tabs)/map.tsx                    # MODIFIED: MapLibre map + directions wiring
├── src/lib/
│   ├── places-service.ts                       # MODIFIED: capability-based types
│   ├── place-directions-service.ts             # NEW backend client wrapper
│   ├── goong-map-style.ts                      # NEW pure: theme -> Goong style URL
│   ├── map-directions.ts                       # MODIFIED: rename to maps_uri handling
│   └── config.ts                               # MODIFIED: Goong tile key
├── src/hooks/
│   ├── use-nearby-garages.ts                   # unchanged
│   └── use-place-directions.ts                 # NEW
├── src/components/map/
│   ├── garage-map.tsx                          # MODIFIED: MapLibre
│   ├── garage-marker.tsx                       # unchanged (icon+color rules)
│   ├── garage-sheet.tsx                        # unchanged (3 snap points preserved)
│   ├── garage-sheet.logic.ts                   # unchanged
│   ├── garage-card.tsx                         # MODIFIED: capability-based fields
│   └── route-overlay.tsx                       # NEW: polyline + distance/ETA chip
├── .env.example                                # MODIFIED: EXPO_PUBLIC_GOONG_MAPTILES_KEY
└── src/lib/__tests__/
    ├── map-config.test.mts                     # MODIFIED: Goong assertions
    └── goong-map-style.test.mts                # NEW
```

**Structure Decision**: Same monorepo, same vertical slice. The backend keeps its `src/features/places/` folder (the provider pattern is already established there and in `route-eta`); the mobile keeps `src/components/map/`. `apps/web` untouched.

## Design System (from `/ui-ux-pro-max`)

**Detected stack**: React Native (Expo) — the skill's `react-native` stack guidance applies.

**Style**: Minimalism & Swiss — clean, high-contrast, geometric, spacious. Dark mode supported.

**Applied rules**:
- **Maps → Map Text Alternative** (Critical): the map surface MUST keep an accessible label; the sheet list is the text equivalent. → FR-022, FR-024.
- **Maps → Symbology Not Color Alone** (High): each marker category carries a distinct icon. → FR-022.
- **Maps → Cluster Dense Map Points** (Medium): results capped at 20 on the backend so markers never become an unreadable mass.
- **Navigation → Bottom nav ≤5**: violated by explicit owner decision (6 tabs). Recorded in Assumptions.
- **Native → Handle permissions**: check-then-request, never assume granted.
- **Lists → FlatList for long lists**: the garage list keeps `FlatList`.
- **Touch**: interactive targets ≥44×44.
- **Dark mode**: `useThemeColors()` runtime hex tokens for every icon; NativeWind class tokens for containers. The map surface additionally switches its **vector style** to Goong's official dark style so the basemap itself is dark, not a tinted light map. → FR-021.

**Motion**: Subtle (motion dial 3/10). Sheet expand/collapse keeps `withSpring`. The camera move to a selected garage uses MapLibre `easeTo` with a short duration. The route line fades in.

**Density**: Standard (6/10) — matches the existing app's spacing scale.

## Key Design Decisions

### D1 — Goong adapter implements the existing `PlacesProvider` interface

The service, cache, rate limiter, and route layer already speak a provider-neutral contract. Swapping the adapter keeps every guarantee (cache TTL, single-flight, rate limit, mechanic merge, error mapping) untouched and makes the switch reversible. The Google adapter is kept but is no longer the default.

### D2 — Autocomplete with multiple Vietnamese keywords, then Place Detail for the top N

Goong has no `car_repair` type filter. Recall has to come from keywords. Three keywords × `limit=5` = at most 15 autocomplete calls' worth of candidates; the top 5 by distance get a Place Detail call for a precise `formatted_address` and exact geometry. Total provider cost per uncached search: ≤ 8 requests, all inside the 30.000/month allowance with the cache doing the heavy lifting.

### D3 — Capability-based contract instead of hard nulls

Goong Place Detail v2 does not document `phone`, `rating`, `rating_count`, or `opening_hours`. Hard-coding those fields as `null` would be a lie about what the app can know, and a later provider swap would need another contract change. Instead the garage object carries only the fields the active provider actually supplied, plus a `fields` array listing them. The mobile card renders a rating row / call button / open-state chip only when the field is present. This is FR-015.

### D4 — Backend decodes the polyline

The route cache stores the decoded geometry, so a cache hit needs no re-decode. Decoding in the backend also keeps the mobile bundle free of a polyline dependency and keeps the Goong response shape inside the provider adapter. → FR-012.

### D5 — Directions via the backend, navigation via the device's maps app

The in-app route line + km + minutes come from Goong Directions through a new read-only route. The "Bắt đầu dẫn đường" button deliberately does **not** use Goong: it opens the phone's own navigation app (`google.navigation:`), because turn-by-turn voice guidance in Google Maps is materially better for Vietnamese riders, and it consumes no Goong quota. → FR-012, FR-027.

### D6 — `@maplibre/maplibre-react-native` over `react-native-maps`

`react-native-maps` with `PROVIDER_GOOGLE` cannot render Goong's data at all, and cannot show the current Vietnamese administrative boundaries. MapLibre Native renders Goong's official vector styles directly. The trade-offs are real and accepted:
- MapLibre v11 supports **only the New Architecture** — the repo already has `newArchEnabled=true`.
- MapLibre **cannot run in Expo Go** — the repo already ships `expo-dev-client` and the `development` EAS profile has `developmentClient: true`.
- MapLibre's own style API differs from `react-native-maps` (LngLat arrays, `Camera` ref, `Marker` with `lngLat`/`anchor` string). The `GarageMap` component is rewritten against the MapLibre API; the marker *view* and its icon/color rules are reused unchanged.

### D7 — MapLibre autolinks; no config-plugin dependency for Android

`apps/mobile/android` is committed and EAS Build skips `expo prebuild`, so nothing may rely on a plugin to write native files. MapLibre's Android module is a plain React Native library picked up by `autolinkLibrariesWithApp()` in `android/app/build.gradle`. Its `android/build.gradle` reads `org.maplibre.reactnative.*` Gradle properties but falls back to `rootProject.ext` first (`getExtOrIntegerDefault`), and the Expo version catalog already provides `minSdkVersion=24`, `compileSdkVersion=36`, `targetSdkVersion=36`, `ndkVersion=27.1.12297006` — all compatible with MapLibre's own defaults. The MapLibre config plugin is still registered in `app.config.ts` because it is required for a correct future iOS `Podfile`; it writes nothing on Android.

### D8 — Theme-aware map style URL

Goong publishes five styles including `goong_map_dark.json`. The mobile app resolves the style URL from the active theme with a pure helper (`goong-map-style.ts`) so the basemap itself matches light/dark instead of tinting a light map with an overlay. The style URL carries the Maptiles Key, which is why the key is client-side by design. → FR-019, FR-020, FR-021.

### D9 — Mock mode is a first-class provider, not a test fixture

`GOONG_MOCK_ENABLED=true` selects a mock provider that synthesizes garages around the rider's coordinates and marks the response `mock = true`. This keeps the UI verifiable before the key exists and lets the operator test without burning quota. It is implemented as a provider implementation, so the service/cache/rate-limit path is exercised exactly as in production. → FR-011.

The mock provider is a **separate** state from "no key configured": with no key the provider is `disabled` (rider sees "đang được cấu hình"), and mock mode is `available` with `mock = true` (rider sees real-looking data). Conflating them would make a missing key look like a working feature.

### D10 — `maps_uri` replaces `google_maps_uri`

The field name no longer lies about the provider. Its value is still a deep link into the device's maps application, because that is where turn-by-turn navigation happens (D5). → FR-016.

### D11 — Directions gets its own cache and rate limit

A route between two specific points is a different key space from "garages near a cell". It gets its own TTL cache (quantized endpoints, 10-minute TTL) and its own per-rider limiter, and it reuses the same `ExpiringSingleFlightCache` primitive. → FR-014.

### D12 — The bottom sheet architecture is preserved

The sheet already implements 3 real snap points, a true height change, gesture-handler + reanimated, and design-token colors. It is not restructured; it is protected by the existing `garage-sheet.logic.test.mts` plus new assertions for the collapsed fraction and the height-change requirement. → FR-025.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Goong `radius` unit is ambiguous in the docs (km vs metres) | Search returns 0 or 500 km results | Single named constant + explicit unit comment; a mock-free calibration step in `quickstart.md`; the value is a backend constant, so fixing it is one line |
| Goong Place Detail v2 has no phone / rating / opening hours | Two UI affordances disappear | Capability-based contract (D3); the call button hides when there is no phone; rating shows "Chưa có đánh giá" |
| Keyword recall is worse than a type filter | Fewer or noisier garages | 3 keywords + dedupe + distance sort + cap; the in-house mechanic markers still cover the "someone is available" need |
| MapLibre cannot run in Expo Go | Dev workflow changes for everyone | Repo already ships `expo-dev-client` and a `development` profile with `developmentClient: true`; the Quickstart documents `expo run:android` |
| MapLibre + committed `android/` build breaks | Cannot ship | D7: autolinking + Expo version catalog; the native gate script is extended to assert the MapLibre module is autolinkable |
| Goong key absent | Tab unusable | D9 mock mode + "đang được cấu hình" state || Goong Maptiles Key quota (~1.000 map loads/month) | Basemap stops loading | Style requests are cached by the native HTTP stack; the app loads one style per session, not one per tile |
| `maps_uri` rename breaks the mobile client | Compile error / silent field loss | The rename happens in the same change on both sides; the OpenAPI contract and the mobile type are updated together |
| Directions adds a new route to a public surface | Scope creep / abuse | Read-only, rider-authenticated, rate-limited, cached, and it creates no workflow state |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| New `GOONG_API_KEY` + `EXPO_PUBLIC_GOONG_MAPTILES_KEY` split | Goong issues two key types for two purposes | One key for both would put a REST credential in the mobile bundle |
| Capability-based contract instead of a fixed schema | The provider genuinely lacks fields; a fixed schema would encode `null` for "unknown" and `0` for "not rated" | A fixed schema would need another breaking change on the next provider swap |
| Keyword-based search instead of a type filter | Goong exposes no type filter | Guessing a type string would be rejected by the provider |
| Extra in-process cache for directions | Directions and garage search are different key spaces | Reusing one cache with a namespaced key would couple two unrelated TTLs and quotas |
