import type { RequestListener } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, sep, extname } from "node:path";
const root = fileURLToPath(new URL("../dist/", import.meta.url));
const types: Record<string, string> = {
  ".zip": "application/zip",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};
/** Built files carry a content hash, so they never go stale. The page itself is always fresh. */
export function cacheControl(path: string): string {
  if (/^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(path))
    return "public, max-age=31536000, immutable";
  if (/^\/audio\/[\w-]+\.(?:mp3|m4a)$/.test(path)) return "public, max-age=604800";
  // The app shell is public and always revalidated. It must not be "no-store":
  // the service worker downloads these files to precache them, and Chrome leaves
  // that install hanging when they come back marked no-store.
  return SHELL.has(path) ? "no-cache" : "no-store";
}
const SHELL = new Set([
  "/",
  "/index.html",
  "/auth/confirm",
  "/sw.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
]);
export const siteHandler: RequestListener = async (req, res) => {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    const target = resolve(
      root,
      path === "/" || path === "/auth/confirm" ? "index.html" : `.${path}`,
    );
    if (!target.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error("Not found");
    const body = await readFile(target);
    res.writeHead(200, {
      "Content-Type": types[extname(target)] ?? "application/octet-stream",
      "Cache-Control": cacheControl(path),
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404);
    res.end("Not found. Run npm run build before npm start.");
  }
};
