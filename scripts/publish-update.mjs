// Publishes a built APK together with the update manifest, in one step, so the
// manifest can never point at a stale or missing APK.
//
// Usage: node scripts/publish-update.mjs <path-to.apk>
import { readFile, copyFile, mkdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const BASE_URL = process.env.APP_BASE_URL ?? "https://api.example.com";

const args = process.argv.slice(2);
const apkPath = args.find((a) => !a.startsWith("--"));
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!apkPath) {
  console.error(
    "usage: node scripts/publish-update.mjs <path-to.apk> [--version-code N] [--version-name X.Y.Z]"
  );
  process.exit(1);
}

// The build file is the default source of truth, but it can be ahead of a given
// APK (a version bump after the build). Overrides let the manifest describe the
// file that is actually being served, and any disagreement is printed loudly.
const gradle = await readFile("android/app/build.gradle.kts", "utf8");
const gradleCode = Number(/(?:versionCode)\s*=\s*(\d+)/.exec(gradle)?.[1]);
const gradleName = /versionName\s*=\s*"([^"]+)"/.exec(gradle)?.[1];

const overrideCode = flag("version-code") === undefined ? undefined : Number(flag("version-code"));
const overrideName = flag("version-name");

const versionCode = overrideCode ?? gradleCode;
const versionName = overrideName ?? gradleName;

if (!Number.isInteger(versionCode) || versionCode <= 0) throw new Error("could not determine versionCode");
if (!versionName) throw new Error("could not determine versionName");
if (overrideCode !== undefined || overrideName !== undefined) {
  console.warn(
    `WARNING: publishing ${versionName} (${versionCode}) while android/app/build.gradle.kts says ` +
      `${gradleName} (${gradleCode}). The manifest will describe the APK being published, not the build file.`
  );
}

const apkBytes = await readFile(apkPath);
const sha256 = createHash("sha256").update(apkBytes).digest("hex");

const fileName = `team-ops-manager-${versionName}-${versionCode}.apk`;
const publicDir = join("public", "download");
await mkdir(publicDir, { recursive: true });

// Remove any previously published APK so only one can ever be served.
const { readdir, unlink } = await import("node:fs/promises");
for (const entry of await readdir(publicDir)) {
  if (entry.endsWith(".apk")) await unlink(join(publicDir, entry));
}

await copyFile(apkPath, join(publicDir, fileName));

// Exactly the three fields the app reads. Extra keys stay out of the file.
// The manifest is served by api/update-manifest.ts from these three variables.
// They are set here, in the same run that publishes the APK, so the two can
// never describe different builds. A deploy is still required for them to take
// effect, which is the same deploy that carries the new APK.
const { execFileSync } = await import("node:child_process");
const envValues = [
  ["UPDATE_VERSION_CODE", String(versionCode)],
  ["UPDATE_VERSION_NAME", versionName],
  ["UPDATE_APK_FILE", fileName],
  ["UPDATE_APK_SHA256", sha256]
];
for (const [key, value] of envValues) {
  execFileSync(
    "npx",
    ["--yes", "vercel@latest", "env", "add", key, "production", "--force", "--project", "team-ops-manager"],
    {
      input: value + "\n",
      stdio: ["pipe", "inherit", "inherit"]
    }
  );
}
console.log(`set ${envValues.map(([k, v]) => `${k}=${v}`).join(" ")}`);

console.log(
  `published ${fileName} (${(await stat(apkPath)).size} bytes) -> ${BASE_URL}/download/${fileName}`
);
console.log(`manifest versionCode=${versionCode} versionName=${versionName} sha256=${sha256}`);
