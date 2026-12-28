import assert from "node:assert/strict";
import { test } from "node:test";
import { endpoint, MAX_ROWS, MAX_VALUE, problem, resolved } from "../headers.ts";

const first = { name: "Authorization", value: "Bearer demo-value" };
const second = { name: "X-Tenant", value: "trial" };

test("one or multiple named headers, no implicit Bearer prefix", () => {
	assert.deepEqual(resolved([first], []), [first]);
	assert.deepEqual(resolved([first, second], []), [first, second]);
	assert.equal(problem([]) !== undefined, true);
	assert.ok(problem(Array.from({ length: MAX_ROWS + 1 }, (_, i) => ({ name: `X-${i}`, value: "a" }))));
	assert.ok(problem([{ name: "X-Test", value: "a".repeat(MAX_VALUE + 1) }]));
});

test("only an existing header may keep its own value", () => {
	assert.deepEqual(resolved([{ name: "authorization", value: "" }], [first, second]), [
		{ name: "authorization", value: first.value },
	]);
	assert.throws(() => resolved([{ name: "X-Other", value: "" }], [first]));
	assert.deepEqual(resolved([{ name: second.name, value: "new" }], [first, second]), [
		{ name: second.name, value: "new" },
	]);
});

test("invalid characters, reserved headers and case-insensitive duplicates are refused", () => {
	assert.ok(problem([first, { name: "aUtHoRiZaTiOn", value: "test" }]));
	for (const name of [
		"A B",
		"X:Bad",
		"X\nFoo",
		"Host",
		"Content-Type",
		"MCP-Session-ID",
		"proxy-authorization",
		"Accept",
		"Content-Length",
		"transfer-encoding",
		"__proto__",
	])
		assert.ok(problem([{ name, value: "secret" }]));
	for (const value of ["one\r\nX-Evil: two", "\n", " abc", "x\x00", "abc ", " "])
		assert.ok(problem([{ name: first.name, value }]));
});

test("HTTPS endpoint has no credentials, query, fragment or control characters", () => {
	assert.equal(endpoint("https://EXAMPLE.org/mcp"), "https://example.org/mcp");
	for (const url of [
		"http://example.org",
		"file:///tmp/x",
		"https://name:secret@example.org/mcp",
		"https://example.org/mcp?key=demo",
		"https://example.org/a#b",
		"https://a\tb",
		"https://",
		"",
	])
		assert.equal(endpoint(url), undefined);
});
