// Jira 연결 시작 — Atlassian 로그인·허용 화면으로 보낸다. 돌아오는 곳은 /api/jira/callback
import { randomBytes } from "node:crypto";
import { SCOPES, oauthCfg, oauthReady, redirectUri, setCookie } from "../../lib/jira-auth.js";

export default function handler(req, res) {
  if (!oauthReady()) { res.statusCode = 302; res.setHeader("Location", "/?jira=error&reason=config"); res.end(); return; }
  const state = randomBytes(16).toString("base64url");
  // Atlassian 에서 돌아오는 것은 최상위 이동이라 Lax 로 충분하다(10분)
  setCookie(req, res, "jira_st", state, 600, { lax: true });
  const q = new URLSearchParams({
    audience: "api.atlassian.com", client_id: oauthCfg().id, scope: SCOPES,
    redirect_uri: redirectUri(req), state, response_type: "code", prompt: "consent",
  });
  res.statusCode = 302;
  res.setHeader("Location", `https://auth.atlassian.com/authorize?${q.toString().replace(/\+/g, "%20")}`);   // scope 공백은 %20 으로
  res.setHeader("Cache-Control", "no-store");
  res.end();
}
