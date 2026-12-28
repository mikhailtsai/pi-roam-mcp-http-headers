export type Header = { name: string; value: string };
export const MAX_ROWS = 32;
export const MAX_VALUE = 8192;

const reserved = new Set([
	"accept",
	"accept-encoding",
	"connection",
	"content-length",
	"content-type",
	"expect",
	"host",
	"keep-alive",
	"last-event-id",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
	"__proto__",
	"prototype",
	"constructor",
]);

// The URL and header names may be displayed. Credentials belong only in values.
export function endpoint(input: string): string | undefined {
	if (!/^https:\/\//i.test(input) || input.length > 2048 || /[\s\\?#]/.test(input)) return;
	try {
		const url = new URL(input);
		if (url.username || url.password || !url.hostname || url.protocol !== "https:") return;
		return url.href;
	} catch {
		return;
	}
}

// Empty inputs are permitted only when retaining a value with exactly the same header name.
export function problem(rows: readonly Header[], stored: readonly string[] = []): string | undefined {
	if (!rows.length || rows.length > MAX_ROWS) return "Provide 1 to 32 HTTP headers.";
	const seen = new Set<string>();
	const existing = new Set(stored.map((name) => name.toLowerCase()));
	for (const { name, value } of rows) {
		const key = name.toLowerCase();
		if (!/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]{1,128}$/.test(name)) return "Enter a valid HTTP header name.";
		if (reserved.has(key) || /^(mcp-|proxy-|sec-)/.test(key))
			return "This header is reserved for the HTTP or MCP transport.";
		if (seen.has(key)) return "Each header name must be unique, ignoring case.";
		seen.add(key);
		if (!value && existing.has(key)) continue;
		if (!value || value.length > MAX_VALUE || /[^\x20-\x7E]/.test(value) || value.trim() !== value)
			return "Enter a value of up to 8192 printable ASCII characters, without leading or trailing spaces.";
	}
}

export function resolved(rows: readonly Header[], old: readonly Header[]): Header[] {
	if (
		problem(
			rows,
			old.map((row) => row.name),
		)
	)
		throw new Error("Invalid HTTP headers.");
	const prior = new Map(old.map((row) => [row.name.toLowerCase(), row.value]));
	const result = rows.map(({ name, value }) => ({ name, value: value || prior.get(name.toLowerCase()) || "" }));
	if (problem(result) || JSON.stringify(result).length > 60_000) throw new Error("Invalid or oversized HTTP headers.");
	return result;
}
