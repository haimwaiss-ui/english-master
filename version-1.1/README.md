# English Master — Version 1.1 (isolated workspace)

This directory is an isolated working copy of the stable `main` application. It is intentionally not wired to production deployment. Do not merge or deploy until the owner explicitly approves.

## Baseline
- Source branch: `main`
- Source commit: `134b5143f6bbfc043e414709f9b7dc5a5a137239`
- Supabase project: `wyosunogdkbaychelsnh` (read-only audit performed; no database mutations made)

## Verified data audit
- Vocabulary rows: 7,000
- Missing Hebrew translations: 3,304
- Missing English examples: 7,000
- Missing Hebrew examples: 7,000
- `vocabulary` currently has a public `UPDATE` policy for `anon` and `authenticated` scoped only by `translation_he IS NULL`; this is not an adequate controlled editorial workflow.

## Version 1.1 workstreams
1. Vocabulary quality pipeline: generate candidate translations/examples into staging, validate shape and language, retain source/provenance, review uncertain entries, then promote approved content only. Never bulk-write model output directly into `vocabulary`.
2. Assessment engine: deterministic question records, normalized answer keys, four-option uniqueness checks, duplicate/target-word avoidance, distractor validation, and persisted attempt history.
3. FSRS migration: implement against a pinned, documented FSRS implementation; preserve legacy scheduling fields and add versioned scheduler state. No silent conversion or production data rewrite.
4. E2E checks: browser-level login/profile selection, Supabase reads/writes, review persistence, assessment flow, conversation continuation, and Gemini failure handling.
5. Security: replace public vocabulary updates with a controlled, auditable publishing path after confirming all current app write paths and authorization model.

## Safety rules
- `main` and production deployment are not modified from this workspace.
- No Supabase schema/policy/data changes until migration is reviewed and explicitly approved.
- No AI-generated translation is considered verified solely because it is syntactically valid.
- Any failing test blocks promotion.
