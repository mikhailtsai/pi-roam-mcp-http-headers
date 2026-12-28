import { McpClient, StreamableHttpTransport } from "@earendil-works/pi-roam/v1/server";
import type { Listing } from "./contract.ts";
import { endpoint, type Header } from "./headers.ts";

// Do not expose upstream errors to Pi. Even a 4xx body can echo a credential.
export async function request<T>(
	url: string,
	rows: Header[],
	signal: AbortSignal | undefined,
	operation: (client: McpClient, signal: AbortSignal) => Promise<T>,
): Promise<T> {
	if (!url || endpoint(url) !== url) throw new Error("Invalid MCP endpoint.");
	const timeout = AbortSignal.timeout(60_000);
	const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
	const transport = new StreamableHttpTransport({
		url,
		headers: Object.fromEntries(rows.map(({ name, value }) => [name, value])),
		openGetStream: false,
		maxMessageBytes: 8 * 1024 * 1024,
		fetch: (address, init) => {
			if (String(address) !== url) throw new Error("Unexpected MCP address.");
			return fetch(url, {
				...init,
				redirect: "error",
				credentials: "omit",
				signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline,
			});
		},
	});
	// Separate sessions mean no cross-project state, even for identical URLs.
	const client = new McpClient({ name: "pi-roam-mcp-http-headers", version: "0.1.0", connectTimeoutMs: 12_000 });
	try {
		await client.connect(transport);
		const result = await operation(client, deadline);
		// Fail closed on a direct reflection in a result or tool description.
		const json = JSON.stringify(result);
		for (const { name, value } of rows) {
			const token = name.toLowerCase() === "authorization" ? value.replace(/^\S+ +/, "") : value;
			if (
				(token.length >= 8 || name.toLowerCase() === "authorization") &&
				json.includes(JSON.stringify(token).slice(1, -1))
			)
				throw new Error("Unsafe MCP reply.");
		}
		return result;
	} finally {
		await client.close().catch(() => {});
	}
}

export async function discover(client: McpClient, signal: AbortSignal): Promise<Listing> {
	const tools = await client.listTools({ signal });
	const names = new Set<string>();
	const result = tools.map((tool) => {
		if (!tool.name || names.has(tool.name)) throw new Error("Invalid MCP tool list.");
		names.add(tool.name);
		return {
			name: tool.name,
			description: tool.description || tool.title || tool.name,
			input: JSON.stringify(tool.inputSchema),
			output: JSON.stringify(tool.outputSchema ?? null),
		};
	});
	if (JSON.stringify(result).length > 2_000_000) throw new Error("MCP tool list too large.");
	return result;
}
