// 연결할 Jira 사이트 목록 — 화면 설정에서 고른 사이트(sciamat · do-intekplus)의 접속 정보로 이슈를 만든다.
// 접속 정보는 환경 변수에만 둔다(로컬 .env · 배포는 Vercel 환경 변수) — 코드·화면·저장소에 없음.
//   sciamat      : JIRA_DOMAIN, JIRA_EMAIL, JIRA_TOKEN, JIRA_PROJECT(기본 TCW), JIRA_ISSUE_TYPE(기본 일반요청)
//   do-intekplus : ATLASSIAN_DOMAIN, JIRA_BOT_EMAIL, JIRA_API_TOKEN, JIRA_DO_PROJECT(기본 TCM2), JIRA_DO_ISSUE_TYPE(기본 Issue&VOC)
//   JIRA_DEFAULT_SITE : 화면에서 고르지 않았을 때 쓸 사이트(기본 sciamat)
const clean = (v) => String(v || "").replace(/^﻿/, "").trim().replace(/^["']|["']$/g, "");
const dom = (v) => clean(v).replace(/\/+$/, "");
export const hostOf = (domain) => String(domain || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");

export const SITE_KEYS = ["sciamat", "do-intekplus"];
export function siteProfiles() {
  const e = process.env;
  const mk = (key, domain, email, token, project, issueType) => ({ key, domain, host: hostOf(domain), email: clean(email), token: clean(token),
    project: clean(project[0]) || project[1], issueType: clean(issueType[0]) || issueType[1] });
  return {
    sciamat: mk("sciamat", dom(e.JIRA_DOMAIN) || "https://sciamat.atlassian.net", e.JIRA_EMAIL, e.JIRA_TOKEN,
      [e.JIRA_PROJECT, "TCW"], [e.JIRA_ISSUE_TYPE, "일반요청"]),
    // do-intekplus: [Template] CX Management(TCM2) 프로젝트 · Issue&VOC 유형
    "do-intekplus": mk("do-intekplus", dom(e.ATLASSIAN_DOMAIN) || "https://do-intekplus.atlassian.net", e.JIRA_BOT_EMAIL, e.JIRA_API_TOKEN,
      [e.JIRA_DO_PROJECT, "TCM2"], [e.JIRA_DO_ISSUE_TYPE, "Issue&VOC"]),
  };
}
export const defaultSiteKey = () => (SITE_KEYS.includes(clean(process.env.JIRA_DEFAULT_SITE)) ? clean(process.env.JIRA_DEFAULT_SITE) : "sciamat");
export const siteOf = (key) => siteProfiles()[SITE_KEYS.includes(key) ? key : defaultSiteKey()];

// 공용(봇) 토큰이 있고 주소가 올바른 Atlassian 사이트인지
export const tokenReady = (p) => !!(p?.email && p.token && /^https:\/\/[a-z0-9-]+\.atlassian\.net$/.test(p.domain));
export const basicAuth = (p) => "Basic " + Buffer.from(`${p.email}:${p.token}`).toString("base64");

// 토큰이 실제로 되는지(누구 이름인지) — 10분 기억
const checked = new Map();
export async function checkToken(p) {
  if (!tokenReady(p)) return { ok: false, reason: "none" };
  const k = `${p.domain}|${p.email}`;
  const hit = checked.get(k);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.v;
  let v;
  try {
    const r = await fetch(`${p.domain}/rest/api/3/myself`, { headers: { Authorization: basicAuth(p), Accept: "application/json" } });
    const d = await r.json().catch(() => null);
    v = r.ok ? { ok: true, name: d?.displayName || "", accountId: d?.accountId || "" } : { ok: false, reason: `auth${r.status}` };
  } catch { v = { ok: false, reason: "network" }; }
  if (v.ok || v.reason !== "network") checked.set(k, { at: Date.now(), v });
  return v;
}
