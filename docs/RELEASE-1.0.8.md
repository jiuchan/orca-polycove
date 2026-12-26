# 1.0.8

Replace the Chinese-target retry's inherited broad instructions with a dedicated Chinese translation prompt. The previous retry appended an instruction to the same prompt that had produced the echo, which still failed for a second version-announcement message.

The replacement explicitly translates natural language inside `inputs` and inline wrappers, preserves placeholders and identifiers, and distinguishes JSON string quotes from quoted logs. Persistent unchanged prose continues to be rejected rather than silently marked as translated.

Validation used the exact output associated with the user's red-bordered EN capsule: clicking ZH now selected Chinese, cleared the failed state and displayed 69 Han characters. A new opt-in local-model regression test covers that announcement's three formatted segments. With `POLYCOVE_LIVE_TRANSLATION=1`, all three target-translation tests passed against the installed local model; static component checks passed. The live test uses the configured loopback endpoint and incognito mode, and is skipped by default.
