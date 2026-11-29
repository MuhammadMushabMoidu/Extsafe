import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Exercise the production security headers in local preview and browser tests.
const headerFile = readFileSync(new URL("./public/_headers", import.meta.url), "utf8");
const common = headerFile.split(/\r?\n\s*\r?\n/, 1)[0].split(/\r?\n/).slice(1);
const headers = Object.fromEntries(common.map((line) => {
  const colon = line.indexOf(":");
  return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
}));

// Static project hosts cannot apply Cloudflare's _headers file.
const metaPolicy = headers["Content-Security-Policy"].split(";").map((item) => item.trim())
  .filter((item) => !item.startsWith("frame-ancestors ")).join("; ");

export default defineConfig({
  base: "./",
  preview: { headers },
  plugins: [{
    name: "static-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [{
      tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: metaPolicy }, injectTo: "head-prepend",
    }],
  }],
});
