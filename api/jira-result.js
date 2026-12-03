// 조치결과 읽기 — NOTE 로 만든(연결된) Jira 이슈에서 조치결과를 읽어 NOTE 패널의 「조치결과」 창에 보여 준다.
// 어느 필드인가: 이름이 「조치결과·조치 내용·처리 결과」 같은 필드(사이트마다 필드 ID 가 달라 이름으로 찾는다).
//   그런 필드가 없거나 비어 있으면 결과 없음으로 답한다(이슈 상태·해결 상태는 함께 돌려준다).
// 접속은 create-jira 와 같다 — 그 사이트에 개인 연결이 있으면 그 계정, 아니면 공용(봇) 토큰. 접속 정보는 환경 변수에만 둔다.
import { clearSession, getSession, oauthCfg, oauthReady, sameOrigin } from "../lib/jira-auth.js";
import { basicAuth, siteOf, tokenReady } from "../lib/jira-sites.js";

const RESULT_NAME = /조치\s*(결과|내용|사항)|처리\s*결과|action\s*result/i;

// ADF(Jira 서식 문서) → 줄바꿈이 살아 있는 일반 텍스트
function adfText(n) {
  if (n == null) return "";
  if (typeof n === "string") return n;
  if (Array.isArray(n)) return n.map(adfText).join("");
  if (n.type === "text") return n.text || "";
  if (n.type === "hardBreak") return "\n";
  const inner = adfText(n.content || []);
  if (n.type === "listItem") return `• ${inner.trim()}\n`;
  return /^(paragraph|heading|codeBlock|blockquote|rule|table|tableRow|bulletList|orderedList|panel)$/.test(n.type) ? `${inner.replace(/\n+$/, "")}\n` : inner;
}
function valueText(v) {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (v.type === "doc") return adfText(v);
  if (Array.isArray(v)) return v.map(valueText).filter(Boolean).join(", ");
  return v.value || v.name || v.displayName || "";
}

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST만 지원합니다" }); return; }
  if (!sameOrigin(req)) { res.status(403).json({ error: "허용되지 않은 요청입니다" }); return; }
  const body = typeof req.body === "string" ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
  const key = String(body?.issue_key || "");
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key)) { res.status(400).json({ error: "연결된 Jira 이슈가 없습니다" }); return; }

  const p = siteOf(String(body?.site || ""));
  const s0 = await getSession(req, res).catch(() => null);
  const s = s0 && s0.site === p.host ? s0 : null;
  const c = s ? { api: `https://api.atlassian.com/ex/jira/${s.cloud}`, browse: `https://${s.site}`, auth: `Bearer ${s.at}`, mode: "oauth" }
    : tokenReady(p) ? { api: p.domain, browse: p.domain, auth: basicAuth(p), mode: "token" } : null;
  if (!c) {
    if (oauthReady() && oauthCfg().site === p.host) { res.status(401).json({ error: "Jira 계정을 연결해야 조치결과를 읽을 수 있습니다", need_login: true }); return; }
    res.status(503).json({ error: `${p.host} Jira 연결 정보가 서버에 없습니다(환경 변수 설정 필요)` }); return;
  }

  try {
    const r = await fetch(`${c.api}/rest/api/3/issue/${encodeURIComponent(key)}?expand=names`, { headers: { Authorization: c.auth, Accept: "application/json" } });
    const d = await r.json().catch(() => null);
    if (!r.ok) {
      if (c.mode === "oauth" && r.status === 401) { clearSession(req, res); res.status(401).json({ error: "Jira 연결이 풀렸습니다. 다시 연결해 주세요", need_login: true }); return; }
      res.status(r.status === 404 ? 404 : 502).json({ error: r.status === 404 ? `${key} 이슈를 찾을 수 없거나 볼 권한이 없습니다` : `Jira 조회 실패(HTTP ${r.status})` }); return;
    }
    const names = d?.names || {}, f = d?.fields || {};
    const ids = Object.keys(names).filter((id) => RESULT_NAME.test(names[id]));
    const hit = ids.map((id) => ({ field: names[id], text: valueText(f[id]).trim() })).find((x) => x.text) || null;
    res.status(200).json({
      key, url: `${c.browse}/browse/${key}`,
      status: f.status?.name || "", resolution: f.resolution?.name || "",
      field: hit?.field || (ids[0] ? names[ids[0]] : ""), result: hit?.text.slice(0, 20000) || "",
      has_field: ids.length > 0, at: Date.now(),
    });
  } catch (err) {
    console.error("jira-result failed:", String(err?.message || "").slice(0, 300));
    res.status(502).json({ error: "Jira 조치결과를 읽지 못했습니다" });
  }
}
