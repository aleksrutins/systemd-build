# Notes for agents

## Web frontend

Always keep the web frontend in sync with its design file, the Claude Design artifact [systemd-build web frontend](https://claude.ai/artifact/13ahfWiWLMyc8dw9c5tZ2q).

- Before changing how the frontend looks or behaves, read the design's current version. It may have changed since the code was last matched to it.
- When one changes, change the other in the same piece of work. If you can't open or edit the design, say what is now out of sync.
- The design's `project/theme/palette.css` and the colours at the top of `assets/style.css` have the same names and values. Its `project/theme/theme.js` corresponds to `assets/theme.js`, and its screens to the pages in `src/web/page`.
