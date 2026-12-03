// 고른 Jira 사이트(?site=sciamat|do-intekplus)에 연결돼 있는지 — 화면의 「Jira 연결 / Jira 연결완료」 표시에 쓴다
//   1) 그 사이트에 개인 계정(OAuth)으로 연결돼 있으면 그 사람 이름
//   2) 아니면 서버에 그 사이트 공용(봇) 토큰이 있고 실제로 접속되면 봇 이름
import { getSession, oauthCfg, oauthReady } from "../../lib/jira-auth.js";
import { SITE_KEYS, checkToken, siteOf, siteProfiles, tokenReady } from "../../lib/jira-sites.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const want = new URL(req.url || "/", "http://x").searchParams.get("site") || "";
  const p = siteOf(want);
  const all = siteProfiles();
  const oauthFor = (q) => oauthReady() && oauthCfg().site === q.host;
  const sites = SITE_KEYS.map((k) => ({ key: k, host: all[k].host, token: tokenReady(all[k]), oauth: oauthFor(all[k]) }));
  const s = await getSession(req, res).catch(() => null);
  if (s && s.site === p.host) { res.status(200).json({ connected: true, mode: "oauth", name: s.name, site: s.site, selected: p.key, sites }); return; }
  if (tokenReady(p)) {
    const t = await checkToken(p);
    if (t.ok) { res.status(200).json({ connected: true, mode: "token", name: t.name, site: p.host, selected: p.key, sites }); return; }
    res.status(200).json({ connected: false, available: oauthFor(p), site: p.host, selected: p.key, sites,
      error: t.reason === "network" ? "Jira 서버에 연결하지 못했습니다" : "서버의 Jira 토큰으로 접속하지 못했습니다(토큰 확인 필요)" });
    return;
  }
  res.status(200).json({ connected: false, available: oauthFor(p), site: p.host, selected: p.key, sites });
}
