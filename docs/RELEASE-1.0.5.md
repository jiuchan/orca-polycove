# 1.0.5

Fix Windows restart-with-debugging support. A Bun AOT plugin worker previously resolved its own runtime as the desktop application, so relaunch targeted plugin processes instead of the Orca window.

- Resolve both CLI and Bun AOT runtime paths to the installed desktop executable.
- Match the full executable path when finding the desktop PID, excluding daemon profiles and helper runtimes.
- Start the relaunch helper outside the caller's Windows Job before closing the desktop, so plugin shutdown does not terminate the helper.
- Bind the debugging endpoint to loopback and retain independent-helper logs.
- Poll known PIDs during shutdown instead of repeatedly querying every process.

Validation: runtime path regression passed for both Windows layouts, the independent launcher probe passed, component static checks passed, and an actual desktop restart returned a healthy `http://127.0.0.1:9333/json/version` with the expected startup flags. The normal close attempt timed out and the helper used its existing bounded force-close fallback before successfully relaunching.
