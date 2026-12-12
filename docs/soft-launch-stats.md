# Soft-launch play stats

The owner decided on 2026-12-11 to use local counters only. The game counts play
on the device and never uploads anything. The shape is defined in
`shared/expedition-stats-v1.json`, and web and native record the same fields.

## What is counted

- Times the game was opened, runs started, and Daily runs.
- Game Overs and banked runs.
- Seconds played, and the best height.
- Lives lost by stage and by 100 m height band.
- The distinct local dates a run was started (the last 60). Day-2 return is
  computed from these dates.

No names, IDs, times of day or device details are recorded.

## How testers share them

Open Controls and press **Copy play stats**. This copies one line of JSON
starting with `{"contract":"expedition-stats-v1",...`. If the clipboard is
blocked, the text is shown instead, ready to select. Testers paste the line into
whatever channel the test uses.

## Reading them

- **Day-2 return:** `days` contains the date after `first`.
- **Where players fail:** look at the largest buckets in `lost_by_stage` and
  `lost_by_100m`.
- **Session length:** `seconds / (gameover + banked)` gives the average ended
  run.

Success and stop criteria for the soft launch are still to be set before launch
(see TASKS.md).
