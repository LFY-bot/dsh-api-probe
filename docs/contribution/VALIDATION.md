# Validation record — verified provider registration

## Scope and verdict

Candidate: local branch `feat-verified-provider`, based on `b7be4ed4febfda2e67b23538b4aed1867bfa8475`, with uncommitted changes. Runtime: Windows, Node `v24.19.0`. Inspected Host: DSH Desktop `0.2.2-rc.5`, Electron `44.7.0` / Node `24.21.0`.

**The code and covered mock behavior are independently verified. The complete first-version acceptance checklist is not complete.** The settings-navigation control has a separate DSH implementation, focused tests, and independent verification in its covered scope; real installed-UI/profile checks remain outstanding. This record does not claim release readiness, an upstream PR, or a remote CI run.

## Final independent verification

The final `pstack_review` Agent `verify-registration-v5` (moonshotai/kimi-k3.1-pro), which did not implement the feature, verified the final code/test fingerprint set and reported no new product regression or assertion weakening. Its report and command logs are in the local evidence directory `.evidence/dsh-api-probe/review-v5/`.

| Check | Actual command, cwd = repository root | Result |
|---|---|---|
| C02 | `node tests/run_tests.js` | exit 0; 129 checks |
| C03 | `node tests/run_client_tests.mjs` | exit 0; 75 checks |
| C04 | `node tests/run_route_tests.js` | exit 0; 26 checks |
| C05 | `node tests/run_registration_tests.mjs` | exit 0; 13 scenarios |
| C06 | `node tests/run_registration_client_tests.mjs` | exit 0; 29 scenarios |
| C07 | `node tests/run_provider_host_tests.mjs` | exit 0; 21 scenarios |
| C08 | `node tests/check_providers.mjs` | exit 0; offline structure validation, no network |
| C09 | `git diff --check` | exit 0; no whitespace errors |
| C10–C13 | `node --check lib/index.js`; `node --check lib/client.js`; `node --check lib/registration.js`; `node --check lib/provider-host.js` | each exit 0 |
| C14 | `node .evidence/dsh-api-probe/review-v3/probe-v3-client.mjs` | exit 0; separate blur-trim and submit-without-blur assertions, 65/101-character acceptance, one create/probe, no invalidation |

The reviewer recomputed all 18 source/test/document hashes before and after its checks, independently reconstructed the two pre-cleanup fixtures, and confirmed the only final fixture change was removing the obsolete, unused `limits` field. The six original-plus-new suites total **294 passing checks/scenarios** (129/75/26/13/30/21). Original suite counts did not decrease; no original assertions were removed or wrapped in weaker conditions. The route-count assertion now requires the two original routes plus the new registration route.

A previous independent review, `verify-registration-v3` (MiniMax-M4), also ran the six suites and a fresh baseline archive of the original three suites. It verified the Host schema/write-validation path accepts long IDs/names, the two-layer and real registration-route flows, owner refusal, idempotency, collision preservation, credential-reference-only configuration, catalog-only retry, browser-persistence exclusion, and report/response redaction. Its logs and probes are in `.evidence/dsh-api-probe/review-v3/`.

These checks run against mock APIs and an in-memory Host seam unless explicitly identified as installed-schema/SDK checks. They do not establish real profile persistence, browser layout, or selector visibility.

## Installed Host request fidelity

`ELECTRON_RUN_AS_NODE=1 DSH_INSTALL_DIR='<installed @deepseek-ai/dsh directory>' '<DeepSeek Harness executable>' .evidence/dsh-api-probe/sdk-check.cjs`

Main Agent result: exit 0, 3/3. Using only injected `fetch` and a synthetic key, the installed OpenAI SDK produced the expected `/chat/completions` path and Bearer header; the installed Anthropic SDK produced the expected standard and custom-prefix `/v1/messages` paths and `x-api-key`, with no Bearer header. No network, real credential or profile write occurred.

`npm pack --dry-run --json` previously returned exit 0 and confirmed both new Host modules and the usage document are included while local evidence/trails are excluded. The main Agent also ran the complete six-suite sequence and `git diff --check` after the final fixture cleanup; the combined command returned exit 0. Independent checks above provide the separately recorded per-suite exit codes for that same code/test target.

## Executed failures and interrupted checks

- An early new-route test run exited 1 because its request fixture yielded strings instead of HTTP bytes; changing the fixture to `Buffer` fixed the test. It was a fixture error, not a product failure.
- The first updated long-name client scenario exited 1 because the new assertion counted a nonexistent `body.action === "probe"`; the filter was corrected to match the request URL, after which the scenario passed.
- `verify-registration-v2` and `verify-registration-v4` were interrupted before producing final reports. Their incomplete results were not accepted as final evidence. A replacement reviewer completed v3, and v5 completed final verification.
- The interrupted v2 left a `host-schema-v2.out` that could not be reproduced by ordinary Node. The v3 reviewer ran the script and observed exit 1 (`Cannot find module` inside ASAR), rejected that stale output, and independently reran the checks with the Electron runtime. Only the latter results are used.
- The v3 reviewer retained two failed attempts caused by incorrect adapter input and unsupported TypeScript stripping, then covered the intended behavior through the compiled Host `apply` path. The v5 reviewer retained and corrected a fingerprint-comparison scripting error; its final before/after comparison was 18/18 with no unexpected source changes.
- Several tool calls were rejected before execution due to missing/invalid tool arguments; these were not test failures. Browser inspection failed to connect to `http://127.0.0.1:9222`; no alternative browser or server was started.

## Deliberate scope limits and remaining gates

### F01 — companion DSH interface implemented and independently verified in its covered scope

The saved-result card now calls `settingsNavigation.openSection('models')` when that service exists and otherwise retains the **Settings → Models** text instruction. The companion DSH change registers this service through `ctx.provide` inside the settings shell's `whenAccess` lifetime and removes it on unload. Its assembled Web-client test covers opening the default section and Models, preserving launcher entries, access refusal, disposal and declarer reload. The plugin test covers the clickable action, the old-Host fallback, and disposal downgrading the button back to the text instruction.

An independent reviewer of the navigation interface (`verify-settings-navigation-v6`) verified the final code/composite-test scope: shell suite 12/12, plugin suites 294 checks, both fingerprint sets matching, no new regression in the covered scope. A subsequent reviewer (`verify-settings-navigation-v9`) verified the per-instance isolation fix: it confirmed all 25 fingerprints, ran a two-instance isolation probe (each apply's opener routes only to its own service; disposal of one instance does not affect the other and degrades to the text instruction), and re-ran all six plugin suites green. Real double-root Cordis composition and real browser behavior remain unverified. These changes are maintained separately in `dsh-host-settings-opener` on `feat-settings-open-command`, based on `dsh-v0.2.2-rc.5`; they are not merged into the installed Host.

### Real application/UI evidence — INCONCLUSIVE

No real-profile installation, actual configuration/credential write, cross-process disk concurrency, actual model-selector update, theme/narrow-screen/native-focus check, or before/after screenshot was performed. Hook-driven tests are not browser or layout evidence. Existing repository screenshots show only the baseline. Browser control was unavailable; mock pages and old screenshots were not substituted.

### Deferred recovery work

In-memory status recovery supports panel remounts, not a full Host restart. Partial failures can retain an operation-owned credential; automatic orphan cleanup is deliberately absent because the public APIs do not supply a shared reference/deletion lock. Shared or old credentials are never automatically deleted.

### Not executed

Remote Node 20/24 × Linux/Windows CI, online provider checks, Fork, push, upstream PR creation, publication, and changes to the user's actual profile/default model/sessions were not performed.
