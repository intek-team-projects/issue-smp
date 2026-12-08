// 질문은 데모 API 로 보낸다. 키·토큰은 이 화면에 없다(서버가 가진다).
const BASE = "https://issue.intekplus.dev/demo/api";
// NNOTE 수신 API — 수신 방식(Push 웹훅/Pull 폴링)과 페이로드는 PRD 8장 미결 사항이다.
// 비어 있으면 화면 확인용 데모 수신 데이터(합성)를 보여 준다. 주소를 넣으면 vercel.json 의 connect-src 에도 추가해야 한다.
// RecOn(옛 이름 X Notes) 수신 서버. 12-07 주소가 xnotes → recon 으로 바뀌었다
const NNOTE_API = "https://recon.intekplus.dev";
const MAX_HISTORY = 8;   // 서버가 받는 대화 길이(최근 8개 메시지)
const QMAX = 500;        // 질문창 최대 길이(textarea maxlength 와 같다)
const MAX_CONVS = 50, MAX_TURNS = 30;
// 이 브라우저에만 남는 저장소 — 서버 API(/api/conversations)가 생기면 그쪽으로 옮긴다
const STORE_OLD = "issue-rag-thread-v1";   // 예전 단일 대화(처음 한 번 질문 히스토리로 옮긴다)
const STORE_CONV = "issue-rag-convs-v1";   // 질문 히스토리
const STORE_NN = "issue-rag-nnote-v1";     // NNOTE 항목별 읽음·사용 상태
const STORE_TR = "issue-rag-tripnote-v1";   // 출장 수신 항목별 읽음·사용 상태
const STORE_UI = "issue-rag-ui-v1";        // 사이드바 접힘·섹션 접힘

// 첫 화면 추천 질문 — 새로고침마다 유형별 2개씩 무작위로 보여 준다.
// 후보는 모두 공개 데모 경유 전수 시험(2026-10-28, 131문항 131 통과)에서 정답이 확인된 질문이다.
// 고른 기준: 되묻기 없이 바로 답함 · 1위 유형에 약한 일치·확인 필요·기록 불일치 경고 없음 · 유사 사례는 1위 점수 +14 이상.
// (Teaching 비전 다운·MES 업로드 누락은 정답 유형에 기록 불일치가 붙어 '기록상 원인(확인 필요)' 단서가 달리므로 뺐다)
const SUGGESTION_POOL = [
  { cat: "유사 사례", color: "#0a6cff", qs: [
    "검사 범위 넓혔더니 생산량이 떨어져요, 예전에 어떻게 해결했어?",
    "MES 응답이 늦으면 검사 결과가 안 올라가는데 과거 사례랑 해결방안 알려줘",
    "기판 코드 읽어서 모델 바뀌었다는데 일부 설정값이 예전 그대로 남아 있어요",
    "장비를 며칠 계속 돌리면 비전 프로그램이 메모리가 차서 죽어요",
    "레이저로 새긴 2D 코드를 못 읽어서 MES에 결과가 안 올라가요",
    "grab fail 나면 로그가 부족해서 원인을 못 찾아요",
    "고객 원격 관제 쪽 통신이 끊겨도 설비에서 아무 경고가 없는데, 끊기면 알려주게 할 수 있나요?",
  ] },
  { cat: "집계", color: "#12a37f", qs: [
    "고객사별 Critical 이슈 건수 상위 5개랑 공통 원인 알려줘",
    "2026년 월별 Critical 발생 건수 추이",
    "근본원인별 이슈 건수 알려줘",
    "장비 모델별 평균 처리일수",
    "고객 현장에서 발견된 이슈가 전체의 몇 %야?",
    "3D-DL 장비에서 제일 많이 나오는 문제 유형 top 5",
    "비전 쪽이랑 모션 쪽 중 어디가 문제가 더 많아?",
    "2025년이랑 2026년 이슈 건수 비교해줘",
    "고객사-KR05 이슈 현황 알려줘",
  ] },
  { cat: "품질·재발", color: "#e07a10", qs: [
    "검증 결과가 재발로 나온 이슈들의 주요 근본원인은?",
    "종결된 이슈 중 목표 완료일보다 늦게 끝난 비율은?",
    "재발한 이슈들은 어떤 유출 원인으로 나갔던 거야? 원인별 건수",
    "유출 원인별 이슈 건수",
    "테스트 케이스 누락으로 유출돼서 고객 현장에서 발견된 Critical 몇 건?",
    "회귀 미실시로 유출된 이슈들의 공통점은?",
    "긴급패치로 조치했는데 재발한 건 몇 건이야?",
    "출하 검사에서 걸러진 이슈 비율은?",
    "수정 반영 버전이 아직 '예정'인(배포 전) 이슈 몇 건?",
  ] },
];
function pick(arr, n) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
const SUGGESTIONS = SUGGESTION_POOL.flatMap((g) => pick(g.qs, 2).map((q) => ({ cat: g.cat, color: g.color, q })));
const TOOL_NAMES = { issue_search_similar: "유사 사례 검색", issue_aggregate: "집계", issue_list: "목록 조회", issue_get: "상세 조회" };

const $ = (id) => document.getElementById(id);

// Jira 연결을 마치고 돌아온 경우(?jira=connected|error) — 주소에서 지우고 결과만 기억한다.
// 연결 창이 따로 열렸던 경우(xnotes 화면 안)에는 원래 화면에 알리고 창을 닫는다.
const JIRA_BACK = (() => {
  const p = new URLSearchParams(location.search);
  if (!p.has("jira")) return null;
  const r = { ok: p.get("jira") === "connected", reason: p.get("reason") || "" };
  p.delete("jira"); p.delete("reason");
  history.replaceState(null, "", location.pathname + (p.toString() ? `?${p}` : ""));
  if (window.opener && window.opener !== window) {
    try { window.opener.postMessage({ type: "jira-auth", ...r }, location.origin); window.close(); } catch { /* 원래 화면이 닫혔다 */ }
  }
  return r;
})();

const thread = $("thread"), q = $("q"), send = $("send"), welcome = $("welcome"), composer = $("f");
const nnList = $("nnList"), trList = $("trList"), qhList = $("qhList"), rjList = $("rjList"), search = $("sbSearch");

const ICON = {
  nnItem: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 13l2.5-7.5h11L20 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 13h4.5l1.5 2.5h4l1.5-2.5H20" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/></svg>',
  rjItem: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="2" fill="none"/><path d="M6.5 17.5l11-11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  qhItem: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-9l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M5 15V5a2 2 0 0 1 2-2h8" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 12l5 5 9-10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M7 11v9H4v-9h3zm0 0l4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.5 20H7" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M17 13V4h3v9h-3zm0 0l-4 8a2.5 2.5 0 0 1-2.5-2.5V15H5.3a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.5 4H17" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>',
  dots: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/></svg>',
  grip: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></g></svg>',
  used: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M8.5 12.2l2.4 2.4 4.6-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
  pen: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/></svg>',
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// 저장은 편의 기능이다 — 사생활 보호 모드 등에서 막혀도 화면은 그대로 동작해야 한다
function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 무시 */ } }

/* ───────── 시간·날짜 그룹(오늘·어제·지난 7일·지난 30일·이전) ───────── */
const pad = (n) => String(n).padStart(2, "0");
function dayStart(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function fmtTime(t) {
  const d = new Date(t), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return t >= dayStart() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
function fmtFull(t) { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
const GROUPS = ["오늘", "어제", "지난 7일", "지난 30일", "이전"];
function groupOf(t) {
  const s = dayStart(), D = 864e5;
  if (t >= s) return 0;
  if (t >= s - D) return 1;
  if (t >= s - 7 * D) return 2;
  if (t >= s - 30 * D) return 3;
  return 4;
}
function grouped(items, key) {
  const out = GROUPS.map(() => []);
  items.forEach((it) => out[groupOf(it[key])].push(it));
  return out.map((list, i) => ({ label: GROUPS[i], list })).filter((g) => g.list.length);
}
const term = () => search.value.trim().toLowerCase();
const hit = (s) => s.toLowerCase().includes(term());

/* ───────── 질문 히스토리(대화) ───────── */
const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
function makeTitle(text) {
  // 첫 질문 요약 — NNOTE 머리줄은 빼고 첫 내용 한 줄을 쓴다
  const t = text.replace(/^\[(?:NNOTE|RecOn)[^\]]*\]\s*/gm, "").replace(/\s+/g, " ").trim() || "RecOn 수신 정보 질문";
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
}
function loadConvs() {
  let list = readJSON(STORE_CONV, null);
  if (!Array.isArray(list)) {
    list = [];
    const old = readJSON(STORE_OLD, []);
    if (Array.isArray(old) && old.length) {
      const now = Date.now();
      list.push({ id: newId(), title: makeTitle(old[0].q || ""), created_at: now, updated_at: now, turns: old });
    }
    writeJSON(STORE_CONV, list);
    try { localStorage.removeItem(STORE_OLD); } catch { /* 무시 */ }
  }
  list = list.filter((c) => c && c.id && Array.isArray(c.turns));
  // 예전 '답변별 조치 노트' 초안은 대화 NOTE(대화당 1개) 초안으로 합친다
  list.forEach((c) => {
    if (c.note) return;
    const old = c.turns.filter((t) => t.note && t.note.action);
    if (!old.length) return;
    c.note = { content: old.map((t) => `[현상] ${t.note.symptom}\n[조치일] ${t.note.action_date} · [결과] ${t.note.result}\n${t.note.action}`).join("\n\n"),
               status: "draft", saved_at: Math.max(...old.map((t) => t.note.saved_at || 0)) || Date.now(), version: 0, history: [] };
    old.forEach((t) => { delete t.note; });
  });
  return list;
}
let convs = loadConvs();
function saveConvs() {
  convs.sort((a, b) => b.updated_at - a.updated_at);
  writeJSON(STORE_CONV, convs.slice(0, MAX_CONVS).map((c) => ({
    id: c.id, title: c.title, created_at: c.created_at, updated_at: c.updated_at, unseen: !!c.unseen, turns: c.turns.slice(-MAX_TURNS),
    note: c.note || null, result_refs: c.result_refs || [], nn_origin: c.nn_origin || null,
  })));
}
const getConv = (id) => convs.find((c) => c.id === id);
let nnOpenId = null;         // 메인(옆 창)에 펼친 NNOTE 수신 항목 ID
let cur = null;                // 메인에 열린 대화 ID
let mode = null;               // 대화 화면: null(이슈진행·물어보고 진행하기 선택) · "result"(이슈진행) · "ask"(물어보고 진행하기)
const jobs = new Map();        // 대화 ID → 진행 중인 답변 {q, t0, controller} — 다른 대화로 옮겨도 계속된다
const fails = new Map();       // 대화 ID → 마지막 실패·중지 {q, msg, stopped} (화면에만)
const curBusy = () => !!(cur && jobs.has(cur));

/* ───────── 답변 렌더링 ───────── */
// 답변 끝의 '이어서 볼 만한 질문' 목록을 떼어 버튼으로 보여 준다
function splitFollowups(md) {
  const lines = md.split("\n");
  // 스킬 v5 는 '이어서 물어보기' 제목을 쓴다('…질문'이 없다) — 둘 다 찾는다. '연관 이슈 추천' 표 제목은 걸리지 않게 한다
  const idx = lines.findIndex((l) => /이어서 물어보기|(이어서|추천|다음으로|더 볼 만한|함께 볼 만한).{0,12}질문/.test(l));
  if (idx < 0) return { body: md, followups: [] };
  const followups = [];
  for (const l of lines.slice(idx + 1)) {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+?)\s*$/);
    if (m) followups.push(m[1].replace(/\*\*/g, "").replace(/^["'「“]|["'」”]$/g, "").trim());
    else if (l.trim() && followups.length) break;
  }
  if (!followups.length) return { body: md, followups: [] };
  return { body: lines.slice(0, idx).join("\n").trimEnd(), followups: followups.slice(0, 3) };
}

// 답변 속 이슈 ID(ISS-0901)를 누르면 그 이슈 상세를 묻는 버튼으로 바꾼다(코드·버튼 안은 건드리지 않는다)
function linkifyIds(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (/ISS-\d{3,5}/.test(n.nodeValue) && !n.parentElement.closest("code, pre, button"))
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((n) => {
    const frag = document.createDocumentFragment();
    let last = 0;
    n.nodeValue.replace(/ISS-\d{3,5}/g, (id, at) => {
      frag.append(n.nodeValue.slice(last, at));
      const b = document.createElement("button");
      b.type = "button"; b.className = "iss"; b.textContent = id; b.title = `${id} 상세 보기`;
      b.onclick = () => ask(`${id} 자세히 알려줘`);
      frag.append(b);
      last = at + id.length;
    });
    frag.append(n.nodeValue.slice(last));
    n.replaceWith(frag);
  });
}

// 마크다운 → 정화된 HTML(공개 화면이라 반드시 정화), 표는 가로 스크롤 틀로 감싼다
function render(md) {
  // **굵게** 바로 뒤에 한글 조사가 붙으면(예: **설계오류(23건)**와) 마크다운 규칙상 굵게로 인식되지 않아 별표가 보인다
  // — 먼저 <strong> 으로 바꿔 둔다(마크다운 안의 HTML 은 그대로 통과하고, 아래에서 정화된다)
  md = md.replace(/\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/g, "<strong>$1</strong>");
  // 범위 표기(1,930~2,381만원)의 물결표 두 개가 취소선으로 처리돼 사라졌다 — 문자 코드로 바꿔 그대로 보이게 한다
  // (marked 12 는 백슬래시 이스케이프로는 막히지 않았다)
  md = md.replace(/~/g, "&#126;");
  const holder = document.createElement("div");
  holder.className = "answer";
  holder.innerHTML = DOMPurify.sanitize(marked.parse(md));
  holder.querySelectorAll("table").forEach((t) => {
    const w = document.createElement("div");
    w.className = "table-wrap";
    t.replaceWith(w);
    w.appendChild(t);
  });
  holder.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
  linkifyIds(holder);
  return holder;
}

function toolSummary(tools) {
  if (!tools || !tools.length) return "";
  const c = {};
  tools.forEach((t) => { const n = TOOL_NAMES[t] || "조회"; c[n] = (c[n] || 0) + 1; });
  return Object.entries(c).map(([n, k]) => `${n} ${k}회`).join(" · ");
}


function addUser(text) {
  const row = document.createElement("div");
  row.className = "turn-user";
  row.innerHTML = `<div class="bubble">${esc(text)}</div>`;
  thread.appendChild(row);
  return row;
}

const STEPS = ["이슈관리대장을 조회하고 있어요", "비슷한 사례와 원인을 정리하고 있어요", "같은 계열 이슈를 묶어 집계하고 있어요",
  "지금 할 일을 우선순위로 정리하고 있어요", "근거를 확인하며 답변을 쓰고 있어요"];
function addBot(t0) {
  const row = document.createElement("div");
  row.className = "turn-bot";
  row.innerHTML = `<span class="avatar" aria-hidden="true"></span><div class="bot-body">
    <div class="loading"${t0 ? ` data-t0="${t0}"` : ""}><img src="assets/spinner.svg" alt="" width="26" height="26"><span>${STEPS[0]}</span></div>
    <div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
  thread.appendChild(row);
  return row.querySelector(".bot-body");
}
// 진행 중 답변의 안내 문구·경과 시간 — 대화를 오가도 시작 시각 기준으로 이어진다
setInterval(() => {
  document.querySelectorAll(".loading[data-t0]").forEach((el) => {
    const s = Math.floor((Date.now() - Number(el.dataset.t0)) / 1000);
    el.querySelector("span").textContent = `${STEPS[Math.min(STEPS.length - 1, Math.floor(s / 10))]} · ${s}초`;
  });
}, 1000);

function showAnswer(body, conv, turn, scroll = true) {
  const { body: md, followups } = splitFollowups(turn.a);
  body.innerHTML = "";
  body.appendChild(render(md));
  const meta = document.createElement("div");
  meta.className = "bot-meta";
  const used = toolSummary(turn.tools);
  meta.innerHTML = `
    <button type="button" class="ghost-btn copy" title="복사">${ICON.copy}<span>복사</span></button>
    <button type="button" class="ghost-btn rate" data-r="up" title="도움이 됐어요" aria-label="도움이 됐어요">${ICON.up}</button>
    <button type="button" class="ghost-btn rate" data-r="down" title="아쉬워요" aria-label="아쉬워요">${ICON.down}</button>
    <span class="meta-text">${used ? esc(used) + " · " : ""}${turn.seconds != null ? `${turn.seconds}초` : ""}</span>`;
  body.appendChild(meta);
  meta.querySelector(".copy").onclick = async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(md);
      btn.innerHTML = `${ICON.check}<span>복사됨</span>`;
      setTimeout(() => { btn.innerHTML = `${ICON.copy}<span>복사</span>`; }, 1600);
    } catch { /* 클립보드 권한이 없으면 조용히 넘어간다 */ }
  };
  meta.querySelectorAll(".rate").forEach((b) => { b.onclick = () => rate(body, conv, turn, b.dataset.r); });
  if (turn.rating) meta.querySelector(`.rate[data-r="${turn.rating}"]`).classList.add("on");
  if (followups.length) {
    const box = document.createElement("div");
    box.className = "followups";
    box.innerHTML = '<span class="label">이어서 물어보기</span>';
    followups.forEach((f) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "chip";
      c.innerHTML = `<span>${esc(f)}</span>${ICON.arrow}`;
      c.onclick = () => ask(f);
      box.appendChild(c);
    });
    body.appendChild(box);
  }
  // 긴 답변은 맨 아래가 아니라 답변 첫머리부터 읽게 한다
  if (scroll) body.closest(".turn-bot").scrollIntoView({ behavior: "smooth", block: "start" });
}

const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const issueIds = (s) => [...new Set(String(s).match(/ISS-\d{3,5}/g) || [])];
/* ───────── 평가 ───────── */
const FB_CATS = ["이슈를 잘못 찾음", "숫자·금액이 틀림", "할 일이 맞지 않음", "기타"];

async function postFeedback(conv, turn, rating, extra = {}) {
  // 반영 요청이면 자동 확인·재현에 쓰도록 답 전문과 앞 질문(대화 맥락)까지 보낸다
  const i = conv.turns.indexOf(turn);
  const context = i > 0 ? conv.turns.slice(Math.max(0, i - 3), i).map((t) => t.q) : [];
  try {
    await fetch(`${BASE}/feedback`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: turn.q, answer: extra.apply ? turn.a.slice(0, 20000) : turn.a.slice(0, 300),
                             rating, comment: extra.comment || "", category: extra.category || "",
                             wrong: !!extra.wrong, apply: !!extra.apply, context }),
    });
  } catch { /* 평가 전송 실패는 사용자 흐름을 막지 않는다 */ }
}

function rate(body, conv, turn, r) {
  const meta = body.querySelector(".bot-meta");
  meta.querySelectorAll(".rate").forEach((b) => b.classList.toggle("on", b.dataset.r === r));
  turn.rating = r;
  saveConvs();
  body.querySelector(".fb-form")?.remove();
  if (r === "up") { postFeedback(conv, turn, "up"); toast("의견 감사합니다"); return; }
  // 👎: 먼저 '틀린 내용이 있나요?'를 묻는다. 틀렸다고 한 경우에만 틀린 점을 받고 답변 개선 반영 여부를 되묻는다
  // (사용자 결정 10-29: 반영은 사용자가 '이 답은 틀렸다'고 할 때만) — 아쉬움은 의견만 기록한다
  const form = document.createElement("form");
  form.className = "fb-form";
  form.innerHTML = `
    <div class="fb-ask">이 답에 틀린 내용이 있나요?</div>
    <div class="fb-actions">
      <button type="button" class="fb-wrong" data-w="1">틀린 내용이 있어요</button>
      <button type="button" class="ghost-btn fb-wrong" data-w="0">틀리진 않았지만 아쉬워요</button>
    </div>`;
  meta.after(form);
  form.querySelectorAll(".fb-wrong").forEach((b) => {
    b.onclick = () => (b.dataset.w === "1" ? wrongForm(form, conv, turn) : mehForm(form, conv, turn));
  });
}

function mehForm(form, conv, turn) {
  form.innerHTML = `<input type="text" maxlength="500" placeholder="어떤 점이 아쉬웠나요? (선택)" aria-label="아쉬운 점">
    <div class="fb-actions"><button type="submit" class="ghost-btn">보내기</button></div>`;
  const input = form.querySelector("input");
  input.focus();
  form.onsubmit = (e) => { e.preventDefault(); postFeedback(conv, turn, "down", { comment: input.value }); form.remove(); toast("의견 감사합니다"); };
}

function wrongForm(form, conv, turn) {
  form.innerHTML = `
    <div class="fb-cats" role="radiogroup" aria-label="틀린 종류">${FB_CATS.map((c, k) =>
      `<button type="button" class="fb-cat" role="radio" aria-checked="${k === 3}" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <input type="text" maxlength="500" placeholder="무엇이 틀렸나요? (예: ISS-1596 원인은 ROI)" aria-label="틀린 점">
    <div class="fb-ask">이 내용을 답변 개선에 반영할까요?</div>
    <div class="fb-actions">
      <button type="submit" class="fb-apply" data-apply="1">반영 요청</button>
      <button type="submit" class="ghost-btn" data-apply="0">기록만 남기기</button>
    </div>
    <div class="fb-note">반영 요청은 이슈 대장과 맞는지 확인하고, 다른 질문의 답이 나빠지지 않을 때만 반영됩니다. 대장 원본은 바뀌지 않습니다.</div>`;
  let cat = "기타";
  form.querySelectorAll(".fb-cat").forEach((b) => {
    b.onclick = () => {
      cat = b.dataset.c;
      form.querySelectorAll(".fb-cat").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    };
  });
  const input = form.querySelector("input");
  input.focus();
  form.onsubmit = (e) => {
    e.preventDefault();
    const apply = e.submitter?.dataset.apply === "1";
    if (apply && !input.value.trim()) {
      input.placeholder = "반영하려면 무엇이 틀렸는지 한 줄 적어 주세요";
      input.classList.add("need");
      input.focus();
      return;
    }
    postFeedback(conv, turn, "down", { comment: input.value, category: cat, wrong: true, apply });
    form.remove();
    toast(apply ? "반영 요청을 받았습니다. 확인 후 반영되면 다음 답부터 적용됩니다" : "의견 감사합니다");
  };
}

let toastTimer;
function toast(msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

function showError(body, msg, retryText) {
  body.innerHTML = `<div class="error"><span>${esc(msg)}</span>
    <button type="button" class="ghost-btn">다시 시도</button></div>`;
  body.querySelector("button").onclick = () => {
    const row = body.closest(".turn-bot");
    row.previousElementSibling?.remove();
    row.remove();
    if (cur) fails.delete(cur);
    ask(retryText);
  };
}
const showStopped = (body) => { body.innerHTML = '<div class="stopped">답변을 중지했습니다.</div>'; };

/* ───────── 메인 영역: 대화 열기·이슈진행·물어보고 진행하기 ───────── */
function setUrl(id, m = null, replace = false) {
  const u = new URL(location.href);
  if (id) u.searchParams.set("c", id); else u.searchParams.delete("c");
  if (id && m) u.searchParams.set("v", m); else u.searchParams.delete("v");
  if (u.href === location.href) return;
  window.history[replace ? "replaceState" : "pushState"]({ c: id || null, v: m || null }, "", u);
}

// 이슈 단계 스테퍼(PRD 4장) — NNOTE 수신 항목을 열었거나, 그 항목에서 만든 이슈진행·물어보기 화면 맨 위에 둔다
//   아이콘 모양은 모든 단계가 같고(원 + 가운데 점) 상태는 색으로 구분한다
//   지난 단계: 초록(올리면 진입 시각·변경자) · 현재 단계: 주황 채움 + 경과 시간(거절은 빨강) · 다음 단계: 회색 빈 원
function stepperItem() {
  if (nnOpenId) return isTr(nnOpenId) ? null : nnGet(nnOpenId);
  const c = cur && getConv(cur);
  return c?.nn_origin && !isTr(c.nn_origin) ? nnGet(c.nn_origin) : null;
}
function elapsed(t) {
  const ms = Date.now() - t;
  if (ms < 3600e3) return "방금";
  if (ms < 86400e3) return `${Math.floor(ms / 3600e3)}시간째`;
  return `${Math.floor(ms / 86400e3) + 1}일째`;
}
function renderStepper() {
  const it = stepperItem(), el = $("stepper");
  el.hidden = !it;
  if (!it) return;
  const { stage, at } = nnStageInfo(it);
  const ci = NN_STAGES.indexOf(stage === "rej" ? "done" : stage);
  $("stepperList").innerHTML = NN_STAGES.map((k, i) => {
    const sk = k === "done" && stage === "rej" ? "rej" : k, S = NN_STAGE[sk], a = at[k];
    const state = i < ci ? "past" : i === ci ? "current" : "next";
    const when = a?.at ? `${fmtFull(a.at)}${a.by ? ` · ${a.by}` : ""}${a.key ? ` · ${a.key}` : ""}` : "";
    const tip = state === "next" ? `${S.label} — 아직` : `${S.label} 진입 ${when}`;
    return `<li class="st-step ${state} k-${sk}"${state === "current" ? ' aria-current="step"' : ""} title="${esc(tip)}">
      <span class="st-circle" aria-hidden="true"><span class="st-dot"></span></span>
      <span class="st-label">${S.label}</span>
      <span class="st-sub">${state === "current" && a?.at ? elapsed(a.at) : state === "past" && a?.at ? fmtTime(a.at) : ""}</span>
      <span class="sr-only">${state === "past" ? "지난 단계" : state === "current" ? "현재 단계" : "다음 단계"}${when ? `, ${esc(when)}` : ""}</span>
    </li>`;
  }).join("");
}

function renderMain() {
  const c = cur && getConv(cur);
  const view = nnOpenId ? "nnote" : !c ? "home" : (mode || "chooser");
  document.body.dataset.view = view;
  welcome.hidden = view !== "home";
  $("chooser").hidden = view !== "chooser";
  $("resultView").hidden = view !== "result";
  thread.hidden = view !== "ask";
  $("nnView").hidden = view !== "nnote";
  renderStepper();
  thread.innerHTML = "";
  $("convTitle").textContent = c ? c.title : "";
  $("convTitle").title = c ? c.title : "";
  $("modeTabs").hidden = !(c && mode) || view === "nnote";
  $("modeTabs").querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
  applyNotePanel();
  if (view === "chooser") {
    $("chooserTitle").textContent = c.title;
    const n = c.note;
    $("chooserSub").textContent = `질문 ${c.turns.length}건 · 마지막 활동 ${fmtFull(c.updated_at)}` +
      (n?.version ? ` · NOTE 반영 v${n.version}` : n?.saved_at ? " · NOTE 초안 있음" : "");
  }
  if (view === "result") renderResult(c);
  if (view === "ask") {
    c.turns.forEach((t) => { addUser(t.q); showAnswer(addBot(), c, t, false); });
    const j = jobs.get(c.id);
    if (j) { addUser(j.q); addBot(j.t0); }
    const f = fails.get(c.id);
    if (f && !j) {
      const u = addUser(f.q), b = addBot();
      u.dataset.transient = b.closest(".turn-bot").dataset.transient = "1";
      f.stopped ? showStopped(b) : showError(b, f.msg, f.q);
    }
    thread.lastElementChild?.scrollIntoView({ block: "end" });
  } else {
    window.scrollTo(0, 0);
  }
  updateSend();
}

function setMode(m, { push = true } = {}) {
  if (!cur) return;
  if (nnOpenId) { nnOpenId = null; renderNnote(); }
  mode = m;
  if (push) setUrl(cur, m);
  renderMain();
  if (m === "ask") q.focus();
}
$("modeTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b && b.dataset.mode !== mode) setMode(b.dataset.mode); });
$("chooser").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b) setMode(b.dataset.mode); });

// 이슈진행 화면 — 왼쪽 NNOTE 수신 정보·질문 히스토리 항목을 끌어 놓으면 그 내용을 펼쳐 보여 주고, 옆 NOTE 에 조치를 적는다
// 놓은 항목은 대화별로 기억한다(c.result_refs = [{type: "nn" | "qh", id, open}])
const CHEV = '<svg class="rc-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
function addResultRef(type, id) {
  const c = cur && getConv(cur);
  if (!c) return;
  c.result_refs = c.result_refs || [];
  const found = c.result_refs.find((r) => r.type === type && r.id === id);
  if (found) { found.open = true; toast("이미 추가된 항목입니다"); }
  else c.result_refs.push({ type, id, open: true });
  if (type === "nn") { const it = nnGet(id); if (it) nnSetRead(it); }
  saveConvs();
  if (mode !== "result") setMode("result"); else renderResult(c);
  rvEl.querySelector(`.rc[data-type="${type}"][data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function nnCard(it, id, r) {
  if (!it) return { tag: "RecOn", title: nn.status === "loading" ? "불러오는 중…" : `${id} (찾을 수 없음)`, meta: "", body: "" };
  const edited = r?.text != null && r.text !== nnBody(it);
  return {
    tag: "RecOn", title: it.title,
    meta: `${fmtFull(it.received_at)} · ${esc(it.source_device)}${it.model ? ` <span class="sb-tag">${esc(it.model)}</span>` : ""}` +
      `<span class="rc-edited"${edited ? "" : " hidden"}>편집됨 · <button type="button" class="link-btn" data-act="revert">원문으로 되돌리기</button></span>`,
    // 내용을 바로 고칠 수 있다(원문은 그대로 두고 이 이슈진행에만 저장 — 반영 시 고친 내용으로 필드를 확인)
    body: `<textarea class="rc-edit" maxlength="10000" aria-label="RecOn 내용 편집" spellcheck="false">${esc(r?.text ?? nnBody(it))}</textarea>`,
  };
}

function convCard(cc, id) {
  if (!cc) return { tag: "질문 기록", title: `삭제된 대화`, meta: "", body: "" };
  const n = cc.note;
  return {
    tag: "질문 기록", title: cc.title,
    meta: `질문 ${cc.turns.length}건 · ${fmtFull(cc.updated_at)}${n?.version ? ` · NOTE 반영 v${n.version}` : ""}${cc.id === cur ? " · 지금 대화" : ""}`,
    body: (n?.committed_at ? `<div class="rc-note"><div class="rc-note-h">반영된 NOTE v${n.version} · ${fmtFull(n.committed_at)} · ${esc(n.committed_by || "")}</div><div class="rc-text">${esc(n.committed_content || "")}</div></div>` : "") +
      (cc.turns.length ? cc.turns.map((_, i) => `<div class="rc-turn" data-i="${i}"></div>`).join("") : '<p class="rv-empty">아직 답변이 완료된 질문이 없습니다.</p>'),
  };
}

function renderResult(c) {
  // NNOTE 수신 항목에서 만든 기록이면 이슈진행에 그 수신 정보가 늘 펼쳐져 있게 한다
  //   (「물어보고 진행하기」로 먼저 만든 기록은 이슈진행이 비어 있었다)
  if (c.nn_origin && nnGet(c.nn_origin) && !(c.result_refs || []).some((r) => r.type === "nn" && r.id === c.nn_origin)) {
    c.result_refs = [{ type: "nn", id: c.nn_origin, open: true }, ...(c.result_refs || [])];
    saveConvs();
  }
  const refs = c.result_refs || [];
  rvEl.innerHTML = `
    ${refs.map((r, k) => {
      const card = r.type === "nn" ? nnCard(nnGet(r.id), r.id, r) : convCard(getConv(r.id), r.id);
      return `<section class="rc${r.open ? " open" : ""}" data-type="${r.type}" data-id="${esc(r.id)}" data-k="${k}">
        <div class="rc-head">
          <button type="button" class="rc-toggle" aria-expanded="${!!r.open}">${CHEV}<span class="rc-tag ${r.type}">${card.tag}</span><span class="rc-title">${esc(card.title)}</span></button>
          <div class="rc-actions">
            ${r.type === "nn" ? '<button type="button" class="ghost-btn" data-act="quote" title="NOTE에 인용">NOTE에 인용</button>' : ""}
            ${r.type === "qh" && getConv(r.id) && r.id !== cur ? '<button type="button" class="ghost-btn" data-act="open" title="이 대화 열기">열기</button>' : ""}
            <button type="button" class="ghost-btn" data-act="remove" aria-label="이슈진행에서 빼기" title="빼기">${ICON.close}</button>
          </div>
        </div>
        ${card.meta ? `<div class="rc-meta">${card.meta}</div>` : ""}
        <div class="rc-body"${r.open ? "" : " hidden"}>${card.body}</div>
      </section>`;
    }).join("")}
    <div class="rv-drop${refs.length ? "" : " empty"}"${c.nn_origin && refs.length ? " hidden" : ""}>
      <svg viewBox="0 0 24 24" width="${refs.length ? 18 : 28}" height="${refs.length ? 18 : 28}" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 19h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
      <div><strong>${refs.length ? "더 끌어 놓기" : "왼쪽 기록을 여기로 끌어 놓으세요"}</strong>
      ${refs.length ? "" : "<span>RecOn 수신 정보나 질문 히스토리 항목을 놓으면 내용이 펼쳐지고, 오른쪽 NOTE에 조치 내용을 적을 수 있습니다. 끌기가 어려우면 수신 팝업이나 히스토리 '…' 메뉴의 '이슈진행에 추가'를 쓰세요.</span>"}</div>
    </div>`;
  // 대화 카드의 질문·답변은 물어보기 화면과 같은 방식으로 그린다(정화된 마크다운)
  rvEl.querySelectorAll('.rc[data-type="qh"]').forEach((sec) => {
    const cc = getConv(sec.dataset.id);
    sec.querySelectorAll(".rc-turn").forEach((box) => {
      const t = cc.turns[Number(box.dataset.i)];
      const qEl = document.createElement("div");
      qEl.className = "rc-q";
      qEl.textContent = t.q;
      box.append(qEl, render(splitFollowups(t.a).body));
    });
  });
  rvEl.querySelectorAll(".rc").forEach((sec) => {
    const r = refs[Number(sec.dataset.k)];
    sec.querySelector(".rc-toggle").onclick = () => {
      r.open = !r.open;
      saveConvs();
      sec.classList.toggle("open", r.open);
      sec.querySelector(".rc-toggle").setAttribute("aria-expanded", String(r.open));
      sec.querySelector(".rc-body").hidden = !r.open;
    };
    sec.querySelector('[data-act="remove"]').onclick = () => {
      c.result_refs = refs.filter((x) => x !== r);
      saveConvs();
      renderResult(c);
    };
    const quote = sec.querySelector('[data-act="quote"]');
    if (quote) quote.onclick = () => { const it = nnGet(r.id); if (it) { if (!mqNoteWide.matches) { npOverlay = true; applyNotePanel(); } insertNnoteIntoNote(r.text != null ? { ...it, body: r.text } : it); } };
    const open = sec.querySelector('[data-act="open"]');
    if (open) open.onclick = () => openConv(r.id, { m: "ask" });
    const ed = sec.querySelector(".rc-edit");
    if (ed) {
      const it = nnGet(r.id), mark = sec.querySelector(".rc-edited");
      const fit = () => { ed.style.height = "auto"; ed.style.height = `${ed.scrollHeight + 2}px`; };
      requestAnimationFrame(fit);
      let t = null;
      ed.addEventListener("input", () => {
        fit();
        r.text = ed.value;
        mark.hidden = !it || ed.value === nnBody(it);
        clearTimeout(t);
        t = setTimeout(saveConvs, 400);
      });
      ed.addEventListener("blur", () => { clearTimeout(t); saveConvs(); });
      const rv = sec.querySelector('[data-act="revert"]');
      if (rv) rv.onclick = () => { if (!it) return; delete r.text; ed.value = nnBody(it); mark.hidden = true; fit(); saveConvs(); };
    }
  });
}

// 저장하지 않은 NOTE 가 있으면 대화를 떠나기 전에 묻는다(NT-05)
function confirmLeave() {
  return !noteDirty() || confirm("저장하지 않은 NOTE가 있습니다.\n저장하지 않고 이동할까요?");
}

function openConv(id, { push = true, m = null, force = false } = {}) {
  const c = getConv(id);
  if (!c) { goHome({ push, force: true }); return; }
  if (nnOpenId) { nnOpenId = null; renderNnote(); if (id === cur && (!m || m === mode)) { renderMain(); closeOverlay(); return; } }
  if (id === cur && !m) { closeOverlay(); return; }   // 이미 열린 대화는 그대로 둔다
  if (id !== cur && !force && !confirmLeave()) return;
  const changed = id !== cur;
  cur = id;
  mode = m;   // 히스토리에서 열면 먼저 이슈진행·물어보고 진행하기 선택 화면(CV-01)
  if (c.unseen) { c.unseen = false; saveConvs(); }
  if (push) setUrl(id, m);
  if (changed) loadNote(c);
  renderMain();
  renderHistory();
  closeOverlay();
}

function goHome({ push = true, force = false } = {}) {
  if (!force && cur && !confirmLeave()) return;
  if (nnOpenId) { nnOpenId = null; renderNnote(); }
  cur = null;
  mode = null;
  if (push) setUrl(null);
  loadNote(null);
  renderMain();
  renderHistory();
  closeOverlay();
  q.focus();
}

function chatHistory(conv) {
  return conv.turns.flatMap((t) => [{ role: "user", content: t.q }, { role: "assistant", content: t.a }]).slice(-MAX_HISTORY);
}

async function ask(text, refs = []) {
  text = text.trim();
  if (!text) return;
  let c = cur && getConv(cur);
  if (c && jobs.has(c.id)) { if (mode !== "ask") setMode("ask"); return; }
  if (!c) {
    const now = Date.now();
    c = { id: newId(), title: makeTitle(text), created_at: now, updated_at: now, turns: [], note: null };
    convs.unshift(c);
    cur = c.id;
    mode = "ask";
    setUrl(c.id, "ask");
    loadNote(c);
    renderMain();
  } else if (mode !== "ask") {
    setMode("ask");
  }
  const convId = c.id;
  fails.delete(convId);
  thread.querySelectorAll("[data-transient]").forEach((n) => n.remove());
  c.updated_at = Date.now();   // 이어서 질문하면 리스트 최상단으로
  saveConvs();
  const job = { q: text, t0: Date.now(), controller: new AbortController() };
  jobs.set(convId, job);
  addUser(text);
  addBot(job.t0).closest(".turn-bot").scrollIntoView({ behavior: "smooth", block: "end" });
  renderHistory();
  updateSend();
  const signal = job.controller.signal;
  const here = () => cur === convId && mode === "ask";
  try {
    // 접수 후 결과 조회: 현장 문제 해결형 답은 1분 넘게 걸릴 수 있어(서버 앞단 100초 연결 제한) 접수만 하고 결과를 조회한다
    const r = await fetch(`${BASE}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: text, history: chatHistory(c) }),
      signal,
    });
    const j = await r.json().catch(() => ({ error: "응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." }));
    if (!r.ok || j.error) throw new Error(j.error || `오류가 발생했습니다(${r.status}).`);
    let d;
    for (;;) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, 1500);
        signal.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("중지", "AbortError")); }, { once: true });
      });
      const p = await fetch(`${BASE}/jobs/${j.job_id}`, { signal });
      d = await p.json().catch(() => ({ status: "running" }));
      if (d.status !== "running") break;
    }
    if (d.status !== "done" || d.error) throw new Error(d.error || "오류가 발생했습니다.");
    jobs.delete(convId);
    const cc = getConv(convId);           // 생성 중에 삭제됐을 수 있다
    if (!cc) return;
    const turn = { q: text, a: d.answer, seconds: d.seconds, tools: d.tools || [], nnote_refs: refs };
    cc.turns.push(turn);
    cc.updated_at = Date.now();
    if (cur !== convId) cc.unseen = true; // 다른 대화를 보는 중이면 완료 표시를 남긴다(QH-07)
    saveConvs();
    refs.forEach((id) => nnMark(id, { used_in: convId }));
    if (here()) {
      const body = thread.querySelector(".loading")?.closest(".bot-body");
      if (body) showAnswer(body, cc, turn);
    } else {
      if (cur === convId && mode === "result") renderResult(cc);
      toast(`'${cc.title}' 답변이 완료됐어요`);
    }
  } catch (e) {
    jobs.delete(convId);
    if (!getConv(convId)) return;
    const stopped = e.name === "AbortError";
    const msg = stopped ? "" : (e instanceof TypeError ? "서버에 연결하지 못했습니다. 네트워크를 확인해 주세요." : e.message);
    fails.set(convId, { q: text, msg, stopped });
    if (here()) {
      const body = thread.querySelector(".loading")?.closest(".bot-body");
      if (body) {
        const row = body.closest(".turn-bot");
        row.dataset.transient = "1";
        if (row.previousElementSibling) row.previousElementSibling.dataset.transient = "1";
        stopped ? showStopped(body) : showError(body, msg, text);
      }
    } else if (!stopped) {
      toast(`'${getConv(convId).title}' 답변에 실패했습니다`);
    }
  } finally {
    renderHistory();
    updateSend();
    if (here()) q.focus();
  }
}

/* ───────── NOTE 패널(대화당 1개 · 임시저장 = 초안, 반영 = 확정 기록) ───────── */
// 반영 대상 시스템은 PRD 8.2 미결 — 확정 기록은 이 브라우저에 남기고, 검색 DB 연동은 서버(POST /notes)에 요청한다(docs/notes-api.md)
const np = $("notePanel"), npText = $("npText");
const mqNoteWide = window.matchMedia("(min-width: 1024px)");
let npOverlay = false;
const curNote = () => (cur && getConv(cur)?.note) || null;
function noteDirty() { return !!cur && npText.value !== (curNote()?.content || ""); }

function applyNotePanel() {
  const show = !!(cur && mode && !nnOpenId);
  const wide = mqNoteWide.matches;
  if (!show || wide) npOverlay = false;
  np.hidden = !show;
  document.body.classList.toggle("np-open", show && wide);
  document.body.classList.toggle("np-overlay", show && !wide && npOverlay);
  $("npScrim").hidden = !(show && !wide && npOverlay);
  $("noteBtn").hidden = !show || wide;
  $("noteBtn").setAttribute("aria-expanded", String(npOverlay));
}
mqNoteWide.addEventListener("change", applyNotePanel);
$("noteBtn").onclick = () => { npOverlay = !npOverlay; applyNotePanel(); if (npOverlay) npText.focus(); };
$("npClose").onclick = () => { npOverlay = false; applyNotePanel(); };
$("npScrim").onclick = () => { npOverlay = false; applyNotePanel(); };

function loadNote(c) {
  npText.value = c?.note?.content || "";
  renderNoteState();
  // 연결된 Jira 이슈가 있으면 조치결과를 읽어 온다(5분 안에 읽었으면 그대로 쓴다)
  const j = c?.note?.jira, r = c?.note?.jira_result;
  if (j?.key && !(r?.key === j.key && Date.now() - (r.at || 0) < 5 * 60e3)) loadJiraResult(c);
}

function renderNoteState() {
  const n = curNote() || {};
  const dirty = noteDirty();
  $("npVer").textContent = n.version ? (dirty || n.status === "draft" ? `반영 v${n.version} · 수정 중` : `반영 v${n.version}`)
    : (n.saved_at ? "초안" : "");
  $("npSt").textContent = dirty ? "저장 안 됨"
    : n.status === "draft" && n.saved_at ? `임시저장됨 · ${fmtTime(n.saved_at)}`
    : n.status === "committed" ? `반영됨 · ${fmtTime(n.committed_at)}` : "";
  $("npSt").classList.toggle("dirty", dirty);
  $("noteDot").hidden = !dirty;
  const meta = $("npMeta");
  if (n.committed_at) {
    const synced = n.synced_version === n.version;
    meta.innerHTML = `<div>마지막 반영 <b>v${n.version}</b> · ${fmtFull(n.committed_at)} · ${esc(n.committed_by || "")}</div>
      <div class="np-sync ${synced ? "ok" : ""}">${synced ? "검색 DB 연동 요청 완료" : `검색 DB 연동 대기${n.sync_error ? ` — ${esc(n.sync_error)}` : ""}`}
      ${synced ? "" : ' · <button type="button" class="link-btn" id="npResync">다시 보내기</button>'}</div>`;
    if (n.fields?.length) {
      meta.insertAdjacentHTML("beforeend", `<details class="np-fields"><summary>등록 필드 ${n.fields.length}개 (AI 확인)</summary><dl>${n.fields.map((f) =>
        `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join("")}</dl></details>`);
    }
    if (n.extra_info?.length) {
      meta.insertAdjacentHTML("beforeend", `<details class="np-fields"><summary>팝업에서 입력한 추가 정보 ${n.extra_info.length}건</summary><dl>${n.extra_info.map((x) =>
        `<dt>${esc(x.field)}</dt><dd>${esc(x.value)}</dd>`).join("")}</dl></details>`);
    }
    const j = n.jira || {};
    const jDone = j.status === "done" && j.version === n.version;
    const link = (x) => `<a class="np-jira-link" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.key)} 열기 ↗</a>`;
    meta.insertAdjacentHTML("beforeend", `<div class="np-sync np-jira ${jDone ? "ok" : ""}">${
      j.status === "sending" ? "Jira 이슈 만드는 중…"
      : j.status === "login" ? "Jira 계정을 연결하면 이 반영이 Jira 이슈로 만들어집니다"
      : jDone ? `Jira 이슈 생성됨 · ${link(j)}${j.skipped?.length ? ` <span class="np-jira-note">· ${esc(j.skipped.join(", "))}는 보기에 없어 설명에만 기록</span>` : ""}`
      : `Jira 등록 대기${j.error ? ` — ${esc(j.error)}` : ""} · <button type="button" class="link-btn" id="npJiraRetry">다시 등록</button>${j.key && j.url ? ` · 이전 이슈 ${link(j)}` : ""}`}</div>`);
    $("npJiraRetry")?.addEventListener("click", () => pushJira(getConv(cur)));
    $("npResync")?.addEventListener("click", () => syncNote(getConv(cur)));
  } else {
    meta.innerHTML = "";
  }
  meta.insertAdjacentHTML("beforeend", jiraConnLine());
  $("npJiraLogin")?.addEventListener("click", () => startJira(cur));
  $("npJiraSet")?.addEventListener("click", () => openSettings(true));
  $("npJiraSwitch")?.addEventListener("click", () => connectJira(cur, true));
  $("npJiraOut")?.addEventListener("click", disconnectJira);
  const hist = n.history || [];
  $("npHist").hidden = !hist.length;
  $("npHistList").innerHTML = hist.slice().reverse().map((h) =>
    `<li><details><summary>v${h.version} · ${fmtTime(h.committed_at)} · ${esc(h.committed_by || "")}${h.jira?.status === "done" && h.jira.url ? ` · <a href="${esc(h.jira.url)}" target="_blank" rel="noopener noreferrer">${esc(h.jira.key)}</a>` : ""}</summary><div class="np-hist-body">${esc(h.content)}</div></details></li>`).join("");
  $("npSave").disabled = !dirty;
  $("npCommit").disabled = false;   // 반영은 언제든 누를 수 있다(빈 NOTE 면 NNOTE 내용만으로 확인)
  renderJiraResult(n);
}

// 조치결과 창 — 이 NOTE 로 만든 Jira 이슈의 조치결과(api/jira-result.js)를 읽어 보여 준다(읽기 전용)
function renderJiraResult(n) {
  const j = n.jira || {}, r = n.jira_result || {};
  const metaEl = $("npResMeta"), box = $("npResult");
  const same = r.key && r.key === j.key;
  box.value = same ? r.result || "" : "";
  metaEl.classList.toggle("err", !!(same && r.error));
  metaEl.textContent = !j.key ? "연결된 Jira 이슈 없음"
    : r.loading ? `${j.key} 읽는 중…`
    : !same ? j.key
    : r.error ? `${j.key} · ${r.error}`
    : `${j.key}${r.status ? ` · ${r.status}` : ""}${r.result ? ` · ${r.field}` : r.has_field ? ` · ${r.field} 비어 있음` : " · 조치결과 필드 없음"} · ${fmtTime(r.at)}`;
  $("npResLoad").disabled = !j.key || !!r.loading;
  // 조치결과가 비어 있으면 RAG반영을 막는다
  const hasResult = !!(same && (r.result || "").trim());
  $("npFinal").disabled = !hasResult;
  $("npFinal").title = hasResult ? "" : "Jira 조치결과가 있어야 RAG반영을 할 수 있습니다";
  // 거절은 언제나 누를 수 있다(지라등록·조치결과가 없어도 된다)
  $("npReject").disabled = false;
  $("npReject").title = n.rejected_at ? "이미 거절된 이슈입니다 — 누르면 서버에 다시 보냅니다" : "RAG에 넣지 않고 서버에만 저장합니다";
  renderFinalState(n);
}
// RAG반영·거절 결과 한 줄 — 거절은 서버 저장 상태와 다시 보내기를 함께 보여 준다
function renderFinalState(n) {
  const st = $("npFinalSt");
  st.className = "np-st";
  if (n.rejected_at) {
    const rs = n.reject_sync || {};
    st.classList.add("rej");
    st.innerHTML = `거절됨 · ${fmtTime(n.rejected_at)} · ${rs.ok ? "서버 저장됨"
      : rs.sending ? "서버 저장 중…"
      : `서버 저장 대기${rs.error ? ` — ${esc(rs.error)}` : ""} · <button type="button" class="link-btn" id="npRejResend">다시 보내기</button>`}`;
    $("npRejResend")?.addEventListener("click", () => sendRejection(getConv(cur)));
  } else if (n.final_at) {
    st.classList.add("ok");
    st.textContent = `RAG반영됨 · ${fmtTime(n.final_at)}`;
  } else st.textContent = "";
}
async function loadJiraResult(c) {
  const n = c?.note, key = n?.jira?.key;
  if (!key) return;
  n.jira_result = { ...(n.jira_result?.key === key ? n.jira_result : { key }), loading: true, error: "" };
  if (cur === c.id) renderJiraResult(n);
  let out;
  try {
    const r = await fetch("/api/jira-result", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ issue_key: key, site: n.jira.site || "sciamat" }),
    }).catch(() => { throw new Error("Jira 조회 서버에 연결하지 못했습니다"); });
    const d = await r.json().catch(() => ({ error: `Jira 조회 서버 응답 오류(${r.status})` }));
    if (!r.ok || d.error) throw new Error(d.error || `Jira 조회 실패(${r.status})`);
    out = { key, result: d.result || "", field: d.field || "", has_field: !!d.has_field, status: d.status || "", at: d.at || Date.now(), error: "" };
  } catch (err) {
    out = { ...(n.jira_result || {}), key, loading: false, error: err.message, at: Date.now() };
  }
  if (c.note?.jira?.key !== key) return;   // 그 사이 다른 이슈로 바뀌었다
  c.note.jira_result = { ...out, loading: false };
  saveConvs();
  if (cur === c.id) renderJiraResult(c.note);
}
$("npResLoad").onclick = () => loadJiraResult(cur && getConv(cur));
// RAG반영 — 세부 기능은 나중에 정의한다. 지금은 RAG반영 시각만 남겨 NNOTE 단계를 '완료'로 바꾼다
$("npFinal").onclick = () => {
  const c = cur && getConv(cur), n = c?.note;
  if (!n?.jira?.key || n.jira.status !== "done") { toast("먼저 지라등록을 해 주세요"); return; }
  if (!(n.jira_result?.key === n.jira.key && (n.jira_result.result || "").trim())) { toast("조치결과가 없어 RAG반영을 할 수 없습니다"); return; }
  if (n.rejected_at && !confirm("거절된 이슈입니다. 거절을 취소하고 RAG반영을 할까요?")) return;
  n.final_at = Date.now();
  n.final_version = n.version;
  n.final_by = n.committed_by || "";
  delete n.rejected_at; delete n.rejected_by; delete n.rejected_version; delete n.reject_sync;
  saveConvs();
  renderNnote();
  renderHistory();
  renderJiraResult(n);
  toast("RAG반영을 했습니다 · RecOn 단계: 완료");
};
// 거절 — RAG(검색 DB)에는 넣지 않고 서버에 기록만 남긴다. 거절된 이슈는 사이드바 '거절된 이슈'에 모인다
const REJECT_API = `${BASE}/rejections`;
$("npReject").onclick = () => {
  const c = cur && getConv(cur);
  if (!c) { toast("먼저 이슈를 열어 주세요"); return; }
  const n = c.note || (c.note = { version: 0, history: [] });
  if (n.rejected_at) {   // 이미 거절됨 — 서버 저장이 안 됐으면 다시 보낸다
    if (n.reject_sync?.ok) toast("이미 거절된 이슈입니다");
    else { toast("거절 기록을 서버에 다시 보냅니다"); sendRejection(c); }
    return;
  }
  if (!confirm(`'${c.title}' 이슈를 거절할까요?\nRAG에는 넣지 않고 서버에만 저장합니다.${n.final_at ? "\n이미 한 RAG반영 표시는 지워집니다." : ""}`)) return;
  n.rejected_at = Date.now();
  n.rejected_version = n.version;
  n.rejected_by = ui.profileName || n.committed_by || "";
  n.reject_sync = {};
  delete n.final_at; delete n.final_version; delete n.final_by;
  saveConvs();
  renderNnote();
  renderHistory();
  renderJiraResult(n);
  toast("거절했습니다 · '거절된 이슈'에서 볼 수 있습니다");
  sendRejection(c);
};
async function sendRejection(c) {
  const n = c?.note;
  if (!n?.rejected_at) return;
  const at = n.rejected_at;
  n.reject_sync = { sending: true };
  if (cur === c.id) renderFinalState(n);
  let out;
  try {
    const r = await fetch(REJECT_API, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversation_id: c.id, title: c.title, version: n.rejected_version ?? n.version,
        rejected_by: n.rejected_by || "", rejected_at: new Date(at).toISOString(),
        content: n.committed_content || n.content || "",
        jira_key: n.jira?.key || "", jira_result: n.jira_result?.key === n.jira?.key ? n.jira_result.result || "" : "",
        questions: c.turns.map((t) => t.q),
        nnote_refs: convNnoteIds(c),
      }),
    });
    if (r.status === 404 || r.status === 405) throw new Error("거절 저장 서버 준비 전");
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || `서버 오류(${r.status})`);
    out = { ok: true, id: j.id || "", at: Date.now() };
  } catch (err) {
    out = { error: err instanceof TypeError ? "서버에 연결하지 못함" : err.message };
  }
  if (c.note?.rejected_at !== at) return;   // 그 사이 거절을 취소했다
  c.note.reject_sync = out;
  saveConvs();
  if (cur === c.id) renderFinalState(c.note);
  renderHistory();
}
npText.addEventListener("input", renderNoteState);

function saveNoteDraft() {
  const c = cur && getConv(cur);
  if (!c) return;
  const n = c.note || { version: 0, history: [] };
  n.content = npText.value;
  n.status = n.committed_at && n.content === n.committed_content ? "committed" : "draft";
  n.saved_at = Date.now();
  c.note = n;
  saveConvs();
  renderNoteState();
  if (mode === "result") renderResult(c);
}
$("npSave").onclick = saveNoteDraft;

// 반영: 확인 대화상자 → AI 필드 확인(NNOTE 수신 내용 + NOTE)
//   → 빠진 필드가 있으면 팝업 아래 표에 추가 정보를 입력 → "다시 반영" 때마다 다시 맵핑 확인
//   → 모든 필드가 맵핑될 때까지 반복 → 그때 확정 저장(버전 +1, 이전 버전은 이력) → 검색 DB 연동 요청
const commitDlg = $("commitDlg"), missDlg = $("missDlg");
const FIELD_API = "/api/extract-fields";   // 같은 사이트의 서버 함수(api/extract-fields.js) — Claude API 키는 서버에만 있다
let pending = null;   // 진행 중인 반영 { convId, by, content, extras: {필드: 추가 정보} }

$("npCommit").onclick = () => {
  const n = curNote() || {};
  $("commitText").textContent = `반영하면 확정 기록으로 남습니다(${n.version ? `v${n.version} → ` : ""}v${(n.version || 0) + 1}). ` +
    (n.version ? "이전 버전은 반영 이력에 보관됩니다. " : "") +
    "반영 전에 AI가 RecOn 수신 내용과 NOTE를 합쳐 이슈 등록 필드가 모두 채워지는지 확인합니다.";
  $("commitBy").value = ui.profileName || "";
  setBusy(commitDlg, "commitStatus", false, "");
  commitDlg.showModal();
  $("commitBy").focus();
};
for (const dlg of [commitDlg, missDlg]) {
  dlg.addEventListener("click", (e) => {
    if (dlg.dataset.busy) return;
    if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
  });
  dlg.addEventListener("cancel", (e) => { if (dlg.dataset.busy) e.preventDefault(); });   // 확인 중에는 Esc 로 닫지 않는다
}
function setBusy(dlg, statusId, busy, msg, isErr = false) {
  if (busy) dlg.dataset.busy = "1"; else delete dlg.dataset.busy;
  dlg.querySelectorAll("button, input, textarea").forEach((el) => { el.disabled = busy; });
  const st = $(statusId);
  st.textContent = msg;
  st.className = `dlg-status${isErr ? " err" : ""}${busy ? " busy" : ""}`;
}

// 이 대화에 쓰인 NNOTE 수신 항목: 이슈진행에 끌어 놓은 것 + 질문에 넣었던 것
function convNnoteIds(c) {
  return [...new Set([...(c.result_refs || []).filter((r) => r.type === "nn").map((r) => r.id), ...c.turns.flatMap((t) => t.nnote_refs || [])])];
}
// 반영(확정)된 NOTE 에 함께 들어간 NNOTE 수신 항목이면 그 대화(가장 최근 반영)를 돌려준다 — 완료 표시용, 다시 반영은 막지 않는다
function nnDoneConv(id) {
  let best = null;
  for (const c of convs) {
    const n = c.note;
    if (!n?.committed_at) continue;
    if (!(n.nnote_ids || convNnoteIds(c)).includes(id)) continue;
    if (!best || n.committed_at > best.note.committed_at) best = c;
  }
  return best;
}
function convNnoteItems(c) {
  const ids = convNnoteIds(c);
  const edited = (id) => (c.result_refs || []).find((r) => r.type === "nn" && r.id === id && r.text != null)?.text;
  return ids.map(nnGet).filter(Boolean).map((it) => ({
    title: it.title, source_device: it.source_device, model: it.model, received_at: fmtFull(it.received_at), body: edited(it.id) ?? nnBody(it),
  }));
}
// NNOTE 수신 항목 하나에 대응하는 이슈진행 기록(그 항목에서 만든 것 → 그 항목이 반영된 것 순)
const nnResultConv = (id) => convs.find((c) => c.nn_origin === id) || nnDoneConv(id);

// NNOTE 수신 항목의 단계 — 수신(아직 안 엶) → 대기(열어 봤지만 진행을 고르지 않음)
//   → 진행(「이슈진행」·「물어보고 진행하기」를 누름) → 등록(지라등록됨) → 완료(RAG반영)
//   그 항목에서 만든 이슈진행 또는 그 항목이 들어간 대화 중 가장 앞선 단계로 본다
const NN_STAGE = {
  recv: { label: "수신" }, wait: { label: "대기" }, prog: { label: "진행" },
  reg: { label: "등록" }, done: { label: "완료" }, rej: { label: "거절" },
};
const NN_STAGES = ["recv", "wait", "prog", "reg", "done"];
// 단계와 단계마다 들어간 시각·바꾼 사람 — 스테퍼 표시용
// 이 브라우저(localStorage·대화)에서 읽은 단계만 — 서버 저장분과의 합치기·서버로 올리기는 아래에서
function nnLocalStages(it) {
  const m = metaOf(it.id)[it.id] || {};
  const linked = convs.filter((c) => c.nn_origin === it.id || (c.note?.nnote_ids || convNnoteIds(c)).includes(it.id));
  const origin = convs.find((c) => c.nn_origin === it.id);
  const at = {
    recv: { at: it.received_at, by: nnWho(it) },
    wait: m.read_at || it.read_at ? { at: m.read_at || it.read_at } : null,
    prog: m.started_at || origin ? { at: m.started_at || origin.created_at } : null,
    reg: null, done: null,
  };
  for (const c of linked) {
    const n = c.note;
    if (n?.jira?.status === "done" && n.jira.key && (!at.reg || (n.jira.at || 0) > at.reg.at))
      at.reg = { at: n.jira.at || n.committed_at, by: n.committed_by || "", key: n.jira.key };
    if (n?.final_at && (!at.done || n.final_at > at.done.at)) at.done = { at: n.final_at, by: n.final_by || n.committed_by || "" };
    if (n?.rejected_at && (!at.done || n.rejected_at > at.done.at)) at.done = { at: n.rejected_at, by: n.rejected_by || "", rejected: true };
  }
  return at;
}
// 서버(RecOn)에 저장된 단계와 합쳐 단계별로 더 나중 시각을 쓴다 — 기기·브라우저가 달라도 같은 단계가 보이게
function nnStageInfo(it) {
  const at = nnLocalStages(it);
  for (const k of ["prog", "reg", "done"]) {
    const s = it.stage?.[k];
    if (s?.at && (!at[k] || s.at > at[k].at)) at[k] = s;
  }
  // 마지막 단계는 RAG반영(완료) 또는 거절 중 더 나중 것
  const stage = at.done ? (at.done.rejected ? "rej" : "done") : at.reg ? "reg" : at.prog ? "prog" : at.wait ? "wait" : "recv";
  return { stage, at };
}
const nnStage = (it) => nnStageInfo(it).stage;

async function checkFields(p) {
  const c = getConv(p.convId);
  if (!c) throw new Error("대화를 찾을 수 없습니다");
  const r = await fetch(FIELD_API, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note: p.content, nnote: convNnoteItems(c),
                           extra: Object.entries(p.extras).filter(([, v]) => v.trim()).map(([field, value]) => ({ field, value })) }),
  }).catch(() => { throw new Error("필드 확인 서버에 연결하지 못했습니다"); });
  const result = await r.json().catch(() => ({ error: `필드 확인 서버 응답 오류(${r.status})` }));
  if (!r.ok || result.error) throw new Error(result.error || `필드 확인 실패(${r.status})`);
  return result;
}

$("commitForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const by = $("commitBy").value.trim();
  if (!by) { $("commitBy").focus(); return; }
  if (!cur) return;
  pending = { convId: cur, by, content: npText.value, extras: {} };
  setBusy(commitDlg, "commitStatus", true, "AI가 필드를 확인하는 중입니다…");
  let result;
  try { result = await checkFields(pending); }
  catch (err) { setBusy(commitDlg, "commitStatus", false, `${err.message} — 반영하지 않았습니다.`, true); return; }
  setBusy(commitDlg, "commitStatus", false, "");
  commitDlg.close();
  if (result.missing?.length) showMissing(result, true);
  else finishCommit(result.fields);
});

// 빠진 필드 팝업 — 안내 문구 + 빠진 필드별 입력 표
function showMissing(result, first) {
  const prev = pending.extras;
  $("missText").textContent = first
    ? `${result.missing.join(", ")} 필드가 없으니 아래에 추가 정보를 입력해 주세요.`
    : `아직 ${result.missing.join(", ")} 필드가 맵핑되지 않았습니다. 내용을 확인해 다시 입력해 주세요.`;
  $("missRows").innerHTML = result.missing.map((label, i) => `
    <tr>
      <th scope="row"><label for="miss${i}">${esc(label)}</label></th>
      <td><input id="miss${i}" data-field="${esc(label)}" maxlength="500" autocomplete="off" placeholder="${esc(missHint(label))}" value="${esc(prev[label] || "")}"></td>
    </tr>`).join("");
  const found = (result.fields || []).filter((f) => f.value);
  $("missFoundWrap").hidden = !found.length;
  $("missFoundCount").textContent = String(found.length);
  $("missFound").innerHTML = found.map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join("");
  setBusy(missDlg, "missStatus", false, first ? "" : "입력한 내용으로는 위 필드를 맵핑하지 못했습니다.", !first);
  if (!missDlg.open) missDlg.showModal();
  missDlg.querySelector("#missRows input")?.focus();
}
// 입력 예시(자리표시) — 무엇을 적으면 되는지 알 수 있게
function missHint(label) {
  return ({ "Priority": "예: High", "Issue Type": "예: Bug", "Due Date": "예: 2026-12-10", "Country": "예: 한국",
    "Model": "예: 3D-DL", "Serial Number(Assets)": "예: A3D-2211", "Affected Version": "예: 4.2.1",
    "Request Type": "예: 기술지원", "고객사(Company)": "예: 고객사-KR05", "고객사 담당자(Contact)": "예: 김담당" })[label] || "내용을 입력하세요";
}

$("missForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!pending) { missDlg.close(); return; }
  const inputs = [...missDlg.querySelectorAll("#missRows input")];
  inputs.forEach((i) => { pending.extras[i.dataset.field] = i.value.trim(); i.classList.toggle("need", !i.value.trim()); });
  const empty = inputs.find((i) => !i.value.trim());
  if (empty) { setBusy(missDlg, "missStatus", false, "모든 칸을 채워 주세요.", true); empty.focus(); return; }
  setBusy(missDlg, "missStatus", true, "AI가 다시 맵핑을 확인하는 중입니다…");
  let result;
  try { result = await checkFields(pending); }
  catch (err) { setBusy(missDlg, "missStatus", false, `${err.message} — 반영하지 않았습니다.`, true); return; }
  if (result.missing?.length) { showMissing(result, false); return; }
  setBusy(missDlg, "missStatus", false, "");
  missDlg.dataset.done = "1";   // 닫혀도 진행 중 반영을 지우지 않게
  finishCommit(result.fields);
  missDlg.close();
});
$("missRows").addEventListener("input", (e) => { if (e.target.value.trim()) e.target.classList.remove("need"); });
missDlg.addEventListener("close", () => { if (!missDlg.dataset.done) pending = null; delete missDlg.dataset.done; });

// 모든 필드가 맵핑됐을 때만 여기로 온다
function finishCommit(fields) {
  const p = pending;
  pending = null;
  const c = p && getConv(p.convId);
  if (!c) return;
  if (!ui.profileName) { ui.profileName = p.by; saveUi(); renderProfile(); }
  const n = c.note || { version: 0, history: [] };
  if (n.committed_at) {
    n.history = [...(n.history || []), { version: n.version, content: n.committed_content, committed_at: n.committed_at,
                                         committed_by: n.committed_by, fields: n.fields, extra_info: n.extra_info, jira: n.jira }];
  }
  const extra = Object.entries(p.extras).filter(([, v]) => v).map(([field, value]) => ({ field, value }));
  const now = Date.now();
  Object.assign(n, { content: p.content, committed_content: p.content, status: "committed", saved_at: now, fields, extra_info: extra,
                     committed_at: now, committed_by: p.by, version: (n.version || 0) + 1, sync_error: "", nnote_ids: convNnoteIds(c) });
  c.note = n;
  saveConvs();
  renderNnote();   // 반영된 NNOTE 수신 항목에 '완료' 표시
  if (cur === c.id) { renderNoteState(); if (mode === "result") renderResult(c); }
  toast(`모든 필드가 맵핑되어 NOTE를 반영했습니다 · v${n.version}`);
  syncNote(c);
  pushJira(c);
}

// 모든 필드가 맵핑돼 반영되면 연결된 Jira(TCW · 일반요청)에 이슈를 만든다 — 다시 반영하면 같은 이슈를 고친다
const JIRA_API = "/api/create-jira";
async function pushJira(c) {
  const n = c?.note;
  if (!n?.committed_at || !n.fields?.length) return;
  const version = n.version;
  n.jira = { ...(n.jira || {}), status: "sending", error: "" };
  if (cur === c.id) renderNoteState();
  try {
    const r = await fetch(JIRA_API, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: n.fields, note: n.committed_content, title: c.title, site: jiraSite(),
                             issue_key: (n.jira.site || "sciamat") === jiraSite() ? n.jira.key || "" : "" }),
    }).catch(() => { throw new Error("Jira 등록 서버에 연결하지 못했습니다"); });
    const d = await r.json().catch(() => ({ error: `Jira 등록 서버 응답 오류(${r.status})` }));
    if (d.need_login) {   // 이 브라우저에 연결된 Jira 계정이 없다 — 연결 단추를 보여 준다
      if (c.note?.version !== version) return;
      jiraUser = { connected: false };
      c.note.jira = { ...(c.note.jira || {}), status: "login", error: "" };
      saveConvs();
      if (cur === c.id) renderNoteState();
      return;
    }
    if (!r.ok || d.error) throw new Error(d.error || `Jira 등록 실패(${r.status})`);
    if (c.note?.version !== version) return;   // 그 사이 다시 반영됐다
    c.note.jira = { key: d.key, url: d.url, version, status: "done", error: "", at: Date.now(), skipped: d.skipped || [], site: jiraSite() };
    toast(`Jira ${d.key} ${d.updated ? "이슈를 고쳤습니다" : "이슈를 만들었습니다"}`);
    setTimeout(() => loadJiraResult(c), 0);
    renderNnote();   // NNOTE 단계: 등록
  } catch (err) {
    if (c.note?.version !== version) return;
    c.note.jira = { ...(c.note.jira || {}), status: "error", error: err.message };
    toast(`${err.message} — NOTE 반영은 저장됐습니다`);
  }
  saveConvs();
  if (cur === c.id) renderNoteState();
}

// Jira 개인 계정 연결 — 등록하는 이슈는 연결한 사람 이름으로 만들어진다
const JIRA_LOGIN = "/api/jira/login", JIRA_RETRY = "issue-rag-jira-retry";
const JIRA_REASON = {
  config: "Jira 연결 설정이 아직 안 돼 있습니다",
  denied: "Jira 연결을 취소했습니다",
  state: "연결 시간이 지났습니다. 다시 눌러 주세요",
  token: "Jira 연결에 실패했습니다. 다시 눌러 주세요",
  site: "이 Atlassian 계정으로는 sciamat Jira에 들어갈 수 없습니다. 「다른 계정으로」를 눌러 sciamat 계정으로 로그인해 주세요",
  network: "Jira 서버에 연결하지 못했습니다",
};
let jiraUser = null;   // 고른 사이트의 연결 상태 { connected, mode, name, site, available, sites } — 모르면 null
// 연결할 Jira 사이트(설정에서 고름 · 이 브라우저에만 저장)
const JIRA_SITES = { sciamat: "sciamat.atlassian.net", "do-intekplus": "do-intekplus.atlassian.net" };
const jiraSite = () => (JIRA_SITES[ui.jiraSite] ? ui.jiraSite : "sciamat");
async function fetchJiraState(site) {
  try {
    const r = await fetch(`/api/jira/me?site=${encodeURIComponent(site)}`, { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function loadJiraUser() {
  renderSiteSw();   // 확인 전에도 고른 사이트 이름은 바로 보인다
  jiraUser = await fetchJiraState(jiraSite());
  renderJiraChip();
  if (cur) renderNoteState();
  return jiraUser;
}
// 사이드바 아래 「Jira 연결 / Jira 연결완료」 — 누르면 설정
function renderJiraChip() {
  const b = $("jiraChip");
  if (!b) return;
  const on = !!jiraUser?.connected;
  b.classList.toggle("ok", on);
  b.textContent = on ? "Jira 연결완료" : "Jira 연결";
  b.title = on ? `${JIRA_SITES[jiraSite()]} · ${jiraUser.name || ""} — 눌러서 설정` : `${JIRA_SITES[jiraSite()]}에 연결 — 눌러서 설정`;
  renderSiteSw();
}
// 오른쪽 위 — 지금 연결된 Jira 사이트(초록 점 = 연결완료). 눌러서 다른 사이트로 바꾼다
function renderSiteSw() {
  const k = jiraSite(), on = !!jiraUser?.connected;
  $("siteHost").textContent = JIRA_SITES[k];
  $("siteShort").textContent = k;
  $("siteDot").className = `site-dot${on ? " ok" : jiraUser ? " off" : ""}`;
  $("siteBtn").title = `Jira 사이트: ${JIRA_SITES[k]} — ${on ? `연결완료 · ${jiraUser.name || ""}` : jiraUser?.error || "연결 안 됨"} (눌러서 바꾸기)`;
  $("siteBtn").setAttribute("aria-label", $("siteBtn").title);
}
async function openSiteMenu() {
  const m = $("siteMenu"), keys = Object.keys(JIRA_SITES);
  const draw = (states) => {
    m.innerHTML = keys.map((k) => {
      const st = states?.[k];
      const txt = !states ? "확인 중…" : st?.connected ? `연결완료 · ${st.name || ""}` : st?.available ? "개인 계정 연결 필요" : st?.error || "서버에 접속 정보 없음";
      return `<button type="button" role="menuitemradio" aria-checked="${k === jiraSite()}" data-site="${k}">
        <i class="site-dot${st?.connected ? " ok" : states ? " off" : ""}" aria-hidden="true"></i>
        <span class="sm-txt"><b>${esc(JIRA_SITES[k])}</b><small>${esc(txt)}</small></span>${k === jiraSite() ? '<span class="sm-check" aria-hidden="true">✓</span>' : ""}</button>`;
    }).join("") + `<button type="button" role="menuitem" class="sm-set" data-set="1">Jira 설정 열기…</button>`;
  };
  draw(null);
  m.hidden = false;
  $("siteBtn").setAttribute("aria-expanded", "true");
  m.querySelector('[aria-checked="true"]')?.focus();
  const res = await Promise.all(keys.map(fetchJiraState));
  siteStates = Object.fromEntries(keys.map((k, i) => [k, res[i]]));
  if (!m.hidden) { draw(siteStates); m.querySelector('[aria-checked="true"]')?.focus(); }
}
function closeSiteMenu() {
  if ($("siteMenu").hidden) return;
  $("siteMenu").hidden = true;
  $("siteBtn").setAttribute("aria-expanded", "false");
}
$("siteBtn").onclick = (e) => { e.stopPropagation(); $("siteMenu").hidden ? openSiteMenu() : closeSiteMenu(); };
$("siteMenu").addEventListener("click", (e) => {
  e.stopPropagation();
  const b = e.target.closest("button");
  if (!b) return;
  closeSiteMenu();
  if (b.dataset.set) { openSettings(true); return; }
  const k = b.dataset.site;
  if (!k || k === jiraSite()) return;
  ui.jiraSite = k; saveUi();
  toast(`Jira 사이트를 ${JIRA_SITES[k]}로 바꿨습니다`);
  loadJiraUser();
});
document.addEventListener("click", closeSiteMenu);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("siteMenu").hidden) { closeSiteMenu(); $("siteBtn").focus(); } });
// NOTE 패널의 Jira 연결 상태 — 연결됐으면 '연결 완료 · 이름', 아니면 연결 단추
function jiraConnLine() {
  const u = jiraUser, site = JIRA_SITES[jiraSite()];
  if (u?.connected) {
    return `<div class="np-sync np-conn ok">Jira 연결완료 · ${esc(u.name || "내 계정")} <span class="np-jira-note">(${esc(u.site || site)})</span>${u.mode === "oauth" ? ` · <button type="button" class="link-btn" id="npJiraOut">연결 끊기</button>` : ""} · <button type="button" class="link-btn" id="npJiraSet">설정</button></div>`;
  }
  return `<div class="np-sync np-conn"><button type="button" class="link-btn" id="npJiraLogin">Jira 연결</button> <span class="np-jira-note">(${esc(site)})</span>${u?.available ? ` · <button type="button" class="link-btn" id="npJiraSwitch" title="브라우저에 로그인된 Atlassian 계정을 로그아웃하고 다른 계정으로 연결합니다">다른 계정으로</button>` : ""}${u?.error ? ` — ${esc(u.error)}` : ""} · <button type="button" class="link-btn" id="npJiraSet">설정</button></div>`;
}
// 「Jira 연결」 — 개인 계정 연결이 되는 사이트면 Atlassian 로그인으로, 아니면 설정 창(사이트 고르기)
function startJira(convId) {
  if (jiraUser?.available) connectJira(convId);
  else openSettings(true);
}
function connectJira(convId, switchAccount) {
  const url = switchAccount ? `${JIRA_LOGIN}?switch=1` : JIRA_LOGIN;
  try { sessionStorage.setItem(JIRA_RETRY, convId || ""); } catch { /* 저장소를 못 써도 연결은 된다 */ }
  // RecOn 화면 안(iframe)에서는 Atlassian 로그인 화면이 열리지 않는다. 팝업은 Atlassian 을 거치면 opener 가 끊기고
  // 앱 WebView 는 팝업을 못 열어서, 최상위 창을 로그인으로 보냈다가 부모 화면(ret)으로 돌아오게 한다.
  if (window.top !== window) {
    const ok = ["https://recon.intekplus.dev", "https://xnotes.intekplus.dev"];
    let ref = ""; try { ref = new URL(document.referrer).origin; } catch { /* 없음 */ }
    const ret = (ok.includes(ref) ? ref : ok[0]) + "/worksops";
    try { window.top.location.href = location.origin + url + (url.includes("?") ? "&" : "?") + "ret=" + encodeURIComponent(ret); return; }
    catch { window.open(url, "jira-login", "width=640,height=760"); return; }
  }
  location.href = url;
}
async function disconnectJira() {
  await fetch("/api/jira/logout", { method: "POST" }).catch(() => {});
  toast("Jira 연결을 끊었습니다");
  loadJiraUser();
}
function takeJiraRetry() {
  let id = "";
  try { id = sessionStorage.getItem(JIRA_RETRY) || ""; sessionStorage.removeItem(JIRA_RETRY); } catch { /* 무시 */ }
  return id && getConv(id);
}
function afterJiraBack(r) {
  if (!r) return;
  const c = takeJiraRetry();
  if (!r.ok) { toast(JIRA_REASON[r.reason] || JIRA_REASON.token); return; }
  loadJiraUser().then((u) => {
    toast(u?.name ? `${u.name} 계정으로 Jira를 연결했습니다` : "Jira를 연결했습니다");
    if (c?.note?.jira?.status === "login") pushJira(c);   // 연결 전에 막혔던 등록을 이어서 한다
  });
}
window.addEventListener("message", (e) => {   // 새 창에서 연결을 마친 경우
  if (e.origin === location.origin && e.data?.type === "jira-auth") afterJiraBack({ ok: !!e.data.ok, reason: String(e.data.reason || "") });
});

async function syncNote(c) {
  const n = c?.note;
  if (!n?.committed_at) return;
  const version = n.version;
  try {
    const r = await fetch(`${BASE}/notes`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversation_id: c.id, title: c.title, version, content: n.committed_content,
        committed_by: n.committed_by, committed_at: new Date(n.committed_at).toISOString(),
        questions: c.turns.map((t) => t.q), fields: n.fields || [], extra_info: n.extra_info || [],
        evidence_issue_ids: [...new Set(c.turns.flatMap((t) => issueIds(t.a)))],
        nnote_refs: [...new Set(c.turns.flatMap((t) => t.nnote_refs || []))],
      }),
    });
    if (r.status === 404 || r.status === 405) throw new Error("반영 서버 준비 전");
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || `서버 오류(${r.status})`);
    if (n.version === version) { n.synced_version = version; n.sync_error = ""; }
  } catch (err) {
    n.sync_error = err instanceof TypeError ? "서버에 연결하지 못함" : err.message;
  }
  saveConvs();
  if (cur === c.id) renderNoteState();
}

window.addEventListener("beforeunload", (e) => { if (noteDirty()) { e.preventDefault(); e.returnValue = ""; } });

/* ───────── 사용자 프로필(SB-05) ───────── */
function renderProfile() {
  const name = ui.profileName || "";
  $("profName").textContent = name || "이름 설정";
  $("profName").classList.toggle("unset", !name);
  $("profIni").textContent = $("railProf").textContent = name ? name.slice(0, 1) : "?";
}
const setDlg = $("setDlg");
function openSettings(jiraFocus) {
  $("setName").value = ui.profileName || "";
  for (const r of document.querySelectorAll('input[name="jiraSite"]')) r.checked = r.value === jiraSite();
  setDlg.showModal();
  (jiraFocus === true ? document.querySelector('input[name="jiraSite"]:checked') : $("setName"))?.focus();
  refreshSiteStates();
}
$("profSettings").onclick = () => openSettings();
$("jiraChip").onclick = () => openSettings(true);
const setSite = () => document.querySelector('input[name="jiraSite"]:checked')?.value || jiraSite();
// 설정 창 — 사이트마다 연결 상태, 고른 사이트의 「Jira 연결 / Jira 연결완료」
let siteStates = {};
async function refreshSiteStates() {
  const keys = Object.keys(JIRA_SITES);
  for (const k of keys) { const el = $(`siteSt-${k}`); if (el) { el.textContent = "확인 중…"; el.className = "set-site-st"; } }
  const res = await Promise.all(keys.map(fetchJiraState));
  siteStates = Object.fromEntries(keys.map((k, i) => [k, res[i]]));
  for (const k of keys) {
    const st = siteStates[k], el = $(`siteSt-${k}`);
    if (!el) continue;
    el.textContent = st?.connected ? `연결완료 · ${st.name || ""}${st.mode === "token" ? " (공용 계정)" : ""}`
      : st?.available ? "개인 계정 연결 필요" : st?.error ? st.error : "서버에 접속 정보 없음";
    el.className = `set-site-st${st?.connected ? " ok" : ""}`;
  }
  renderSetJira();
}
function renderSetJira() {
  const k = setSite(), st = siteStates[k], b = $("setJiraBtn");
  const on = !!st?.connected;
  b.textContent = on ? "Jira 연결완료" : "Jira 연결";
  b.classList.toggle("ok", on);
  b.disabled = on || (!!st && !st.available);
  $("setJiraHelp").textContent = on ? `반영한 NOTE가 ${JIRA_SITES[k]}의 TCW 프로젝트에 이슈로 만들어집니다.`
    : st?.available ? "「Jira 연결」을 눌러 이 사이트의 내 Atlassian 계정으로 연결하세요."
    : st ? "이 사이트는 서버에 접속 정보가 없어 연결할 수 없습니다." : "";
}
document.querySelectorAll('input[name="jiraSite"]').forEach((r) => r.addEventListener("change", renderSetJira));
$("setJiraBtn").onclick = () => {
  ui.jiraSite = setSite(); saveUi();
  if (siteStates[ui.jiraSite]?.available) { setDlg.close(); connectJira(cur); }
};
setDlg.addEventListener("click", (e) => { if (e.target === setDlg || e.target.closest("[data-close]")) setDlg.close(); });
$("setForm").addEventListener("submit", () => {
  const before = jiraSite();
  ui.profileName = $("setName").value.trim();
  ui.jiraSite = setSite();
  saveUi(); renderProfile();
  toast(before !== jiraSite() ? `설정을 저장했습니다 · Jira: ${JIRA_SITES[jiraSite()]}` : "설정을 저장했습니다");
  loadJiraUser();
});

/* ───────── 사이드바: 질문 히스토리 ───────── */
function convText(c) { return `${c.title}\n${c.turns.map((t) => `${t.q}\n${t.a}`).join("\n")}`; }

// 질문 히스토리에는 질문해서 답변을 받은 대화만 올린다(NNOTE 이슈진행만 만든 기록·답변 전 질문은 제외)
const asked = (c) => c.turns.length > 0;
function renderHistory() {
  renderRejected();
  const all = convs.filter(asked);
  $("qhCount").textContent = all.length ? String(all.length) : "";
  if (!all.length) { qhList.innerHTML = '<li class="sb-state">첫 질문을 시작해 보세요</li>'; return; }
  const list = all.slice().sort((a, b) => b.updated_at - a.updated_at).filter((c) => !term() || hit(convText(c)));
  if (!list.length) { qhList.innerHTML = '<li class="sb-state">검색 결과가 없습니다</li>'; return; }
  qhList.innerHTML = grouped(list, "updated_at").map((g) => `<li class="sb-group" role="presentation">${g.label}</li>` +
    g.list.map((c) => {
      const on = c.id === cur;
      const status = jobs.has(c.id) ? '<span class="sb-spin" role="img" aria-label="답변 생성 중" title="답변 생성 중"></span>'
        : c.unseen ? '<span class="sb-status" title="새 답변이 완료됐어요">완료</span>' : "";
      return `<li class="sb-li qh"><a class="sb-item qh${on ? " active" : ""}" draggable="false" href="?c=${encodeURIComponent(c.id)}&v=${qhMode(c.id)}" data-id="${esc(c.id)}"${on ? ' aria-current="page"' : ""} title="${esc(c.title)}">
        <span class="sb-kind qh" aria-hidden="true">${ICON.qhItem}</span><span class="sb-main"><span class="sb-title">${esc(c.title)}</span></span>${status}</a>
        <button type="button" class="sb-more" data-id="${esc(c.id)}" aria-label="${esc(c.title)} 메뉴" aria-haspopup="menu" aria-expanded="false">${ICON.dots}</button></li>`;
    }).join("")).join("");
}

// 거절된 이슈 — 거절(RAG 미반영, 서버에만 저장)한 이슈진행만 모은다
function renderRejected() {
  const all = convs.filter((c) => c.note?.rejected_at);
  $("rjCount").textContent = all.length ? String(all.length) : "";
  if (!all.length) { rjList.innerHTML = '<li class="sb-state">거절된 이슈가 없습니다</li>'; return; }
  const list = all.map((c) => ({ c, at: c.note.rejected_at })).sort((a, b) => b.at - a.at).filter(({ c }) => !term() || hit(convText(c)));
  if (!list.length) { rjList.innerHTML = '<li class="sb-state">검색 결과가 없습니다</li>'; return; }
  rjList.innerHTML = grouped(list, "at").map((g) => `<li class="sb-group" role="presentation">${g.label}</li>` +
    g.list.map(({ c }) => {
      const on = c.id === cur, n = c.note, rs = n.reject_sync || {};
      const sync = rs.ok ? "서버 저장됨" : rs.sending ? "서버 저장 중" : "서버 저장 대기";
      return `<li class="sb-li"><a class="sb-item rj${on ? " active" : ""}" draggable="false" href="?c=${encodeURIComponent(c.id)}&v=result" data-id="${esc(c.id)}"${on ? ' aria-current="page"' : ""} title="${esc(c.title)} — 거절 · ${sync}">
        <span class="sb-kind rj" aria-hidden="true">${ICON.rjItem}</span><span class="sb-main"><span class="sb-title">${esc(c.title)}</span>
        <span class="sb-sub">${fmtTime(n.rejected_at)}${n.jira?.key ? ` · ${esc(n.jira.key)}` : ""} · ${sync}</span></span></a></li>`;
    }).join("")).join("");
}
rjList.addEventListener("click", (e) => {
  const a = e.target.closest("a.sb-item");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
  e.preventDefault();
  openConv(a.dataset.id, { m: "result" });
});

qhList.addEventListener("click", (e) => {
  const more = e.target.closest(".sb-more");
  if (more) { e.preventDefault(); menuFor === more.dataset.id && !menu.hidden ? closeMenu() : openMenu(more); return; }
  const a = e.target.closest("a.sb-item");
  if (a && suppressClick) { e.preventDefault(); return; }   // 끌어 놓은 직후의 클릭은 무시
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // 새 탭 열기는 그대로 둔다
  e.preventDefault();
  openConv(a.dataset.id, { m: qhMode(a.dataset.id) });   // 누르면 바로 그 질문·답변 내용을 보여 준다
});
// 질문이 있으면 물어보기(질문·답변 내용), 이슈진행으로만 만든 기록이면 이슈진행 화면
function qhMode(id) { const c = getConv(id); return c && !c.turns.length && !jobs.has(id) && c.result_refs?.length ? "result" : "ask"; }

function startRename(id) {
  const c = getConv(id);
  const li = qhList.querySelector(`a[data-id="${CSS.escape(id)}"]`)?.parentElement;
  if (!c || !li) return;
  const input = document.createElement("input");
  input.className = "sb-rename"; input.value = c.title; input.maxLength = 80; input.setAttribute("aria-label", "대화 이름");
  li.replaceChildren(input);
  input.focus(); input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (ok && v && v !== c.title) {
      c.title = v; saveConvs();
      if (cur === id) $("convTitle").textContent = v;
    }
    renderHistory();
    qhList.querySelector(`a[data-id="${CSS.escape(id)}"]`)?.focus();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener("blur", () => finish(true));
}

function deleteConv(id) {
  const c = getConv(id);
  if (!c) return;
  if (!confirm(`'${c.title}' 대화를 삭제할까요?\n삭제한 대화는 되돌릴 수 없습니다.`)) return;
  jobs.get(id)?.controller.abort();
  jobs.delete(id);
  fails.delete(id);
  convs = convs.filter((x) => x.id !== id);
  saveConvs();
  if (cur === id) goHome({ force: true }); else renderHistory();
  toast("대화를 삭제했습니다");
}

// "…" 메뉴(이름 변경·삭제)
const menu = document.createElement("div");
menu.className = "sb-menu"; menu.setAttribute("role", "menu"); menu.hidden = true;
menu.innerHTML = `<button type="button" role="menuitem" data-act="rename">${ICON.pen}이름 변경</button>
  <button type="button" role="menuitem" data-act="result">${ICON.arrow}이슈진행에 추가</button>
  <button type="button" role="menuitem" class="danger" data-act="delete">${ICON.trash}삭제</button>`;
document.body.appendChild(menu);
let menuFor = null, menuBtn = null;
function openMenu(btn) {
  closeMenu();
  menuFor = btn.dataset.id; menuBtn = btn;
  btn.setAttribute("aria-expanded", "true");
  menu.hidden = false;
  const r = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)}px`;
  menu.querySelector("button").focus();
}
function closeMenu(refocus = false) {
  if (menu.hidden) return;
  menu.hidden = true;
  menuBtn?.setAttribute("aria-expanded", "false");
  if (refocus && menuBtn?.isConnected) menuBtn.focus();
  menuFor = null;
}
menu.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const id = menuFor;
  closeMenu();
  if (b.dataset.act === "rename") startRename(id);
  else if (b.dataset.act === "result") { if (!cur) { toast("먼저 대화를 열어 주세요"); return; } addResultRef("qh", id); }
  else deleteConv(id);
});
document.addEventListener("pointerdown", (e) => {
  if (!menu.hidden && !menu.contains(e.target) && !e.target.closest(".sb-more")) closeMenu();
});

/* ───────── 사이드바: NNOTE 수신 정보 ───────── */
// 화면 확인용 합성 수신 데이터 — 실제 장비·고객 정보가 아니다
function demoNnote() {
  const H = 36e5, D = 24 * H, now = Date.now();
  return [
    { id: "NN-2611", source_device: "AOI-L3-02", model: "3D-DL", title: "Grab fail 반복 후 검사 정지", received_at: now - 0.5 * H,
      body: "라인 3 / 2호기에서 생산 중 Grab fail 알람이 10분 사이 6회 발생한 뒤 검사가 정지했습니다.\n- 증상: 카메라 2번 채널에서만 발생, 재시작하면 30분 정도 정상\n- 최근 변경: 지난주 비전 SW 패치 적용\n- 로그: grab timeout 메시지 외 추가 정보 없음" },
    { id: "NN-2610", source_device: "AOI-L1-05", model: "3D-DL", title: "MES 검사 결과 업로드 지연·누락", received_at: now - 2.5 * H,
      body: "MES 응답이 3~5초씩 늦어지면서 검사 결과 업로드가 누락되는 기판이 생깁니다.\n- 영향: 시간당 약 20매 누락\n- MES 서버 측 점검 일정 없음\n- 재전송 버튼으로는 정상 업로드됨" },
    { id: "NN-2604", source_device: "AOI-L2-01", model: "2D-HS", title: "모델 자동 전환 후 일부 검사 파라미터 미반영", received_at: now - D - 3 * H,
      body: "기판 바코드로 모델이 자동 전환됐는데 ROI 오프셋과 조명값 일부가 이전 모델 값으로 남아 있습니다.\n- 전환 직후 첫 10매에서 과검 증가\n- 수동으로 모델을 다시 불러오면 정상" },
    { id: "NN-2598", source_device: "AOI-L4-03", model: "3D-DL", title: "장기 가동 시 비전 프로그램 메모리 증가 후 종료", received_at: now - 3 * D,
      body: "연속 가동 4일째 비전 프로그램 메모리 사용량이 계속 늘다가 응답이 느려지고 종료됐습니다.\n- 재부팅 후 정상\n- 같은 증상이 다른 호기에서도 보고됨" },
    { id: "NN-2591", source_device: "AOI-L1-02", model: "2D-HS", title: "레이저 마킹 2D 코드 인식 실패", received_at: now - 5 * D,
      body: "레이저로 새긴 2D 코드 인식률이 떨어져 MES에 결과가 올라가지 않는 기판이 있습니다.\n- 코드 크기 3mm, 저반사 기판\n- 조명 밝기 조정 후 소폭 개선" },
    { id: "NN-2570", source_device: "AOI-L3-04", model: "3D-DL", title: "검사 영역 확장 후 택트 타임 증가", received_at: now - 12 * D,
      body: "검사 범위를 넓힌 뒤 기판당 택트 타임이 늘어나 시간당 생산량이 목표보다 떨어졌습니다." },
    { id: "NN-2532", source_device: "AOI-L2-06", model: "3D-DL", title: "원격 관제 통신 끊김 시 경고 없음", received_at: now - 40 * D,
      body: "고객 원격 관제 서버와 통신이 끊겨도 설비 화면에 경고가 표시되지 않아, 끊긴 사실을 한참 뒤에야 알았습니다." },
  ];
}
// 올린 사람 표시 — X Notes 가 이름(uploader)을 보내면 그 이름을, 아직 없으면 항목 ID 마다 고정된 역사 인물 이름을 임시로 보여 준다
const HIST_NAMES = ["홍길동", "이순신", "장영실", "유관순", "안중근", "강감찬", "정약용", "김유신", "최무선", "윤봉길", "김정호", "주시경",
  "이성계", "정몽주", "김홍도", "신윤복", "안창호", "정도전", "윤동주", "한용운", "방정환", "장보고", "문익점", "곽재우"];   // 모두 세 글자
function nnWho(it) {
  if (it.uploader) return it.uploader;
  let h = 0;
  for (const ch of String(it.id)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return HIST_NAMES[h % HIST_NAMES.length];
}
function normNn(x) {
  return { id: String(x.id), source_device: x.source_device || "", model: x.model || "", title: x.title || "(제목 없음)",
           body: x.body || "", received_at: +new Date(x.received_at), read_at: x.read_at || null,
           used_in_conversation_id: x.used_in_conversation_id || null, stage: x.stage || null,
           // 올린 사람 — X Notes 가 보내는 이름 필드(uploader 권장, 다른 이름도 받는다). 없으면 표시하지 않는다
           uploader: String(x.uploader || x.uploader_name || x.author || x.author_name || x.created_by || x.user_name || x.writer || "").trim().slice(0, 40) };
}
// NNOTE 데이터 출처 — API 가 정해지면 NNOTE_API 만 채우면 된다(GET /nnote · PATCH /nnote/{id}/read · GET /nnote/stream)
const nnSource = {
  demo: !NNOTE_API,
  async list() {
    if (!NNOTE_API) { await new Promise((r) => setTimeout(r, 300)); return demoNnote(); }
    const r = await fetch(`${NNOTE_API}/nnote`, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    return (Array.isArray(j) ? j : j.items || []).map(normNn);
  },
  markRead(id) {
    if (NNOTE_API) fetch(`${NNOTE_API}/nnote/${encodeURIComponent(id)}/read`, { method: "PATCH", credentials: "include" }).catch(() => {});
  },
  // RecOn 서버에서 지운다 — 서버가 DELETE 를 아직 받지 않으면(CORS·404/405) false, 화면은 이 브라우저에서만 숨긴다
  async remove(id) {
    if (!NNOTE_API) return false;
    try {
      const r = await fetch(`${NNOTE_API}/nnote/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" });
      return r.ok;
    } catch { return false; }
  },
  subscribe(onItem) {
    if (!NNOTE_API || !("EventSource" in window)) return;
    const es = new EventSource(`${NNOTE_API}/nnote/stream`, { withCredentials: true });
    es.onmessage = (e) => { try { onItem(normNn(JSON.parse(e.data))); } catch { /* 형식이 다르면 무시 */ } };
  },
};

let nn = { status: "loading", items: [] };
let nnMeta = readJSON(STORE_NN, {});
// 출장 수신 정보 — 개인 Jira 최근 7일 업무일지(GET /tripnote · PATCH /tripnote/{id}/read). 항목 id 는 "trip-" 머리말, 나머지 동작은 NNOTE 와 같다
const trSource = {
  async list() {
    const r = await fetch(`${NNOTE_API}/tripnote`, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    return ((await r.json()).items || []).map(normNn);
  },
  markRead(id) {
    fetch(`${NNOTE_API}/tripnote/${encodeURIComponent(id)}/read`, { method: "PATCH", credentials: "include" }).catch(() => {});
  },
};
let tr = { status: "loading", items: [] };
let trMeta = readJSON(STORE_TR, {});
const isTr = (id) => String(id).startsWith("trip-");
const metaOf = (id) => (isTr(id) ? trMeta : nnMeta);
// 옆 창에서 편집한 수신 내용(이 브라우저에만 저장, 원문은 그대로) — 없으면 원문
const nnBody = (it) => metaOf(it.id)[it.id]?.body ?? it.body;
const nnGet = (id) => (isTr(id) ? tr : nn).items.find((x) => x.id === id);
const nnRead = (it) => !!(metaOf(it.id)[it.id]?.read_at || it.read_at);
const nnUsed = (it) => metaOf(it.id)[it.id]?.used_in || it.used_in_conversation_id || null;
function nnMark(id, patch) {
  const m = metaOf(id);
  m[id] = { ...(m[id] || {}), ...patch };
  writeJSON(isTr(id) ? STORE_TR : STORE_NN, m);
  renderNnote();
}
function nnSetRead(it) {
  if (nnRead(it)) return;
  nnMark(it.id, { read_at: Date.now() });
  (isTr(it.id) ? trSource : nnSource).markRead(it.id);
}

// 이 브라우저에만 있거나 서버보다 나중인 단계를 RecOn 서버로 올린다(실패는 무시 — 다음 화면 갱신 때 다시 시도)
const nnPushing = new Set();
function nnSyncUp() {
  if (!NNOTE_API) return;
  for (const it of [...nn.items, ...tr.items]) {
    const local = nnLocalStages(it);
    for (const k of ["prog", "reg", "done"]) {
      const s = local[k], tag = `${it.id}:${k}:${s?.at}`;
      if (!s?.at || s.at <= (it.stage?.[k]?.at || 0) || nnPushing.has(tag)) continue;
      nnPushing.add(tag);
      const body = { stage: k === "done" && s.rejected ? "rej" : k, at: s.at, by: s.by || "", ...(s.key ? { key: s.key } : {}) };
      fetch(`${NNOTE_API}/${isTr(it.id) ? "tripnote" : "nnote"}/${encodeURIComponent(it.id)}/stage`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }).then((r) => { if (r.ok) it.stage = { ...(it.stage || {}), [k]: s }; }).catch(() => {}).finally(() => nnPushing.delete(tag));
    }
  }
}

async function loadNnote() {
  nn = { status: "loading", items: [] };
  renderNnote();
  try {
    const items = (await nnSource.list()).filter((it) => !nnMeta[it.id]?.deleted_at);
    nn = { status: "ok", items: items.sort((a, b) => b.received_at - a.received_at) };
    if (cur && mode === "result") renderResult(getConv(cur));
  } catch {
    nn = { status: "error", items: [] };
  }
  renderNnote();
}

async function loadTrip() {
  tr = { status: "loading", items: [] };
  renderNnote();
  try {
    const items = await trSource.list();
    tr = { status: "ok", items: items.sort((a, b) => b.received_at - a.received_at) };
  } catch {
    tr = { status: "error", items: [] };
  }
  renderNnote();
}

const SKEL = '<li class="sb-skel" aria-hidden="true"><i></i><i></i><i></i></li>';
function renderNnote() {
  renderStepper();   // 단계가 바뀌면(열람·진행·등록·완료) 스테퍼도 따라 바꾼다
  $("nnDemo").hidden = !nnSource.demo;
  const unreadNn = nn.items.filter((it) => !nnRead(it)).length, unreadTr = tr.items.filter((it) => !nnRead(it)).length;
  $("nnBadge").textContent = unreadNn ? String(unreadNn) : "";
  $("trBadge").textContent = unreadTr ? String(unreadTr) : "";
  $("railBadge").textContent = unreadNn ? String(unreadNn) : "";
  $("railBadgeTr").textContent = unreadTr ? String(unreadTr) : "";
  renderFeed(nnList, nn, loadNnote, "아직 수신된 정보가 없습니다");
  renderFeed(trList, tr, loadTrip, "최근 일주일 출장 일지가 없습니다");
  nnSyncUp();
}
function renderFeed(list, st, reload, emptyText) {
  if (st.status === "loading") { list.innerHTML = SKEL; return; }
  if (st.status === "error") {
    list.innerHTML = '<li class="sb-state">수신 정보를 불러오지 못했습니다 · <button type="button" class="link-btn">다시 시도</button></li>';
    list.querySelector("button").onclick = reload;
    return;
  }
  if (!st.items.length) { list.innerHTML = `<li class="sb-state">${emptyText}</li>`; return; }
  const items = st.items.filter((it) => !term() || hit(`${it.title}\n${nnBody(it)}\n${it.source_device}\n${it.model}`));
  if (!items.length) { list.innerHTML = '<li class="sb-state">검색 결과가 없습니다</li>'; return; }
  list.innerHTML = grouped(items, "received_at").map((g) => `<li class="sb-group" role="presentation">${g.label}</li>` +
    g.list.map((it) => {
      const read = nnRead(it), used = nnUsed(it);
      const tag = it.model || it.source_device;
      // NNOTE 는 단계(수신·진행·등록·완료) 이모티콘, 출장 일지는 기존 아이콘
      const st = list === nnList ? nnStage(it) : "", S = NN_STAGE[st];
      return `<li class="sb-li"><button type="button" class="sb-item nn${st === "done" ? " done" : ""}${st ? ` st-${st}` : ""}${it.id === nnOpenId ? " active" : ""}" data-id="${esc(it.id)}" title="${esc(it.title)}${S ? ` — 단계: ${S.label}` : ""} — 클릭: 이슈진행·물어보고 진행하기 선택 · 끌어서 놓기">
        ${S ? `<span class="sb-stage st-${st}">${S.label}</span><span class="sr-only">단계, </span>`
            : `<span class="sb-kind nn${read ? "" : " unread"}" aria-hidden="true">${ICON.nnItem}</span>`}
        <span class="sb-main"><span class="sb-title">${read || S ? "" : '<span class="sr-only">읽지 않음, </span>'}${esc(it.title)}</span>
          <span class="sb-sub">${fmtTime(it.received_at)}${it.source_device ? ` · ${esc(it.source_device)}` : ""}${tag && tag !== it.source_device ? ` <span class="sb-tag">${esc(tag)}</span>` : ""}</span></span>
        ${used ? `<span class="sb-used" title="질문에 사용됨">${ICON.used}<span class="sr-only">질문에 사용됨</span></span>` : ""}
        <span class="sb-who" title="올린 사람: ${esc(nnWho(it))}"><span class="sr-only">올린 사람 </span>${esc(nnWho(it))}</span>
        <span class="sb-grip" aria-hidden="true">${ICON.grip}</span>
      </button></li>`;
    }).join("")).join("");
}

// 질문창에 들어가는 형식: [NNOTE · 장비명 · 수신시각] 머리줄 + 본문(머리줄은 근거 추적용). 출장 일지는 [출장 · 출장 제목 · 시각]
const nnHeader = (it) => `[${isTr(it.id) ? "출장" : "RecOn"} · ${it.source_device || (isTr(it.id) ? "출장 미상" : "장비 미상")} · ${fmtFull(it.received_at)}]`;
const nnText = (it) => `${nnHeader(it)}\n${nnBody(it)}`;
const composerRefs = new Map();   // 질문창에 넣은 NNOTE 항목 ID → 머리줄(전송 시 남아 있으면 참조로 기록)
let caret = null;                 // 질문창 마지막 커서 위치(없으면 끝에 넣는다)
q.addEventListener("blur", () => { caret = q.selectionStart; });

function insertNnote(it) {
  const v = q.value;
  const pos = caret == null ? v.length : Math.min(caret, v.length);
  const before = v.slice(0, pos), after = v.slice(pos);
  const sep = before && !before.endsWith("\n") ? "\n" : "";
  const sepAfter = after && !after.startsWith("\n") ? "\n" : "";
  let add = nnText(it);
  const room = QMAX - v.length - sep.length - sepAfter.length;
  let partial = false;
  if (add.length > room) { add = add.slice(0, Math.max(0, room)); partial = true; }
  if (!add) { toast("질문창이 가득 차서 추가하지 못했습니다"); return; }
  q.value = before + sep + add + sepAfter + after;
  const end = (before + sep + add).length;
  q.focus();
  q.setSelectionRange(end, end);
  caret = end;
  autosize();
  updateSend();
  composerRefs.set(it.id, nnHeader(it));
  nnSetRead(it);
  if (partial) toast(`일부만 추가됨 — 질문창은 최대 ${QMAX}자입니다`);
}

// NNOTE 수신 항목을 누르면 옆 창(메인 영역)에 원문과 '이슈진행 / 물어보기' 선택을 보여 준다
function openNnDlg(id) {
  const it = nnGet(id);
  if (!it) return;
  nnOpenId = id;
  $("nnDlgTitle").textContent = it.title;
  $("nnDlgTime").textContent = fmtFull(it.received_at);
  $("nnDlgDevLbl").textContent = isTr(id) ? "출장" : "출처 장비";
  $("nnDlgDev").textContent = [it.source_device, it.model].filter(Boolean).join(" · ") || "-";
  $("nnDlgWho").textContent = nnWho(it);
  $("nnDlgBody").textContent = nnBody(it);
  setNnEditing(false);
  $("nnEdited").hidden = metaOf(id)[id]?.body == null;
  $("nnDlgCopy").textContent = "복사";
  $("nnDelete").hidden = isTr(id);
  // 열린 대화가 있으면 그 대화에, 없으면 새로 만든다
  const c = cur && getConv(cur);
  const rc = nnResultConv(id);
  $("nnDlgResultSub").textContent = rc ? "이 수신 정보의 이슈진행을 열어 내용을 고치고 옆 NOTE에 조치를 적습니다" : "이 수신 정보만 펼친 이슈진행을 만들고 옆 NOTE에 조치를 적습니다";
  $("nnDlgInsertSub").textContent = rc?.turns.length ? `이 수신 정보로 했던 질문 ${rc.turns.length}건을 열어 이어서 질문합니다` : "이 수신 정보를 질문창에 넣어 AI에게 질문합니다";
  const dc = nnDoneConv(id), dn = $("nnDone");
  dn.hidden = !dc;
  if (dc) {
    const S = NN_STAGE[nnStage(it)];
    dn.innerHTML = `<span class="sb-done">${S.label}</span> <a href="?c=${encodeURIComponent(dc.id)}&v=result">${esc(dc.title)}</a>에 반영됨 · v${dc.note.version} · ${fmtFull(dc.note.committed_at)} — 다시 반영할 수 있습니다`;
    dn.querySelector("a").onclick = (e) => { e.preventDefault(); openConv(dc.id, { m: "result" }); };
  }
  const usedId = nnUsed(it), uc = usedId && getConv(usedId), u = $("nnDlgUsed");
  u.hidden = !uc;
  if (uc) {
    u.innerHTML = `질문에 사용됨: <a href="?c=${encodeURIComponent(uc.id)}&v=ask">${esc(uc.title)}</a>`;
    u.querySelector("a").onclick = (e) => { e.preventDefault(); openConv(uc.id, { m: "ask" }); };
  }
  nnSetRead(it);
  renderNnote();
  renderMain();
  window.Attach?.open(id, it.title);   // 로그 · 영상 칸(attach.js)
  closeOverlay();
  $("nnDlgResult").focus({ preventScroll: true });
}
function closeNnView() {
  const id = nnOpenId;
  if (!id) return;
  nnOpenId = null;
  renderNnote();
  renderMain();
  nnList.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
}
$("nnViewClose").onclick = closeNnView;
$("nnDlgResult").onclick = () => {
  if (nnEditing && saveNnEdit() === false) return;
  const id = nnOpenId, it = nnGet(id);
  nnOpenId = null;
  renderNnote();
  if (!it) { renderMain(); return; }
  // 이슈진행에는 누른 NNOTE 내용만 보여 준다(다른 항목이 쌓이지 않게 수신 항목마다 자기 이슈진행 기록을 쓴다)
  let c = nnResultConv(id);
  if (!c) {
    const now = Date.now();
    c = { id: newId(), title: makeTitle(it.title), created_at: now, updated_at: now, turns: [], note: null, result_refs: [], nn_origin: id };
    convs.unshift(c);
  }
  const prev = (c.result_refs || []).find((r) => r.type === "nn" && r.id === id);
  c.result_refs = [{ type: "nn", id, open: true, ...(prev?.text != null ? { text: prev.text } : {}) }];
  if (!c.nn_origin) c.nn_origin = id;
  saveConvs();
  if (c.id === cur) { if (mode !== "result") setMode("result"); else renderMain(); }
  else openConv(c.id, { m: "result" });   // 저장하지 않은 NOTE 가 있으면 먼저 묻는다
  if (cur !== c.id) renderMain();          // 이동을 취소하면 원래 화면으로
  nnSetRead(it);
  nnMark(id, { started_at: metaOf(id)[id]?.started_at || Date.now() });   // NNOTE 단계: 진행
  renderHistory();
};
$("nnDlgInsert").onclick = () => {
  if (nnEditing && saveNnEdit() === false) return;
  const id = nnOpenId, it = nnGet(id);
  nnOpenId = null;
  renderNnote();
  if (!it) { renderMain(); return; }
  // 물어보기도 수신 항목별로 따로 — 다른 항목·이전 대화에 이어 붙이지 않고 이 항목의 기록(이슈진행과 같은 기록)에서 묻는다
  let c = nnResultConv(id);
  if (!c) {
    const now = Date.now();
    c = { id: newId(), title: makeTitle(it.title), created_at: now, updated_at: now, turns: [], note: null, result_refs: [{ type: "nn", id, open: true }], nn_origin: id };
    convs.unshift(c);
    saveConvs();
  }
  if (c.id === cur) { if (mode !== "ask") setMode("ask"); else renderMain(); }
  else openConv(c.id, { m: "ask" });      // 저장하지 않은 NOTE 가 있으면 먼저 묻는다
  if (cur !== c.id) { renderMain(); return; }   // 이동을 취소하면 그대로
  nnSetRead(it);
  nnMark(id, { started_at: metaOf(id)[id]?.started_at || Date.now() });   // NNOTE 단계: 진행
  if (!c.turns.length && !jobs.has(c.id)) {
    // 첫 질문: 이전 대화에서 남은 질문창 내용을 비우고 이 항목만 넣는다
    q.value = ""; composerRefs.clear(); caret = null;
    insertNnote(it);
  } else q.focus();
};
// 옆 창 오른쪽 위 '편집' — 내용을 고쳐 저장(이슈진행·물어보고 진행하기·반영 필드 확인에 고친 내용이 쓰인다)
let nnEditing = false;
function setNnEditing(on) {
  nnEditing = on;
  $("nnEditor").hidden = !on;
  $("nnDlgBody").hidden = on;
  $("nnEdit").disabled = on;
  $("nnEdit").setAttribute("aria-pressed", String(on));
}
function fitNnEdit() { const t = $("nnEditText"); t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; }
$("nnEdit").onclick = () => {
  const it = nnGet(nnOpenId);
  if (!it) return;
  $("nnEditText").value = nnBody(it);
  setNnEditing(true);
  fitNnEdit();
  $("nnEditText").focus();
};
function saveNnEdit() {
  const id = nnOpenId, it = nnGet(id);
  if (!it || !nnEditing) return;
  const v = $("nnEditText").value;
  if (!v.trim()) { toast("내용이 비어 있습니다"); $("nnEditText").focus(); return false; }
  nnMark(id, { body: v === it.body ? undefined : v });
  $("nnDlgBody").textContent = nnBody(it);
  $("nnEdited").hidden = metaOf(id)[id]?.body == null;
  setNnEditing(false);
  toast("RecOn 내용을 저장했습니다");
  return true;
}
$("nnEditSave").onclick = saveNnEdit;
$("nnEditCancel").onclick = () => { setNnEditing(false); $("nnEdit").focus(); };
$("nnEditText").addEventListener("input", fitNnEdit);
$("nnEditText").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNnEdit(); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setNnEditing(false); $("nnEdit").focus(); }
});
$("nnEditRevert").onclick = () => {
  const id = nnOpenId, it = nnGet(id);
  if (!it || !confirm("편집한 내용을 버리고 원문으로 되돌릴까요?")) return;
  nnMark(id, { body: undefined });
  $("nnDlgBody").textContent = it.body;
  $("nnEdited").hidden = true;
  setNnEditing(false);
};
// 옆 창 '삭제' — 목록에서 지운다. RecOn 서버가 삭제를 받으면 서버에서도 지우고, 아니면 이 브라우저에서만 숨긴다
$("nnDelete").onclick = async () => {
  const id = nnOpenId, it = nnGet(id);
  if (!it || isTr(id)) return;
  if (!confirm(`'${it.title}' 수신 정보를 삭제할까요?
목록에서 사라지며 되돌릴 수 없습니다.`)) return;
  $("nnDelete").disabled = true;
  const onServer = await nnSource.remove(id);
  $("nnDelete").disabled = false;
  nnMark(id, { deleted_at: Date.now() });   // 서버가 다시 보내도 이 브라우저에는 나오지 않게
  nn.items = nn.items.filter((x) => x.id !== id);
  setNnEditing(false);
  nnOpenId = null;
  window.Attach?.close?.();
  renderNnote();
  renderMain();
  toast(onServer ? "수신 정보를 삭제했습니다" : "이 브라우저 목록에서 삭제했습니다 · RecOn 서버 삭제는 서버 준비 후 반영");
};
$("nnDlgCopy").onclick = async () => {
  const it = nnGet(nnOpenId);
  if (!it) return;
  try { await navigator.clipboard.writeText(nnText(it)); $("nnDlgCopy").textContent = "복사됨"; } catch { /* 권한 없음 */ }
};

// 클릭 = 팝업, 4px 이상 끌면 드래그(마우스). 터치·키보드는 팝업의 '질문에 넣기'를 쓴다
let drag = null, suppressClick = false;
const ghost = document.createElement("div");
ghost.className = "drag-ghost"; ghost.hidden = true;
document.body.appendChild(ghost);
// 놓을 수 있는 곳(화면에 보이는 것만)
//  - NNOTE 항목 → 질문창(질문에 추가) · NOTE 입력란(인용, NT-07) · 이슈진행 영역(내용 펼쳐 보기)
//  - 질문 히스토리 항목 → 이슈진행 영역(그 대화의 질문·답변·반영 NOTE 펼쳐 보기)
const rvEl = $("resultView");
const inside = (el, e) => { const r = el.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
const visible = (el) => el.offsetParent !== null && el.getBoundingClientRect().width > 0;
function dropTargets(kind) {
  const list = [];
  if (kind === "nn" && visible(composer)) list.push({ el: composer, put: (id) => { const it = nnGet(id); if (it) insertNnote(it); } });
  if (kind === "nn" && !np.hidden && visible(npText)) list.push({ el: npText, put: (id) => { const it = nnGet(id); if (it) insertNnoteIntoNote(it); } });
  if (!rvEl.hidden && visible(rvEl)) list.push({ el: rvEl, put: (id) => addResultRef(kind, id) });
  return list;
}
function endDrag() {
  ghost.hidden = true;
  [composer, npText, rvEl].forEach((el) => el.classList.remove("drop-ready", "drop-over"));
  document.body.classList.remove("dragging");
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
}
function dragStart(kind, e) {
  const btn = e.target.closest(kind === "nn" ? ".sb-item.nn" : "a.sb-item.qh");
  if (!btn || e.button !== 0 || e.pointerType !== "mouse") return;
  drag = { kind, id: btn.dataset.id, x: e.clientX, y: e.clientY, started: false, btn, pid: e.pointerId };
}
[nnList, trList].forEach((l) => l.addEventListener("pointerdown", (e) => dragStart("nn", e)));
qhList.addEventListener("pointerdown", (e) => { if (!e.target.closest(".sb-more")) dragStart("qh", e); });
qhList.addEventListener("dragstart", (e) => e.preventDefault());   // 링크의 브라우저 기본 끌기 대신 위 방식으로
window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    const label = drag.kind === "nn" ? nnGet(drag.id)?.title : getConv(drag.id)?.title;
    if (!label) { drag = null; return; }
    drag.targets = dropTargets(drag.kind);
    if (!drag.targets.length) { drag = null; return; }   // 놓을 곳이 없으면 평소 클릭처럼 둔다
    drag.started = true;
    try { drag.btn.setPointerCapture(drag.pid); } catch { /* 무시 */ }
    ghost.textContent = label;
    ghost.hidden = false;
    drag.targets.forEach((t) => t.el.classList.add("drop-ready"));
    document.body.classList.add("dragging");
  }
  ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 10}px)`;
  drag.targets.forEach((t) => t.el.classList.toggle("drop-over", inside(t.el, e)));
});
window.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.started) return;   // 4px 미만 → 클릭
  endDrag();
  const t = d.targets.find((x) => inside(x.el, e));   // 놓을 곳 밖이면 아무 변화 없음
  if (t) t.put(d.id);
});
// NOTE 입력란 인용 — 커서 위치(없으면 끝)에 줄바꿈 후 넣는다
let npCaret = null;
npText.addEventListener("blur", () => { npCaret = npText.selectionStart; });
function insertNnoteIntoNote(it) {
  const v = npText.value;
  const pos = npCaret == null ? v.length : Math.min(npCaret, v.length);
  const before = v.slice(0, pos), after = v.slice(pos);
  const sep = before && !before.endsWith("\n") ? "\n" : "";
  const sepAfter = after && !after.startsWith("\n") ? "\n" : "";
  let add = nnText(it);
  const room = npText.maxLength - v.length - sep.length - sepAfter.length;
  if (add.length > room) { add = add.slice(0, Math.max(0, room)); toast("일부만 추가됨 — NOTE 최대 길이를 넘었습니다"); }
  if (!add) return;
  npText.value = before + sep + add + sepAfter + after;
  const end = (before + sep + add).length;
  npText.focus();
  npText.setSelectionRange(end, end);
  npCaret = end;
  nnSetRead(it);
  renderNoteState();
}
window.addEventListener("pointercancel", () => { if (drag?.started) endDrag(); drag = null; });
[nnList, trList].forEach((l) => l.addEventListener("click", (e) => {
  const btn = e.target.closest(".sb-item.nn");
  if (!btn || suppressClick) return;
  openNnDlg(btn.dataset.id);
}));

/* ───────── 사이드바 공통: 접기·섹션·검색·키보드 ───────── */
let ui = Object.assign({ collapsed: false, nnClosed: false, trClosed: false, qhClosed: false }, readJSON(STORE_UI, {}));
const saveUi = () => writeJSON(STORE_UI, ui);
const mqNarrow = window.matchMedia("(max-width: 1023px)");
let overlayOpen = false;
function applySb() {
  const narrow = mqNarrow.matches;
  if (!narrow) overlayOpen = false;
  document.body.classList.toggle("sb-collapsed", narrow ? !overlayOpen : !!ui.collapsed);
  document.body.classList.toggle("sb-overlay", narrow && overlayOpen);
  $("sbScrim").hidden = !(narrow && overlayOpen);
}
function expandSb() { if (mqNarrow.matches) overlayOpen = true; else { ui.collapsed = false; saveUi(); } applySb(); }
function collapseSb() { if (mqNarrow.matches) overlayOpen = false; else { ui.collapsed = true; saveUi(); } applySb(); }
function closeOverlay() { if (overlayOpen) { overlayOpen = false; applySb(); } }
$("sbCollapse").onclick = collapseSb;
$("menuBtn").onclick = expandSb;
$("sbScrim").onclick = collapseSb;
mqNarrow.addEventListener("change", applySb);

function applySections() {
  [["secNn", "nnClosed"], ["secTr", "trClosed"], ["secQh", "qhClosed"], ["secRj", "rjClosed"]].forEach(([id, k]) => {
    const s = $(id);
    s.classList.toggle("closed", !!ui[k]);
    s.querySelector(".sb-sec-head").setAttribute("aria-expanded", String(!ui[k]));
  });
}
$("secNn").querySelector(".sb-sec-head").onclick = () => { ui.nnClosed = !ui.nnClosed; saveUi(); applySections(); };
$("secTr").querySelector(".sb-sec-head").onclick = () => { ui.trClosed = !ui.trClosed; saveUi(); applySections(); };
$("secQh").querySelector(".sb-sec-head").onclick = () => { ui.qhClosed = !ui.qhClosed; saveUi(); applySections(); };
$("secRj").querySelector(".sb-sec-head").onclick = () => { ui.rjClosed = !ui.rjClosed; saveUi(); applySections(); };

document.querySelector(".sb-rail").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rail]");
  if (!b) return;
  const a = b.dataset.rail;
  if (a === "new") { goHome(); return; }
  if (a === "settings") { openSettings(); return; }
  expandSb();
  if (a === "search") search.focus();
  if (a === "nn" || a === "tr" || a === "qh" || a === "rj") {
    ui[`${a}Closed`] = false; saveUi(); applySections();
    ({ nn: nnList, tr: trList, qh: qhList, rj: rjList })[a].querySelector(".sb-item")?.focus();
  }
});
$("newChat").onclick = () => goHome();
$("brandLink").onclick = (e) => { e.preventDefault(); goHome(); };
search.addEventListener("input", () => { renderNnote(); renderHistory(); });

// 리스트: 위/아래 방향키로 이동, Enter = 클릭
[nnList, trList, qhList, rjList].forEach((list) => list.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const items = [...list.querySelectorAll(".sb-item")];
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
}));

/* ───────── 질문창 ───────── */
// 첫 화면 추천 질문 카드
SUGGESTIONS.forEach((s) => {
  const c = document.createElement("button");
  c.type = "button";
  c.className = "card";
  c.setAttribute("role", "listitem");
  c.innerHTML = `<span class="cat"><i style="background:${s.color}"></i>${esc(s.cat)}</span><span class="txt">${esc(s.q)}</span>`;
  c.onclick = () => ask(s.q);
  $("suggest").appendChild(c);
});

// 입력창: 내용만큼 늘어나고, Enter 보내기 · Shift+Enter 줄바꿈(한글 조합 중 Enter 는 무시)
function autosize() { q.style.height = "auto"; q.style.height = Math.min(q.scrollHeight, 200) + "px"; }
function updateSend() {
  const b = curBusy();
  if (send.classList.contains("stop") !== b) {
    send.innerHTML = b ? ICON.stop : ICON.send;
    send.setAttribute("aria-label", b ? "중지" : "보내기");
    send.classList.toggle("stop", b);
  }
  send.disabled = !b && !q.value.trim();
}
q.addEventListener("input", () => { autosize(); updateSend(); });
q.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); composer.requestSubmit(); }
});
composer.onsubmit = (e) => {
  e.preventDefault();
  if (curBusy()) { jobs.get(cur).controller.abort(); return; }   // 진행 중이면 보내기 버튼이 중지 버튼이다
  const text = q.value;
  if (!text.trim()) return;
  const refs = [...composerRefs].filter(([, h]) => text.includes(h)).map(([id]) => id);
  composerRefs.clear();
  q.value = "";
  caret = null;
  autosize();
  ask(text, refs);
};

// 단축키: '/' 입력창으로 · Esc 드래그 취소 → 메뉴 닫기 → 검색 지우기 → 사이드바 서랍 닫기 → 답변 중지
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drag?.started) { e.preventDefault(); drag = null; endDrag(); return; }
  if (!menu.hidden) {
    const items = [...menu.querySelectorAll("button")];
    if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    }
    return;
  }
  if (e.key === "Escape" && nnOpenId && !commitDlg.open && !setDlg.open && !missDlg.open && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { closeNnView(); return; }
  if (commitDlg.open || setDlg.open || missDlg.open) return;   // 팝업은 Esc 로 스스로 닫힌다
  if (e.key === "Escape" && npOverlay) { npOverlay = false; applyNotePanel(); return; }
  if (e.key === "Escape" && document.activeElement === search && search.value) {
    search.value = ""; renderNnote(); renderHistory(); return;
  }
  if (e.key === "Escape" && overlayOpen) { collapseSb(); return; }
  if (e.key === "/" && document.activeElement !== q && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); }
  if (e.key === "Escape" && curBusy()) jobs.get(cur).controller.abort();
});

// 뒤로·앞으로 가기: URL 의 대화 ID 를 따라간다
const urlState = () => { const p = new URLSearchParams(location.search); const v = p.get("v"); return { id: p.get("c"), m: v === "ask" || v === "result" ? v : null }; };
window.addEventListener("popstate", () => {
  const { id, m } = urlState();
  if (id && id === cur) { mode = m; renderMain(); return; }   // 같은 대화 안에서 화면만 바뀜(NOTE 유지)
  if (!confirmLeave()) { setUrl(cur, mode); return; }        // 머무르기로 하면 주소를 되돌린다
  if (id && getConv(id)) openConv(id, { push: false, m, force: true }); else goHome({ push: false, force: true });
});

/* ───────── 시작 ───────── */
applySections();
applySb();
renderHistory();
renderProfile();
const start = urlState();
if (start.id && getConv(start.id)) openConv(start.id, { push: false, m: start.m, force: true });
else { if (start.id) setUrl(null, null, true); renderMain(); }
const startNn = new URLSearchParams(location.search).get("nn");
if (startNn) {
  const p = new URLSearchParams(location.search);
  p.delete("nn");
  history.replaceState(null, "", location.pathname + (p.toString() ? `?${p}` : ""));
}
loadNnote().then(() => {   // 동영상 목록의 「ARGO에서 열기」: ./?nn=항목ID
  if (!startNn) return;
  if (nnGet(startNn)) openNnDlg(startNn); else toast("이 수신 정보를 목록에서 찾지 못했습니다");
});
if (JIRA_BACK && !(window.opener && window.opener !== window)) afterJiraBack(JIRA_BACK); else loadJiraUser();
// loadTrip();   // 출장 수신 정보: 당분간 쓰지 않음(index.html 의 secTr·rail-tr 도 hidden)
nnSource.subscribe((it) => {   // NN-08: 새 수신을 새로고침 없이 맨 위에
  if (nn.items.some((x) => x.id === it.id) || nnMeta[it.id]?.deleted_at) return;
  nn.items.unshift(it);
  renderNnote();
});
q.focus();
