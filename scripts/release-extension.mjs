// Puts the extension that Mozilla has signed on Parrot's address, with the file that tells Firefox about the new version.
// Usage: npm run ext:release -- "C:/Users/me/Downloads/signed.xpi", then commit and npm run server:deploy
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

/** The files of a zip, by name. */
function unzip(zip) {
  const files = new Map();
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from("PK\x05\x06")) + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [method, size] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20)];
    const [name, extra, comment, start] = [zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const body = zip.subarray(from, from + size);
    files.set(zip.toString("utf8", at + 46, at + 46 + name), () => (method ? inflateRawSync(body) : body));
    at += 46 + name + extra + comment;
  }
  return files;
}

const file = process.argv[2];
if (!file) throw new Error('Say which file: npm run ext:release -- "path to the signed .xpi"');
const xpi = readFileSync(file);
const files = unzip(xpi);
const manifest = JSON.parse(files.get("manifest.json")().toString("utf8"));
const ours = JSON.parse(readFileSync("src/extension/manifest.json", "utf8"));
const gecko = manifest.browser_specific_settings.gecko;

if (!files.has("META-INF/mozilla.rsa") && !files.has("META-INF/cose.sig")) throw new Error("This file isn't signed by Mozilla. Download the signed .xpi.");
if (gecko.id !== ours.browser_specific_settings.gecko.id) throw new Error(`This is another extension: ${gecko.id}`);
if (manifest.version !== ours.version) throw new Error(`This is version ${manifest.version}, but the project is at ${ours.version}.`);

const dir = "src/app/public/firefox";
const address = new URL("parrot.xpi", gecko.update_url).href;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/parrot.xpi`, xpi);
writeFileSync(
  `${dir}/updates.json`,
  JSON.stringify(
    {
      addons: {
        [gecko.id]: {
          updates: [
            {
              version: manifest.version,
              update_link: address,
              update_hash: `sha256:${createHash("sha256").update(xpi).digest("hex")}`,
              applications: { gecko: { strict_min_version: gecko.strict_min_version } },
            },
          ],
        },
      },
    },
    null,
    2,
  ) + "\n",
);
console.log(`Parrot ${manifest.version} is ready in ${dir}. Commit it and run npm run server:deploy.\nThe link to give people: ${address}`);
