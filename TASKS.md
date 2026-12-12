# CARVE roadmap to publication

Updated 2026-12-11. Goal: publish CARVE 1.0 on the web, the App Store and
Google Play as the same game. Web (`carve-game`) and native (`carve-mobile`)
share rules and data through `shared/`. Earlier milestone notes are in git
history (`git log -- TASKS.md`) and in `docs/`.

## Where things stand

- Released on web: Endless Expedition with Living Terrain and Flow, three-life
  Challenge, skills (Rocket Pulse, Wing, Skyhook), secret rifts, camps and
  contracts, Bellkeeper at 300 m, six climbers, local top-10 records.
- Native: Expedition and Bellkeeper merged into `carve-mobile` main (PR #55),
  matching web at `c4dffb6`. Missing natively: avatars, audio, named regions.
- Not yet done anywhere: observed new-player sessions, physical-device
  qualification, store accounts, privacy policy.

## Launch scope (decided 2026-12-11)

- 1.0 ships free and guest-only, with local saves and records. Accounts, cloud
  sync and monetization come after launch, once real players show retention.
- Before launch, fix the course repeating every ~690 m. The second boss and
  long-term goals come in updates after launch.
- Web release first, then a BC (Canada) soft launch on iOS and Android.

## Parity rule

Changes to physics, course geometry, progression or save meaning are
cross-platform: bump the version ID, keep the previous version readable, update
`shared/` fixtures and tell `carve-mobile` what to mirror. Input-only and
presentation-only changes stay on one platform but must keep shared vectors
passing.

## Launch blockers

### 1. Consolidate (web)

- [ ] Owner confirms the branch decisions below; then delete merged branches and
  park the account stack.
  - Already released through PRs, safe to delete: `expedition-bellkeeper` (#29),
    `keyboard-fresh-press` (#28), `first-climb-guidance` (#27),
    `release-bellkeeper` (#26), and their unreleased bases `bellkeeper-preview`,
    `common-playable-slice`.
  - Merge for launch: `expedition-reference-vectors` (parity test vectors only).
  - Park until after launch (accounts, storage, monetization stack):
    `shared-storage-foundation` (#17), `hosted-environments` (#18),
    `staging-signin-setup` (#19), `protected-android-auth` (#20),
    `stripe-coordination-plan` (#21), `supporter-showroom` (#23),
    `guest-score-onboarding` (#25), `protected-staging-reader`,
    `expedition-staging-readiness`, `expedition-score-sync`.
- [ ] Commit or delete `staging-auth/` build output (deployed code not in git).
- [x] Gate `?relics=1` behind `TESTING`; it enables an unfinished experiment in production.
- [x] Bellkeeper: an exit that works when its frame fails to load; stop swallowing the bridge error.
- [x] Stop pickup tips replacing the current first-climb instruction.
- [x] Web CI test pinning `shared/` fixture hashes and a `T` snapshot
  (`tests/shared-parity.mjs`). Course geometry is seeded per run, so it is not pinned.

### 2. Course variety (both platforms)

- [x] Web: Expedition layout 2 (`shared/expedition-layout-v2.json`). After the
  first 690 m each 30-row segment plays the five stages in a seeded order, so
  there are 120 possible orders. Saves carry `layout`; old runs restore as
  layout 1. Vectors: `shared/fixtures/expedition-layout-v2-vectors.json`.
- [ ] Native: mirror layout 2 byte-for-byte and replay the vectors.
- [ ] Playtest the reordered stages, especially entering Wind Gap from stages
  other than Launch Garden, where scripted bots now fall now and then.
- [ ] Layout 1 (old runs only): bots loop on the Observatory swing pole near
  2,650 m. Layout 2 removes Observatory poles; layout 1 is left unchanged.

### 3. First-time players (both platforms)

- [ ] Observe 5–8 unfamiliar players on web and phone; fix what blocks them.
- [x] Simplify the first screen: the rift prompt, skill and Surge buttons stay
  hidden until the four opening lessons finish (two rewarded catches); camps,
  caches and the Bellkeeper prompt still show. Native matches (carve-mobile #77).
- [ ] Decide Bellkeeper physics: keep its own (gravity 880, wider timing window)
  and signal the change, or adopt Expedition's (a versioned shared change).

### 4. Minimum polish

- [x] Tier 1 feel, from `shared/expedition-presentation-v1.json`: a stage tip on
  Game Over, a best-height line and NEW BEST popup, sky colour bands every 500 m,
  and a render-only flash plus vibration on PERFECT (Vibration setting where the
  browser supports it). Native mirrors the same file.
- [x] Daily Climb and share text (`shared/expedition-daily-v1.json`): one course
  per local calendar date, first finished run is the scored result, Copy result
  on its end panel. Owner: confirm local date rather than UTC for the BC launch.
- [x] Daily ghost (`shared/expedition-ghost-v1.json`): the scored Daily run's path
  replays as a faint climber on later runs of the same date. Local only.

- [x] Sound volume and reduced-motion settings (Controls dialog). Reduced motion
  follows the system setting until chosen; it removes particles and UI transitions
  and holds the camera during camp, Skyhook and recovery returns. Native matches,
  except it defaults to off (Godot cannot read the OS setting on mobile).
- [ ] Profile frame times on a real low-end phone. Measured 2026-12-11: a run
  save is 895 bytes and 0.01 ms, a sim step 0.006 ms, and per-frame script time
  about 0.4 ms on desktop; the canvas is capped at 2x pixel ratio. No CPU hot
  spot remains, so the open risk is GPU fill from `shadowBlur` glows, which only
  a device can show.

### 5. Native parity and release (`carve-mobile`)

- [x] Avatars, audio and named regions (carve-mobile main, 2026-12-11).
- [ ] Fix the iOS Release soak watchdog failure.
- [ ] Physical phone and tablet qualification.
- [x] Release app identity: `com.zengks.carve` "CARVE" 1.0.0 (1), Expedition only;
  Android release has no INTERNET permission.
- [ ] Apple Developer Program and Google Play Console accounts.
- [ ] Store listings: name, description, screenshots, icon, age rating.

### 6. Legal and publishing

- [ ] Privacy policy URL — draft in PR #32 (`docs/privacy-policy-draft.md`),
  needs owner details and native confirmation.
  Privacy policy URL (check each store's current requirement; plan on
  needing one even with no data collection) and matching App Store privacy label / Play data-safety form.
- [ ] Web 1.0 release from `main`; then BC (Canada) soft launch on iOS and Android.
- [x] Retention measurement: device-only counters (owner chose local only,
  2026-12-11), copied by testers. See `docs/soft-launch-stats.md`.
- [ ] Set soft-launch success and stop criteria (e.g. day-2 return, median run).
- [ ] Privacy page (#32): mention that play stats stay on the device.

## After launch

- Content depth: more milestone encounters (e.g. 600 m, 900 m), long-term goals (cosmetic
  unlocks, achievements, daily seeded climb), music from the preview auditions.
- Accounts and cloud sync: a whole-save sync contract agreed by both platforms,
  then the parked account stack. Decide where the chosen climber lives: web keeps
  it in Profile; native keeps it with device settings (`user://settings-v1.json`).
- Monetization: one model from `docs/expedition.md`, after retention data.
  Native digital goods must use App Store and Google Play billing with restore.
- Settings: colourblind palette, key remapping, graphics quality; offline web play.
- Code health: remove dead pre-Flow course branches after migrating saves they read.
