# CARVE roadmap to 1.0

Updated 2026-12-11. Web (`carve-game`) and native (`carve-mobile`) are the same
game on different platforms. Earlier milestone notes are in git history
(`git log -- TASKS.md`) and in `docs/`.

## Where things stand

- Released on web: Endless Expedition with Living Terrain and Flow, three-life
  Challenge, skills (Rocket Pulse, Wing, Skyhook), secret rifts, camps and
  contracts, Bellkeeper at 300 m, six climbers, local top-10 records.
- Native: Expedition and Bellkeeper merged into `carve-mobile` main (PR #55),
  matching web at `c4dffb6`. Missing natively: avatars, audio, named regions.
- Open everywhere: no observed new-player sessions, no physical-device
  qualification of Expedition, no music, no store accounts.

## Parity rule (every phase)

Changes to physics, course geometry, progression or save meaning are
cross-platform: bump the version ID, keep the previous version readable, update
`shared/` fixtures and tell `carve-mobile` what to mirror. Input-only and
presentation-only changes stay on one platform but must keep the shared vectors
passing.

## Phase 0 — Consolidate

- [ ] Decide each unmerged branch: merge, or close if already squash-merged.
  `expedition-score-sync`, `expedition-reference-vectors`,
  `expedition-staging-readiness`, `protected-android-auth`,
  `protected-staging-reader`, `staging-signin-setup`, `hosted-environments`,
  `shared-storage-foundation`, `stripe-coordination-plan`, `supporter-showroom`,
  `guest-score-onboarding`, `bellkeeper-preview`, `common-playable-slice`,
  `expedition-bellkeeper`, `release-bellkeeper`, `first-climb-guidance`,
  `keyboard-fresh-press`.
- [ ] Commit or delete the staging build output in `staging-auth/`, so deployed
  server code exists in git.
- [ ] Gate `?relics=1` behind `TESTING` (`src/expedition.html:922`); it currently
  enables the unfinished Relic experiment in production.
- [ ] Give the Bellkeeper encounter an exit that works when its frame fails to
  load, and stop swallowing the bridge error (`src/lantern/game.mjs`).
- [ ] Stop pickup tips from replacing the current first-climb instruction.
- [ ] Add a web test pinning `shared/` fixture hashes and a snapshot of `T`, so
  web CI fails before native drifts. Include `scripts/expedition-ui-reference.mjs`.

## Phase 1 — Define 1.0 (owner decisions)

- [ ] Content scope that counts as finished.
- [ ] One monetization model to launch with (see `docs/expedition.md`).
- [ ] Accounts in 1.0: recommended guest saves plus optional score copy; a
  whole-save sync contract after launch, agreed by both platforms first.
- [ ] Music direction from the preview auditions.

## Phase 2 — First-time players

- [ ] Observe 5–8 unfamiliar players on web and phone; record what confuses them.
- [ ] Simplify the first screen (coach text, rift prompt and skill card compete).
- [ ] Decide whether Bellkeeper keeps its own physics (gravity 880, wider timing
  window) or uses Expedition's; signal the change clearly if it stays.

## Phase 3 — Content depth (web leads, native mirrors via `shared/`)

- [ ] Larger segment library so the course stops repeating every ~690 m.
- [ ] Two or three more milestone encounters (e.g. 600 m, 900 m).
- [ ] Long-term goals: unlockable climbers or cosmetics, achievements, a daily
  seeded climb.
- [ ] Integrate the chosen music.

## Phase 4 — Polish and accessibility

- [ ] Settings: sound and music volume, reduced motion, colourblind palette,
  key remapping, graphics quality.
- [ ] Low-end phone performance: profile frame times; reduce per-second save
  writes, `shadowBlur` and per-sound buffer allocation if they show up.
- [ ] Offline web play (service worker).

## Phase 5 — Code health (alongside Phase 3)

- [ ] Remove dead pre-Flow course branches from the shipped game after migrating
  any saves they still read.
- [ ] Keep the single-file build for now; revisit splitting separately.

## Phase 6 — Native release readiness (`carve-mobile`)

- [ ] Avatars, audio and named regions.
- [ ] Fix the iOS Release soak watchdog failure.
- [ ] Physical phone and tablet qualification.
- [ ] Apple Developer and Google Play accounts; privacy labels, retention and
  deletion path from `docs/release-login-privacy-review.md` there.

## Phase 7 — Launch

- [ ] Web release, then a BC (Canada) soft launch on iOS and Android with the
  chosen monetization model.
- [ ] Privacy-respecting retention measurement with success and stop criteria
  set before launch.
