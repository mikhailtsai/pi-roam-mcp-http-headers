import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, type Static, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	type MakeProps,
	PlugConnectIcon,
	RowList,
	RowNote,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { Connection, type Info, type Input as MakeInput, messages } from "./contract.ts";
import { endpoint, type Header, MAX_ROWS, MAX_VALUE, problem } from "./headers.ts";

export default defineFacet((_host, self) => {
	thingPage(self, Connection, {
		title: messages.message("title"),
		icon: PlugConnectIcon,
		views: [],
		configuration: true,
		make: { component: Make },
		settings: { component: Settings },
	});
	self.contribute(Translations, messages.translations);
});

function Make({ blocked, onState }: MakeProps<MakeInput>) {
	const [text, setText] = useState("");
	const url = endpoint(text.trim());
	useMakeState(
		onState,
		() =>
			url
				? { kind: "ready", input: { url }, name: new URL(url).hostname }
				: { kind: "missing", line: "Enter an HTTPS URL without credentials, query or fragment." },
		[url],
	);
	return (
		<>
			<RowList>
				<InputRow
					label="URL"
					placeholder="https://example.org/mcp"
					value={text}
					onChange={(url) => {
						if (!blocked) setText(url);
					}}
				/>
			</RowList>
			<RowNote>
				Use a trusted server. Project members can see this URL. Subprojects can inherit access. Open the connection
				after creating it to add headers. Changing the URL requires a new connection.
			</RowNote>
		</>
	);
}

type Props = ThingSettingsProps<typeof Connection>;

function Settings(props: Props) {
	const info = useWatch(props.held.can.read?.info);
	if (!info) return null;
	return (
		<Stack gap="small">
			<RowList>
				<ValueRow label="URL" value={info.url} />
				<ValueRow label="Saved headers" value={info.names.join(", ") || "None"} />
				<ValueRow label="Tools" value={info.names.length ? String(info.tools.length) : "Not connected"} />
			</RowList>
			<RowNote>
				Access follows the current project and its inheriting subprojects. Moving this connection changes who can
				use the saved headers.
			</RowNote>
			{info.tools.length > 0 && (
				<details>
					<summary>Available tools</summary>
					<ul>
						{info.tools.map((name) => (
							<li key={name}>{name}</li>
						))}
					</ul>
				</details>
			)}
			{!props.readOnly && props.held.can.edit && (
				<Editor key={`${props.thing}/${info.revision}`} {...props} info={info} />
			)}
		</Stack>
	);
}

function Editor({ held, info }: Props & { info: Static<typeof Info> }) {
	const [rows, setRows] = useState<(Header & { id: number })[]>(() =>
		(info.names.length ? info.names : ["Authorization"]).map((name, id) => ({ id, name, value: "" })),
	);
	const nextId = useRef(rows.length);
	const [confirm, setConfirm] = useState(false);
	const action = useAction(held);
	const edit = held.can.edit;
	if (!edit) return null;
	const issue = problem(rows, info.names);
	const revision = info.revision;
	const change = (index: number, row: Header) => setRows(rows.map((r, i) => (i === index ? { ...row, id: r.id } : r)));
	return (
		<Stack gap="small">
			<Text>HTTP headers</Text>
			<RowNote>
				Enter the full value, including the Bearer prefix if required. Leave a saved value blank to keep it.
			</RowNote>
			{rows.map(({ id, name, value }, i) => {
				const exists = info.names.some((n) => n.toLowerCase() === name.toLowerCase());
				return (
					<div
						key={id}
						style={{
							display: "flex",
							width: "100%",
							flexWrap: "wrap",
							gap: 8,

							alignItems: "end",
						}}
					>
						<Field.Root style={{ flex: "1 1 156px", minWidth: 0 }}>
							<Field.Label>Name {i + 1}</Field.Label>
							<Input
								style={{ width: "100%" }}
								value={name}
								onValueChange={(name) => change(i, { name, value })}
								autoComplete="off"
								spellCheck={false}
								maxLength={128}
								placeholder="X-API-Key"
								disabled={action.pending}
							/>
						</Field.Root>
						<Field.Root style={{ flex: "1.35 1 188px", minWidth: 0 }}>
							<Field.Label>Value {i + 1}</Field.Label>
							<Input
								style={{ width: "100%" }}
								type="password"
								autoComplete="new-password"
								spellCheck={false}
								value={value}
								onValueChange={(value) => change(i, { name, value })}
								maxLength={MAX_VALUE}
								disabled={action.pending}
								placeholder={
									exists ? "Saved ••••" : name.toLowerCase() === "authorization" ? "Bearer …" : "Secret value"
								}
							/>
						</Field.Root>
						<Button
							hierarchy="tertiary"
							disabled={action.pending || rows.length === 1}
							onClick={() => setRows(rows.filter((_, j) => i !== j))}
						>
							Remove
						</Button>
					</div>
				);
			})}
			<Stack align="start" gap="small">
				<Button
					hierarchy="tertiary"
					disabled={action.pending || rows.length >= MAX_ROWS}
					onClick={() => setRows([...rows, { id: nextId.current++, name: "", value: "" }])}
				>
					+ Add header
				</Button>
				{issue && <RowNote>{issue}</RowNote>}
				<Button
					disabled={!!issue || action.pending}
					pending={action.pending}
					onClick={() =>
						action.run((ctx) =>
							edit.connect({ revision, headers: rows.map(({ name, value }) => ({ name, value })) }, ctx),
						)
					}
				>
					{info.names.length ? "Save & refresh tools" : "Save & connect"}
				</Button>
				{info.names.length > 0 &&
					(confirm ? (
						<>
							<RowNote>Remove all saved headers and tools from this connection?</RowNote>
							<Button
								disabled={action.pending}
								onClick={() => action.run((ctx) => edit.disconnect({ revision }, ctx))}
							>
								Confirm disconnect
							</Button>
							<Button hierarchy="tertiary" onClick={() => setConfirm(false)}>
								Cancel
							</Button>
						</>
					) : (
						<Button hierarchy="tertiary" disabled={action.pending} onClick={() => setConfirm(true)}>
							Disconnect
						</Button>
					))}
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
