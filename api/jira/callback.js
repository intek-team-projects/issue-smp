// Atlassian 에서 돌아오는 곳 — 코드를 토큰으로 바꾸고, 회사 Jira 사이트와 연결한 사람을 확인한 뒤 쿠키에 담는다
import { apiGet, clearCookie, exchangeCode, isReturnUrl, oauthCfg, oauthReady, parseCookies, saveSession } from "../../lib/jira-auth.js";

function back(req, res, q) {
  const ret = parseCookies(req).jira_ret;
  clearCookie(req, res, "jira_ret");
  res.statusCode = 302;
  res.setHeader("Location", isReturnUrl(ret) ? `${ret}${ret.includes("?") ? "&" : "?"}${q}` : `/?${q}`);
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

export default async function handler(req, res) {
  const url = new URL(req.url, "http://local");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  const saved = parseCookies(req).jira_st;
  clearCookie(req, res, "jira_st");
  if (!oauthReady()) return back(req, res, "jira=error&reason=config");
  if (url.searchParams.get("error")) return back(req, res, "jira=error&reason=denied");
  if (!code || !state || !saved || state !== saved) return back(req, res, "jira=error&reason=state");
  try {
    const t = await exchangeCode(req, code);
    if (!t.ok) { console.error("jira callback: token", t.status); return back(req, res, "jira=error&reason=token"); }
    const at = t.data.access_token;
    const site = oauthCfg().site;
    const rs = await apiGet(at, "/oauth/token/accessible-resources");
    const r = (rs.data || []).find((x) => String(x.url || "").replace(/\/+$/, "") === `https://${site}`);
    if (!r) return back(req, res, "jira=error&reason=site");
    const me = await apiGet(at, `/ex/jira/${r.id}/rest/api/3/myself`);
    if (!me.ok) { console.error("jira callback: myself", me.status); return back(req, res, "jira=error&reason=token"); }
    saveSession(req, res, { cloud: r.id, site, aid: me.data.accountId, name: me.data.displayName || "" }, t.data);
    back(req, res, "jira=connected");
  } catch (err) {
    console.error("jira callback failed:", String(err?.message || err).slice(0, 300));
    back(req, res, "jira=error&reason=network");
  }
}
