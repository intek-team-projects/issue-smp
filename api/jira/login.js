// Jira 연결 시작 — Atlassian 로그인·허용 화면으로 보낸다. 돌아오는 곳은 /api/jira/callback
import { randomBytes } from "node:crypto";
import { SCOPES, clearCookie, oauthCfg, isReturnUrl, oauthReady, redirectUri, setCookie } from "../../lib/jira-auth.js";

export default function handler(req, res) {
  if (!oauthReady()) { res.statusCode = 302; res.setHeader("Location", "/?jira=error&reason=config"); res.end(); return; }
  const state = randomBytes(16).toString("base64url");
  // Atlassian 에서 돌아오는 것은 최상위 이동이라 Lax 로 충분하다(10분)
  setCookie(req, res, "jira_st", state, 600, { lax: true });
  // RecOn 화면 안(iframe)에서 시작했으면 끝난 뒤 그 화면으로 돌려보낸다
  const ret = new URL(String(req.url || ""), "http://local").searchParams.get("ret");
  if (isReturnUrl(ret)) setCookie(req, res, "jira_ret", ret, 600, { lax: true }); else clearCookie(req, res, "jira_ret");
  const q = new URLSearchParams({
    audience: "api.atlassian.com", client_id: oauthCfg().id, scope: SCOPES,
    redirect_uri: redirectUri(req), state, response_type: "code", prompt: "consent",
  });
  const authorize = `https://auth.atlassian.com/authorize?${q.toString().replace(/\+/g, "%20")}`;   // scope 공백은 %20 으로
  // 다른 계정으로(?switch=1) — 브라우저에 로그인돼 있는 Atlassian 계정(다른 회사 사이트 계정 등)을 로그아웃하고 로그인 화면부터 연다
  const sw = /[?&]switch=1(&|$)/.test(String(req.url || ""));
  res.statusCode = 302;
  res.setHeader("Location", sw ? `https://id.atlassian.com/logout?continue=${encodeURIComponent(authorize)}` : authorize);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}
