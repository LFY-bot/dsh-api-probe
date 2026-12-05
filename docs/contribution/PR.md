# feat: add verified API providers from probe results

A successful API check previously ended with a report. Users then had to re-enter the same endpoint, credential and model in DSH settings, which could accidentally save a different configuration or an untested model.

This change adds **Add to models** beside the existing report actions. After the complete check and real conversation sample succeed, users enter only a Provider ID and display name. A Host-held snapshot supplies the normalized endpoint, original credential, actual authentication carrier and selected model. Confirmation creates one new provider with one verified model in the active profile, stores the key through DSH credentials, verifies the catalog, and leaves the selected/default model and existing sessions unchanged.

## Behavior and consistency

- Reuses the existing panel, form/card/button styles and Chinese/English dictionaries; no UI framework or additional dependency.
- Any probe parameter change, cancellation, rerun or profile change invalidates the unused snapshot, including a change back to the previous value. Name-only validation and pre-write conflict corrections do not need another probe; previous operation receipts remain idempotent.
- Admission authenticates the actual peer and requires the owner role used by native settings HTTP writes. Paired-device probe access does not grant settings write access.
- The configuration editor checks namespace collisions inside the Host profile lock. Existing, built-in and deployment IDs are rejected; no overwrite, merge or generated suffix.
- Lost/timeout responses reconcile the same operation. An uncertain result never triggers a second create. Catalog failures report **saved, refresh failed** and retry catalog verification only.
- Provider configuration contains a private credential reference, not the key. Response streams redact raw and URL-encoded key echoes; save failures do not expose raw exceptions. A definite failure can retain an operation-owned credential and warn accordingly. No automatic credential deletion races a newly added shared reference.

## Host compatibility

The implementation was checked against installed DSH Desktop **0.2.2-rc.5** and reuses its `connection`, `profileContext`, `configEditor`, `settings`, `credentials` and `llm` seams. No core/ASAR modification is required. A missing seam leaves the original check/report path available.

OpenAI checks map to `openai-completions` with Bearer authentication. Anthropic checks map to `anthropic-messages` only with normal X-Api-Key authentication and a verified base ending in `/v1`; removing exactly that final segment for the SDK preserves the actual `/v1/messages` request path and any earlier prefix. OAuth-like keys, non-equivalent auth, Gemini registration, configured proxy and insecure TLS are blocked with explicit reasons. Existing Gemini probing is retained.

## Actual validation

Main Agent ran the original three suites and three new mock suites separately on Windows / Node 24.19.0:

| Command | Result |
| --- | --- |
| `node tests/run_tests.js` | exit 0, 129 checks |
| `node tests/run_client_tests.mjs` | exit 0, 75 checks |
| `node tests/run_route_tests.js` | exit 0, 26 checks |
| `node tests/run_registration_tests.mjs` | exit 0, 13 scenarios |
| `node tests/run_registration_client_tests.mjs` | exit 0, 30 scenarios |
| `node tests/run_provider_host_tests.mjs` | exit 0, 21 scenarios |

294 checks/scenarios passed; original assertion counts did not drop. The route count assertion now requires exactly the original two routes plus the new registration route. CI retains the original suites and adds the registration suites to the existing Node 20/24 × Linux/Windows matrix; that remote matrix was not executed in this session.

Syntax/diff checks and offline provider-structure validation passed. `npm pack --dry-run --json` verified the two new Host modules and usage documentation are included, while local evidence and trails are excluded. The installed OpenAI/Anthropic SDKs also passed three request-path/authentication checks using injected fetch only; no paid API or user credential was used. See the accompanying validation record and independent review for exact target fingerprints and coverage limits.

## Remaining acceptance gates

This local branch is **not declared release-ready**. Browser control could not connect to the existing debugging endpoint. No real-profile installation, actual selector update, theme/narrow-screen/native focus checks or before/after screenshots were performed; hook-driven client tests do not establish layout behavior. Existing repository screenshots show the baseline only.

The saved-result card includes **Open model settings** when the Host provides `settingsNavigation.openSection(sectionId)`, and falls back to a truthful “sidebar Settings → Models” instruction on older hosts. The companion DSH change adds this service in the settings shell's access-controlled lifetime without replacing its launcher. It is maintained separately in `dsh-host-settings-opener` on `feat-settings-open-command`, based on `dsh-v0.2.2-rc.5`; it is not merged into the installed Host or published remotely.

Independent verification is complete for the code and mock-test scope. Fresh reviewers confirmed both validation fixes, the final fixture cleanup, unchanged original assertion counts, and 18/18 target fingerprints. The final review found no new product regression or assertion weakening. See [VALIDATION.md](VALIDATION.md) for commands, results and evidence boundaries.

No remote Fork, push, PR creation, publication or user profile mutation occurred in this development session.
