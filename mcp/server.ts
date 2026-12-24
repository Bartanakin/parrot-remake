/** The Parrot MCP server: started by Claude (see .mcp.json), talks over standard input and output. */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parrotServer } from "./tools.ts";

await parrotServer().connect(new StdioServerTransport());
