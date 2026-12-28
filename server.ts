import {
	arr,
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	int,
	invalid,
	obj,
	type PiRoamPrincipal,
	sessionOf,
	str,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { Connection, Input, Listing, messages } from "./contract.ts";
import { endpoint, type Header, resolved } from "./headers.ts";
import { headersPlugin } from "./plugin.ts";
import { discover, request } from "./transport.ts";

type Context = Ctx<PiRoamPrincipal>;
const server = callerKeyOf({ kind: "server" });
const denied = () => forbidden("MCP connection access refused", { message: messages.message("denied") });
const stale = () => invalid("args", "Stale MCP connection", { message: messages.message("stale") });

function urlOf(input: Input): string {
	const url = endpoint(input.url);
	if (!url) throw invalid("args", "A fixed HTTPS URL is required.");
	return url;
}

// No plaintext values in the thing, its Make input or the worker's contract.
const Stored = headersPlugin.thingValue(Connection, "settings", {
	version: 1,
	schema: obj({
		project: str(),
		url: str(),
		names: arr(str()),
		token: str(),
		revision: int(),
		catalog: Listing,
	}),
	empty: { project: "", url: "", names: [], token: "", revision: 0, catalog: [] },
});

export default defineFacet((host) => {
	thingServer(host, Connection, {
		values: [Stored],
		policy: {
			restrict: {
				runs: {
					prepared: Input,
					prepare: async (input) => ({ url: urlOf(input) }),
					runsOf: ({ url }) => ({ kind: "url", url }),
					// The URL is immutable. Its only write is the initial make commit.
					recover: async () => {},
				},
			},
		},
		making: async ({ thing, by, workspace, input, prepared }, ctx) => {
			const things = await ctx.get(Things, {});
			if (by.kind !== "person" || by.person !== (await things.owner({}, ctx))) throw denied();
			const place = await ctx.get(Workspace, { workspace });
			if (place.info.value.kind !== Project.name) throw denied();
			const url = urlOf(input);
			if (prepared?.url !== url) throw denied();
			await Stored.start(thing, { url, project: workspace, names: [], token: "", revision: 0, catalog: [] }, ctx);
		},
		implement: ({ thing, workspace, caller, self }) => {
			const secrets = self.get(Secrets, {});
			const things = self.get(Things, {});
			const stored = Stored.at(self, thing);
			const current = stored.value;

			async function check(revision: number, action: "edit" | "call", ctx: Context) {
				const { project } = current.value;
				if (!project) throw denied();
				const home = project as WorkspaceId;
				// Even a thing moved to another project cannot take its credentials there.
				const original = await things.answerOf({ workspace: home, thing, callerKey: server }, ctx);
				if (original?.depth !== 0) throw denied();
				if (action === "edit") {
					if (caller.kind !== "person" || caller.person !== (await things.owner({}, ctx)) || home !== workspace)
						throw denied();
				} else {
					if (caller.kind !== "agent" || sessionOf(workspace) !== caller.session) throw denied();
					const at = await things.answerOf({ workspace, thing: workspace, callerKey: server }, ctx);
					if (at?.above?.[0] !== home) throw denied();
				}
				if (current.value.revision !== revision) throw stale();
				return current.value;
			}

			async function read(token: string, ctx: Context): Promise<Header[]> {
				if (!token) return [];
				return withSecret(
					secrets,
					{ thing, token },
					(bytes) => {
						const { url, project, headers } = JSON.parse(new TextDecoder().decode(bytes));
						if (url !== current.value.url || project !== current.value.project) throw denied();
						return resolved(headers, []);
					},
					ctx,
				);
			}

			return {
				info: () =>
					self.derive([current], ([{ url, names, catalog, revision }]) => ({
						url,
						names,
						tools: catalog.map((tool) => tool.name),
						revision,
					})),
				catalog: () => self.derive([current], ([{ catalog }]) => catalog),
				connect: async ({ revision, headers }, ctx) => {
					const before = await check(revision, "edit", ctx);
					const { url, project } = before;
					let rows: Header[], catalog: Listing;
					try {
						const retain = headers.some((row) => !row.value);
						rows = resolved(headers, retain ? await read(before.token, ctx) : []);
						catalog = await request(url, rows, ctx.abortSignal, discover);
					} catch {
						throw invalid("args", "MCP connection failed", { message: messages.message("failure") });
					}
					await check(revision, "edit", ctx);
					const bytes = new TextEncoder().encode(JSON.stringify({ project, url, headers: rows }));
					let token: string;
					try {
						token = await secrets.put({ thing, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					await stored.update((now) => {
						if (now.revision !== revision) throw stale();
						return { ...now, names: rows.map((row) => row.name), token, revision: revision + 1, catalog };
					}, ctx);
					if (before.token) await secrets.remove({ thing, token: before.token }, ctx);
					return null;
				},
				disconnect: async ({ revision }, ctx) => {
					const { token } = await check(revision, "edit", ctx);
					await stored.update((now) => {
						if (now.revision !== revision) throw stale();
						return { ...now, token: "", names: [], catalog: [], revision: revision + 1 };
					}, ctx);
					if (token) await secrets.remove({ thing, token }, ctx);
					return null;
				},
				call: async ({ revision, name, args }, ctx) => {
					const { url, token, catalog } = await check(revision, "call", ctx);
					if (!token || !catalog.some((tool) => tool.name === name)) throw denied();
					try {
						const rows = await read(token, ctx);
						return await request(url, rows, ctx.abortSignal, async (client, signal) => {
							await check(revision, "call", ctx);
							return client.callTool(name, args, { signal });
						});
					} catch {
						throw forbidden("MCP request failed", { message: messages.message("unavailable") });
					}
				},
			};
		},
	});
});
