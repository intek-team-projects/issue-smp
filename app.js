// 질문은 데모 API 로 보낸다. 키·토큰은 이 화면에 없다(서버가 가진다).
const BASE = "https://issue.intekplus.dev/demo/api";
// NNOTE 수신 API — 수신 방식(Push 웹훅/Pull 폴링)과 페이로드는 PRD 8장 미결 사항이다.
// 비어 있으면 화면 확인용 데모 수신 데이터(합성)를 보여 준다. 주소를 넣으면 vercel.json 의 connect-src 에도 추가해야 한다.
const NNOTE_API = "https://xnotes.intekplus.dev";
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
const thread = $("thread"), q = $("q"), send = $("send"), welcome = $("welcome"), composer = $("f");
const nnList = $("nnList"), trList = $("trList"), qhList = $("qhList"), search = $("sbSearch"), nnDlg = $("nnDlg");

const ICON = {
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
  const t = text.replace(/^\[NNOTE[^\]]*\]\s*/gm, "").replace(/\s+/g, " ").trim() || "NNOTE 수신 정보 질문";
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
  return list.filter((c) => c && c.id && Array.isArray(c.turns));
}
let convs = loadConvs();
function saveConvs() {
  convs.sort((a, b) => b.updated_at - a.updated_at);
  writeJSON(STORE_CONV, convs.slice(0, MAX_CONVS).map((c) => ({
    id: c.id, title: c.title, created_at: c.created_at, updated_at: c.updated_at, unseen: !!c.unseen, turns: c.turns.slice(-MAX_TURNS),
  })));
}
const getConv = (id) => convs.find((c) => c.id === id);
let cur = null;                // 메인에 열린 대화 ID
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

function showConversation(on) { welcome.hidden = on; }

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
    <span class="meta-text">${used ? esc(used) + " · " : ""}${turn.seconds}초</span>`;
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
  body.appendChild(noteBox(conv, turn));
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

/* ───────── 조치 노트 — 현장 조치 내용을 이 현상의 대책으로 벡터 DB 에 반영 ───────── */
// 벡터 DB 쓰기는 서버(POST /notes)가 맡는다 — 이 공개 화면에는 DB 주소·키가 없다(docs/notes-api.md)
const NOTE_RESULTS = ["해결", "임시 조치", "미해결"];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const issueIds = (s) => [...new Set(s.match(/ISS-\d{3,5}/g) || [])];
const symptomOf = (qText) => qText.replace(/^\[NNOTE[^\]]*\]\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 300);
function noteStatus(n) {
  if (!n) return "";
  if (n.submitted_at && n.submitted_at >= (n.saved_at || 0)) return `반영됨 · ${fmtTime(n.submitted_at)}`;
  if (n.saved_at) return `임시 저장 · ${fmtTime(n.saved_at)}`;
  return "";
}
let noteSeq = 0;
function noteBox(conv, turn) {
  const k = `nt${++noteSeq}`;
  const box = document.createElement("div");
  box.className = "note";
  box.innerHTML = `
    <button type="button" class="note-toggle" aria-expanded="false" aria-controls="${k}">${ICON.pen}<span>조치 노트</span><span class="note-st"></span></button>
    <form class="note-form" id="${k}" hidden>
      <div class="note-row"><label for="${k}s">현상</label><input id="${k}s" name="symptom" maxlength="300" required></div>
      <div class="note-grid">
        <div class="note-row"><label for="${k}d">조치일</label><input id="${k}d" name="date" type="date" required></div>
        <div class="note-row"><span class="note-lbl" id="${k}r">결과</span>
          <div class="fb-cats" role="radiogroup" aria-labelledby="${k}r">${NOTE_RESULTS.map((r) =>
            `<button type="button" class="fb-cat" role="radio" aria-checked="false" data-v="${r}">${r}</button>`).join("")}</div></div>
      </div>
      <div class="note-row"><label for="${k}a">조치 내용</label>
        <textarea id="${k}a" name="action" rows="4" maxlength="2000" placeholder="현장에서 실제로 한 조치를 적어 주세요 (예: 카메라 2번 케이블 교체, grab timeout 500→800ms 변경 후 4시간 재발 없음)"></textarea></div>
      <div class="note-ids"></div>
      <p class="note-warn">토큰·비밀번호·고객 개인정보는 적지 마세요. 반영하면 이 현상의 대응 대책으로 검색 DB에 등록되어 다음 답변의 근거로 쓰입니다.</p>
      <div class="note-actions">
        <span class="note-msg" role="status"></span>
        <button type="button" class="btn" data-act="save">임시 저장</button>
        <button type="submit" class="btn primary">반영</button>
      </div>
    </form>`;
  const toggle = box.querySelector(".note-toggle"), form = box.querySelector("form"), st = box.querySelector(".note-st");
  const msg = box.querySelector(".note-msg"), f = form.elements;
  const n = turn.note || {};
  let result = n.result || "해결";
  f.symptom.value = n.symptom ?? symptomOf(turn.q);
  f.date.value = n.action_date || todayStr();
  f.action.value = n.action || "";
  const ids = issueIds(turn.a);
  box.querySelector(".note-ids").innerHTML = ids.length ? `근거 이슈 <span>${ids.map(esc).join(", ")}</span>` : "";
  const setResult = (v) => { result = v; form.querySelectorAll(".fb-cat").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v))); };
  setResult(result);
  form.querySelectorAll(".fb-cat").forEach((b) => { b.onclick = () => setResult(b.dataset.v); });
  const showSt = () => { st.textContent = noteStatus(turn.note); };
  showSt();
  toggle.onclick = () => {
    const open = form.hidden;
    form.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) f.action.focus();
  };
  const collect = () => ({
    id: turn.note?.id || newId(), symptom: f.symptom.value.trim(), action_date: f.date.value, result, action: f.action.value.trim(),
    saved_at: Date.now(), submitted_at: turn.note?.submitted_at || null,
  });
  const saveDraft = () => { turn.note = collect(); saveConvs(); showSt(); };
  form.querySelector('[data-act="save"]').onclick = () => { saveDraft(); msg.textContent = "임시 저장했습니다"; msg.className = "note-msg"; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!f.action.value.trim()) { msg.textContent = "조치 내용을 적어 주세요"; msg.className = "note-msg err"; f.action.focus(); return; }
    if (!f.symptom.value.trim()) { msg.textContent = "현상을 적어 주세요"; msg.className = "note-msg err"; f.symptom.focus(); return; }
    saveDraft();   // 반영이 실패해도 적은 내용은 남는다
    const note = turn.note;
    const btns = form.querySelectorAll("button");
    btns.forEach((b) => { b.disabled = true; });
    msg.textContent = "반영 중…"; msg.className = "note-msg";
    try {
      const r = await fetch(`${BASE}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note_id: note.id, conversation_id: conv.id,
          symptom: note.symptom, action: note.action, result: note.result, action_date: note.action_date,
          question: turn.q, answer: turn.a.slice(0, 8000), evidence_issue_ids: ids, nnote_refs: turn.nnote_refs || [],
        }),
      });
      if (r.status === 404 || r.status === 405) throw Object.assign(new Error("반영 서버가 아직 준비되지 않았습니다. 임시 저장해 두었어요."), { soft: true });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || `반영하지 못했습니다(${r.status}). 임시 저장해 두었어요.`);
      note.submitted_at = Date.now();
      note.saved_at = note.submitted_at;
      saveConvs();
      showSt();
      msg.textContent = "반영했습니다 — 이 현상의 대응 대책으로 등록됐어요"; msg.className = "note-msg ok";
      toast("조치 노트를 반영했습니다");
    } catch (err) {
      msg.textContent = err instanceof TypeError ? "서버에 연결하지 못했습니다. 임시 저장해 두었어요." : err.message;
      msg.className = "note-msg err";
    } finally {
      btns.forEach((b) => { b.disabled = false; });
    }
  };
  return box;
}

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

/* ───────── 메인 영역: 대화 열기·복원 ───────── */
function setUrl(id, replace = false) {
  const u = new URL(location.href);
  if (id) u.searchParams.set("c", id); else u.searchParams.delete("c");
  window.history[replace ? "replaceState" : "pushState"]({ c: id || null }, "", u);
}

function renderMain() {
  const c = cur && getConv(cur);
  thread.innerHTML = "";
  showConversation(!!c);
  $("convTitle").textContent = c ? c.title : "";
  if (c) {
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

function openConv(id, { push = true } = {}) {
  const c = getConv(id);
  if (!c) { goHome({ push }); return; }
  cur = id;
  if (c.unseen) { c.unseen = false; saveConvs(); }
  if (push && new URLSearchParams(location.search).get("c") !== id) setUrl(id);
  renderMain();
  renderHistory();
  closeOverlay();
}

function goHome({ push = true } = {}) {
  cur = null;
  if (push && location.search) setUrl(null);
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
  if (c && jobs.has(c.id)) return;
  if (!c) {
    const now = Date.now();
    c = { id: newId(), title: makeTitle(text), created_at: now, updated_at: now, turns: [] };
    convs.unshift(c);
    cur = c.id;
    setUrl(c.id);
    thread.innerHTML = "";
  }
  const convId = c.id;
  fails.delete(convId);
  thread.querySelectorAll("[data-transient]").forEach((n) => n.remove());
  c.updated_at = Date.now();   // 이어서 질문하면 리스트 최상단으로
  saveConvs();
  const job = { q: text, t0: Date.now(), controller: new AbortController() };
  jobs.set(convId, job);
  showConversation(true);
  $("convTitle").textContent = c.title;
  addUser(text);
  addBot(job.t0).closest(".turn-bot").scrollIntoView({ behavior: "smooth", block: "end" });
  renderHistory();
  updateSend();
  const signal = job.controller.signal;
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
    if (cur !== convId) cc.unseen = true; // 다른 대화를 보는 중이면 완료 표시를 남긴다
    saveConvs();
    refs.forEach((id) => nnMark(id, { used_in: convId }));
    if (cur === convId) {
      const body = thread.querySelector(".loading")?.closest(".bot-body");
      if (body) showAnswer(body, cc, turn);
    } else {
      toast(`'${cc.title}' 답변이 완료됐어요`);
    }
  } catch (e) {
    jobs.delete(convId);
    if (!getConv(convId)) return;
    const stopped = e.name === "AbortError";
    const msg = stopped ? "" : (e instanceof TypeError ? "서버에 연결하지 못했습니다. 네트워크를 확인해 주세요." : e.message);
    fails.set(convId, { q: text, msg, stopped });
    if (cur === convId) {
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
    if (cur === convId) q.focus();
  }
}

/* ───────── 사이드바: 질문 히스토리 ───────── */
function convText(c) { return `${c.title}\n${c.turns.map((t) => `${t.q}\n${t.a}`).join("\n")}`; }

function renderHistory() {
  if (!convs.length) { qhList.innerHTML = '<li class="sb-state">첫 질문을 시작해 보세요</li>'; return; }
  const list = convs.slice().sort((a, b) => b.updated_at - a.updated_at).filter((c) => !term() || hit(convText(c)));
  if (!list.length) { qhList.innerHTML = '<li class="sb-state">검색 결과가 없습니다</li>'; return; }
  qhList.innerHTML = grouped(list, "updated_at").map((g) => `<li class="sb-group" role="presentation">${g.label}</li>` +
    g.list.map((c) => {
      const on = c.id === cur;
      const status = jobs.has(c.id) ? '<span class="sb-spin" role="img" aria-label="답변 생성 중" title="답변 생성 중"></span>'
        : c.unseen ? '<span class="sb-status" title="새 답변이 완료됐어요">완료</span>' : "";
      return `<li class="sb-li qh"><a class="sb-item qh${on ? " active" : ""}" href="?c=${encodeURIComponent(c.id)}" data-id="${esc(c.id)}"${on ? ' aria-current="page"' : ""} title="${esc(c.title)}">
        <span class="sb-main"><span class="sb-title">${esc(c.title)}</span></span>${status}</a>
        <button type="button" class="sb-more" data-id="${esc(c.id)}" aria-label="${esc(c.title)} 메뉴" aria-haspopup="menu" aria-expanded="false">${ICON.dots}</button></li>`;
    }).join("")).join("");
}

qhList.addEventListener("click", (e) => {
  const more = e.target.closest(".sb-more");
  if (more) { e.preventDefault(); menuFor === more.dataset.id && !menu.hidden ? closeMenu() : openMenu(more); return; }
  const a = e.target.closest("a.sb-item");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // 새 탭 열기는 그대로 둔다
  e.preventDefault();
  openConv(a.dataset.id);
});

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
  if (cur === id) goHome(); else renderHistory();
  toast("대화를 삭제했습니다");
}

// "…" 메뉴(이름 변경·삭제)
const menu = document.createElement("div");
menu.className = "sb-menu"; menu.setAttribute("role", "menu"); menu.hidden = true;
menu.innerHTML = `<button type="button" role="menuitem" data-act="rename">${ICON.pen}이름 변경</button>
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
  if (b.dataset.act === "rename") startRename(id); else deleteConv(id);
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
function normNn(x) {
  return { id: String(x.id), source_device: x.source_device || "", model: x.model || "", title: x.title || "(제목 없음)",
           body: x.body || "", received_at: +new Date(x.received_at), read_at: x.read_at || null,
           used_in_conversation_id: x.used_in_conversation_id || null };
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
  subscribe(onItem) {
    if (!NNOTE_API || !("EventSource" in window)) return;
    const es = new EventSource(`${NNOTE_API}/nnote/stream`, { withCredentials: true });
    es.onmessage = (e) => { try { onItem(normNn(JSON.parse(e.data))); } catch { /* 형식이 다르면 무시 */ } };
  },
};

let nn = { status: "loading", items: [] };
let nnMeta = readJSON(STORE_NN, {});
let nnOpenId = null;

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

async function loadNnote() {
  nn = { status: "loading", items: [] };
  renderNnote();
  try {
    const items = await nnSource.list();
    nn = { status: "ok", items: items.sort((a, b) => b.received_at - a.received_at) };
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
  $("nnDemo").hidden = !nnSource.demo;
  const unreadNn = nn.items.filter((it) => !nnRead(it)).length, unreadTr = tr.items.filter((it) => !nnRead(it)).length;
  $("nnBadge").textContent = unreadNn ? String(unreadNn) : "";
  $("trBadge").textContent = unreadTr ? String(unreadTr) : "";
  $("railBadge").textContent = unreadNn ? String(unreadNn) : "";
  $("railBadgeTr").textContent = unreadTr ? String(unreadTr) : "";
  renderFeed(nnList, nn, loadNnote, "아직 수신된 정보가 없습니다");
  renderFeed(trList, tr, loadTrip, "최근 일주일 출장 일지가 없습니다");
}
function renderFeed(list, st, reload, emptyText) {
  if (st.status === "loading") { list.innerHTML = SKEL; return; }
  if (st.status === "error") {
    list.innerHTML = '<li class="sb-state">수신 정보를 불러오지 못했습니다 · <button type="button" class="link-btn">다시 시도</button></li>';
    list.querySelector("button").onclick = reload;
    return;
  }
  if (!st.items.length) { list.innerHTML = `<li class="sb-state">${emptyText}</li>`; return; }
  const items = st.items.filter((it) => !term() || hit(`${it.title}\n${it.body}\n${it.source_device}\n${it.model}`));
  if (!items.length) { list.innerHTML = '<li class="sb-state">검색 결과가 없습니다</li>'; return; }
  list.innerHTML = grouped(items, "received_at").map((g) => `<li class="sb-group" role="presentation">${g.label}</li>` +
    g.list.map((it) => {
      const read = nnRead(it), used = nnUsed(it);
      const tag = it.model || it.source_device;
      return `<li class="sb-li"><button type="button" class="sb-item nn${it.id === nnOpenId ? " active" : ""}" data-id="${esc(it.id)}" title="${esc(it.title)} — 클릭: 원문 보기 · 끌어서 질문창에 놓기">
        <span class="sb-dot${read ? " off" : ""}" aria-hidden="true"></span>
        <span class="sb-main"><span class="sb-title">${read ? "" : '<span class="sr-only">읽지 않음, </span>'}${esc(it.title)}</span>
          <span class="sb-sub">${fmtTime(it.received_at)}${it.source_device ? ` · ${esc(it.source_device)}` : ""}${tag && tag !== it.source_device ? ` <span class="sb-tag">${esc(tag)}</span>` : ""}</span></span>
        ${used ? `<span class="sb-used" title="질문에 사용됨">${ICON.used}<span class="sr-only">질문에 사용됨</span></span>` : ""}
        <span class="sb-grip" aria-hidden="true">${ICON.grip}</span>
      </button></li>`;
    }).join("")).join("");
}

// 질문창에 들어가는 형식: [NNOTE · 장비명 · 수신시각] 머리줄 + 본문(머리줄은 근거 추적용). 출장 일지는 [출장 · 출장 제목 · 시각]
const nnHeader = (it) => `[${isTr(it.id) ? "출장" : "NNOTE"} · ${it.source_device || (isTr(it.id) ? "출장 미상" : "장비 미상")} · ${fmtFull(it.received_at)}]`;
const nnText = (it) => `${nnHeader(it)}\n${it.body}`;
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

// 원문 팝업
let nnReturnFocus = null;
function openNnDlg(id) {
  const it = nnGet(id);
  if (!it) return;
  nnOpenId = id; nnReturnFocus = id;
  $("nnDlgTitle").textContent = it.title;
  $("nnDlgTime").textContent = fmtFull(it.received_at);
  $("nnDlgDevLbl").textContent = isTr(id) ? "출장" : "출처 장비";
  $("nnDlgDev").textContent = [it.source_device, it.model].filter(Boolean).join(" · ") || "-";
  $("nnDlgBody").textContent = it.body;
  $("nnDlgCopy").textContent = "복사";
  const usedId = nnUsed(it), uc = usedId && getConv(usedId), u = $("nnDlgUsed");
  u.hidden = !uc;
  if (uc) {
    u.innerHTML = `질문에 사용됨: <a href="?c=${encodeURIComponent(uc.id)}">${esc(uc.title)}</a>`;
    u.querySelector("a").onclick = (e) => { e.preventDefault(); nnReturnFocus = null; nnDlg.close(); openConv(uc.id); };
  }
  nnSetRead(it);
  renderNnote();
  nnDlg.showModal();
  $("nnDlgInsert").focus();
}
nnDlg.addEventListener("close", () => {
  const id = nnReturnFocus;
  nnOpenId = null;
  renderNnote();
  if (id) nnList.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();   // 닫히면 원래 항목으로 포커스
});
nnDlg.addEventListener("click", (e) => { if (e.target === nnDlg || e.target.closest("[data-close]")) nnDlg.close(); });
$("nnDlgInsert").onclick = () => {
  const it = nnGet(nnOpenId);
  nnReturnFocus = null;
  nnDlg.close();
  closeOverlay();
  if (it) insertNnote(it);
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
const overComposer = (e) => { const r = composer.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
function endDrag() {
  ghost.hidden = true;
  composer.classList.remove("drop-ready", "drop-over");
  document.body.classList.remove("dragging");
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
}
[nnList, trList].forEach((l) => l.addEventListener("pointerdown", (e) => {
  const btn = e.target.closest(".sb-item.nn");
  if (!btn || e.button !== 0 || e.pointerType !== "mouse") return;
  drag = { id: btn.dataset.id, x: e.clientX, y: e.clientY, started: false, btn, pid: e.pointerId };
}));
window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    const it = nnGet(drag.id);
    if (!it) { drag = null; return; }
    drag.started = true;
    try { drag.btn.setPointerCapture(drag.pid); } catch { /* 무시 */ }
    ghost.textContent = it.title;
    ghost.hidden = false;
    composer.classList.add("drop-ready");
    document.body.classList.add("dragging");
  }
  ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 10}px)`;
  composer.classList.toggle("drop-over", overComposer(e));
});
window.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.started) return;   // 4px 미만 → 클릭(팝업)
  endDrag();
  if (overComposer(e)) { const it = nnGet(d.id); if (it) insertNnote(it); }   // 질문창 밖이면 아무 변화 없음
});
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
  [["secNn", "nnClosed"], ["secTr", "trClosed"], ["secQh", "qhClosed"]].forEach(([id, k]) => {
    const s = $(id);
    s.classList.toggle("closed", !!ui[k]);
    s.querySelector(".sb-sec-head").setAttribute("aria-expanded", String(!ui[k]));
  });
}
$("secNn").querySelector(".sb-sec-head").onclick = () => { ui.nnClosed = !ui.nnClosed; saveUi(); applySections(); };
$("secTr").querySelector(".sb-sec-head").onclick = () => { ui.trClosed = !ui.trClosed; saveUi(); applySections(); };
$("secQh").querySelector(".sb-sec-head").onclick = () => { ui.qhClosed = !ui.qhClosed; saveUi(); applySections(); };

document.querySelector(".sb-rail").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rail]");
  if (!b) return;
  const a = b.dataset.rail;
  if (a === "new") { goHome(); return; }
  expandSb();
  if (a === "search") search.focus();
  if (a === "nn" || a === "tr" || a === "qh") {
    ui[`${a}Closed`] = false; saveUi(); applySections();
    ({ nn: nnList, tr: trList, qh: qhList })[a].querySelector(".sb-item")?.focus();
  }
});
$("newChat").onclick = () => goHome();
$("brandLink").onclick = (e) => { e.preventDefault(); goHome(); };
search.addEventListener("input", () => { renderNnote(); renderHistory(); });

// 리스트: 위/아래 방향키로 이동, Enter = 클릭
[nnList, trList, qhList].forEach((list) => list.addEventListener("keydown", (e) => {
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
  if (nnDlg.open) return;   // 팝업은 Esc 로 스스로 닫힌다
  if (e.key === "Escape" && document.activeElement === search && search.value) {
    search.value = ""; renderNnote(); renderHistory(); return;
  }
  if (e.key === "Escape" && overlayOpen) { collapseSb(); return; }
  if (e.key === "/" && document.activeElement !== q && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); }
  if (e.key === "Escape" && curBusy()) jobs.get(cur).controller.abort();
});

// 뒤로·앞으로 가기: URL 의 대화 ID 를 따라간다
window.addEventListener("popstate", () => {
  const id = new URLSearchParams(location.search).get("c");
  if (id && getConv(id)) openConv(id, { push: false }); else goHome({ push: false });
});

/* ───────── 시작 ───────── */
applySections();
applySb();
renderHistory();
const startId = new URLSearchParams(location.search).get("c");
if (startId && getConv(startId)) openConv(startId, { push: false });
else { if (startId) setUrl(null, true); renderMain(); }
loadNnote();
loadTrip();
nnSource.subscribe((it) => {   // NN-08: 새 수신을 새로고침 없이 맨 위에
  if (nn.items.some((x) => x.id === it.id)) return;
  nn.items.unshift(it);
  renderNnote();
});
q.focus();
