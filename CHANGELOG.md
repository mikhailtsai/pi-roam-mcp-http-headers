# Changelog

## [0.2.0]

- Allow sessions in nested projects to use inherited connections when Pi grants access.
- Apply the current project scope after a move, including for previously saved connections. Owners can edit headers at the new location without re-entering them.
- Review inherited access before upgrading. Child projects that previously saw tools but could not call them can now use them.

## [0.1.0]

- Create project connections to MCP servers over HTTPS in Pi Roam Settings.
- Save multiple header values in Pi Secrets and replace individual values without showing the originals.
- Discover MCP tools and call them through Code mode in sessions of the original project.
- Pin each connection to its HTTPS URL and reject redirects.
