# 1.0.6

Fix repeated flashing of the input-box translation capsule caused by competing CDP bridges.

A slow Windows process-command-line query was treated as a dead bridge. The watchdog then started another bridge, while the previous process continued running. Their different session tokens caused repeated overlay teardown/reinjection and rejected requests.

- Retain a known live bridge when its command-line query times out; verify its recorded script belongs to the current installation.
- Treat the private PID record as ownership: superseded bridges retire and cannot inject UI or handle bindings after losing ownership.
- Avoid killing an unverified process during shutdown. Removing ownership lets a cooperating old bridge retire without relying on a successful CIM query.
- Prevent check/dev workers from clearing an installed worker's ownership record during cleanup.
- Add an isolated two-process regression test verifying that the replaced bridge exits without deleting the replacement's record.

Acceptance on the affected Windows installation found five bridges. After removing only the stale PolyCove bridge processes and installing the fix, one bridge remained. The live capsule changed from nine removals/reinsertions over twelve seconds to zero, preserving the same DOM node and no idle animation. Standalone runtime tests: 25 passed, one live Ollama test skipped; static component checks passed.
