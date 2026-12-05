import assert from "node:assert/strict";
import { createProviderHost, protocolFor, validateNames } from "../lib/provider-host.js";
import { createRegistration } from "../lib/registration.js";

// Memory-only public Host seam. The editor serializes its callbacks just as rc.5
// does; no real profile, credential store, network, or installation is modified.
function fixture() {
	const entry = { options: { id: "renamed-pi-entry", name: "@deepseek-ai/dsh-llm-pi-ai", config: {
		providers: { existing: { apiKeyEnv: "EXISTING_SECRET", models: [{ id: "old-model" }] } }, extra: { preserve: true },
	} }, fiber: {}, disabled: false };
	const other = { options: { id: "other-adapter", name: "@deepseek-ai/dsh-llm-deepseek", config: { providers: { deployment: { baseURL: "https://existing.test" } } } }, fiber: {} };
	const store = new Map([["EXISTING_SECRET", "old-key"]]);
	const calls = { set: [], unset: [], edit: 0, emit: [], models: [] };
	let lock = Promise.resolve();
	const ctx = {
		profileContext: { name: "test-profile" },
		connection: { admit: (req) => req.rejection ? { rejection: req.rejection } : { peer: { principal: { kind: req.kind }, signal: req.signal ?? new AbortController().signal } },
			admitConnection() { throw new Error("POST must never claim a socket"); } },
		credentials: {
			describe: async (ref) => ({ configured: store.has(ref), writable: true }),
			resolve: async (ref) => store.has(ref) ? { value: store.get(ref), source: "file" } : undefined,
			set: async (ref, key) => { assert(!store.has(ref), "must not overwrite existing credentials"); calls.set.push(ref); store.set(ref, key); },
			unset: async (ref) => { calls.unset.push(ref); store.delete(ref); },
		},
		configEditor: {
			configuration: () => [entry, other].map((entry) => ({ entry, inherited: entry.options.config, override: {} })),
			edit(currentEntry, change) {
				calls.edit++;
				const run = lock.then(async () => {
					assert.equal(currentEntry, entry);
					await ctx.beforeEdit?.();
					const next = change(structuredClone(entry.options.config), {});
					await ctx.afterCandidate?.(next);
					entry.options.config = next;
					await ctx.afterCommit?.();
				});
				lock = run.catch(() => {});
				return run;
			},
		},
		settings: { describe: (options) => {
			assert.equal(options.redactSecrets, true);
			return [entry, other].map((row) => ({ ns: row.options.id, value: structuredClone(row.options.config), revision: 7 }));
		} },
		llm: {
			listConfigurableProviders: () => ["openai", "anthropic", ...Object.keys(entry.options.config.providers)].map((provider) => ({ provider, settingsNs: entry.options.id, settingsPath: ["providers", provider] })),
			listProviders: () => [{ id: "active-only" }, ...Object.keys(entry.options.config.providers).map((id) => ({ id }))],
			listModels: async (provider) => { calls.models.push(provider); return (entry.options.config.providers[provider]?.models ?? []).map((model) => ({ provider, id: model.id, name: model.id })); },
		},
		emit: async (...args) => { calls.emit.push(args); },
		get(name) { return this[name]; },
	};
	const item = (extra = {}) => ({ profile: "test-profile", baseURL: "https://gateway.test/prefix/v1", protocol: "openai-completions",
		modelId: "model-test", key: "test-private-key", scheme: "bearer", expiresAt: Date.now() + 10000,
		providerId: "new-route", displayName: "新路线", operationId: "operation-00000001", state: "pending", ...extra });
	return { ctx, entry, other, store, calls, item, host: createProviderHost(ctx) };
}
const tests = [];
const test = (name, run) => tests.push([name, run]);
const safe = (result) => {
	const expected = ["ok", "state", "providerId", "modelId", "profile", "operationId"];
	if (result.code) expected.push("code");
	if (result.credentialRetained) expected.push("credentialRetained");
	assert.deepEqual(Object.keys(result).sort(), expected.sort());
	assert(!JSON.stringify(result).includes("test-private-key"));
	assert(!JSON.stringify(result).includes("DSH_API_PROBE_"));
};

test("names follow the Host grammar without plugin length caps", () => {
	for (const id of ["__proto__", "constructor", "prototype", "Camel", "a--b", "a-", "-a", "a_b", ""]) assert.equal(validateNames(id, "Name").code, "invalid-id");
	for (const name of ["", "  ", "a\nb", "a\u0000b", "a\u202eb"]) assert.equal(validateNames("valid-id", name).code, "invalid-name");
	assert.deepEqual(validateNames("  a1-b2  ", "  测试  "), { ok: true, providerId: "a1-b2", displayName: "测试" });
	// The installed Host schema accepted 65-character ids and 101-character names.
	assert.equal(validateNames("a".repeat(65), "名".repeat(101)).ok, true);
	assert.equal(validateNames("a", "😀".repeat(51)).ok, true);
	assert.equal(validateNames("a".repeat(200), "名".repeat(300)).ok, true);
	assert.equal(protocolFor("openai"), "openai-completions");
	assert.equal(protocolFor("anthropic"), "anthropic-messages");
	assert.equal(protocolFor("gemini"), "google-generative-ai");
	assert.equal(protocolFor("constructor"), undefined);
});

test("admission accepts only owner, without claiming a socket", () => {
	const { host, ctx } = fixture();
	assert.equal(host.authorize({ kind: "owner" }), true);
	for (const req of [{ kind: "paired" }, { rejection: 401 }, { rejection: 403 }, {}]) assert.equal(host.authorize(req), false);
	assert.equal(host.authorize({ kind: "owner", signal: AbortSignal.abort() }), false);
	ctx.connection.admit = () => ({ peer: { principal: { kind: "owner" } } });
	assert.equal(host.authorize({}), false);
	ctx.connection.admit = () => { throw new Error("test-private-key"); };
	assert.equal(host.authorize({}), false);
});

test("capabilities locate renamed pi-ai entry, fail closed for missing seams or wrong adapter", () => {
	const f = fixture();
	assert.equal(f.host.capabilities().profile, "test-profile");
	assert.deepEqual(f.host.capabilities().protocols, ["openai-completions", "anthropic-messages"]);
	for (const service of ["connection", "configEditor", "settings", "credentials", "profileContext", "llm"]) {
		const f = fixture(); delete f.ctx[service];
		assert.deepEqual(f.host.capabilities(), { ok: false, state: "failed", code: "host-unsupported" });
	}
	f.entry.options.name = "some-other-adapter";
	assert.equal(f.host.capabilities().code, "host-unsupported");
});

test("protocol equivalence gates auth, path, proxy and TLS", () => {
	const { host } = fixture(), cap = host.capabilities();
	const cfg = { api: "openai", base: "https://gateway.test/prefix/v1", key: "key" };
	assert.equal(host.unsupported(cfg, "bearer", cap), undefined);
	assert.equal(host.unsupported({ ...cfg, proxy: "http://proxy" }, "bearer", cap), "unsupported-proxy");
	assert.equal(host.unsupported({ ...cfg, insecure: true }, "bearer", cap), "unsupported-tls");
	for (const scheme of ["x-api-key", "query", "none"]) assert.equal(host.unsupported(cfg, scheme, cap), "unsupported-auth");
	assert.equal(host.unsupported({ ...cfg, api: "gemini" }, "query", cap), "unsupported-protocol");
	const ant = { ...cfg, api: "anthropic" };
	assert.equal(host.unsupported(ant, "x-api-key", cap), undefined);
	assert.equal(host.unsupported({ ...ant, key: "sk-ant-oat-test" }, "x-api-key", cap), "unsupported-auth");
	assert.equal(host.unsupported(ant, "bearer", cap), "unsupported-auth");
	for (const base of ["https://gateway.test/prefix", "https://gateway.test/v1/", "https://gateway.test/v1?key=x", "https://user:pass@gateway.test/v1"]) assert.equal(host.unsupported({ ...ant, base }, "x-api-key", cap), "unsupported-protocol");
});

test("create stores only a private credential ref and one exact model, preserving all neighbors", async () => {
	const f = fixture(), item = f.item();
	const before = structuredClone(f.entry.options.config), otherBefore = structuredClone(f.other.options.config);
	const result = await f.host.create(item);
	assert.equal(result.state, "saved"); safe(result);
	const route = f.entry.options.config.providers[item.providerId];
	assert.match(route.apiKeyEnv, /^DSH_API_PROBE_[a-f0-9]{32}$/);
	assert.equal(f.store.get(route.apiKeyEnv), item.key);
	assert.deepEqual(route, { displayName: item.displayName, baseURL: item.baseURL, api: item.protocol, apiKeyEnv: route.apiKeyEnv, models: [{ id: item.modelId }] });
	assert.deepEqual(f.entry.options.config.providers.existing, before.providers.existing);
	assert.deepEqual(f.entry.options.config.extra, before.extra);
	assert.deepEqual(f.other.options.config, otherBefore);
	assert.deepEqual(f.calls.emit, [["llm/models-updated", item.providerId]]);
	assert.deepEqual(f.calls.models, [item.providerId]);
	assert.equal((await f.host.status(item)).state, "saved");
});

test("Anthropic removes only terminal /v1 and preserves the custom prefix", async () => {
	const f = fixture(), item = f.item({ protocol: "anthropic-messages", scheme: "x-api-key", baseURL: "https://gateway.test/custom/anthropic/v1" });
	assert.equal((await f.host.create(item)).state, "saved");
	const route = f.entry.options.config.providers[item.providerId];
	assert.equal(route.api, "anthropic-messages");
	assert.equal(route.baseURL, "https://gateway.test/custom/anthropic");
	assert.equal(route.baseURL + "/v1/messages", item.baseURL + "/messages");
	assert.equal((await f.host.status(item)).state, "saved");
});

test("builtin, active-only, raw config and deployment collisions perform no credential writes", async () => {
	for (const providerId of ["openai", "existing", "deployment", "active-only"]) {
		const f = fixture();
		assert.equal((await f.host.create(f.item({ providerId }))).code, "provider-conflict");
		assert.equal(f.calls.set.length, 0); assert.equal(f.calls.edit, 0);
	}
});

test("two tabs race through the real callback shape: exactly one route commits", async () => {
	const f = fixture(), second = createProviderHost(f.ctx);
	const [a, b] = await Promise.all([f.host.create(f.item()), second.create(f.item({ operationId: "operation-00000002", key: "second-private-key" }))]);
	assert.equal([a, b].filter((r) => r.state === "saved").length, 1);
	assert.equal([a, b].filter((r) => r.code === "provider-conflict").length, 1);
	assert.equal(f.calls.edit, 2); assert.equal(f.calls.set.length, 2); assert.equal(f.calls.unset.length, 0);
	assert.equal([a, b].filter((r) => r.credentialRetained === true).length, 1);
	assert.equal(f.store.get(f.entry.options.config.providers["new-route"].apiKeyEnv), "test-private-key");
	assert.equal(f.store.get("EXISTING_SECRET"), "old-key");
});

test("same operation remains single flight; status while blocked cannot manufacture success", async () => {
	const f = fixture(), item = f.item();
	let unblock, entered;
	const blocked = new Promise((r) => { unblock = r; }), editing = new Promise((r) => { entered = r; });
	f.ctx.beforeEdit = async () => { entered(); await blocked; };
	const first = f.host.create(item), duplicate = f.host.create(item);
	assert.equal(first, duplicate);
	await editing;
	assert.equal((await f.host.status(item)).state, "unknown");
	assert.equal(f.calls.set.length, 1); assert.equal(f.calls.edit, 1);
	unblock(); assert.equal((await first).state, "saved");
	assert.equal((await f.host.create(item)).state, "saved"); assert.equal(f.calls.edit, 1);
});

test("post-candidate failure is unknown; retain credential, never recreate, recover by exact status", async () => {
	const f = fixture(), item = f.item(); let candidate;
	f.ctx.afterCandidate = (next) => { candidate = next; throw new Error("test-private-key"); };
	const result = await f.host.create(item);
	assert.equal(result.state, "unknown"); safe(result);
	assert.equal(f.calls.unset.length, 0); assert.equal(f.store.size, 2);
	assert.equal((await f.host.create(item)).state, "unknown"); assert.equal(f.calls.edit, 1);
	assert.equal((await f.host.status(item)).state, "unknown");
	f.entry.options.config = candidate;
	assert.equal((await f.host.status(item)).state, "saved");
	const route = candidate.providers[item.providerId];
	for (const field of ["apiKeyEnv", "baseURL", "api"]) {
		const original = route[field]; route[field] = "different";
		assert.equal((await f.host.status(item)).state, "unknown"); route[field] = original;
	}
	route.models.push({ id: "unrelated" }); assert.equal((await f.host.status(item)).state, "unknown");
});

test("rejected edit after actual commit is recovered by exact receipt", async () => {
	const f = fixture(), item = f.item();
	f.ctx.afterCommit = () => { throw new Error("test-private-key"); };
	assert.equal((await f.host.create(item)).state, "saved");
	assert.equal(f.calls.unset.length, 0);
});

test("known pre-candidate failure retains its credential and reports the config stage", async () => {
	const f = fixture(); f.ctx.beforeEdit = () => { throw new Error("test-private-key"); };
	const result = await f.host.create(f.item());
	assert.equal(result.state, "failed"); assert.equal(result.code, "config-failed"); safe(result);
	assert.equal(result.credentialRetained, true);
	assert.equal(f.calls.unset.length, 0); assert.equal(f.store.size, 2);
});

test("foreign reference to exclusive credential forbids cleanup", async () => {
	const f = fixture();
	f.ctx.beforeEdit = () => {
		f.other.options.config.providers.deployment.apiKeyEnv = f.calls.set[0];
		throw new Error("test-private-key");
	};
	const result = await f.host.create(f.item());
	assert.equal(result.code, "config-failed"); assert.equal(result.credentialRetained, true);
	assert.equal(f.calls.unset.length, 0); assert.equal(f.store.size, 2);
});

test("UUID collision is checked before set and cannot overwrite an existing ref", async () => {
	const f = fixture(), original = f.ctx.credentials.describe; let first = true;
	f.ctx.credentials.describe = async (ref) => {
		if (first) { first = false; f.store.set(ref, "collision-key"); return { configured: true, writable: true }; }
		return original(ref);
	};
	assert.equal((await f.host.create(f.item())).state, "saved");
	assert.equal(f.calls.set.length, 1); assert([...f.store.values()].includes("collision-key"));
});

test("profile switch in lock rejects and retains credential when cleanup cannot prove ownership", async () => {
	const f = fixture(); f.ctx.beforeEdit = () => { f.ctx.profileContext.name = "other-profile"; };
	const result = await f.host.create(f.item());
	assert.equal(result.state, "failed"); assert.equal(result.code, "profile-changed"); assert.equal(result.credentialRetained, true);
	assert.equal(f.entry.options.config.providers["new-route"], undefined); assert.equal(f.calls.unset.length, 0);
});

test("catalog and notification failure preserve save and retry refresh without any second write", async () => {
	for (const failure of ["catalog", "notification"]) {
		const f = fixture(), item = f.item(), original = failure === "catalog" ? f.ctx.llm.listModels : f.ctx.emit;
		if (failure === "catalog") f.ctx.llm.listModels = async () => [];
		else f.ctx.emit = async () => { throw new Error("test-private-key"); };
		const result = await f.host.create(item);
		assert.equal(result.state, "refresh-failed"); assert.equal(result.ok, true); safe(result);
		assert.equal((await f.host.status(item)).state, "refresh-failed");
		if (failure === "catalog") f.ctx.llm.listModels = original; else f.ctx.emit = original;
		item.key = "";
		assert.equal((await f.host.refresh(item)).state, "saved");
		assert.equal(f.calls.edit, 1); assert.equal(f.calls.set.length, 1); assert.equal(f.calls.unset.length, 0);
		assert.equal((await f.host.status(item)).state, "saved");
	}
});

test("unrecognized operation is unknown and never touches credentials", async () => {
	const f = fixture(), item = f.item();
	assert.equal((await f.host.status(item)).state, "unknown");
	assert.equal((await f.host.refresh(item)).state, "unknown");
	assert.equal(f.calls.set.length, 0);
});

test("unknown commit recovery checks catalog before claiming saved", async () => {
	const f = fixture(), item = f.item(); let candidate;
	f.ctx.afterCandidate = (next) => { candidate = next; throw new Error("uncertain write"); };
	assert.equal((await f.host.create(item)).state, "unknown");
	f.entry.options.config = candidate;
	const models = f.ctx.llm.listModels;
	f.ctx.llm.listModels = async () => [];
	const recovered = await f.host.status(item);
	assert.equal(recovered.state, "refresh-failed"); assert.equal(recovered.ok, true);
	f.ctx.llm.listModels = models;
	assert.equal((await f.host.refresh(item)).state, "saved");
	assert.equal((await f.host.create(item)).state, "saved");
	assert.equal(f.calls.edit, 1); assert.equal(f.calls.set.length, 1);
});

test("credential write rejection reports its stage without guessing whether the write committed", async () => {
	const f = fixture();
	f.ctx.credentials.set = async () => { throw new Error("test-private-key"); };
	const result = await f.host.create(f.item());
	assert.equal(result.code, "credential-failed"); assert.equal(result.credentialRetained, true); safe(result);
	assert.equal(f.calls.edit, 0); assert.equal(f.calls.unset.length, 0);
});

test("concurrent config can borrow the new ref while its original edit fails; no deletion races", async () => {
	const f = fixture(); let entered, release;
	const editing = new Promise((r) => { entered = r; });
	const blocked = new Promise((r) => { release = r; });
	f.ctx.beforeEdit = async () => { entered(); await blocked; throw new Error("rejected config"); };
	const pending = f.host.create(f.item());
	await editing;
	const ref = f.calls.set[0];
	f.other.options.config.providers.deployment.apiKeyEnv = ref;
	release();
	const result = await pending;
	assert.equal(result.code, "config-failed"); assert.equal(result.credentialRetained, true);
	assert.equal(f.calls.unset.length, 0); assert.equal(f.store.get(ref), "test-private-key");
	assert.equal(f.store.get("EXISTING_SECRET"), "old-key");
});

test("real vault and real adapter agree on saved and refresh-failed across create/status/retry", async () => {
	for (const missingCatalog of [false, true]) {
		const f = fixture(), vault = createRegistration(f.ctx, { host: f.host });
		const req = { kind: "owner" }, item = f.item(), originalModels = f.ctx.llm.listModels;
		try {
			const cfg = { api: "openai", base: item.baseURL, key: item.key, proxy: "", insecure: false };
			const start = await vault.begin(req);
			const snapshot = await vault.issue(req, cfg, { ok: true, stages: { model: item.modelId, sample: { ok: true }, auth: { scheme: "bearer" } } }, start);
			assert(snapshot.token);
			if (missingCatalog) f.ctx.llm.listModels = async () => [];
			const body = { token: snapshot.token, operationId: item.operationId, providerId: item.providerId, displayName: item.displayName };
			const created = await vault.handle(req, { ...body, action: "create" });
			assert.equal(created.ok, true); assert.equal(created.state, missingCatalog ? "refresh-failed" : "saved");
			assert.equal((await vault.handle(req, { ...body, action: "status" })).state, created.state);
			f.ctx.llm.listModels = originalModels;
			const refreshed = await vault.handle(req, { ...body, action: "refresh" });
			assert.equal(refreshed.ok, true); assert.equal(refreshed.state, "saved");
			assert.equal((await vault.handle(req, { ...body, action: "create" })).state, "saved");
			assert.equal(f.calls.edit, 1); assert.equal(f.calls.set.length, 1); assert.equal(f.calls.unset.length, 0);
		} finally { vault.dispose(); }
	}
});

let failures = 0;
for (const [name, run] of tests) {
	try { await run(); console.log(`PASS ${name}`); }
	catch (error) { failures++; console.error(`FAIL ${name}`); console.error(error); }
}
console.log(`${tests.length - failures}/${tests.length} provider Host tests passed`);
if (failures) process.exitCode = 1;
