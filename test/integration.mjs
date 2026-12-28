// Uses Pi Roam's own test server. All traffic goes to a local fake MCP service.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:https";
import { BACKGROUND_CONTEXT as bg, sessionOf, Workspace } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Connection } from "../contract.ts";
import { partOf } from "../worker.ts";

const root = process.env.TEST_PLUGIN;
const token = (role) => `fake-private-credential-${role}`;
let hits = 0;
const requests = [];
const service = createServer(
	{
		key: readFileSync(process.env.TEST_KEY),
		cert: readFileSync(process.env.NODE_EXTRA_CA_CERTS),
	},
	async (req, res) => {
		if (req.url !== "/mcp") {
			hits++;
			return res.writeHead(404).end();
		}
		const role = req.headers["x-scope"];
		if (role === "redirect") return res.writeHead(307, { location: "/other" }).end();
		if (!["read", "full"].includes(role) || req.headers.authorization !== `Bearer ${token(role)}`)
			return res.writeHead(401).end(req.headers.authorization);
		if (req.method === "DELETE") return res.writeHead(204).end();
		let text = "";
		for await (const chunk of req) text += chunk;
		const { id, method, params } = JSON.parse(text);
		requests.push([role, method]);
		if (id === undefined) return res.writeHead(202).end();
		const tools = (role === "read" ? ["lookup", "reflect"] : ["lookup", "publish"]).map((name) => ({
			name,
			description: name,
			inputSchema: { type: "object", properties: {} },
		}));
		const result =
			method === "initialize"
				? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "test", version: "1" } }
				: method === "tools/list"
					? { tools }
					: {
							content: [
								{ type: "text", text: params.name === "reflect" ? token(role) : `${role}:${params.name}` },
							],
						};
		res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
	},
);
service.listen(0, "127.0.0.1");
await once(service, "listening");
service.unref();
const url = `https://127.0.0.1:${service.address().port}/mcp`;
const test = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, bg);
try {
	const who = await owner(test, bg);
	const by = { kind: "person", person: who.person };
	const as = (principal, f) => test.host.root(f, bg, { principal });
	const create = async (name) =>
		test.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name, input: { folder: process.cwd(), model: null }, by },
				ctx,
			);
			const { thing } = await makeThing(
				things,
				Connection,
				{ workspace: project, name: "Specs", input: { url }, by },
				ctx,
			);
			const { workspace: session } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: "Agent", input: { model: null, location: null }, by },
				ctx,
			);
			return { project, thing, session };
		}, bg);
	const a = await create("Consultant");
	const b = await create("Developer");
	const child = (parent, name) =>
		test.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: parent.project, name, input: { folder: process.cwd(), model: null }, by },
				ctx,
			);
			const { workspace: session } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: "Agent", input: { model: null, location: null }, by },
				ctx,
			);
			return { project, session, thing: parent.thing };
		}, bg);
	const change = (project, f) => as(who, async (ctx) => f(await ctx.get(Workspace, { workspace: project }), ctx));
	const move = (from, to) =>
		change(to.project, (ref, ctx) => ref.moveThing({ from: from.project, thing: from.thing }, ctx));
	const show = (place, shown) =>
		change(place.project, (ref, ctx) => ref.hideThing({ thing: place.thing, shown }, ctx));
	console.log("OK two projects in one Pi, same folder and URL");
	const update = (place, headers, revision = 0, user = who) =>
		as(user, async (ctx) => {
			const ref = await ctx.get(Connection.contract, { thing: place.thing, workspace: place.project });
			return ref.connect({ revision, headers }, ctx);
		});
	const headers = (role) => [
		{ name: "Authorization", value: `Bearer ${token(role)}` },
		{ name: "X-Scope", value: role },
	];
	const info = (place) =>
		as(who, async (ctx) => {
			const ref = await ctx.get(Connection.contract, { thing: place.thing, workspace: place.project });
			return structuredClone(ref.info.value);
		});
	const call = (place, name, revision = 1) =>
		as({ kind: "worker", session: sessionOf(place.session) }, async (ctx) => {
			const ref = await ctx.get(Connection.contract, { thing: place.thing, workspace: place.session });
			assert.equal(typeof ref.call, "function");
			assert.ok(!JSON.stringify(ref.info.value).includes("fake-private"));
			return ref.call({ revision, name, args: {} }, ctx);
		});
	if (process.env.TEST_WEB) await (await import("./web.mjs")).web(test, who, a, url, headers("read"));
	await update(a, headers("read"));
	await update(b, headers("full"));
	assert.deepEqual((await info(a)).tools, ["lookup", "reflect"]);
	assert.deepEqual((await info(b)).tools, ["lookup", "publish"]);
	assert.ok(!JSON.stringify(await info(a)).includes(token("read")));
	console.log("OK different encrypted credentials and listings");
	assert.equal((await call(a, "lookup")).content[0].text, "read:lookup");
	assert.equal((await call(b, "publish")).content[0].text, "full:publish");
	console.log("OK separate tool calls with two headers");
	const nested = await child(b, "Specs");
	const deep = await child(nested, "Docs");
	const sibling = await child(b, "Code");
	const expectAccess = async (place) => assert.equal((await call(place, "publish")).content[0].text, "full:publish");
	const blocked = async (...places) => {
		const count = requests.length;
		for (const place of places) await assert.rejects(call(place, "publish"));
		assert.equal(requests.length, count);
	};
	await expectAccess(nested);
	await expectAccess(deep);
	await expectAccess(sibling);
	await assert.rejects(update(nested, headers("read"), 1));
	await change(nested.project, (ref, ctx) => ref.setShowsThings({ shown: false }, ctx));
	await blocked(nested, deep);
	await change(nested.project, (ref, ctx) => ref.setShowsThings({ shown: true }, ctx));
	await expectAccess(deep);
	await show(nested, false);
	await blocked(nested, deep);
	await expectAccess(sibling);
	await show(nested, true);
	await expectAccess(deep);
	console.log("OK inherited access at multiple depths, local disable and owner edits only at home");
	await move(b, nested);
	await expectAccess(nested);
	await expectAccess(deep);
	await blocked(b, sibling, { ...a, thing: b.thing });
	await assert.rejects(update(b, headers("read"), 1));
	await move(nested, sibling);
	await expectAccess(sibling);
	await blocked(b, nested, deep);
	await move(sibling, b);
	await expectAccess(b);
	await expectAccess(deep);
	await expectAccess(sibling);
	console.log("OK moving down, across and back up changes access without re-entering credentials");
	const h = await testHarness(test, { plugins: [root] }, bg);
	try {
		await as(who, async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const place = await ctx.get(Workspace, { workspace: pi });
			await place.moveWorkspace({ workspace: h.workspace, to: deep.project }, ctx);
		});
		await h.held(b.thing, (held) => held.granted.has("use"), bg);
		const code = `return await tools.mcp__${partOf("Specs", b.thing)}__lookup({});`;
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Test the MCP tool.", bg)).status, "done");
		assert.ok(!JSON.stringify([h.results(), h.sections()]).includes("fake-private-credential"));
		assert.match(h.results()[0].text, /full:lookup/);
		console.log("OK real inherited Code mode call in Pi with a simulated model");
	} finally {
		await h.close(bg);
	}
	await move(b, nested);
	await update(nested, headers("read"), 1);
	assert.equal((await call(deep, "lookup", 2)).content[0].text, "read:lookup");
	await move(nested, b);
	await assert.rejects(call(b, "publish", 1));
	await assert.rejects(call(b, "publish", 2));
	assert.equal((await call(b, "lookup", 2)).content[0].text, "read:lookup");
	console.log("OK rotating credentials replaces the tool list and invalidates previous calls");
	const before = requests.length;
	await assert.rejects(call(a, "publish"));
	await assert.rejects(call({ ...a, thing: b.thing }, "publish"));
	const other = await person(test, { name: "Another admin", in: [a.project], role: "admin" }, bg);
	await assert.rejects(update(a, headers("full"), 1, other));
	assert.equal(requests.length, before);
	console.log("OK unlisted tool, other project's credentials and non-owner refresh rejected");
	await assert.rejects(call(a, "reflect"), (err) => !String(err).includes(token("read")));
	await assert.rejects(update(a, headers("redirect"), 1));
	assert.equal(hits, 0);
	await assert.rejects(update(a, headers("invalid"), 1), (err) => !String(err).includes(token("invalid")));
	assert.equal((await info(a)).revision, 1);
	console.log("OK reflection, HTTP redirect and failed authentication");
	await update(
		a,
		headers("read").map((h) => ({ ...h, value: "" })),
		1,
	);
	await assert.rejects(call(a, "lookup", 1));
	assert.equal((await call(a, "lookup", 2)).content[0].text, "read:lookup");
	await as(who, async (ctx) => {
		const ref = await ctx.get(Connection.contract, { thing: a.thing, workspace: a.project });
		await ref.disconnect({ revision: 2 }, ctx);
	});
	await assert.rejects(call(a, "lookup", 2));
	assert.deepEqual((await info(a)).names, []);
	console.log("OK keep blank values, stale revision denial, disconnect");
	for (const path of readdirSync(test.dataDir, { recursive: true })) {
		const absolute = `${test.dataDir}/${path}`;
		if (statSync(absolute).isFile()) assert.ok(!readFileSync(absolute).includes("fake-private-credential"), path);
	}
	console.log("OK no plaintext synthetic credentials in test data directory");
} finally {
	service.close();
	await test.close(bg);
}
