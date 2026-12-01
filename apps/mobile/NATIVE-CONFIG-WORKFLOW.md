# Android native configuration workflow

`apps/mobile/android` is committed and is generated/synchronized from the
Expo configuration in `app.json`. The project therefore uses **controlled
Prebuild**, not disposable Continuous Native Generation.

## When a native-affecting setting changes

This includes changes to app name, package identifier, orientation, splash or
adaptive-icon settings, Android permissions, or Expo config plugins.

1. Update `app.json`.
2. Run `pnpm.cmd --dir apps/mobile run prebuild:android`.
3. Review the generated `apps/mobile/android` diff and ensure custom native
   changes remain intentional.
4. Commit the `app.json` and Android changes together.

## Before a pull request is merged

Run `pnpm.cmd run check:mobile-native-sync` from the repository root. The
command runs Expo Prebuild without installing packages, then fails if it finds
an Android diff that needs review and commit.

The Expo Doctor generic app-config/native-project warning is disabled because
this explicit check provides a stronger, project-specific guard. Do not disable
or bypass `check:mobile-native-sync`.

If an iOS native project is added and committed later, extend the check to
include iOS before treating iOS config fields as synchronized.

## Map: MapLibre (Goong Maps) does NOT need Prebuild

The map surface is rendered by `@maplibre/maplibre-react-native`
(MapLibre Native) with Goong's official vector styles. That means:

- **MapLibre is autolinked** by the React Native CLI / Gradle autolinking step,
  which runs as part of the project's own Gradle build — NOT by
  `expo prebuild`.
- **EAS Build skips `expo prebuild`** whenever `apps/mobile/android` exists
  (it is committed here). Because MapLibre needs no config plugin output, the
  native config stays valid without any Prebuild step.
- The `app.config.ts` entry `'@maplibre/maplibre-react-native'` in `plugins` is
  kept for correctness of the config surface, but the map needs **no**
  native manifest change.
- **No map key is written into `AndroidManifest.xml`.** Goong's vector style is
  fetched as a URL that carries the `api_key` query parameter, so the whole
  configuration lives at the JS layer
  (`EXPO_PUBLIC_GOONG_MAPTILES_KEY` → `src/lib/goong-map-style.ts`).

The `react-native-maps` plugin and the
`plugins/with-android-maps-key-placeholder.js` placeholder are **kept only for
rollback** to the old Google Maps surface; the Map tab no longer imports
`react-native-maps` anywhere in `src/` or `app/`.

If you change the MapLibre version or add a native map dependency, re-run
`pnpm.cmd --dir apps/mobile run prebuild:android` and review the generated
Android diff — MapLibre's own Gradle project is fetched by autolinking, so the
committed `android/` tree only needs the autolinking bookkeeping, not a
per-library config plugin.
