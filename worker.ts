import { createHash } from "node:crypto";
import { defineFacet, forbidden, type JsonValue, withTicks } from "@earendil-works/pi-roam/v1";
import {
	type CallToolResult,
	createMcpResultSchema,
	createMcpToolName,
	normalizeMcpInputSchema,
	toMcpModelContent,
} from "@earendil-works/pi-roam/v1/worker";
import { againWhen, type CodeModeTool, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Connection } from "./contract.ts";

// Use a stable suffix so two similar names never point at the wrong credentials.
export function partOf(label: string, id: string) {
	const stem =
		label
			.replace(/[^A-Za-z0-9]+/g, "_")
			.slice(0, 20)
			.replace(/^_|_$/g, "") || "server";
	return `${stem}_${createHash("sha256").update(id).digest("hex").slice(0, 8)}`;
}

export default defineFacet((_host, self) => {
	thingHarness(self, Connection, (things) => {
		const tools: CodeModeTool[] = [];
		const held = things.flatMap((item) => {
			const use = item.granted.has("use") ? withTicks(item.ref, "use") : undefined;
			return use ? [{ item, use }] : [];
		});
		for (const { item, use } of held) {
			const label = item.ref.name.value;
			const part = partOf(label, item.thing);
			const revision = use.info.value.revision;
			const namespace = { name: `mcp__${part}`, description: `MCP tools of ${label}` };
			const names = use.catalog.value.map((tool) => createMcpToolName(part, tool.name));
			for (const tool of use.catalog.value) {
				const output = JSON.parse(tool.output);
				tools.push({
					thing: item.thing,
					namespace,
					name: createMcpToolName(part, tool.name, (name) => names.indexOf(name) !== names.lastIndexOf(name)),
					description: tool.description,
					parameters: normalizeMcpInputSchema(JSON.parse(tool.input)),
					structuredOutputSchema: createMcpResultSchema(output ?? undefined),
					execute: async (args, _api, ctx) => {
						const live = item.ref.state.value.kind === "live" && withTicks(item.ref, "use");
						if (!live || live.info.value.revision !== revision) throw forbidden("MCP connection changed.");
						const result = (await live.call(
							{ name: tool.name, args: args as Record<string, unknown>, revision },
							ctx,
						)) as CallToolResult;
						const { _meta, ...content } = result;
						return {
							output: await toMcpModelContent(label, result),
							isError: result.isError === true,
							structuredOutput: content as unknown as JsonValue,
						};
					},
				});
			}
		}
		return {
			tools,
			again: againWhen<unknown, unknown>(
				held.flatMap(({ item, use }) => [item.ref.name, use.info, use.catalog]),
				(v) => v,
			),
		};
	});
});
