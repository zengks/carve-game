# Expedition reference vectors

The source is the production course. Version 2 was recorded after the Flow retune
(`FLOW_GOOD` 6, `FLOW_WEAK` 1), with Expedition layout 2 and the opening-lesson
notice rule. The vectors run
the released JavaScript through the existing headless browser stubs. They can
be used from either repository without a browser, a device, or player data.

Run `node tests/expedition-reference.mjs` to check the fixture against the
source. Run it with `--write` to regenerate the JSON after an intentional
revision. Keep the fixture out of production exports.

`shared/fixtures/expedition-reference-v2.json` contains:

- Eight layout windows at seeds 1, 44, and 76, from spawn past 23,000 m. Each
  window gives the seed, world Y, active game time, generated row and complete
  block, pole, token, portal, zone and landmark arrays. Ferry `x` is evaluated
  at the given time. `homeX` is the static origin. The generator also checks
  that returning from nearby and far higher windows reconstructs the same IDs
  and geometry.
- Eight fixed-step traces for neutral ground release and a fresh air hold, ground
  launch and steering, GOOD and PERFECT
  catches and releases, overhold expiry, a checkpoint fall, the Courier stake
  and Rocket Pulse, and an input-only climb from ground to Bellkeeper eligibility.
  The wall, fall and camp cases start from deliberately placed states. The
  ground-start trace uses only pad input and stops on a solid ledge at 397 m.
- Four frame-clock vectors for 60 and 120 Hz display cadence. Physics advances
  in 120 Hz ticks. The browser accumulates 78% of real elapsed time while
  gripping a wall or pole. Fresh ground charge uses normal time.

For each trace, load `initial` with the given seed and use the recorded actions
before the next physics tick. Event triples are `[tick, name, optional value]`.
`down` assigns a fresh pointer at X=200, `move` records horizontal pixels relative
to that origin, and `up` uses the last aim. `camp_open`, `contract`, `camp_close`
and `pulse` are semantic actions. `return` advances the transition clock by the
given seconds without stepping physics. `after_actions` is the count of events
already applied when the sample was taken, including events at the same tick.
Data uses the browser's y-up coordinates. Compare integer fields, IDs, states
and Booleans exactly, and allow for floating point differences on decimal fields.

These are simulation comparisons. The shared Bellkeeper outcome fixture covers
settlement semantics. One-thumb delivery, reload through the app lifecycle,
boss completion and return still need device-level tests on the native build.

## Versions

- **v2** (current): what `tests/expedition-reference.mjs` verifies. It differs from v1 in:
  - `tuning`: `FLOW_GOOD` 8 → 6 and `FLOW_WEAK` 3 → 1, and the Flow values in the
    traces that follow from them.
  - Terrain windows above the first 690 m: they now use Expedition layout 2.
  - `noticeTime` in two traces and two clocks: a first shard pickup during the opening
    lessons no longer shows a notice.
- **v1**: recorded at web `c4dffb6`. It is kept byte-for-byte as a frozen record of the
  old tuning and is no longer verified against the game.
