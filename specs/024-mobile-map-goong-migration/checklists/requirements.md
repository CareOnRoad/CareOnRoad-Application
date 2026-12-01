# Specification Quality Checklist: Migrate Map Tab to Goong Maps

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-01
**Feature**: [spec.md](./spec.md)
**Supersedes**: `specs/023-mobile-map-garage-nearby/checklists/requirements.md`

## Content Quality

- [x] No implementation details in the Requirements section — the spec names "backend" and "mobile app" as actors. The provider name (Goong) appears only as a dependency/assumption and in the feature title, which is the subject of the feature, not a design instruction.
- [x] Focused on user value and business needs — every scenario is written from the rider's perspective; the operator scenario (US5) is written as an operational need.
- [x] Written for non-technical stakeholders — outcomes phrased as rider-visible behavior (correct Vietnamese borders, garage data, no blank screen).
- [x] All mandatory sections completed — User Scenarios, Requirements, Success Criteria, Assumptions, Out of Scope.

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain — all architectural questions were resolved in the two design grilling rounds (map engine, style, key isolation, contract shape, directions architecture, navigation deep link, quota budget, legacy cleanup, scope boundary).
- [x] Requirements are testable and unambiguous — each FR states a verifiable behavior; FR-026 explicitly names the constant that carries the unverified unit.
- [x] Success criteria are measurable — SC-002..SC-004 carry explicit counts and latency bounds; SC-010 is a "no occurrence" guarantee.
- [x] Success criteria are technology-agnostic where possible — SC-001 names the provider because "the basemap is Goong" IS the requirement (Vietnamese sovereignty), and SC-010 names the library because "no import remains" is only checkable that way.
- [x] All acceptance scenarios are defined — 5 user stories, 18 acceptance scenarios.
- [x] Edge cases are identified — 12 edge cases covering borders, partial keyword results, dedupe, URL encoding, null distance, radius unit ambiguity, empty polyline, vehicle fallback, theme switch, small screens, and stale responses.
- [x] Scope is clearly bounded — explicit Out of Scope section plus FR-017/FR-018/FR-038 forbidding web, route-ETA, and workflow changes.
- [x] Dependencies and assumptions identified — both sections present, including the key-provisioning prerequisite and the quota allowance.

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria — FR-001..FR-040 map onto US1..US5 and the Edge Cases list.
- [x] User scenarios cover primary flows — happy path (US1), failure paths (US2, US4), the value-adding action (US3), and the operational path (US5).
- [x] Feature meets measurable outcomes defined in Success Criteria — SC-003 (≤ 8 provider requests) is directly verifiable by counting fake `fetch` calls in a test.
- [x] No implementation details leak into the specification's Requirements section beyond the provider contract itself (which is the feature's subject).

## Constitutional Alignment

- [x] Secret isolation preserved — FR-003 makes the REST key backend-only; FR-020 states explicitly that the Maptiles key is a client-side key by construction, not a secret.
- [x] Read-only discovery — FR-018 forbids creating service requests, assignments, quotes, or payments; no migration is added.
- [x] No web scope creep — FR-038 forbids web changes.
- [x] Backend-owned provider call — FR-002 keeps the provider call behind a backend-owned interface, consistent with the existing route-ETA provider pattern.
- [x] Vietnamese behavior preserved — FR-037 requires every rider-facing string to be Vietnamese; the provider message table is reused for both routes.
- [x] Validated JSON preserved — FR-009/FR-010 require controlled failure mapping and no verbatim provider error bodies in logs.
- [x] Safe fallback preserved — FR-011 makes mock mode a first-class provider implementation, so the UI stays verifiable before a key exists.

## Feature-Specific Review Notes

- The **capability-based contract** (FR-015) is the one structural change that touches the client. It is justified by a documented provider gap (Goong Place Detail v2 documents no phone, rating, or opening hours) and it is the only way to avoid encoding "unknown" as `null`/`0`.
- The **radius unit ambiguity** (FR-026) is a known, unresolved provider ambiguity. It is deliberately not "guessed away": the spec requires a single named constant with an explicit comment, and the calibration step lives in `quickstart.md`.
- The **MapLibre runtime change** (dev build required, no Expo Go) is a developer-experience consequence, not a rider-facing one. It is recorded in Assumptions and in `quickstart.md`.
- The **6-tab rider navigation** remains an explicit owner-accepted trade-off from feature 023 and is intentionally NOT reopened here.
- The `route-eta` feature and `GOOGLE_ROUTES_API_KEY` are explicitly excluded, so the migration cannot silently break the assignment ETA flow.

## Notes

- No item is left incomplete. The specification is ready for `/speckit-plan` → `/speckit-tasks`.
- The Goong account and both key types are not yet provisioned. The spec treats "provider not configured" as a designed state (US4, FR-011) and adds a mock provider so the feature is presentable and testable before that happens.
