import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const source = fs.readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
const cap = () => ({ ok: true, available: true, profile: "test-profile", protocols: ["openai-completions"] });
const result = () => ({ ok: true, stages: { sample: { ok: true } }, verdict: { level: "good", headline: "OK" }, registration: {
	token: "server-snapshot-token", profile: "test-profile", baseURL: "https://example.test/v1", protocol: "openai-completions", modelId: "verified-model", expiresAt: Date.now() + 60000,
} });
const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
let cases = 0;

// Exercise the actual registered Panel and its handlers. This tiny hook driver
// provides no DOM/browser layout; label attributes, focus refs and keyboard
// handlers are inspected, while request sequencing and state transitions run.
function harness(options = {}) {
	let spec, Panel, tree, panelInject = {}, cursor = 0, hookState = [], effects = [], dictionaries;
	const calls = [], persisted = [], listeners = {}, intervals = new Map(), timers = new Map();
	let timerId = 0, focused = null, navigationDispose;
	const react = {
		createElement(type, props, ...children) { return { type, props: { ...props, children: children.flat(Infinity) }, children: children.flat(Infinity) }; },
		useState(initial) { const i = cursor++; if (!(i in hookState)) hookState[i] = typeof initial === "function" ? initial() : initial; return [hookState[i], (value) => { hookState[i] = typeof value === "function" ? value(hookState[i]) : value; }]; },
		useRef(initial) { const i = cursor++; return hookState[i] ||= { current: initial }; },
		useMemo(fn) { cursor++; return fn(); }, useCallback(fn) { cursor++; return fn; },
		useEffect(fn, deps) { const i = cursor++, old = hookState[i]; if (!old || deps.some((v, j) => v !== old.deps[j])) { hookState[i] = { deps, cleanup: old?.cleanup }; effects.push(() => { old?.cleanup?.(); hookState[i].cleanup = fn(); }); } },
	};
	const sandbox = {
		window: { crypto: options.crypto ?? webcrypto, __ModuleLoader__: { load(value) { spec = value; } }, addEventListener(name, fn) { listeners[name] = fn; }, removeEventListener(name) { delete listeners[name]; } },
		console, AbortController, TextDecoder, Uint8Array,
		localStorage: { getItem: () => null, setItem: (key, value) => persisted.push([key, value]) },
		setInterval: (fn) => { const id = ++timerId; intervals.set(id, fn); return id; }, clearInterval: (id) => intervals.delete(id),
		setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, delay }); return id; }, clearTimeout: (id) => timers.delete(id),
		async fetch(url, init) {
			const body = JSON.parse(init.body); calls.push({ url, body, signal: init.signal });
			if (url.endsWith("/probe")) {
				const data = options.probe ? await options.probe(body) : result();
				return { ok: true, body: null, text: async () => JSON.stringify({ type: "result", result: data }) + "\n" };
			}
			assert.equal(url, "api/dsh-api-probe/registration");
			if (options.request) { const custom = await options.request(body); if (custom !== undefined) return custom; }
			if (body.action === "capabilities") return jsonResponse(options.cap ? options.cap() : cap());
			if (body.action === "invalidate") return jsonResponse({ ok: true });
			return jsonResponse({ ok: true, state: "saved", providerId: body.providerId || "api-probe", modelId: "verified-model", profile: "test-profile", operationId: body.operationId });
		},
	};
	vm.createContext(sandbox); vm.runInContext(source, sandbox);
	const mod = spec.factory((name) => { assert.equal(name, "react"); return react; });
	mod.apply({ locale: { register(_ns, dict) { dictionaries = dict; }, bind: () => (key) => options.lang === "en" ? dictionaries.en[key] || key : key },
		inject: (names, fn) => { if (names[0] === "settingsNavigation" && options.settingsNavigation) { navigationDispose = fn({ settingsNavigation: options.settingsNavigation }); return navigationDispose; } },
		effect: (fn) => fn(), slots: { inject: (_seat, fn) => fn(), register: (opts, component) => { if (opts.name === "main") { Panel = component; panelInject = opts.inject?.() ?? {}; } return () => {}; } } });
	function expand(node) {
		if (node == null || typeof node !== "object") return node;
		if (typeof node.type === "function") return expand(node.type(node.props));
		if (node.props.ref) node.props.ref.current = { focus() { focused = node.props.id || "add"; } };
		node.children = node.children.map(expand); return node;
	}
	function render() { cursor = 0; tree = expand(Panel(panelInject)); const pending = effects; effects = []; for (const fn of pending) fn(); return tree; }
	function nodes(node = tree) { return node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : []; }
	const text = (node) => node == null ? "" : typeof node === "object" ? node.children.map(text).join("") : String(node);
	function button(label) { const value = nodes().find((n) => n.type === "button" && text(n) === label); assert.ok(value, `button ${label}`); return value; }
	function field(name) { const label = nodes().find((n) => n.type === "label" && text(n).startsWith(name)); assert.ok(label, `field ${name}`); return nodes(label).find((n) => ["input", "select"].includes(n.type)); }
	async function flush() { for (let i = 0; i < 18; i++) await Promise.resolve(); render(); }
	function change(input, value) { input.props.onChange({ target: { value, checked: value } }); render(); }
	async function ready() { await flush(); change(field("API 地址"), "https://example.test/v1"); change(field("API Key"), "raw-secret-key"); await button("开始检测").props.onClick(); render(); }
	async function open() { await button("添加到模型").props.onClick(); render(); }
	function confirmation() { return nodes().find((n) => n.type === "form"); }
	function unmount() { for (const hook of hookState) hook?.cleanup?.(); hookState = []; effects = []; }
	render();
	return { calls, persisted, intervals, timers, listeners, sandbox, nodes, button, field, change, ready, open, render, flush, text: () => text(tree), confirmation, unmount,
		disposeNavigation: () => { navigationDispose?.(); render(); },
		input: (id) => nodes().find((n) => n.props.id === id), focused: () => focused };
}
async function test(name, fn) { await fn(); cases++; console.log(`PASS ${name}`); }

await test("successful check opens a real labelled confirmation with only two editable names and no key", async () => {
	const h = harness(); await h.ready(); assert.equal(h.button("添加到模型").props.disabled, false); await h.open();
	const form = h.confirmation(); assert.ok(form); assert.equal(h.focused(), "dshap-registration-id"); assert.ok(h.button("取消"));
	const inputs = h.nodes(form).filter((n) => n.type === "input"); assert.equal(inputs.length, 2);
	for (const input of inputs) assert.ok(h.nodes(form).some((n) => n.type === "label" && n.props.htmlFor === input.props.id));
	assert.equal(h.input("dshap-registration-id").props.maxLength, undefined);
	assert.equal(h.input("dshap-registration-id").props.pattern, undefined);
	assert.equal(h.input("dshap-registration-name").props.maxLength, undefined);
	assert.ok(!h.text().includes("raw-secret-key")); assert.ok(h.text().includes("verified-model"));
	let stopped = false; form.props.onKeyDown({ key: "Escape", preventDefault() {}, stopPropagation() { stopped = true; } }); h.render();
	assert.equal(h.confirmation(), undefined); assert.equal(stopped, true); assert.equal(h.focused(), "add");
});
await test("create freezes names, uses one secure operation ID, blocks duplicate submits and clears key on save", async () => {
	const gate = deferred(); const h = harness({ request: (body) => body.action === "create" ? gate.promise : undefined });
	await h.ready(); await h.open(); h.change(h.input("dshap-registration-id"), "my-provider"); h.change(h.input("dshap-registration-name"), "My provider");
	const submit = h.confirmation().props.onSubmit; const first = submit({ preventDefault() {} }); const second = submit({ preventDefault() {} });
	await h.flush(); assert.equal(h.calls.filter((c) => c.body.action === "create").length, 1);
	assert.equal(h.nodes().find((n) => n.type === "fieldset").props.disabled, true);
	assert.equal(h.button("关闭").props.disabled, true);
	const create = h.calls.find((c) => c.body.action === "create").body;
	assert.match(create.operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
	assert.deepEqual(Object.keys(create).sort(), ["action", "displayName", "operationId", "providerId", "token"]);
	assert.equal(create.providerId, "my-provider"); assert.equal(create.displayName, "My provider");
	gate.resolve(jsonResponse({ ok: true, state: "saved", operationId: create.operationId, providerId: create.providerId, modelId: "verified-model", profile: "test-profile" }));
	await Promise.all([first, second]); h.render(); assert.ok(h.text().includes("已添加到模型")); assert.equal(h.field("API Key").props.value, "");
	assert.ok(h.text().includes("已添加提供商 my-provider 和模型 verified-model")); assert.ok(!h.text().includes(create.operationId));
	assert.ok(h.persisted.every(([, value]) => !value.includes("raw-secret-key")));
});
await test("lost create response automatically queries the same identity and never creates blindly", async () => {
	const h = harness({ request: (body) => { if (["create", "status"].includes(body.action)) throw new Error("response lost"); } });
	await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	const create = h.calls.find((c) => c.body.action === "create").body;
	const status = h.calls.find((c) => c.body.action === "status").body; assert.equal(status.operationId, create.operationId); assert.equal(status.token, create.token);
	assert.ok(h.text().includes("保存状态不明")); h.button("关闭").props.onClick(); h.render();
	await h.button("查询状态").props.onClick(); h.render(); assert.equal(h.calls.filter((c) => c.body.action === "create").length, 1);
	await h.button("开始检测").props.onClick(); h.render(); assert.equal(h.button("添加到模型").props.disabled, true);
	h.unmount(); h.render(); await h.flush(); assert.ok(h.button("查询状态")); assert.ok(!h.calls.some((c) => c.body.action === "invalidate" && c.body.token === create.token));
});
await test("create timeout reconciles using status without another create", async () => {
	const h = harness({ request: (body) => body.action === "create" ? new Promise(() => {}) : undefined });
	await h.ready(); await h.open(); const pending = h.confirmation().props.onSubmit({ preventDefault() {} }); await h.flush();
	const timeout = [...h.timers.values()].find((t) => t.delay === 15000); assert.ok(timeout); timeout.fn(); await pending; h.render();
	assert.equal(h.calls.filter((c) => c.body.action === "create").length, 1); assert.equal(h.calls.filter((c) => c.body.action === "status").length, 1); assert.ok(h.text().includes("已添加到模型"));
});
for (const code of ["provider-conflict", "invalid-id", "invalid-name"]) await test(`${code} before any write allows name-only retry with a fresh operation and no new probe`, async () => {
	let creates = 0;
	const h = harness({ request: (body) => body.action === "create" && ++creates === 1 ? jsonResponse({ ok: false, state: "failed", code }) : undefined });
	await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	assert.ok(h.nodes(h.confirmation()).some((n) => n.props.role === "alert")); assert.equal(h.input("dshap-registration-id").props.disabled, false); assert.ok(h.button("取消"));
	h.change(h.input("dshap-registration-id"), "another-provider"); h.change(h.input("dshap-registration-name"), "Another provider");
	await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	const requests = h.calls.filter((c) => c.body.action === "create").map((c) => c.body);
	assert.equal(requests.length, 2); assert.notEqual(requests[0].operationId, requests[1].operationId); assert.equal(requests[0].token, requests[1].token);
	assert.equal(requests[1].providerId, "another-provider"); assert.equal(requests[1].displayName, "Another provider");
	assert.equal(h.calls.filter((c) => c.url.endsWith("/probe")).length, 1); assert.ok(h.text().includes("已添加提供商 another-provider 和模型 verified-model"));
});
await test("retained-credential flag adds a warning without replacing the primary error or exposing secrets", async () => {
	const h = harness({ request: (body) => body.action === "create" ? jsonResponse({ ok: false, state: "failed", code: "config-failed", credentialRetained: true, credentialRef: "private-credential-reference", key: "private-credential-key" }) : undefined });
	await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	assert.ok(h.text().includes("模型配置保存失败")); assert.ok(h.text().includes("本操作专用的凭据可能已经留存"));
	assert.ok(h.text().includes("没有删除共享凭据")); assert.ok(h.text().includes("DSH 凭据管理")); assert.equal(h.input("dshap-registration-id").props.disabled, true);
	assert.ok(!h.text().includes("private-credential-reference")); assert.ok(!h.text().includes("private-credential-key"));
});
await test("refresh failure retries only catalog refresh", async () => {
	const h = harness({ request: (body) => body.action === "create" ? jsonResponse({ ok: true, state: "refresh-failed", code: "refresh-failed" }) : undefined });
	await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	await h.button("重试刷新目录").props.onClick(); h.render(); assert.equal(h.calls.filter((c) => c.body.action === "create").length, 1);
	assert.equal(h.calls.filter((c) => c.body.action === "refresh").length, 1); assert.ok(h.text().includes("已添加到模型"));
});
for (const label of ["API 地址", "API Key", "模型名", "超时", "测速次数", "并发数", "接口协议", "测试问题", "代理地址", "跳过证书校验"]) {
	await test(`changing ${label}, then reverting, permanently invalidates the result`, async () => {
		const h = harness(); await h.ready(); const input = h.field(label), old = input.props.type === "checkbox" ? input.props.checked : input.props.value;
		h.change(input, input.props.type === "checkbox" ? !old : `${old}x`); h.change(h.field(label), old); await h.flush();
		assert.equal(h.button("添加到模型").props.disabled, true); assert.ok(h.calls.some((c) => c.body.action === "invalidate"));
	});
}
await test("parameter change during an in-flight check rejects and invalidates its late token", async () => {
	const gate = deferred(); const h = harness({ probe: () => gate.promise }); await h.flush();
	h.change(h.field("API 地址"), "https://example.test/v1"); h.change(h.field("API Key"), "raw-secret-key");
	const pending = h.button("开始检测").props.onClick(); h.render(); h.change(h.field("模型名"), "changed"); gate.resolve(result());
	await pending; h.render(); assert.equal(h.button("添加到模型").props.disabled, true); assert.ok(h.calls.some((c) => c.body.action === "invalidate"));
});
await test("editing only registration names does not invalidate; Host has no length cap and trims whitespace", async () => {
	const h = harness(); await h.ready(); await h.open();
	h.change(h.input("dshap-registration-id"), "abc"); h.change(h.input("dshap-registration-name"), "name");
	assert.ok(!h.calls.some((c) => c.body.action === "invalidate"));
	for (const invalid of ["INVALID", "my_provider", "1provider", "a--b", "provider-"]) {
		h.change(h.input("dshap-registration-id"), invalid); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
		assert.equal(h.calls.filter((c) => c.body.action === "create").length, 0); assert.ok(h.text().includes("服务商 ID 无效"));
	}
	const id = "a".repeat(65), name = `  ${"名".repeat(101)}  `;
	h.change(h.input("dshap-registration-id"), `  ${id}  `);
	h.change(h.input("dshap-registration-name"), name);
	h.input("dshap-registration-id").props.onBlur({ target: { value: h.input("dshap-registration-id").props.value } });
	h.input("dshap-registration-name").props.onBlur({ target: { value: h.input("dshap-registration-name").props.value } });
	h.render();
	await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	const created = h.calls.find((c) => c.body.action === "create")?.body;
	assert.equal(created.providerId, id); assert.equal(created.displayName, "名".repeat(101));
	assert.equal(h.calls.filter((c) => String(c.url).endsWith("/probe")).length, 1);
});
await test("profile switch before opening, before submit, and on focus invalidates immediately", async () => {
	for (const when of ["open", "submit", "focus"]) {
		let profile = "test-profile"; const h = harness({ cap: () => ({ ...cap(), profile }) }); await h.ready();
		if (when === "submit") await h.open(); profile = "another-profile";
		if (when === "open") await h.open(); else if (when === "submit") await h.confirmation().props.onSubmit({ preventDefault() {} }); else await h.listeners.focus();
		h.render(); assert.equal(h.button("添加到模型").props.disabled, true); assert.equal(h.calls.filter((c) => c.body.action === "create").length, 0); assert.ok(h.text().includes("配置档案已切换"));
	}
});
await test("expired token is rejected before opening and invalidated", async () => {
	const h = harness({ probe: () => { const r = result(); r.registration.expiresAt = Date.now() - 1000; return r; } });
	await h.ready(); await h.open(); assert.equal(h.confirmation(), undefined); assert.ok(h.text().includes("检测凭证已过期"));
});
await test("host protocol capability restricts add while original check and copy remain", async () => {
	const h = harness({ cap: () => ({ ...cap(), protocols: ["anthropic-messages"] }) }); await h.ready(); assert.equal(h.button("添加到模型").props.disabled, true);
	assert.ok(h.button("复制报告")); assert.ok(h.button("清空结果")); assert.ok(h.text().includes("宿主暂不支持保存这个接口协议"));
});
await test("registration 404 degrades to check-only; backend reason without token is shown", async () => {
	const old = harness({ request: () => jsonResponse({}, 404) }); await old.ready(); assert.equal(old.button("添加到模型").props.disabled, true); assert.ok(old.button("复制报告")); assert.ok(old.text().includes("当前宿主不支持"));
	const h = harness({ probe: () => ({ ...result(), registration: { code: "unsupported-auth" } }) }); await h.ready(); assert.ok(h.text().includes("认证方式")); assert.equal(h.button("添加到模型").props.disabled, true);
});
await test("failed or sample-failed results are never eligible", async () => {
	for (const r of [{ ...result(), ok: false }, { ...result(), stages: { sample: { ok: false } } }]) { const h = harness({ probe: () => r }); await h.ready(); assert.equal(h.button("添加到模型").props.disabled, true); }
});
await test("clear, rerun and unmount best-effort invalidate unused tokens and dispose resources", async () => {
	for (const action of ["reset", "run", "unmount"]) {
		const h = harness(); await h.ready(); if (action === "reset") h.button("清空结果").props.onClick(); else if (action === "run") await h.button("开始检测").props.onClick(); else h.unmount();
		await h.flush(); assert.ok(h.calls.some((c) => c.body.action === "invalidate")); if (action === "unmount") { h.unmount(); assert.equal(h.intervals.size, 0); assert.equal(h.listeners.focus, undefined); }
	}
});
await test("UUID fallback uses secure bytes, and missing crypto fails closed", async () => {
	const make = harness().sandbox.registrationOperationId;
	assert.match(make({ getRandomValues: (bytes) => webcrypto.getRandomValues(bytes) }), /^[0-9a-f-]{36}$/); assert.equal(make({}), null);
	const h = harness({ crypto: {} }); await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render(); assert.ok(h.text().includes("安全随机数不可用")); assert.ok(!h.calls.some((c) => c.body.action === "create"));
});
await test("saved result opens model settings through the optional Host service and degrades to guidance without it", async () => {
	const opened = [];
	const h = harness({ settingsNavigation: { openSection: (id) => opened.push(id) } });
	await h.ready(); await h.open(); await h.confirmation().props.onSubmit({ preventDefault() {} }); h.render();
	h.button("前往模型设置").props.onClick();
	assert.deepEqual(opened, ["models"]);
	h.disposeNavigation();
	assert.ok(h.text().includes("请从侧栏打开「设置 → 模型」"));
	assert.equal(h.nodes().some((node) => node.type === "button" && node.children.flat(Infinity).includes("前往模型设置")), false);
	const old = harness(); await old.ready(); await old.open(); await old.confirmation().props.onSubmit({ preventDefault() {} }); old.render();
	assert.ok(old.text().includes("请从侧栏打开「设置 → 模型」"));
	assert.equal(old.nodes().some((node) => node.type === "button" && node.children.flat(Infinity).includes("前往模型设置")), false);
});
await test("all registration strings and error codes exist in both dictionaries", async () => {
	const blocks = [...source.matchAll(/const (zh|en)\s*=\s*\{([\s\S]*?)\n\t*\};/g)];
	const dictionaries = Object.fromEntries(blocks.map(([, lang, body]) => [lang, new Map([...body.matchAll(/"(reg\.[^"]+)": "([^"]*)"/g)].map(([, k, v]) => [k, v]))]));
	assert.deepEqual([...dictionaries.zh.keys()].sort(), [...dictionaries.en.keys()].sort()); assert.ok(dictionaries.en.size > 40);
	for (const code of ["host-unsupported", "forbidden", "profile-changed", "expired", "invalid-result", "parameters-changed", "unsupported-protocol", "unsupported-auth", "unsupported-proxy", "unsupported-tls", "invalid-id", "invalid-name", "provider-conflict", "credential-failed", "credential-retained", "config-failed", "unknown", "refresh-failed", "busy"]) assert.ok(dictionaries.en.has(`reg.error.${code}`), code);
});
console.log(`All ${cases} registration client cases passed.`);
