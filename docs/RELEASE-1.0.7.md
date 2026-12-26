# 1.0.7

Fix output language switching accepting unchanged source prose as a successful Chinese translation.

The affected ZH click completed its RPC and selected Chinese, but the model echoed all three English input segments. The overlay correctly rendered those results, which looked like an unresponsive button, and the echoed response was cached.

- Detect unchanged natural-language prose for Chinese translation directions, excluding common code/identifier cases.
- Retry echoed segments once with explicit Chinese instructions, preserving segment and placeholder validation. A repeated echo produces an error rather than a false success.
- Version the translation cache key to bypass older echoed results without deleting user data.
- Show translation errors in the visible composer notice as well as the capsule tooltip.

Validation: a real ZH button click on the affected English output produced visible Chinese text (48 Han characters), selected ZH, and no error. Added tests cover echo detection, code exceptions, successful retry, and rejection after a second echo. Standalone tests: 27 passed, one live Ollama test skipped; static component checks passed. This is a targeted echo check, not a general translation-quality guarantee.
