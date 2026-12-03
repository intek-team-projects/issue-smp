// 로컬 개발 서버 — 정적 파일 + api/*.js(Vercel 함수)를 함께 돌린다.
// 키는 .env(저장소 제외)에서만 읽는다: CLAUDE_KEY, JIRA_*  — 값은 화면·로그에 찍지 않는다.
// 실행: npm run dev   (포트 바꾸기: PORT=4000 npm run dev)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(".");
if (existsSync(".env")) process.loadEnvFile(".env");
const PORT = Number(process.env.PORT) || 3000;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
const BLOCK = /(^|[\\/])(\.env|\.git|\.vercel|node_modules)([\\/]|$)/;   // 비밀·내부 파일은 내보내지 않는다

function vercelRes(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader("content-type")) res.setHeader("content-type", "application/json; charset=utf-8"); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { res.end(typeof b === "string" || Buffer.isBuffer(b) ? b : JSON.stringify(b)); return res; };
  return res;
}

async function runApi(name, req, res) {
  const file = join(ROOT, "api", `${name}.js`);
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)?$/i.test(name) || !existsSync(file)) { res.statusCode = 404; res.end("Not found"); return; }
  const chunks = []; for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks).toString("utf8");
  req.body = /json/.test(req.headers["content-type"] || "") ? (() => { try { return JSON.parse(raw || "{}"); } catch { return raw; } })() : raw;
  const mod = await import(`${pathToFileURL(file).href}?t=${(await stat(file)).mtimeMs}`);   // 고치면 바로 반영
  await mod.default(req, vercelRes(res));
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith("/api/")) return await runApi(path.slice(5).replace(/\/+$/, ""), req, res);   // api/jira/login 처럼 한 단계 폴더까지
    let file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT + sep) && file !== ROOT || BLOCK.test(file.slice(ROOT.length))) { res.statusCode = 403; res.end("Forbidden"); return; }
    if (existsSync(file) && (await stat(file)).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) { res.statusCode = 404; res.end("Not found"); return; }
    res.setHeader("content-type", TYPES[extname(file).toLowerCase()] || "application/octet-stream");
    res.setHeader("cache-control", "no-store");
    res.end(await readFile(file));
  } catch (err) {
    console.error("dev-server:", err?.message || err);
    if (!res.headersSent) { res.statusCode = 500; res.end("Server error"); }
  }
}).listen(PORT, () => {
  const on = (k) => (process.env[k] ? "설정됨" : "없음");
  console.log(`웍스옵스 로컬 서버  http://localhost:${PORT}`);
  console.log(`  CLAUDE_KEY ${on("CLAUDE_KEY")} · JIRA_TOKEN ${on("JIRA_TOKEN")} · JIRA_CLIENT_ID ${on("JIRA_CLIENT_ID")}`);
});
