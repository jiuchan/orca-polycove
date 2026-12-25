# Contributing to PolyCove

## Local Development

```sh
orca plugin types .
orca plugin validate .
orca plugin test .
orca plugin check .
orca plugin dev load .
```

## Runtime Syntax & Unit Checks

The `runtime/` and `browser/` scripts have zero npm dependencies and can be checked directly with Node.js (22+):

```sh
node --check runtime/guard.mjs runtime/voice.mjs runtime/phrasebook.mjs runtime/translator.mjs runtime/cdp-bridge.mjs runtime/app-relaunch.mjs browser/overlay.js
node --test runtime/suite.test.mjs
```

## Publishing a Release

1. Update `version` in `orca-plugin.json`.
2. Run `orca plugin validate .`, `orca plugin test .`, and `orca plugin check .`.
3. Commit your changes and verify `orca plugin release-entry .` succeeds.
4. Push a new immutable Git tag (never move or force-push an existing tag).
