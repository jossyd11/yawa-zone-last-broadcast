# Requirements: Last Broadcast core loop (2026-12-08)

1. WHEN a raid starts THE game SHALL place the player in the single map with a broadcast countdown of about 6 minutes.
2. THE player SHALL scavenge loot containers and enemy drops, and carry unbanked loot at risk.
3. WHEN the countdown ends before the player extracts THE raid SHALL end as a loss and unbanked loot SHALL be lost.
4. WHEN the player enters the extraction rift after it opens THE raid SHALL end as a win and carried loot SHALL be banked.
5. THE game SHALL have 3 new enemy types, 6 to 8 weapons or tools, and 3 frequencies (fire, flood, storm) that change map rules and loot pay-out.
6. THE hub SHALL let the player spend banked loot on upgrades and pick one or two frequencies (combos).
7. AT raid end THE game SHALL show a run summary and submit the score to the `points` leaderboard when the SDK is present.
8. THE game SHALL run with keyboard and mouse only, optional gamepad, and respond to window resize.
9. THE game SHALL pause on `og.onPause` and mute on `og.audio.onHostMute`.
10. THE game SHALL render its first frame with no network access and work when the SDK is absent.
