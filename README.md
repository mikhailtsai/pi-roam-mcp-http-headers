# MCP via HTTP Headers

This [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam) plugin connects a project to an MCP server that expects a Bearer token, an API key, or several HTTP headers. Configure the connection in the web UI. Pi Secrets stores the values, and Pi Roam sends them with requests from the server.

For example, two projects can use the same endpoint with different tokens. Give a support project a read-only token and a development project a separate token that allows changes. The **MCP server** enforces what each token can do.

![Pi Roam project settings with Authorization and X-Tenant-ID configured as two masked fields](docs/connection.png)

## Install in the web UI

Tested with **Pi Roam 1.12.0**. This plugin uses the Pi Roam server, web UI and session worker APIs. It requires a running Pi Roam instance with Git available on the server.

1. As the Pi owner, open **Plugins → Add plugin**.
2. Paste the repository URL into **Source**.

   ```text
   https://github.com/mikhailtsai/pi-roam-mcp-http-headers
   ```

3. Select **Look up**, review **MCP via HTTP Headers** and its requirements, then select **Install**.

The plugin ID is `mikhailtsai.mcp.headers`. If you pinned the original release at `@v0.1.0`, that version only supports direct sessions in the original project.

## Connect a project

1. Open the project's **Settings → New here → MCP via HTTP Headers**.
2. Enter the final HTTPS endpoint, such as `https://mcp.example.org/mcp`. Edit the suggested name if needed, then select **Make**.
3. Open the new connection in the same project. Fill in the first header. Use **+ Add header** for each additional one.
4. Select **Save & connect** and expand **Available tools** to see what the server returned.
5. Enable **Code mode** in the project or session. Agents with **Use MCP tools** can call the tools in this project and in subprojects that inherit the connection.

Enter the full value, including the authorization scheme when required. Use only the rows your server expects.

| Name | Example value |
| --- | --- |
| `Authorization` | `Bearer <your-token>` |
| `X-API-Key` | `<your-api-key>` |
| `X-Tenant-ID` | `demo` |

The plugin works independently of `mcp.json`. Its installation is shared by the Pi instance.

## Project access and moves

Each connection belongs to the project that currently holds it. Pi checks visibility and **Use MCP tools** for each call, including in nested subprojects at any depth. **Disable here** and **Inherit things** apply as usual.

Moving a connection changes who can use its credentials. Moving it into one subproject takes access away from its parent and siblings. Moving it back up can grant access to every inheriting subproject. Check who has permission to move connections and review the destination before moving one. Only the Pi owner can edit saved headers in the project holding the connection. Keep connections in projects, including subprojects.

**Upgrading from 0.1.0** activates inheritance for existing connections, including ones already moved. Review access in child projects before updating. The URL, stored headers and remote token permissions stay the same.

## Update or remove credentials

- **Replace a value** by entering a new one. Leave a saved field blank to keep the current value for that header name.
- **Remove a header** with **Remove**, then select **Save & refresh tools**. Use the same button to refresh the tool list after changing permissions at the server.
- **Disconnect** clears the connection's stored headers and tools. Revoke the token at the MCP server if you need to invalidate it there.

A failed connection check leaves the previous settings in place. Create a separate connection for a different endpoint or a different set of credentials.

## Permissions and limits

- Only the Pi owner can create a connection or save headers. People who can view its settings can see the URL, header names and tool names. Keep credentials out of names and URLs.
- The plugin passes tools and results to the agent. Header values stay out of the model's tool arguments and the saved settings shown in the browser. Use a trusted MCP server because it receives the headers and can include sensitive information in responses.
- Project permissions govern calls through this plugin. They do not isolate files, shell commands or other plugins running under the same operating system account.
- The transport is **Streamable HTTP over HTTPS**. Use a direct URL without embedded credentials, query strings or fragments. Redirects are rejected. Each tool call opens its own MCP session, so tools that rely on session state across calls may not work.
- Supply 1–32 headers. Names are unique ignoring case. Each value accepts up to 8,192 printable ASCII characters with no surrounding spaces. The serialized list is limited to 60,000 characters. The [validator](headers.ts) reserves protocol and transport headers.

## Development

Use Node.js 26.15.1 or later. Integration tests require Bash and OpenSSL. The browser test also needs Playwright's Chromium with sandbox support.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:integration
npx playwright install chromium
npm run test:web
```

The tests use a temporary Pi Roam server, a simulated model and a local HTTPS endpoint with synthetic credentials. They cover separate access in two projects, the web form, Code mode, credential replacement, rejected redirects and disconnects.

## License

[MIT](LICENSE)
