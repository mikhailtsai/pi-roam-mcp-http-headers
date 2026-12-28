import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { BACKGROUND_CONTEXT as bg, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";

export async function web(test, who, a, url, headers) {
	const { chromium } = createRequire(import.meta.url)("playwright");
	const browser = await chromium.launch({ chromiumSandbox: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"] });
	const { person, name } = who;
	try {
		const { pi, token } = await test.host.root(
			async (ctx) => ({
				pi: await (await ctx.get(Things, {})).pi({}, ctx),
				token: (
					await (
						await ctx.get(SignIns, {})
					).issue(
						{
							person,
							name,
							provider: "test",
							subject: person,
							label: "MCP test",
							kind: "browser",
						},
						ctx,
					)
				).token,
			}),
			bg,
		);
		const base = `http://127.0.0.1:${test.port}`;
		const page = await browser.newPage({
			viewport: { width: 970, height: 866 },
			colorScheme: "dark",
			serviceWorkers: "block",
		});
		page.setDefaultTimeout(7000);
		await page.goto(`${base}/_pi-roam/signed-in`);
		await page.evaluate(([key, val]) => localStorage.setItem(key, val), [SIGN_IN_STORAGE, token]);
		const path = `${base}/w/${pi}/${a.project}`;
		await page.goto(`${path}/settings`);
		try {
			const click = (text) => page.getByText(text, { exact: true }).first().click();
			await click("New here");
			await click("MCP via HTTP Headers");
			await page.getByPlaceholder("https://example.org/mcp").fill(url);
			await click("Make");
			const add = page.getByText("+ Add header", { exact: true });
			const entry = page.getByText("127.0.0.1", { exact: true });
			await add.or(entry).first().waitFor();
			if (!(await add.isVisible())) await entry.first().click();
			await click("+ Add header");
			await page.getByLabel("Name 2", { exact: true }).fill("X-Scope");
			const hidden = page.locator('input[type="password"]');
			assert.equal(await hidden.count(), 2);
			await hidden.nth(0).fill(headers[0].value);
			await hidden.nth(1).fill(headers[1].value);
			await click("Save & connect");
			await page.getByText("Available tools", { exact: true }).waitFor();
			assert.deepEqual(await hidden.evaluateAll((es) => es.map((e) => e.value)), ["", ""]);
			await page.reload();
			await page.getByText("Available tools", { exact: true }).waitFor();
			assert.deepEqual(await hidden.evaluateAll((es) => es.map((e) => e.value)), ["", ""]);
			await click("Remove");
			assert.equal(await hidden.count(), 1);
			assert.deepEqual(test.pageErrors, []);
			console.log("OK project Settings, Make, two masked fields, save, reload and remove in Chromium");
		} catch (err) {
			console.error((await page.locator("body").innerText()).replaceAll(headers[0].value, "***").slice(-800));
			console.error(test.pageErrors.map((e) => String(e).slice(0, 140)));
			throw err;
		}
	} finally {
		await browser.close();
	}
}
