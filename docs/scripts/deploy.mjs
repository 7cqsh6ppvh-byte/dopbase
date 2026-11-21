// Uploads the built docs site (.vitepress/dist, made by `build:all`) to a
// Bunny storage zone and then purges the pull zone cache.
//
//   BUNNY_STORAGE_ZONE   storage zone name
//   BUNNY_STORAGE_KEY    storage zone password (read-write)
//   BUNNY_STORAGE_HOST   optional, defaults to storage.bunnycdn.com. A zone in
//                        another region uses its own host, such as
//                        sg.storage.bunnycdn.com.
//   BUNNY_PULL_ZONE_ID   pull zone to purge after the upload
//   BUNNY_API_KEY        account API key, used only for the purge
//
// Pass --dry-run to list what would be uploaded without sending anything.
// Files are only added or replaced. Nothing on the storage zone is deleted.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import versions from "../.vitepress/versions.json" with { type: "json" };

const dist = new URL("../.vitepress/dist", import.meta.url).pathname;
const dryRun = process.argv.includes("--dry-run");
const parallelUploads = 8;

function files(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, out);
    else out.push(path);
  }
  return out;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to deploy the docs.`);
  return value;
}

// A deploy without the older versions would leave their pages stale, so stop
// unless the folder is the full site.
function checkSite() {
  const expected = ["index.html", "robots.txt", "sitemap.xml"].concat(
    versions.archived.map((version) => join(version.base, "index.html")),
  );
  const missing = expected.filter((path) => !existsSync(join(dist, path)));
  if (missing.length > 0) {
    throw new Error(
      `The build in ${dist} is incomplete (missing ${missing.join(", ")}). Run "bun run build:docs:all" first.`,
    );
  }
}

async function upload(path, target) {
  const response = await fetch(target, {
    method: "PUT",
    headers: {
      AccessKey: process.env.BUNNY_STORAGE_KEY,
      "Content-Type": "application/octet-stream",
    },
    body: readFileSync(path),
  });
  if (!response.ok) {
    throw new Error(
      `Upload of ${relative(dist, path)} failed with ${response.status}.`,
    );
  }
}

async function purge() {
  const id = requireEnv("BUNNY_PULL_ZONE_ID");
  const response = await fetch(
    `https://api.bunny.net/pullzone/${id}/purgeCache`,
    { method: "POST", headers: { AccessKey: requireEnv("BUNNY_API_KEY") } },
  );
  if (!response.ok) {
    throw new Error(`Cache purge failed with ${response.status}.`);
  }
}

checkSite();

// Pages go last, so a page never points at an asset that isn't uploaded yet.
const all = files(dist);
const queue = [
  ...all.filter((path) => !path.endsWith(".html")),
  ...all.filter((path) => path.endsWith(".html")),
];
const bytes = queue.reduce((sum, path) => sum + statSync(path).size, 0);
const size = `${(bytes / 1024 / 1024).toFixed(1)} MB`;

if (dryRun) {
  for (const path of queue) console.log(relative(dist, path));
  console.log(`Dry run: ${queue.length} files, ${size}. Nothing was uploaded.`);
} else {
  const zone = requireEnv("BUNNY_STORAGE_ZONE");
  requireEnv("BUNNY_STORAGE_KEY");
  requireEnv("BUNNY_PULL_ZONE_ID");
  requireEnv("BUNNY_API_KEY");
  const host = process.env.BUNNY_STORAGE_HOST || "storage.bunnycdn.com";

  let next = 0;
  await Promise.all(
    Array.from({ length: parallelUploads }, async () => {
      while (next < queue.length) {
        const path = queue[next++];
        const remote = relative(dist, path).split("/").map(encodeURIComponent);
        await upload(path, `https://${host}/${zone}/${remote.join("/")}`);
      }
    }),
  );
  console.log(`Uploaded ${queue.length} files, ${size}.`);

  await purge();
  console.log("Purged the pull zone cache.");
}
