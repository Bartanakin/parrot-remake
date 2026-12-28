// Bundles the suggestions table into the plugin (plugin/panel/table.js). That file is committed: the plugin is installed from GitHub, and Claude's chat loads the table through jsDelivr.
import { build } from "esbuild";
import { pathToFileURL } from "node:url";

export const bundle = (write) =>
  build({
    entryPoints: ["src/widget/table.ts"],
    bundle: true,
    minify: true,
    charset: "utf8",
    format: "iife",
    globalName: "ParrotTable",
    target: "es2022",
    loader: { ".css": "text" },
    outfile: "plugin/panel/table.js",
    write,
  });

if (import.meta.url === pathToFileURL(process.argv[1]).href) await bundle(true);
