/** The Parrot MCP server: started by Claude (see .mcp.json), talks over standard input and output. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { accessToken, forgetAccess } from "./google.ts";
import { parrotServer, turns } from "./tools.ts";

await parrotServer({ token: accessToken, refused: forgetAccess, inTurn: turns() }).connect(new StdioServerTransport());
