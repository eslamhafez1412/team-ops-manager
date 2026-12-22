import type { VercelRequest, VercelResponse } from "@vercel/node";

// Serves the Android update manifest from environment variables instead of a
// static file. Static files are served from Vercel's edge cache, which returned
// a stale copy for roughly half a minute after each publish; a function response
// is not, so the first read after a publish is always the current build.
//
// UPDATE_VERSION_CODE, UPDATE_VERSION_NAME, UPDATE_APK_FILE and UPDATE_APK_SHA256 are
// set by scripts/publish-update.mjs together with the APK itself. The hash is in the
// manifest because the app refuses to install a download it cannot verify.

const BASE_URL = process.env.APP_BASE_URL ?? "https://api.example.com";

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const versionCode = Number(process.env.UPDATE_VERSION_CODE);
  const versionName = process.env.UPDATE_VERSION_NAME ?? "";
  const apkFile = process.env.UPDATE_APK_FILE ?? "";
  const apkSha256 = (process.env.UPDATE_APK_SHA256 ?? "").trim().toLowerCase();

  res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");

  if (!Number.isInteger(versionCode) || versionCode <= 0 || !versionName || !apkFile || !apkSha256) {
    return res.status(503).json({ error: "The update manifest is not configured." });
  }

  return res.status(200).json({
    versionCode,
    versionName,
    apkUrl: `${BASE_URL}/download/${apkFile}`,
    sha256: apkSha256
  });
}
