# Security Policy

## Security Design

- **No host tampering or debug ports**: PolyCove runs strictly inside Orca's standard sidebar panel and Host API surfaces. It does not restart Orca, open `--remote-debugging-port`, attach via CDP, or inject scripts into Orca's renderer.
- **No arbitrary external process spawning from config**: IndexTTS 2.5 integration connects exclusively to a user-started loopback HTTP server (`http://127.0.0.1:<port>`). It never reads or executes launcher/binary paths from external JSON configuration files.
- **API keys never hit disk or `process.env`**: secrets are stored in Orca's encrypted secrets vault (`secrets:own`) and passed to helper processes once over `stdin`.
- **Minimal environment inheritance**: child translation processes receive only an explicit allowlist of standard OS variables.
- **Strict transport checks**: cloud endpoints must use `https://` with redirects blocked (`redirect: 'error'`); plain `http://` is permitted only on loopback (`127.0.0.1` / `localhost` / `::1`) for local Ollama, keyless loopback OpenAI-compatible relays, and local IndexTTS 2.5.
- **Private local files**: `~/.orca/polycove/` uses mode `0700`; files are written atomically with mode `0600`. Incognito mode skips writing caches, origin maps, and study notes to disk.
- **Credential & formula guards**: outbound cloud requests and study notes reject common secret patterns (`sk-`, `ghp_`, `AKIA`, private keys, JWTs, etc.). CSV exports neutralize spreadsheet formula prefixes.
- **Clean lifecycle**: stopping, disabling, or unloading the plugin terminates any active speech playback process cleanly.

## Clipboard and optional backups

The Copy buttons write text to the system clipboard on demand. The plugin does not read clipboard contents.

Local folder / OneDrive backup requires an explicit absolute (or `~/`) path and writes a new timestamped CSV atomically (`0600`) without modifying folder permissions. Google Drive backup requires a local rclone configuration. rclone handles Google authorization and credentials separately from PolyCove. Use a private destination and the [`drive.file` scope](https://rclone.org/drive/). The panel lists configured Drive names when requested. On confirmation, the worker verifies the destination name and record count and streams the CSV to rclone over standard input. Incognito mode and detected credential patterns block both local folder and Google Drive backups.

The CSV is plain text. Review saved pairs for confidential information before uploading, since pattern checks cannot identify every secret. Shared folder permissions can expose the file to other users. Remove old backups in Google Drive separately.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on the repository instead of opening a public issue.
