# Feature Specification: Mobile Map — Nearby Repair Garages

**Feature Branch**: `feature/mobile-map-garage-nearby`
**Created**: 2026-11-28
**Status**: Draft
**Input**: User description: "Thêm Tab Bản đồ (Map) chỉ dành riêng cho ứng dụng Mobile (`apps/mobile`) để hiển thị vị trí hiện tại của người dùng và tìm các tiệm sửa xe, gara gần nhất bằng dữ liệu từ Google (Google Maps / Google Places API). Tuyệt đối KHÔNG chỉnh sửa `apps/web`."

## Overview

Add a **Map tab** to the CareOnRoad rider mobile application. The tab shows the rider's own GPS position on an interactive map and the nearby motorcycle repair shops and garages, sourced from Google Places. The feature is mobile-only: the web console is untouched.

The backend owns the Google Places integration so the Places API key never reaches the mobile bundle. The mobile app owns permission handling, the map surface, and the nearby-garage list.

Two marker families are shown and are visually distinct by both icon and color:

- **CareOnRoad mechanics** — the existing in-house mechanic network, read from the project's own mechanic records. Free, always fresh, no external API cost.
- **Nearby repair garages** — third-party shops from Google Places.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Rider sees their position and nearby garages (Priority: P1)

A rider opens the Map tab. The app explains why the location is needed, the rider grants permission, and the map centers on their current position with nearby garages plotted around it. A list beneath the map lets the rider review each garage without leaving the tab.

**Why this priority**: This is the core value of the feature. Without a working map, markers, and a garage list, nothing else in the feature is usable.

**Independent Test**: Grant location permission on a device, open the Map tab, and confirm the map centers on the rider, that garage markers appear, and that the list shows garage name, distance, address, open/closed state, star rating, and working call/directions actions.

**Acceptance Scenarios**:

1. **Given** the rider has not yet decided on location permission, **When** the rider opens the Map tab, **Then** the app shows a plain-language explanation of why GPS is needed with a single primary action to continue.
2. **Given** the rider grants permission, **When** the map finishes loading, **Then** the map is centered on the rider's current position and the rider's marker is visible.
3. **Given** the rider granted permission, **When** garages are returned, **Then** each garage has a marker on the map and a corresponding entry in the list below the map.
4. **Given** the list is displayed, **When** the rider inspects a garage entry, **Then** it shows the garage name, distance from the rider, address, open/closed state, star rating when available, a call button, and a directions button.
5. **Given** no garage is found within the search area, **When** the list renders, **Then** it shows an explicit "no garage nearby" state rather than an empty list.

---

### User Story 2 - Rider recovers when location access is unavailable (Priority: P1)

A rider who previously denied location permission, or who has location services switched off, is never shown a broken or blank map. The app tells them exactly what to do and offers a way to fix it.

**Why this priority**: Permission denial is the most common real-world failure of a map feature. If it is not handled, the tab appears broken and the rider has no path forward.

**Independent Test**: Deny the location permission, open the Map tab, and confirm the guidance screen appears with a working "open system settings" action and a retry action.

**Acceptance Scenarios**:

1. **Given** the rider denied location permission, **When** the Map tab opens, **Then** the app explains that permission is required and offers an action that opens the operating system location settings.
2. **Given** the rider granted permission but location services are off on the device, **When** the app requests a position, **Then** the app reports the location is unavailable in plain language and offers a retry action.
3. **Given** the rider returns from settings after enabling permission, **When** the rider taps retry, **Then** the app requests permission again and proceeds to the map.

---

### User Story 3 - Rider recovers when the backend or Google is unavailable (Priority: P2)

The Places integration fails for reasons outside the rider's control — no API key configured, quota exhausted, provider timeout, or a malformed provider response. The app stays usable and explains the situation.

**Why this priority**: The API key is not yet provisioned, so this state is guaranteed in the near term. The tab must remain presentable rather than showing a raw error.

**Independent Test**: Run the backend without the Places API key and confirm the Map tab shows a clear "not configured" state with a retry action, and that the map and permission flow still work.

**Acceptance Scenarios**:

1. **Given** the backend has no Places API key configured, **When** the rider opens the Map tab, **Then** the app shows a clear "feature is being configured" state with a retry action, and the map and rider position still work.
2. **Given** the backend call fails, **When** the response arrives, **Then** the app shows a plain-language error with a retry action and never a blank screen or a raw technical message.
3. **Given** the provider quota is exhausted, **When** the rider requests garages, **Then** the app shows a "try again later" state rather than an empty result.

---

### User Story 4 - Rider navigates to a garage (Priority: P2)

A rider who has chosen a garage can call it or open turn-by-turn navigation to it without leaving the app's workflow.

**Why this priority**: Finding a garage is only half the task; being able to reach it completes the job.

**Independent Test**: Tap call on a garage entry and confirm the dialer opens with the garage's number; tap directions and confirm the maps application opens with the garage as the destination.

**Acceptance Scenarios**:

1. **Given** a garage with a phone number, **When** the rider taps the call button, **Then** the operating system dialer opens with that number.
2. **Given** a garage without a phone number, **When** the list renders, **Then** the call button is not shown rather than shown in a broken state.
3. **Given** any garage, **When** the rider taps the directions button, **Then** the maps application opens with the garage as the destination; if no maps application is installed, the rider is taken to a web map instead.

---

### User Story 5 - Rider re-centers and refreshes the search (Priority: P3)

A rider who has panned or zoomed the map away from their position can return to their own position and re-run the search for the area they are now viewing.

**Why this priority**: Convenient, but the rider can already move and search without it.

**Independent Test**: Pan the map, tap "my location", and confirm the map returns to the rider's position; pan elsewhere and tap "search this area" and confirm a fresh search runs for the new center.

**Acceptance Scenarios**:

1. **Given** the rider has panned the map away, **When** the rider taps the "my location" control, **Then** the map returns to the rider's current position.
2. **Given** the rider has panned to a different area, **When** the rider taps "search this area", **Then** the app searches that area and refreshes both the map markers and the list.
3. **Given** a search is in progress, **When** the rider waits, **Then** a loading indicator is shown and the previous results remain visible until the new ones arrive.

---

### Edge Cases

- The rider has granted permission but the device GPS cannot produce a fix (indoors, GPS off, airplane mode).
- The rider's position accuracy is poor (hundreds of metres); the search radius still applies.
- The rider pans the map while a search is in flight; a late response must not overwrite a newer search.
- No garage exists within the search radius.
- A garage has a rating but no review count, or a review count but no rating.
- A garage has no phone number, no address, or a closed business status.
- A garage's reported distance from the provider disagrees with the computed distance from the rider's position.
- The backend has no Places API key, the key is invalid, quota is exhausted, or the provider returns a malformed payload.
- The rider is offline.
- The provider returns the same garage twice across adjacent search cells.
- The rider's session expires while the Map tab is open.
- The map provider itself fails to render (missing or invalid Maps SDK key on the device).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The mobile app MUST provide a Map tab that is reachable from the rider's tab bar.
- **FR-002**: The Map tab MUST show the rider's own current position as a distinct marker, and MUST plot a distinct marker for each nearby repair garage.
- **FR-003**: The Map tab MUST provide a list of nearby repair garages below the map, and each entry MUST show the garage name, the distance from the rider, the address, the open/closed state, the star rating when available, a call action, and a directions action.
- **FR-004**: The app MUST explain in plain language why the location permission is needed BEFORE requesting it, and MUST offer a primary action to continue.
- **FR-005**: When location permission is denied, the app MUST show guidance that opens the operating system location settings, and MUST offer a retry action.
- **FR-006**: When the position cannot be determined, the app MUST report the location as unavailable in plain language and offer a retry action.
- **FR-007**: When the backend cannot provide garages, the app MUST show a clear, non-technical state with a retry action, and MUST NOT display a blank screen, a raw technical error, or a fabricated result.
- **FR-008**: The backend MUST expose a read operation that returns nearby repair garages for a given coordinate pair and radius, and MUST require an authenticated rider.
- **FR-009**: The backend MUST keep the Places API key exclusively in backend-controlled configuration; the key MUST NOT appear in any mobile bundle, client request, log, error response, or committed file.
- **FR-010**: The backend MUST normalize provider results into a stable, provider-neutral response shape that omits every field the provider did not supply, and MUST NOT fabricate a rating, an address, a phone number, or an open/closed state.
- **FR-011**: The backend MUST validate provider responses before use and MUST convert provider timeout, quota, authentication, server, and malformed-response failures into a controlled response that does not reveal provider internals.
- **FR-012**: The backend MUST cache equivalent nearby-garage requests for a configurable window and MUST deduplicate concurrent equivalent requests, so that repeated rider interactions do not each consume a provider request.
- **FR-013**: The backend MUST rate-limit the nearby-garage operation per rider so that no single rider can exhaust the provider quota.
- **FR-014**: The backend MUST bound the search radius to a permitted range and MUST reject coordinates outside valid geographic bounds with a controlled input error.
- **FR-015**: The backend MUST include the project's own available mechanics, with their position, rating, and rating count, in the same response, so the rider sees the in-house network alongside third-party garages.
- **FR-016**: The mobile app MUST offer a control that returns the map to the rider's current position, and MUST offer a control that re-runs the search for the area currently shown on the map.
- **FR-017**: The call action MUST open the operating system dialer with the garage's phone number, and MUST NOT be offered when no phone number exists.
- **FR-018**: The directions action MUST open a maps application with the garage as the destination, and MUST fall back to a web map when no maps application is available.
- **FR-019**: The Map tab and every new screen and component MUST use the project's existing design tokens and theme system, and MUST render correctly in both light and dark mode.
- **FR-020**: The Map tab MUST remain presentable and understandable in every failure state, including before the provider is configured.
- **FR-021**: The feature MUST NOT modify the web application, the monorepo structure, or any existing rider workflow.
- **FR-022**: The feature MUST NOT create a service request, an assignment, a quote, a payment, or any other backend workflow record. The Map tab is read-only discovery.
- **FR-023**: The feature MUST NOT store rider coordinates or garage results in the project database.
- **FR-024**: The map surface MUST provide a non-visual equivalent of its contents, so that the list of nearby garages is reachable without reading the map.
- **FR-025**: The map surface MUST be labelled for assistive technology, and each marker category MUST be distinguishable by a non-color cue as well as color.

### Key Entities

- **Rider Position**: the rider's current geographic coordinates as captured by the device, with the reported accuracy. Used to position the map and to compute distances. Never persisted by the feature.
- **Nearby Repair Garage**: a third-party motorcycle repair shop or garage near the rider. Carries a name, coordinates, address, distance, optional star rating and rating count, optional phone number, an open/closed state, and a provider identifier. Read-only, never persisted by the feature.
- **CareOnRoad Mechanic Marker**: an in-house mechanic from the project's own records, carrying the mechanic's position, rating, rating count, and availability. Read-only, sourced from existing records, never persisted by the feature.
- **Nearby Garage Result**: the aggregate response returned to the mobile app: the search centre, the search radius, the two marker collections, and the provider availability state.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A rider who grants location permission reaches a centered map with their own position marker without any additional step.
- **SC-002**: Every garage visible as a marker is also present in the list, and every garage in the list is visible as a marker.
- **SC-003**: 100% of permission-denied, position-unavailable, provider-unconfigured, quota-exhausted, and provider-failure situations produce a designed screen with a recovery action, with no blank screen and no raw technical message.
- **SC-004**: The provider consumes no more than one request per distinct search area per cache window, regardless of how many riders search that area.
- **SC-005**: Repeatedly opening, leaving, and reopening the Map tab does not increase the provider request count beyond the cache window's allowance.
- **SC-006**: No provider credential appears in any mobile artifact, network request made by the mobile app, log line, error payload, or committed file.
- **SC-007**: The Map tab is readable and operable in both light and dark mode, and every interactive control is reachable without relying on color alone.
- **SC-008**: A rider can reach a selected garage's dialer and a maps application from the garage list without leaving the Map tab's workflow.

## Assumptions

- The rider is authenticated; the nearby-garage operation is available to rider accounts only.
- The rider's device provides a foreground position through the app's existing location capability; no new permission primitive is required.
- Google Places API (New) Nearby Search is the provider. The legacy Places API is not usable for new cloud projects as of October 2026.
- The provider's repair-shop type filter covers motorcycle shops and garages; shops whose primary type differs are excluded by the provider, and the feature does not attempt to widen the filter beyond what the provider supports.
- The project's own mechanic records already carry a latest position, an availability flag, and rating aggregates, so no new persistence is needed for the in-house markers.
- The provider's own reported distance is used for display, with a locally computed straight-line distance as a consistent fallback when the provider omits it.
- Search results are not persisted. They live for the duration of the request and the backend's cache window.
- The provider request cost is bounded by a provider-side daily quota so that the service's cost stays flat, and the backend's cache and rate limit keep real request volume far below that bound.
- The Map tab is added to the existing rider tab bar, making the bar six entries. The owner has explicitly accepted that trade-off in exchange for the map being one tap away.
- The map is rendered with the project's existing map library dependency, which supports a Google Maps provider on Android and Apple Maps on iOS.
- The maps application deep link for directions targets driving mode, because the maps application offers no dedicated motorcycle navigation mode on Android.

## Out of Scope

- Any change to the web application or the admin console.
- Directions rendered inside the app, route polylines, turn-by-turn instructions, or an in-app map for active assignments.
- Persisting garages, search history, or rider coordinates in the project database.
- Search by free-text query, filter chips, sorting controls, or map clustering beyond the returned result count.
- Placing an order, booking a garage slot, requesting a quote from a garage, or any other transaction with a third-party garage.
- Live tracking of the rider's position, background location, or continuous position updates on this tab.
- Opening hours beyond a single open/closed state, or showing the full weekly schedule.
- Garage photos, individual user reviews, or review text.
- Adding a garage to the in-house mechanic network.
- iOS-specific native project setup; the repository currently commits only the Android native project.

## Dependencies

- The existing rider authentication and role model.
- The existing rider location capability in the mobile app, including permission request, position capture, and the open-settings helper.
- The existing mechanic records with latest position, availability, and rating aggregates.
- The existing backend routing, error, and provider-adapter conventions.
- A Google Cloud project with billing enabled, the Places API (New) enabled, and a server-restricted API key.
- A Google Maps SDK key restricted to the application's package name and signing fingerprint.
