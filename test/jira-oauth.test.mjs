// Jira 개인 계정 연결(OAuth) 시험 — Atlassian 은 부르지 않고 fetch 를 바꿔 끼워 흐름만 확인한다.
// 실행: npm test
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { seal, unseal } from "../lib/jira-auth.js";
import login from "../api/jira/login.js";
import callback from "../api/jira/callback.js";
import me from "../api/jira/me.js";
import logout from "../api/jira/logout.js";
import createJira from "../api/create-jira.js";

const HOST = "issue-smp.vercel.app";
const SECRET = "test-secret";
const realFetch = globalThis.fetch;
const ENV_KEYS = ["JIRA_CLIENT_ID", "JIRA_CLIENT_SECRET", "JIRA_SITE", "JIRA_REDIRECT_URI", "JIRA_DOMAIN", "JIRA_EMAIL", "JIRA_TOKEN", "ATLASSIAN_DOMAIN", "JIRA_BOT_EMAIL", "JIRA_API_TOKEN", "JIRA_DEFAULT_SITE", "JIRA_PROJECT", "JIRA_DO_PROJECT"];
let saved;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.JIRA_CLIENT_ID = "cid";
  process.env.JIRA_CLIENT_SECRET = SECRET;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  globalThis.fetch = realFetch;
});

function mkReq({ method = "GET", url = "/", cookie = "", origin, body } = {}) {
  const headers = { host: HOST };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return { method, url, headers, body };
}
function mkRes() {
  const h = {};
  const res = {
    statusCode: 200, body: "",
    setHeader: (k, v) => { h[k.toLowerCase()] = v; },
    getHeader: (k) => h[k.toLowerCase()],
    end: (b) => { if (b !== undefined) res.body = b; },
    status: (c) => { res.statusCode = c; return res; },
    json: (o) => { res.body = o; return res; },
    headers: h,
  };
  return res;
}
const cookies = (res) => [].concat(res.headers["set-cookie"] || []);
const cookieVal = (res, name) => {
  const c = cookies(res).find((x) => x.startsWith(`${name}=`));
  return c ? decodeURIComponent(c.slice(name.length + 1).split(";")[0]) : undefined;
};
const json = (data, status = 200) => ({ ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data) });
// 주소별 가짜 응답. 받은 요청은 calls 에 남긴다
function fakeFetch(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [pat, fn] of routes) if (String(url).includes(pat)) return fn(String(url), init);
    throw new Error(`예상하지 못한 호출: ${url}`);
  };
  return calls;
}
const session = (over = {}) => {
  const rt = seal({ rt: "rt-1", cloud: "cloud-1", site: "sciamat.atlassian.net", aid: "acc-1", name: "홍길동", ...over }, SECRET);
  const at = seal({ at: "at-1", exp: Date.now() + 3600e3 }, SECRET);
  return `jira_rt=${encodeURIComponent(rt)}; jira_at=${encodeURIComponent(at)}`;
};
const META = [
  ["/createmeta/TCW/issuetypes/10", () => json({ fields: [{ fieldId: "summary", name: "Summary", schema: { type: "string" } }] })],
  ["/createmeta/TCW/issuetypes", () => json({ issueTypes: [{ id: "10", name: "일반요청" }] })],
];

test("쿠키 암호화: 되돌리기 · 조작하면 null · 다른 비밀값이면 null", () => {
  const s = seal({ a: 1, name: "홍길동" }, SECRET);
  assert.deepEqual(unseal(s, SECRET), { a: 1, name: "홍길동" });
  const bad = s.slice(0, -2) + (s.endsWith("A") ? "BB" : "AA");
  assert.equal(unseal(bad, SECRET), null);
  assert.equal(unseal(s, "other"), null);
  assert.equal(unseal("", SECRET), null);
});

test("연결 시작: Atlassian 로 보내고 state 쿠키를 남긴다", () => {
  const res = mkRes();
  login(mkReq({ url: "/api/jira/login" }), res);
  assert.equal(res.statusCode, 302);
  const u = new URL(res.headers.location);
  assert.equal(u.origin + u.pathname, "https://auth.atlassian.com/authorize");
  assert.equal(u.searchParams.get("client_id"), "cid");
  assert.equal(u.searchParams.get("redirect_uri"), `https://${HOST}/api/jira/callback`);
  assert.match(u.searchParams.get("scope"), /write:jira-work/);
  assert.match(u.searchParams.get("scope"), /offline_access/);
  assert.ok(!res.headers.location.includes("+") && res.headers.location.includes("read%3Ajira-work%20write"), "scope 공백은 %20");
  assert.equal(cookieVal(res, "jira_st"), u.searchParams.get("state"));
  assert.match(cookies(res)[0], /HttpOnly/);
  assert.match(cookies(res)[0], /SameSite=Lax; Secure/);
});

test("연결 시작: 다른 계정으로(?switch=1)는 Atlassian 로그아웃을 거쳐 허용 화면으로 간다", () => {
  const res = mkRes();
  login(mkReq({ url: "/api/jira/login?switch=1" }), res);
  assert.equal(res.statusCode, 302);
  const u = new URL(res.headers.location);
  assert.equal(u.origin + u.pathname, "https://id.atlassian.com/logout");
  const next = new URL(u.searchParams.get("continue"));
  assert.equal(next.origin + next.pathname, "https://auth.atlassian.com/authorize");
  assert.equal(next.searchParams.get("state"), cookieVal(res, "jira_st"));
});

test("연결 시작: 앱 설정이 없으면 화면으로 돌려보낸다", () => {
  delete process.env.JIRA_CLIENT_ID;
  const res = mkRes();
  login(mkReq(), res);
  assert.equal(res.headers.location, "/?jira=error&reason=config");
});

test("돌아오기: state 가 다르면 연결하지 않는다", async () => {
  const calls = fakeFetch([]);
  const res = mkRes();
  await callback(mkReq({ url: "/api/jira/callback?code=c&state=x", cookie: "jira_st=y" }), res);
  assert.equal(res.headers.location, "/?jira=error&reason=state");
  assert.equal(calls.length, 0);
});

test("돌아오기: 사용자가 허용을 취소하면 denied", async () => {
  const res = mkRes();
  await callback(mkReq({ url: "/api/jira/callback?error=access_denied&state=s", cookie: "jira_st=s" }), res);
  assert.equal(res.headers.location, "/?jira=error&reason=denied");
});

test("돌아오기: 성공하면 연결한 사람·회사 사이트를 쿠키에 담는다", async () => {
  const calls = fakeFetch([
    ["/oauth/token/accessible-resources", () => json([{ id: "other", url: "https://acme.atlassian.net" }, { id: "cloud-9", url: "https://sciamat.atlassian.net" }])],
    ["/oauth/token", () => json({ access_token: "AT", refresh_token: "RT", expires_in: 3600 })],
    ["/ex/jira/cloud-9/rest/api/3/myself", () => json({ accountId: "acc-9", displayName: "김담당" })],
  ]);
  const res = mkRes();
  await callback(mkReq({ url: "/api/jira/callback?code=CODE&state=s", cookie: "jira_st=s" }), res);
  assert.equal(res.headers.location, "/?jira=connected");
  const tokenBody = JSON.parse(calls.find((c) => c.url.endsWith("/oauth/token")).init.body);
  assert.equal(tokenBody.code, "CODE");
  assert.equal(tokenBody.redirect_uri, `https://${HOST}/api/jira/callback`);
  const rt = unseal(cookieVal(res, "jira_rt"), SECRET);
  assert.deepEqual({ rt: rt.rt, cloud: rt.cloud, name: rt.name, aid: rt.aid }, { rt: "RT", cloud: "cloud-9", name: "김담당", aid: "acc-9" });
  assert.equal(unseal(cookieVal(res, "jira_at"), SECRET).at, "AT");
  assert.ok(cookies(res).filter((c) => /^jira_(rt|at)=/.test(c)).every((c) => /HttpOnly; SameSite=None; Secure/.test(c)));
});

test("돌아오기: 회사 사이트에 접근 못 하는 계정이면 site 오류", async () => {
  fakeFetch([
    ["/oauth/token/accessible-resources", () => json([{ id: "other", url: "https://acme.atlassian.net" }])],
    ["/oauth/token", () => json({ access_token: "AT", refresh_token: "RT", expires_in: 3600 })],
  ]);
  const res = mkRes();
  await callback(mkReq({ url: "/api/jira/callback?code=c&state=s", cookie: "jira_st=s" }), res);
  assert.equal(res.headers.location, "/?jira=error&reason=site");
  assert.equal(cookieVal(res, "jira_rt"), undefined);
});

test("등록: 연결이 없으면 need_login(공용 토큰도 없음)", async () => {
  fakeFetch([]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.need_login, true);
});

test("등록: 연결한 사람 토큰으로 회사 Jira 에 만들고 회사 주소를 돌려준다", async () => {
  const calls = fakeFetch([...META, ["/rest/api/3/issue", () => json({ key: "TCW-7" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session(), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "시험" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.key, "TCW-7");
  assert.equal(res.body.url, "https://sciamat.atlassian.net/browse/TCW-7");
  const post = calls.find((c) => c.init.method === "POST");
  assert.equal(post.url, "https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/issue");
  assert.equal(post.init.headers.Authorization, "Bearer at-1");
});

test("등록: 접근 토큰이 끝났으면 새로 받아 쓰고 쿠키를 바꾼다", async () => {
  const rt = seal({ rt: "rt-old", cloud: "cloud-2", site: "sciamat.atlassian.net", aid: "a", name: "n" }, SECRET);
  const at = seal({ at: "at-old", exp: Date.now() - 1 }, SECRET);
  const calls = fakeFetch([
    ["/oauth/token", () => json({ access_token: "at-new", refresh_token: "rt-new", expires_in: 3600 })],
    ...META, ["/rest/api/3/issue", () => json({ key: "TCW-8" }, 201)],
  ]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: `jira_rt=${encodeURIComponent(rt)}; jira_at=${encodeURIComponent(at)}`,
    body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(JSON.parse(calls[0].init.body).refresh_token, "rt-old");
  assert.equal(calls.find((c) => c.init.method === "POST" && c.url.includes("/ex/jira/")).init.headers.Authorization, "Bearer at-new");
  assert.equal(unseal(cookieVal(res, "jira_rt"), SECRET).rt, "rt-new");
});

test("등록: 새로 받기가 거절되면(허용 취소) 쿠키를 지우고 need_login", async () => {
  const rt = seal({ rt: "rt-x", cloud: "c", site: "sciamat.atlassian.net" }, SECRET);
  fakeFetch([["/oauth/token", () => json({ error: "invalid_grant" }, 403)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: `jira_rt=${encodeURIComponent(rt)}`, body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.need_login, true);
  assert.equal(cookieVal(res, "jira_rt"), "");
});

test("등록: Jira 가 401 이면 연결을 지우고 need_login", async () => {
  fakeFetch([["/createmeta/", () => json({}, 401)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-401" }), body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.need_login, true);
  assert.equal(cookieVal(res, "jira_at"), "");
});

test("등록: 설정한 이슈 유형(일반요청)이 없으면 프로젝트의 다른 유형 하나로 만든다(하위 작업 제외)", async () => {
  const calls = fakeFetch([
    ["/createmeta/TCW/issuetypes/20", () => json({ fields: [{ fieldId: "summary", name: "Summary", schema: { type: "string" } }] })],
    ["/createmeta/TCW/issuetypes", () => json({ issueTypes: [{ id: "19", name: "Sub-task", subtask: true }, { id: "20", name: "Task" }] })],
    ["/rest/api/3/issue", () => json({ key: "TCW-8" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-other" }), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "시험" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const post = calls.find((c) => c.init.method === "POST");
  assert.equal(JSON.parse(post.init.body).fields.issuetype.id, "20");
});

test("등록: 이슈 유형 이름이 띄어쓰기만 달라도(일반 요청) 그 유형으로 만든다", async () => {
  const calls = fakeFetch([
    ["/createmeta/TCW/issuetypes/31", () => json({ fields: [{ fieldId: "summary", name: "Summary", schema: { type: "string" } }] })],
    ["/createmeta/TCW/issuetypes", () => json({ issueTypes: [{ id: "30", name: "Bug" }, { id: "31", name: "일반 요청" }] })],
    ["/rest/api/3/issue", () => json({ key: "TCW-9" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-space" }), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "시험" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(JSON.parse(calls.find((c) => c.init.method === "POST").init.body).fields.issuetype.id, "31");
});

test("등록: 채울 수 없는 필수 필드(Assets)가 있는 유형은 건너뛰고, 다음 유형의 필수 필드는 채우고 없는 필드는 버린다", async () => {
  const calls = fakeFetch([
    ["/createmeta/TCW/issuetypes/40", () => json({ fields: [
      { fieldId: "summary", name: "Summary", required: true, schema: { type: "string" } },
      { fieldId: "customfield_1", name: "Country(Assets)", required: true, schema: { type: "array", items: "any", custom: "com.atlassian.jira.plugins.cmdb:cmdb-object-cftype" } }] })],
    ["/createmeta/TCW/issuetypes/41", () => json({ fields: [
      { fieldId: "summary", name: "Summary", required: true, schema: { type: "string" } },
      { fieldId: "assignee", name: "Assignee", required: true, schema: { type: "user" } },
      { fieldId: "customfield_2", name: "Customer Requester", required: true, schema: { type: "string" } },
      { fieldId: "customfield_3", name: "Date Received", required: true, schema: { type: "date" } },
      { fieldId: "customfield_4", name: "A/S Type", required: true, schema: { type: "option" }, allowedValues: [{ id: "900", value: "무상" }, { id: "901", value: "유상" }] }] })],
    ["/createmeta/TCW/issuetypes", () => json({ issueTypes: [{ id: "40", name: "Epic" }, { id: "41", name: "Task" }, { id: "42", name: "Sub-task", subtask: true }] })],
    ["/rest/api/3/issue", () => json({ key: "TCW-10" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-assets" }), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "시험" }, { key: "contact", value: "김담당" }, { key: "priority", value: "High" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.issue_type, "Task");
  const f = JSON.parse(calls.find((c) => c.init.method === "POST").init.body).fields;
  assert.equal(f.issuetype.id, "41");
  assert.deepEqual(f.assignee, { id: "acc-1" });
  assert.equal(f.customfield_2, "김담당");
  assert.match(f.customfield_3, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(f.customfield_4, { id: "900" });
  assert.equal(f.description, undefined, "화면에 없는 설명은 버린다");
  assert.equal(f.priority, undefined, "화면에 없는 우선순위는 버린다");
});

test("등록: Jira 가 거절한 선택 필드는 빼고 다시 보낸다", async () => {
  let n = 0;
  const calls = fakeFetch([
    ["/createmeta/TCW/issuetypes/50", () => json({ fields: [
      { fieldId: "summary", name: "Summary", required: true, schema: { type: "string" } },
      { fieldId: "description", name: "Description", schema: { type: "string" } }] })],
    ["/createmeta/TCW/issuetypes", () => json({ issueTypes: [{ id: "50", name: "Task" }] })],
    ["/rest/api/3/issue", () => (++n === 1 ? json({ errors: { description: "bad" } }, 400) : json({ key: "TCW-11" }, 201))]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-retry" }), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "시험" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const posts = calls.filter((c) => c.init.method === "POST");
  assert.equal(posts.length, 2);
  assert.equal(JSON.parse(posts[1].init.body).fields.description, undefined);
});

test("등록: 예전 사이트(do-intekplus)에 연결된 쿠키는 지우고 다시 연결하게 한다", async () => {
  const calls = fakeFetch([]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ site: "do-intekplus.atlassian.net" }), origin: `https://${HOST}`,
    body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.need_login, true);
  assert.equal(calls.length, 0);
  assert.ok(cookies(res).some((c) => c.startsWith("jira_rt=;")), "연결 쿠키를 지운다");
});

test("사이트 선택: do-intekplus 를 고르면 그 사이트 봇 토큰으로 만든다(sciamat 개인 연결은 쓰지 않는다)", async () => {
  Object.assign(process.env, { ATLASSIAN_DOMAIN: "https://do-intekplus.atlassian.net", JIRA_BOT_EMAIL: "bot@x", JIRA_API_TOKEN: "bt", JIRA_DO_PROJECT: "TCW" });
  const calls = fakeFetch([...META, ["/rest/api/3/myself", () => json({ accountId: "bot-1" })], ["/rest/api/3/issue", () => json({ key: "TCW-20" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session(), origin: `https://${HOST}`,
    body: { site: "do-intekplus", fields: [{ key: "summary", value: "시험" }], note: "n", title: "t" } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.url, "https://do-intekplus.atlassian.net/browse/TCW-20");
  const post = calls.find((c) => c.init.method === "POST");
  assert.equal(post.url, "https://do-intekplus.atlassian.net/rest/api/3/issue");
  assert.equal(post.init.headers.Authorization, "Basic " + Buffer.from("bot@x:bt").toString("base64"));
});

test("사이트 선택: 고른 사이트에 접속 정보가 없으면 503(다른 사이트 토큰으로 대신 만들지 않는다)", async () => {
  Object.assign(process.env, { JIRA_DOMAIN: "https://sciamat.atlassian.net", JIRA_EMAIL: "a@x", JIRA_TOKEN: "t" });
  const calls = fakeFetch([]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", body: { site: "do-intekplus", fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /do-intekplus/);
  assert.equal(calls.length, 0);
});

test("내 연결: 봇 토큰이 되는 사이트를 고르면 연결완료(mode=token, 봇 이름)", async () => {
  Object.assign(process.env, { ATLASSIAN_DOMAIN: "https://do-intekplus.atlassian.net", JIRA_BOT_EMAIL: "bot2@x", JIRA_API_TOKEN: "bt2" });
  fakeFetch([["do-intekplus.atlassian.net/rest/api/3/myself", () => json({ accountId: "b", displayName: "IntekBot" })]]);
  const res = mkRes();
  await me(mkReq({ url: "/api/jira/me?site=do-intekplus" }), res);
  assert.equal(res.body.connected, true);
  assert.equal(res.body.mode, "token");
  assert.equal(res.body.name, "IntekBot");
  assert.equal(res.body.site, "do-intekplus.atlassian.net");
  assert.deepEqual(res.body.sites.map((x) => [x.key, x.token]), [["sciamat", false], ["do-intekplus", true]]);
});

test("등록: 권한이 없으면 프로젝트 권한 안내", async () => {
  fakeFetch([["/createmeta/", () => json({}, 403)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session({ cloud: "cloud-403" }), body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /TCW 프로젝트에 이슈를 만들 권한/);
});

test("등록: 다른 사이트에서 부르면 403", async () => {
  const res = mkRes();
  await createJira(mkReq({ method: "POST", cookie: session(), origin: "https://evil.example", body: {} }), res);
  assert.equal(res.statusCode, 403);
});

test("등록: 연결이 없고 공용 토큰만 있으면 예전처럼 토큰으로 만든다", async () => {
  delete process.env.JIRA_CLIENT_ID; delete process.env.JIRA_CLIENT_SECRET;
  Object.assign(process.env, { JIRA_DOMAIN: "https://sciamat.atlassian.net", JIRA_EMAIL: "bot@x", JIRA_TOKEN: "tok" });
  const calls = fakeFetch([...META, ["/rest/api/3/issue", () => json({ key: "TCW-9" }, 201)]]);
  const res = mkRes();
  await createJira(mkReq({ method: "POST", body: { fields: [{ key: "summary", value: "x" }] } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const post = calls.find((c) => c.init.method === "POST");
  assert.equal(post.url, "https://sciamat.atlassian.net/rest/api/3/issue");
  assert.match(post.init.headers.Authorization, /^Basic /);
});

test("내 연결: 쿠키가 있으면 이름, 없으면 connected=false", async () => {
  let res = mkRes();
  await me(mkReq({ cookie: session() }), res);
  assert.equal(res.body.connected, true); assert.equal(res.body.mode, "oauth"); assert.equal(res.body.name, "홍길동"); assert.equal(res.body.site, "sciamat.atlassian.net");
  res = mkRes();
  await me(mkReq(), res);
  assert.equal(res.body.connected, false); assert.equal(res.body.available, true); assert.equal(res.body.selected, "sciamat");
});

test("연결 끊기: 쿠키 두 개를 지운다 · 다른 사이트면 403", () => {
  let res = mkRes();
  logout(mkReq({ method: "POST", origin: `https://${HOST}` }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(cookieVal(res, "jira_rt"), "");
  assert.equal(cookieVal(res, "jira_at"), "");
  res = mkRes();
  logout(mkReq({ method: "POST", origin: "https://evil.example" }), res);
  assert.equal(res.statusCode, 403);
});
