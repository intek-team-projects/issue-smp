// NOTE 반영 후 Jira 이슈 등록 — AI 가 맵핑한 14개 필드를 Jira(TCW · 일반요청) 필드에 넣어 이슈를 만들거나(첫 반영),
// 이미 만든 이슈가 있으면 그 이슈를 고친다(다시 반영).
// 어느 Jira 에 만드나: 화면 설정에서 고른 사이트(body.site = sciamat | do-intekplus, lib/jira-sites.js)
// 누구 이름으로 만드나:
//   1) 그 사이트에 「Jira 연결」(개인 계정)을 한 사람 — 그 사람 계정으로 만든다(lib/jira-auth.js, JIRA_CLIENT_ID·JIRA_CLIENT_SECRET)
//   2) 아니면 그 사이트 공용(봇) 토큰이 설정돼 있으면 — 토큰 주인 이름으로 만든다
//   둘 다 없으면 need_login(개인 연결 가능) 또는 503 으로 답한다.
// 접속 정보는 환경 변수에만 둔다(로컬 .env · 배포는 Vercel 환경 변수) — 코드·화면·저장소에 없음.
//   JIRA_ISSUE_TYPE(기본 일반요청) · 사이트별 변수는 lib/jira-sites.js
import { clearSession, getSession, oauthCfg, oauthReady, sameOrigin } from "../lib/jira-auth.js";
import { basicAuth, siteOf, tokenReady } from "../lib/jira-sites.js";

const clean = (v) => String(v || "").replace(/^﻿/, "").trim().replace(/^["']|["']$/g, "");
const base = (p) => ({ project: p.project, issueType: p.issueType });
const tokenCfg = (p) => (tokenReady(p) ? { ...base(p), mode: "token", api: p.domain, browse: p.domain, cacheKey: p.domain, auth: basicAuth(p) } : null);
const oauthCfgOf = (s, p) => ({ ...base(p), mode: "oauth", api: `https://api.atlassian.com/ex/jira/${s.cloud}`, browse: `https://${s.site}`,
                                 cacheKey: s.cloud, auth: `Bearer ${s.at}` });

// Jira 필드(일반요청 화면) — 이름으로 찾는다(필드 ID 는 사이트마다 다르므로 실행 중에 createmeta 로 확인)
const JF = { country: "Country", model: "Model", requester: "고객사 요청자", received: "접수날짜", supportType: "Support Type", site: "Site" };

const metaCache = new Map();   // 사이트·프로젝트별 이슈 유형 목록, 유형별 필드 정보(10분)
const cached = async (key, load) => {
  const hit = metaCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.v;
  const v = await load();
  metaCache.set(key, { at: Date.now(), v });
  return v;
};
async function jira(c, path, init = {}) {
  const r = await fetch(c.api + path, {
    ...init,
    headers: { Authorization: c.auth, Accept: "application/json",
               ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* 본문이 JSON 이 아님 */ }
  return { ok: r.ok, status: r.status, data };
}

// 이슈 유형 후보 — 등록이 막히지 않게 차례로 시도한다:
//   설정한 이름(기본 일반요청) → 띄어쓰기·대소문자·유니코드 조합만 다른 이름 → 이름에 '요청' 든 것 → 나머지(하위 작업 제외, Epic 은 맨 뒤)
const typeKey = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/\s+/g, "");
function orderTypes(types, want) {
  const ok = types.filter((x) => !x.subtask);
  const rank = (x) => x.name === want ? 0 : typeKey(x.name) === typeKey(want) ? 1 : /요청|request/i.test(x.name) ? 2
    : /epic|에픽/i.test(x.name) ? 4 : 3;
  return ok.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map(({ x }) => x);
}
async function issueTypes(c) {
  return cached(`${c.cacheKey}|${c.project}|types`, async () => {
    const t = await jira(c, `/rest/api/3/issue/createmeta/${encodeURIComponent(c.project)}/issuetypes?maxResults=200`);
    if (!t.ok) throw Object.assign(new Error(`프로젝트 ${c.project} 이슈 유형을 읽지 못했습니다`), { status: t.status });
    return t.data?.issueTypes || t.data?.values || [];
  });
}
// 유형 하나의 필드 정보 — fields: 이름 → 정의, byId: ID → 정의(required·schema·allowed)
async function typeMeta(c, typeId) {
  return cached(`${c.cacheKey}|${c.project}|${typeId}`, async () => {
    const f = await jira(c, `/rest/api/3/issue/createmeta/${encodeURIComponent(c.project)}/issuetypes/${typeId}?maxResults=200`);
    if (!f.ok) throw Object.assign(new Error("이슈 필드 정보를 읽지 못했습니다"), { status: f.status });
    const fields = {}, byId = {};
    for (const x of f.data?.fields || f.data?.values || []) {
      const d = { id: x.fieldId, name: x.name, required: !!x.required, type: x.schema?.type, items: x.schema?.items,
                  custom: x.schema?.custom || "", hasDefault: !!x.hasDefaultValue,
                  allowed: (x.allowedValues || []).map((v) => ({ id: v.id, name: v.name || v.value || "" })) };
      fields[x.name] = d; byId[x.fieldId] = d;
      if (x.fieldId === "priority") fields.__priority = d;
    }
    return { typeId, fields, byId };
  });
}
// 연결한 사람(담당자·보고자 필수일 때 채운다)
async function myAccountId(c, s) {
  if (s?.aid) return s.aid;
  return cached(`${c.cacheKey}|me`, async () => (await jira(c, "/rest/api/3/myself")).data?.accountId || "").catch(() => "");
}

// 보기 목록에서 값 고르기 — 정확히 같거나, 괄호 안 이름·포함 관계·별칭으로 맞춘다. 못 맞추면 null(설명에만 남긴다)
const norm = (s) => String(s).toLowerCase().replace(/[\s_\-().,/]/g, "");
const ALIAS = { "한국": "korea", "대한민국": "korea", "국내": "korea", "일본": "japan", "미국": "usa", "중국": "china", "베트남": "vietnam",
  "대만": "taiwan", "싱가포르": "singapore", "태국": "thailand", "필리핀": "philippines", "말레이시아": "malaysia", "인도": "india",
  "코스타리카": "costarica", "멕시코": "mexico", "본사": "hq" };
function pick(allowed, value) {
  if (!value || !allowed?.length) return null;
  const parts = String(value).split(/[,/·]|\s+및\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const k = norm(ALIAS[p] || p);
    if (!k) continue;
    const hit = allowed.find((a) => norm(a.name) === k) || allowed.find((a) => norm(a.name).includes(k) || (k.length >= 3 && k.includes(norm(a.name))));
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out.length ? out : null;
}
function priorityOf(allowed, value) {
  const v = norm(value);
  const want = /critical|blocker|highest|긴급|최상|high|높음|상$|^a$/.test(v) ? "A" : /medium|보통|중간|중$|^b$/.test(v) ? "B" : /low|낮음|하$|lowest|^c$/.test(v) ? "C" : "";
  return allowed?.find((a) => a.name === want) || null;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "").trim());
const kst = (days = 0) => new Date(Date.now() + 9 * 36e5 + days * 864e5).toISOString().slice(0, 10);
// AI 가 적은 요청 유형 → do-intekplus Request Type 보기(문제점 및 결함 / 신규·개선 기능 / 셋업 요청)의 열쇠말
function reqTypeHint(t) {
  const s = String(t || "");
  if (/셋업|setup|설치/i.test(s)) return "셋업";
  if (/신규|개선|improve|feature|enhance|기능 ?추가/i.test(s)) return "신규";
  if (/bug|결함|문제|오류|에러|defect|issue|장애|기술지원|support/i.test(s)) return "문제점";
  return "";
}

// Atlassian 문서 형식(설명)
const P = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const H = (text) => ({ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text }] });
const cell = (tag, text) => ({ type: tag, content: [P(text)] });
function adf(blocks) { return { type: "doc", version: 1, content: blocks }; }
function paragraphs(text) { return String(text || "").split(/\n{2,}/).map((t) => P(t.replace(/\n/g, " ").trim())).filter((p) => p.content.length); }

// 이 유형 화면에 없는 필드는 버린다(Jira 가 거절하므로) — 프로젝트·유형은 늘 남긴다
function onlyKnown(m, f) {
  const out = {};
  for (const [k, val] of Object.entries(f)) if (m.byId[k] || k === "project" || k === "issuetype") out[k] = val;
  return out;
}
// 필수인데 비어 있는 필드를 채운다 — 보기가 있으면 첫 보기, 글이면 맵핑 값이나 '-', 날짜는 오늘, 사람은 연결한 사람.
// 채울 수 없는 필수 필드(Assets 객체 등)가 있으면 그 이름 목록을 돌려준다(이 유형은 건너뛴다)
const SKIP_REQ = new Set(["project", "issuetype", "summary", "attachment", "parent", "issuelinks"]);
function fillRequired(m, f, v, me) {
  const missing = [];
  for (const d of Object.values(m.byId)) {
    if (!d.required || SKIP_REQ.has(d.id) || f[d.id] !== undefined) continue;
    if (d.hasDefault && !d.allowed.length && d.type !== "user") continue;   // Jira 가 기본값을 넣는다
    const first = d.allowed[0];
    const nm = d.name || "";
    // Branch 보기는 고객사 이름이다(do-intekplus) — 고객사로 맞추고, 못 맞추면 첫 보기(본사(HQ))
    const text = /요청자|requester|담당|contact/i.test(nm) ? v.contact : /고객|company|customer|site|branch/i.test(nm) ? v.company
      : /model|모델/i.test(nm) ? v.model : /country|국가/i.test(nm) ? v.country
      : /request type|요청 ?유형/i.test(nm) ? reqTypeHint(v.request_type || v.issue_type) : /support type/i.test(nm) ? v.request_type : "";
    if (d.type === "user") { if (me) f[d.id] = { id: me }; else if (d.id !== "reporter") missing.push(nm); }
    else if (d.type === "array" && d.items === "user") { if (me) f[d.id] = [{ id: me }]; else missing.push(nm); }
    else if (first && d.type === "array") f[d.id] = [{ id: (pick(d.allowed, text)?.[0] || first).id }];
    else if (first) f[d.id] = { id: (pick(d.allowed, text)?.[0] || first).id };
    else if (d.type === "string" && /textarea/.test(d.custom)) f[d.id] = adf([P(text || "-")]);
    else if (d.type === "string") f[d.id] = (text || "-").slice(0, 250);
    else if (d.type === "date") f[d.id] = d.id === "duedate" ? kst(7) : kst();   // 기한이 필수인데 없으면 1주 뒤
    else if (d.type === "datetime") f[d.id] = new Date().toISOString().replace("Z", "+0000");
    else if (d.type === "number") f[d.id] = 0;
    else if (d.type === "array" && d.items === "string") f[d.id] = [String(text || "NOTE").replace(/\s+/g, "_").slice(0, 250)];
    else missing.push(nm);
  }
  return missing;
}

// 다시 반영 — 이슈의 현재 유형 화면에 있는 필드만 고친다. 거절되면 요약·설명만, 그래도 안 되면 null(새로 만든다)
async function updateIssue(c, key, v, note, title) {
  const cur = await jira(c, `/rest/api/3/issue/${key}?fields=issuetype`);
  if (!cur.ok) { if (cur.status === 404 || cur.status === 400) return null; throw jiraErr(cur); }
  const typeId = cur.data?.fields?.issuetype?.id;
  const m = typeId ? await typeMeta(c, typeId).catch(() => null) : null;
  const { fields: base, skipped } = buildFields(m || { fields: {}, byId: {} }, v, note, title);
  const put = (f) => jira(c, `/rest/api/3/issue/${key}`, { method: "PUT", body: JSON.stringify({ fields: f }) });
  let u = await put(m ? onlyKnown(m, base) : { summary: base.summary });
  if (!u.ok && u.status === 400) u = await put({ summary: base.summary, ...(m?.byId.description ? { description: base.description } : {}) });
  if (u.ok) return { skipped };
  if (u.status === 404 || u.status === 400) return null;
  throw jiraErr(u);
}

function buildFields(m, v, note, convTitle) {
  const F = m.fields, f = {}, used = new Set(["summary", "description", "description_ko"]);
  f.summary = (v.summary || convTitle || "NOTE 반영").replace(/\s+/g, " ").slice(0, 250);
  const setOpt = (name, key, multi) => {
    const def = F[name];
    if (!def || !v[key]) return;
    const hit = pick(def.allowed, v[key]);
    if (!hit) return;
    f[def.id] = multi || def.type === "array" ? hit.map((h) => ({ id: h.id })) : { id: hit[0].id };
    used.add(key);
  };
  setOpt(JF.country, "country");
  setOpt(JF.model, "model", true);
  setOpt(JF.supportType, "request_type");
  if (F.__priority) { const p = priorityOf(F.__priority.allowed, v.priority); if (p) { f.priority = { id: p.id }; used.add("priority"); } }
  if (isDate(v.due_date)) { f.duedate = v.due_date.trim(); used.add("due_date"); }
  if (F[JF.requester] && v.contact) { f[F[JF.requester].id] = v.contact.slice(0, 250); used.add("contact"); }
  if (F[JF.received]) f[F[JF.received].id] = kst();
  if (F[JF.site] && v.company) { f[F[JF.site].id] = [v.company.replace(/\s+/g, "_").slice(0, 250)]; used.add("company"); }
  const av = F["Affected Version"];
  if (av?.type === "array" && av.items === "string" && v.affected_version) { f[av.id] = [v.affected_version.replace(/\s+/g, "_").slice(0, 250)]; used.add("affected_version"); }

  // 설명: 설명 본문 + 모든 맵핑 필드 표(Jira 필드에 못 넣은 값도 여기에 남는다) + 반영한 NOTE 원문
  const rows = LABELS.map(([k, label]) => [label, v[k] || ""]).filter(([, val]) => val);
  const blocks = [
    ...paragraphs(v.description_ko || v.description),
    ...(v.description && v.description_ko && v.description !== v.description_ko ? [H("Description"), ...paragraphs(v.description)] : []),
    H("맵핑된 필드"),
    { type: "table", attrs: { isNumberColumnEnabled: false, layout: "default" },
      content: [{ type: "tableRow", content: [cell("tableHeader", "필드"), cell("tableHeader", "값")] },
                ...rows.map(([a, b]) => ({ type: "tableRow", content: [cell("tableCell", a), cell("tableCell", b)] }))] },
    H("현장 조치 NOTE"),
    ...paragraphs(note).slice(0, 60),
  ];
  f.description = adf(blocks);
  const skipped = LABELS.filter(([k]) => v[k] && !used.has(k) && !["issue_type", "comment", "affected_version", "serial_number_assets"].includes(k)).map(([, l]) => l);
  return { fields: f, skipped };
}
const LABELS = [["summary", "Summary"], ["description", "Description"], ["priority", "Priority"], ["issue_type", "Issue Type"], ["due_date", "Due Date"],
  ["comment", "Comment"], ["country", "Country"], ["model", "Model"], ["serial_number_assets", "Serial Number(Assets)"],
  ["affected_version", "Affected Version"], ["request_type", "Request Type"], ["company", "고객사(Company)"],
  ["contact", "고객사 담당자(Contact)"], ["description_ko", "DESCRIPTION (설명)"]];

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST만 지원합니다" }); return; }
  if (!sameOrigin(req)) { res.status(403).json({ error: "허용되지 않은 요청입니다" }); return; }
  const body = typeof req.body === "string" ? safeJson(req.body) : req.body;
  const p = siteOf(String(body?.site || ""));
  const s0 = await getSession(req, res).catch(() => null);
  const s = s0 && s0.site === p.host ? s0 : null;   // 개인 연결은 고른 사이트와 같을 때만 쓴다
  const c = s ? oauthCfgOf(s, p) : tokenCfg(p);
  if (!c) {
    if (oauthReady() && oauthCfg().site === p.host) { res.status(401).json({ error: "Jira 계정을 연결해야 등록할 수 있습니다", need_login: true }); return; }
    res.status(503).json({ error: `${p.host} Jira 연결 정보가 서버에 없습니다(환경 변수 설정 필요)` }); return;
  }

  const v = {};
  for (const x of Array.isArray(body?.fields) ? body.fields : []) {
    if (LABELS.some(([k]) => k === x?.key)) v[x.key] = String(x.value || "").trim().slice(0, 5000);
  }
  if (!v.summary && !body?.title) { res.status(400).json({ error: "등록할 필드가 없습니다" }); return; }
  const note = String(body?.note || "").slice(0, 20000);
  const key = /^[A-Z][A-Z0-9_]+-\d+$/.test(String(body?.issue_key || "")) ? body.issue_key : "";

  try {
    const me = await myAccountId(c, s);
    const types = orderTypes(await issueTypes(c), c.issueType);
    if (!types.length) throw Object.assign(new Error(`프로젝트 ${c.project}에 등록할 수 있는 이슈 유형이 없습니다`), { status: 400 });
    const title = String(body?.title || "");
    if (key && key.startsWith(`${c.project}-`)) {
      // 다시 반영 — 같은 이슈를 고친다(없어졌거나 고칠 수 없으면 새로 만든다)
      const done = await updateIssue(c, key, v, note, title);
      if (done) { res.status(200).json({ key, url: `${c.browse}/browse/${key}`, updated: true, skipped: done.skipped }); return; }
    }
    // 유형 후보를 차례로 시도 — 화면에 없는 필드는 버리고, 필수 필드는 채우고, 그래도 막히면 다음 유형
    let last = null;
    for (const t of types) {
      const m = await typeMeta(c, t.id).catch((e) => { last = e; return null; });
      if (!m) continue;
      const { fields: base, skipped } = buildFields(m, v, note, title);
      const f = onlyKnown(m, { project: { key: c.project }, issuetype: { id: t.id }, ...base });
      const missing = fillRequired(m, f, v, me);
      if (missing.length) { last = Object.assign(new Error(`${t.name} 유형의 필수 필드(${missing.join(", ")})를 채울 수 없습니다`), { status: 400 }); continue; }
      const post = () => jira(c, "/rest/api/3/issue", { method: "POST", body: JSON.stringify({ fields: f }) });
      let r = await post();
      if (!r.ok && r.status === 400) {   // Jira 가 거절한 필드 중 필수가 아닌 것은 빼고 한 번 더
        const bad = Object.keys(r.data?.errors || {}).filter((k) => f[k] !== undefined && !m.byId[k]?.required && !SKIP_REQ.has(k));
        if (bad.length) { for (const k of bad) delete f[k]; r = await post(); }
      }
      if (r.ok) { res.status(200).json({ key: r.data.key, url: `${c.browse}/browse/${r.data.key}`, updated: false, skipped, issue_type: t.name }); return; }
      last = jiraErr(r);
      if (r.status !== 400) throw last;
    }
    throw last || Object.assign(new Error("등록할 수 있는 이슈 유형을 찾지 못했습니다"), { status: 400 });
  } catch (err) {
    // 서버 로그 — 상태와 Jira 오류 메시지만(요청 본문·접속 정보는 남기지 않는다)
    console.error("create-jira failed:", err?.status ?? "", String(err?.message || "").slice(0, 500));
    if (c.mode === "oauth" && err?.status === 401) {   // 연결이 풀렸다(허용 취소 등) — 다시 연결하게 한다
      clearSession(req, res);
      res.status(401).json({ error: "Jira 연결이 풀렸습니다. 다시 연결해 주세요", need_login: true }); return;
    }
    const st = err?.status === 401 || err?.status === 403 ? 503 : 502;
    const denied = c.mode === "oauth" ? `이 계정에는 ${c.project} 프로젝트에 이슈를 만들 권한이 없습니다` : "Jira 권한이 없습니다";
    res.status(st).json({ error: err?.status === 401 ? "Jira 인증에 실패했습니다(토큰 확인 필요)" : err?.status === 403 ? denied : `Jira 등록 실패: ${err?.message || "오류"}` });
  }
}
function jiraErr(r) {
  const d = r.data || {};
  const msg = [...(d.errorMessages || []), ...Object.entries(d.errors || {}).map(([k, v]) => `${k}: ${v}`)].join(" / ") || `HTTP ${r.status}`;
  return Object.assign(new Error(msg.slice(0, 300)), { status: r.status });
}
function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
