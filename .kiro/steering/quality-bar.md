# Quality bar (2026-12-08)

- First frame renders before any asset beyond the HTML/JS bundle is fetched. Heavy models and audio load lazily.
- The game fills the window at 1920x1080, 1366x768, 2560x1440, 3440x1440 and 1024x640 and handles live resize.
- Every broadcast cue has a caption and a visual cue. Muted play loses no information.
- Pause on `og.onPause`, window blur and Esc. Mute on `og.audio.onHostMute`.
- Each commit is small and typechecks. Record the source and licence of every new asset in CREDITS.md.
