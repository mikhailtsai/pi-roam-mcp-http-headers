import {
	admin,
	arr,
	int,
	map,
	method,
	obj,
	participant,
	type Static,
	str,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MAX_ROWS, MAX_VALUE } from "./headers.ts";
import { headersPlugin } from "./plugin.ts";

export const messages = headersPlugin.messages({
	en: {
		title: "MCP via HTTP Headers",
		read: "View connection",
		use: "Use MCP tools",
		edit: "Manage headers",
		failure: "Could not connect. Check the HTTPS URL and headers. Any previous connection is unchanged.",
		unavailable: "MCP request failed. Check the connection and permissions.",
		denied:
			"Check the connection’s current project, inheritance and permissions. Only the Pi owner can edit it there.",
		stale: "This connection changed. Reopen it and try again.",
	},
});
export const Input = obj({ url: str({ min: 1, max: 2048 }) });
export type Input = Static<typeof Input>;
const Name = str({ min: 1, max: 128 });
const Version = int({ min: 0 });
const Rows = arr(obj({ name: Name, value: str({ max: MAX_VALUE }) }), { min: 1, max: MAX_ROWS });
const Listed = obj({ name: str(), description: str(), input: str(), output: str() });
export const Listing = arr(Listed);
export type Listing = Static<typeof Listing>;
export const Info = obj({ url: str(), names: arr(Name), tools: arr(str()), revision: Version });

export const Connection = headersPlugin.thing("connection", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	input: Input,
	state: { info: Info, catalog: Listing },
	methods: {
		connect: method(obj({ revision: Version, headers: Rows })),
		disconnect: method(obj({ revision: Version })),
		call: method(obj({ revision: Version, name: str(), args: map(unknown()) }), unknown()),
	},
	ticks: {
		read: { label: messages.message("read"), gives: ["info"], atLeast: viewer },
		use: { label: messages.message("use"), for: "agents", gives: ["read", "catalog", "call"], atLeast: participant },
		edit: {
			label: messages.message("edit"),
			for: "people",
			gives: ["read", "connect", "disconnect"],
			atLeast: admin,
		},
	},
});
