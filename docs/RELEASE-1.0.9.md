# 1.0.9

Prevent the background IndexTTS adapter from opening a Windows terminal.

On the affected Windows installation, the virtual environment's `python.exe` redirected to a second console Python process. Detaching the outer process did not prevent the redirected interpreter from allocating a console. The terminal title showed the IndexTTS Python executable, and a console-attachment probe confirmed the inner process owned a console.

- Prefer a sibling `pythonw.exe` for both plugin-triggered startup and the long-lived adapter service.
- Use `CREATE_NO_WINDOW` and hidden startup information while preserving Windows Job breakaway for persistence.
- Add Node and Python regression tests for windowless interpreter selection, including fallback when `pythonw.exe` is absent.

Acceptance: replaced the idle local adapter, confirmed the resulting interpreter processes had no console attached, and verified adapter health. The existing 9B service remained healthy. Four Node speech-adapter tests and four Python adapter tests passed; static component checks passed. An already-open user PowerShell session was left intact.
