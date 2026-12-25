# Security Policy

## Security Design

- **API keys never hit disk or `process.env`**: secrets are stored in Orca's encrypted secrets vault (`secrets:own`) and passed to helper processes once over `stdin`.
- **Minimal environment inheritance**: child translation and bridge processes receive only an explicit allowlist of standard OS variables.
- **Strict transport checks**: cloud endpoints must use `https://` with redirects blocked (`redirect: 'error'`); plain `http://` is permitted only on loopback (`127.0.0.1` / `localhost` / `::1`) for local Ollama.
- **Scoped CDP injection**: the optional overlay attaches exclusively to `file://`, `app://`, or `orca://` Orca shell pages—never `http://localhost` or external tabs. The page-side namespace does not expose the invoke function or plaintext session token; every binding call is authenticated with a closure-scoped random token (`timingSafeEqual`) and rate-limited.
- **Private local files**: `~/.orca/polycove/` uses mode `0700`; files are written atomically with mode `0600`. Incognito mode skips writing caches, origin maps, and study notes to disk.
- **Credential & formula guards**: outbound cloud requests and study notes reject common secret patterns (`sk-`, `ghp_`, `AKIA`, private keys, JWTs, etc.). CSV exports neutralize spreadsheet formula prefixes.
- **Safe DOM rendering**: model output is inserted exclusively as plain text nodes; cloned `<a>` shells strip `href` attributes.
- **Clean lifecycle**: stopping, disabling, or unloading the plugin terminates the bridge daemon and active speech process outside of an explicit Orca relaunch window.

## Clipboard and optional backups

The Copy buttons write text to the system clipboard on demand. The plugin does not read clipboard contents. The chat selection toolbar starts translation only when you choose that action.

Local folder / OneDrive backup requires an explicit absolute (or `~/`) path and writes a new timestamped CSV atomically (`0600`) without modifying folder permissions. Google Drive backup requires a local rclone configuration. rclone handles Google authorization and credentials separately from PolyCove. Use a private destination and the [`drive.file` scope](https://rclone.org/drive/). The panel lists configured Drive names when requested. On confirmation, the worker verifies the destination name and record count and streams the CSV to rclone over standard input. Incognito mode and detected credential patterns block both local folder and Google Drive backups.

The CSV is plain text. Review saved pairs for confidential information before uploading, since pattern checks cannot identify every secret. Shared folder permissions can expose the file to other users. Remove old backups in Google Drive separately.

## Known Inherent Trade-off

The **Workbench / Compact / Review** panel modes work with **zero debug ports**.

Enabling the optional in-chat capsule overlay requires relaunching Orca with `--remote-debugging-port=9333` bound to `127.0.0.1`. Chrome DevTools Protocol has no built-in authentication, so other local processes running under your OS account can connect while the port is open. Leave the overlay disabled if you do not need inline chat buttons.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on the repository instead of opening a public issue.
