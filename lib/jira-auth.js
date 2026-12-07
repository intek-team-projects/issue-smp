// Jira 개인 계정 연결(Atlassian OAuth 2.0 3LO) — 각자 자기 계정으로 연결하고, 이슈도 본인 이름으로 만든다.
// 연결 정보는 서버에 저장하지 않는다. 암호화한 쿠키(HttpOnly)로 그 사람 브라우저에만 둔다.
// 환경 변수: JIRA_CLIENT_ID, JIRA_CLIENT_SECRET(필수) · JIRA_SITE(기본 sciamat.atlassian.net) · JIRA_REDIRECT_URI(로컬 시험용)
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const clean = (v) => String(v || "").replace(/^﻿/, "").trim().replace(/^["']|["']$/g, "");
export const SCOPES = "read:jira-work write:jira-work read:jira-user offline_access";
const AUTH = "https://auth.atlassian.com";
const API = "https://api.atlassian.com";

export function oauthCfg() {
  return {
    id: clean(process.env.JIRA_CLIENT_ID),
    secret: clean(process.env.JIRA_CLIENT_SECRET),
    site: (clean(process.env.JIRA_SITE) || "sciamat.atlassian.net").replace(/^https?:\/\//, "").replace(/\/+$/, ""),
  };
}
export const oauthReady = () => { const c = oauthCfg(); return !!(c.id && c.secret); };

export function redirectUri(req) {
  const fixed = clean(process.env.JIRA_REDIRECT_URI);
  if (fixed) return fixed;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
  return `${isLocal(req) ? "http" : "https"}://${host}/api/jira/callback`;
}
const isLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(String(req.headers["x-forwarded-host"] || req.headers.host || ""));

// ── 쿠키 암호화(AES-256-GCM) — 열쇠는 앱 비밀값에서 만든다(비밀값을 바꾸면 기존 연결은 모두 풀린다)
const keyOf = (secret) => createHash("sha256").update(`issue-smp jira cookie v1\0${secret}`).digest();
export function seal(obj, secret = oauthCfg().secret) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
export function unseal(str, secret = oauthCfg().secret) {
  try {
    const buf = Buffer.from(String(str || ""), "base64url");
    if (buf.length < 29) return null;
    const d = createDecipheriv("aes-256-gcm", keyOf(secret), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8"));
  } catch { return null; }
}

// ── 쿠키 읽기·쓰기
export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function addCookie(res, cookie) {
  const prev = res.getHeader("set-cookie");
  res.setHeader("set-cookie", [...(Array.isArray(prev) ? prev : prev ? [String(prev)] : []), cookie]);
}
// 세션 쿠키는 xnotes 화면 안(iframe)에서도 보내야 해서 SameSite=None 이다.
// 다른 사이트가 대신 보내는 요청은 api 쪽 Origin 검사와 JSON 본문(사전 요청 필요)으로 막는다.
export function setCookie(req, res, name, value, maxAgeSec, { lax = false } = {}) {
  const local = isLocal(req);
  const site = local ? "SameSite=Lax" : lax ? "SameSite=Lax; Secure" : "SameSite=None; Secure";
  addCookie(res, `${name}=${encodeURIComponent(value)}; Path=/api/; HttpOnly; ${site}; Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
}
// 로그인 뒤 돌아갈 화면 주소(RecOn·xnotes 만) — 열린 리다이렉트가 되지 않게 login·callback 이 같이 쓴다
const RETURN_ORIGINS = ["https://recon.intekplus.dev", "https://xnotes.intekplus.dev"];
export function isReturnUrl(v) {
  const s = String(v || "");
  if (!s || s.length > 300 || /[\r\n\\]/.test(s)) return false;
  try { const u = new URL(s); return u.protocol === "https:" && RETURN_ORIGINS.includes(u.origin) && !u.username && !u.password; } catch { return false; }
}
export const clearCookie = (req, res, name) => setCookie(req, res, name, "", 0);
export function clearSession(req, res) { clearCookie(req, res, "jira_rt"); clearCookie(req, res, "jira_at"); }

// ── Atlassian 호출
async function postToken(body) {
  const r = await fetch(`${AUTH}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => null);
  return { ok: r.ok && !!d?.access_token, status: r.status, data: d };
}
export const exchangeCode = (req, code) => {
  const c = oauthCfg();
  return postToken({ grant_type: "authorization_code", client_id: c.id, client_secret: c.secret, code, redirect_uri: redirectUri(req) });
};
export const refreshToken = (rt) => {
  const c = oauthCfg();
  return postToken({ grant_type: "refresh_token", client_id: c.id, client_secret: c.secret, refresh_token: rt });
};
export async function apiGet(at, path) {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${at}`, Accept: "application/json" } });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) };
}

const RT_AGE = 90 * 86400;   // 90일 동안 안 쓰면 다시 연결
export function saveSession(req, res, s, tok) {
  const rt = tok.refresh_token || s.rt;
  const exp = Date.now() + (Number(tok.expires_in) || 3600) * 1000;
  setCookie(req, res, "jira_rt", seal({ rt, cloud: s.cloud, site: s.site, aid: s.aid, name: s.name }), RT_AGE);
  setCookie(req, res, "jira_at", seal({ at: tok.access_token, exp }), (exp - Date.now()) / 1000);
  return { ...s, rt, at: tok.access_token, exp };
}

// 연결된 사람의 세션을 돌려준다. 접근 토큰이 끝나 가면 새로 받고 쿠키도 바꾼다. 연결이 없거나 풀렸으면 null.
export async function getSession(req, res) {
  if (!oauthReady()) return null;
  const ck = parseCookies(req);
  const s = unseal(ck.jira_rt);
  if (!s?.rt || !s.cloud) return null;
  if (s.site !== oauthCfg().site) { clearSession(req, res); return null; }   // 다른 Jira 사이트에 연결돼 있던 것 — 다시 연결하게 한다
  const a = unseal(ck.jira_at);
  if (a?.at && a.exp > Date.now() + 60e3) return { ...s, at: a.at, exp: a.exp };
  const t = await refreshToken(s.rt);
  if (!t.ok) {
    if (t.status >= 400 && t.status < 500) clearSession(req, res);   // 권한 취소·만료 — 다시 연결해야 한다
    return null;
  }
  return saveSession(req, res, s, t.data);
}

// 같은 사이트 화면(또는 로컬)에서 온 요청인지 — 다른 사이트가 대신 부르는 것을 막는다
export function sameOrigin(req) {
  const origin = req.headers.origin;
  return !origin || origin === `https://${req.headers.host}` || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
