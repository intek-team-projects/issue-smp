/* RecOn 수신 항목(이슈)별 log·mp4 첨부 — 상세 화면의 「로그 · 영상」 칸과 동영상 목록 페이지(videos.html)가 같이 쓴다.
 *
 * 서버: issue-demo(attachments.py) · 주소 https://issue.intekplus.dev/demo/api/attachments
 *   GET  ?item=ID               항목의 파일 목록(log에는 mp4_id, mp4에는 log_id 가 붙는다)
 *   GET  /videos                모든 mp4(짝 log 이름·이슈 제목 포함)
 *   POST /uploads               {item, item_title, kind, name, size, log_id?} → {upload_id, chunk, chunks}
 *   PUT  /uploads/{uid}/{i}     조각(16MB) — 순서 상관없음, 동시에 보내도 됨
 *   POST /uploads/{uid}/complete  빠진 조각이 있으면 409 {missing:[...]}
 *   GET  /{id}/content          재생·내려받기(?download=1) · Range 지원
 *   PUT  /{id}/link             mp4를 다른 log에 다시 붙이기 {log_id}
 *   DELETE /{id}                삭제(짝 mp4가 있는 log는 409)
 * 규칙: log와 mp4는 1:1 — mp4는 같은 항목의 log 하나에 붙여서만 올린다.
 *
 * 다른 화면에서 쓰는 것: window.Attach.open(itemId, title, mountEl) · Attach.close()
 *                        Attach.playVideo(meta, {fullscreen}) · Attach.viewLog(meta) · Attach.api · Attach.fmt
 */
(() => {
  "use strict";
  const API = "https://issue.intekplus.dev/demo/api/attachments";
  const PARALLEL = 4;        // 한 파일의 조각을 동시에 몇 개 보낼지
  const RETRY = 4;           // 조각 하나를 다시 보내 보는 횟수
  const SPIN = "assets/spinner.svg";

  /* ───────── 작은 도구 ───────── */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const contentUrl = (id, download) => `${API}/${encodeURIComponent(id)}/content${download ? "?download=1" : ""}`;
  const extOf = (name) => (String(name).match(/\.[^.]+$/) || [""])[0].toLowerCase();
  // 영상 형식: kind 이름은 mp4 그대로지만 영상 전체를 받는다. avi·wmv는 저장만 되고 브라우저 재생은 안 된다
  const VIDEO_EXT = [".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".wmv"];
  const VIDEO_ACCEPT = VIDEO_EXT.join(",") + ",video/*";
  const VIDEO_LABEL = "mp4 · mov · webm · mkv · avi · wmv";
  const isVideo = (name) => VIDEO_EXT.includes(extOf(name));
  const NO_PLAY = [".avi", ".wmv"];
  // log 칸에는 글 log 말고 그림도 받는다(장비 화면 캡처 등). tif는 크롬이 못 그려서 내려받기로 안내
  const IMG_EXT = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".tif", ".tiff"];
  const LOG_EXT = [".log", ".txt", ".zip", ".gz", ...IMG_EXT];
  const LOG_LABEL = ".log, .txt, .zip, .gz<br>그림 png, jpg, bmp, gif, webp, tif";
  const isImage = (name) => IMG_EXT.includes(extOf(name));
  const IMG_TYPE = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".bmp": "image/bmp", ".gif": "image/gif", ".webp": "image/webp" };
  const stem = (name) => String(name).replace(/\.[^.]+$/, "").toLowerCase();
  const stamp = (name) => (String(name).match(/(20\d{6})[_-]?(\d{6})/) || []).slice(1).join("");   // HoldLog_20260929_143405 → 20260929143405

  function fmtSize(n) {
    if (n < 1024) return `${n}B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)}KB`;
    if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)}MB`;
    return `${(n / 1024 ** 3).toFixed(2)}GB`;
  }
  const parseTime = (t) => new Date(String(t).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));   // +0900 → +09:00(사파리)
  function fmtWhen(t) {
    const d = parseTime(t), now = new Date(), p = (x) => String(x).padStart(2, "0");
    if (isNaN(d)) return "";
    const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
    return `${d.getFullYear() === now.getFullYear() ? "" : `${d.getFullYear()}.`}${d.getMonth() + 1}.${d.getDate()} ${hm}`;
  }
  function fmtDur(sec) {
    if (!isFinite(sec) || sec <= 0) return "";
    const s = Math.round(sec), m = Math.floor(s / 60), hh = Math.floor(m / 60);
    return hh ? `${hh}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
  }
  function fmtEta(sec) {
    if (!isFinite(sec) || sec < 0) return "";
    if (sec < 60) return `${Math.max(1, Math.round(sec))}초 남음`;
    return `${Math.round(sec / 60)}분 남음`;
  }

  let toastTimer;
  function toast(msg) {
    if (typeof window.toast === "function") { window.toast(msg); return; }
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  const ICON = {
    log: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 3.5h8l4.5 4.5v12.5H6z M13.5 3.5V8.5h5M9 12.5h6M9 16h6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/></svg>',
    mp4: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.5" y="5.5" width="13" height="13" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M16.5 10l4-2.5v9l-4-2.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/></svg>',
    img: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M4.5 17.5l5-4.5 3.5 3 3-2.5 4 3.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" stroke="currentColor" stroke-width="1.7" fill="none"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7" fill="none"/></svg>',
    full: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>',
    pop: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M10 9.5l5 2.5-5 2.5z" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  };

  /* ───────── 서버 호출 ───────── */
  async function call(method, path, body) {
    let r;
    try {
      r = await fetch(API + path, {
        method, headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw Object.assign(new Error("서버에 연결하지 못했습니다. 네트워크를 확인해 주세요"), { status: 0 }); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || `서버 오류(${r.status})`), { status: r.status, data: d });
    return d;
  }
  const api = {
    list: (item) => call("GET", `?item=${encodeURIComponent(item)}`),
    videos: () => call("GET", "/videos"),
    remove: (id) => call("DELETE", `/${encodeURIComponent(id)}`),
    relink: (id, logId) => call("PUT", `/${encodeURIComponent(id)}/link`, { log_id: logId }),
  };

  // 조각 하나 보내기 — 진행률을 받으려고 XHR 을 쓴다(fetch 는 올리는 진행률을 못 준다)
  function putChunk(uid, index, blob, onProgress, job) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      job.xhrs.add(x);
      x.open("PUT", `${API}/uploads/${uid}/${index}`);
      x.setRequestHeader("Content-Type", "application/octet-stream");
      x.upload.onprogress = (e) => onProgress(e.loaded);
      x.onload = () => { job.xhrs.delete(x); x.status === 200 ? resolve() : reject(Object.assign(new Error(x.responseText), { status: x.status })); };
      x.onerror = x.ontimeout = () => { job.xhrs.delete(x); reject(Object.assign(new Error("network"), { status: 0 })); };
      x.onabort = () => { job.xhrs.delete(x); reject(Object.assign(new Error("abort"), { status: -1 })); };
      x.send(blob);
    });
  }

  // 파일 하나 올리기: 시작 → 조각 동시 전송(실패한 조각만 다시) → 마무리(빠진 조각 있으면 그것만 다시)
  async function runUpload(job) {
    const { file } = job;
    const s = await call("POST", "/uploads", { item: job.item, item_title: job.title || "", kind: job.kind, name: file.name, size: file.size, log_id: job.logId || undefined });
    job.uid = s.upload_id;
    if (job.cancelled) throw Object.assign(new Error("abort"), { status: -1 });
    const loaded = new Array(s.chunks).fill(0);
    const sendOne = async (i) => {
      const blob = file.slice(i * s.chunk, Math.min(file.size, (i + 1) * s.chunk));
      for (let attempt = 0; ; attempt++) {
        try {
          await putChunk(s.upload_id, i, blob, (n) => { loaded[i] = n; job.progress(loaded.reduce((a, b) => a + b, 0)); }, job);
          loaded[i] = blob.size; job.progress(loaded.reduce((a, b) => a + b, 0));
          return;
        } catch (e) {
          if (e.status === -1 || job.cancelled) throw e;
          const retryable = e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500;
          if (!retryable || attempt >= RETRY) throw Object.assign(new Error("조각을 보내지 못했습니다. 네트워크를 확인하고 다시 시도해 주세요"), { status: e.status });
          loaded[i] = 0;
          job.note(`연결이 끊겨 다시 보내는 중… (${attempt + 1}/${RETRY})`);
          await sleep(1000 * 2 ** attempt);
          job.note("");
        }
      }
    };
    const sendAll = async (indices) => {
      const q = [...indices];
      await Promise.all(Array.from({ length: Math.min(PARALLEL, q.length) }, async () => {
        while (q.length) { if (job.cancelled) return; await sendOne(q.shift()); }
      }));
    };
    await sendAll([...Array(s.chunks).keys()]);
    for (let round = 0; ; round++) {
      if (job.cancelled) throw Object.assign(new Error("abort"), { status: -1 });
      job.note("서버에서 합치는 중…");
      try { return await call("POST", `/uploads/${s.upload_id}/complete`); }
      catch (e) {
        if (e.status === 409 && e.data?.missing && round < 2) { job.note(""); await sendAll(e.data.missing); continue; }
        throw e;
      }
    }
  }

  /* ───────── 올리기 대기열(항목을 옮겨 다녀도 계속 올라간다) ───────── */
  const jobs = new Map();       // jobId → job
  let jobSeq = 0;
  const activeJobs = () => [...jobs.values()].filter((j) => j.state === "up");
  window.addEventListener("beforeunload", (e) => { if (activeJobs().length) { e.preventDefault(); e.returnValue = ""; } });

  function startUpload({ item, title, kind, file, logId }) {
    const job = {
      id: `j${++jobSeq}`, item, title, kind, file, logId, state: "up", sent: 0, t0: performance.now(), speed: 0,
      msg: "", error: "", xhrs: new Set(), cancelled: false,
      progress(n) { this.sent = n; const dt = (performance.now() - this.t0) / 1000; if (dt > 0.5) this.speed = n / dt; paintJob(this); },
      note(m) { this.msg = m; paintJob(this); },
    };
    jobs.set(job.id, job);
    runUpload(job).then(() => {
      jobs.delete(job.id);
      toast(`${file.name} 올렸습니다`);
      if (cur.item === item) refresh();
    }).catch((e) => {
      if (e.status === -1 || job.cancelled) { jobs.delete(job.id); if (cur.item === item) render(); return; }
      job.state = "error"; job.error = e.message || "올리지 못했습니다";
      if (job.uid) fetch(`${API}/uploads/${job.uid}`, { method: "DELETE" }).catch(() => {});
      if (cur.item === item) render();
    });
    return job;
  }
  function cancelJob(job) {
    job.cancelled = true;
    job.xhrs.forEach((x) => x.abort());
    if (job.uid) fetch(`${API}/uploads/${job.uid}`, { method: "DELETE" }).catch(() => {});
    jobs.delete(job.id);
    render();
  }
  function retryJob(job) {
    jobs.delete(job.id);
    startUpload(job);
    render();
  }

  /* ───────── 상세 화면의 「로그 · 영상」 칸 ───────── */
  const cur = { item: null, title: "", el: null, files: [], limits: { log: 50 * 1024 * 1024, mp4: 500 * 1024 * 1024 }, loading: false, error: "" };

  function open(item, title, mount) {
    const el = mount || document.getElementById("attachBox");
    if (!el) return;
    if (cur.el && cur.el !== el) cur.el.innerHTML = "";
    pauseAll();
    Object.assign(cur, { item, title: title || "", el, files: [], loading: true, error: "" });
    render();
    refresh();
  }
  function close() { pauseAll(); cur.item = null; if (cur.el) cur.el.innerHTML = ""; }
  function pauseAll() { cur.el?.querySelectorAll("video").forEach((v) => v.pause()); }

  async function refresh() {
    const item = cur.item;
    if (!item) return;
    try {
      const d = await api.list(item);
      if (cur.item !== item) return;
      Object.assign(cur, { files: d.items, limits: d.limits || cur.limits, loading: false, error: "" });
    } catch (e) {
      if (cur.item !== item) return;
      Object.assign(cur, { loading: false, error: e.message });
    }
    render();
  }

  function pairs() {
    const logs = cur.files.filter((f) => f.kind === "log");
    const byId = new Map(cur.files.map((f) => [f.id, f]));
    return logs.map((l) => ({ log: l, mp4: l.mp4_id ? byId.get(l.mp4_id) : null }));
  }
  const freeLogs = () => pairs().filter((p) => !p.mp4 && !mp4JobFor(p.log.id)).map((p) => p.log);
  const mp4JobFor = (logId) => [...jobs.values()].find((j) => j.kind === "mp4" && j.logId === logId && j.item === cur.item);

  function render() {
    const el = cur.el;
    if (!el || !cur.item) return;
    // 다시 그리면 영상이 새로 만들어진다 — 보던 위치·재생 상태를 이어 준다
    const keep = [...el.querySelectorAll("video")].filter((v) => v.currentTime > 0).map((v) => ({ id: v.dataset.id, t: v.currentTime, play: !v.paused }));
    const ps = pairs();
    const logJobs = [...jobs.values()].filter((j) => j.item === cur.item && j.kind === "log");
    const count = ps.length + logJobs.length;
    const nVid = ps.filter((p) => p.mp4).length;
    const mb = (k) => Math.round(cur.limits[k] / 1024 / 1024);
    el.innerHTML = `
      <section class="at" aria-labelledby="atTitle">
        <div class="at-head">
          <h2 id="atTitle">로그 · 영상</h2>
          ${count ? `<span class="at-count">log ${ps.length} · 동영상 ${nVid}</span>` : ""}
          <a class="at-all" href="videos.html">동영상 목록 <span aria-hidden="true">→</span></a>
        </div>
        <div class="at-drops">
          <label class="at-drop" data-kind="log" tabindex="0">
            <input type="file" multiple accept="${LOG_EXT.join(",")}" hidden>
            <span class="at-drop-ico">${ICON.log}</span>
            <span class="at-drop-txt"><strong>log 저장</strong><small>끌어 놓거나 눌러서 고르기<br>${LOG_LABEL} / ${mb("log")}MB까지</small></span>
          </label>
          <label class="at-drop" data-kind="mp4" tabindex="0">
            <input type="file" multiple accept="${VIDEO_ACCEPT}" hidden>
            <span class="at-drop-ico">${ICON.mp4}</span>
            <span class="at-drop-txt"><strong>동영상 저장</strong><small>영상이 없는 log에 짝지어 붙입니다<br>${VIDEO_LABEL} / ${mb("mp4")}MB까지</small></span>
          </label>
        </div>
        ${cur.loading ? `<div class="at-state"><img src="${SPIN}" width="22" height="22" alt="">불러오는 중</div>`
        : cur.error ? `<div class="at-state at-err">${esc(cur.error)} <button type="button" class="btn" data-act="reload">다시 불러오기</button></div>`
        : !count ? `<div class="at-empty">log를 먼저 올리고, 그 log에 맞는 mp4를 옆 칸에 붙이세요. log 하나에 mp4 하나가 짝이 됩니다.</div>`
        : `<ol class="at-pairs">${logJobs.map(jobRow).join("")}${ps.map(pairRow).join("")}</ol>`}
      </section>`;
    keep.forEach((k) => {
      const v = el.querySelector(`video[data-id="${CSS.escape(k.id)}"]`);
      if (!v) return;
      v.addEventListener("loadedmetadata", () => { v.currentTime = k.t; if (k.play) v.play().catch(() => {}); }, { once: true });
    });
    el.querySelectorAll("video").forEach(wireVideo);
    jobs.forEach((j) => j.item === cur.item && paintJob(j));
  }

  function jobRow(j) {
    return `<li class="at-pair is-up" data-job="${j.id}">
      <div class="at-log">${progressBlock(j)}</div>
      <div class="at-vid at-vid-wait">log를 다 올리면 여기에 mp4를 붙일 수 있습니다</div>
    </li>`;
  }
  function progressBlock(j) {
    const err = j.state === "error";
    return `<div class="at-prog${err ? " is-err" : ""}" data-job="${j.id}">
      <span class="at-file-ico">${j.kind === "mp4" ? ICON.mp4 : ICON.log}</span>
      <div class="at-prog-main">
        <div class="at-name" title="${esc(j.file.name)}">${esc(j.file.name)}</div>
        ${err ? `<div class="at-meta at-err">${esc(j.error)}</div>`
        : `<div class="at-bar" role="progressbar" aria-label="${esc(j.file.name)} 올리는 중" aria-valuemin="0" aria-valuemax="100"><i></i></div>
           <div class="at-meta" data-role="meta"></div>`}
      </div>
      ${err ? `<button type="button" class="btn" data-act="retry" data-job="${j.id}">다시 올리기</button>
               <button type="button" class="at-ibtn" data-act="drop" data-job="${j.id}" title="목록에서 빼기" aria-label="목록에서 빼기">${ICON.x}</button>`
      : `<button type="button" class="at-ibtn" data-act="cancel" data-job="${j.id}" title="올리기 취소" aria-label="올리기 취소">${ICON.x}</button>`}
    </div>`;
  }
  function paintJob(j) {
    const box = cur.el?.querySelector(`.at-prog[data-job="${j.id}"]`);
    if (!box || j.state !== "up") return;
    const pct = j.file.size ? Math.min(100, Math.floor((j.sent / j.file.size) * 100)) : 0;
    const bar = box.querySelector(".at-bar");
    bar.setAttribute("aria-valuenow", pct);
    bar.querySelector("i").style.width = `${pct}%`;
    const left = j.speed ? (j.file.size - j.sent) / j.speed : NaN;
    box.querySelector('[data-role="meta"]').textContent = j.msg
      || [`${pct}%`, `${fmtSize(j.sent)} / ${fmtSize(j.file.size)}`, j.speed ? `${fmtSize(j.speed)}/s` : "", pct < 100 ? fmtEta(left) : ""].filter(Boolean).join(" · ");
  }

  function pairRow({ log, mp4 }) {
    const job = mp4JobFor(log.id);
    return `<li class="at-pair${mp4 ? " has-vid" : ""}" data-log="${log.id}">
      <div class="at-log">
        <span class="at-file-ico${isImage(log.name) ? " img" : ""}">${isImage(log.name) ? ICON.img : ICON.log}</span>
        <div class="at-file-main">
          <button type="button" class="at-name at-name-btn" data-act="view" data-id="${log.id}" title="${esc(log.name)} (눌러서 ${isImage(log.name) ? "그림" : "내용"} 보기)">${esc(log.name)}</button>
          <div class="at-meta">${fmtSize(log.size)} · ${fmtWhen(log.created_at)}</div>
        </div>
        <div class="at-acts">
          <button type="button" class="at-ibtn" data-act="view" data-id="${log.id}" title="내용 보기" aria-label="${esc(log.name)} 내용 보기">${ICON.eye}</button>
          <a class="at-ibtn" href="${contentUrl(log.id, true)}" title="내려받기" aria-label="${esc(log.name)} 내려받기">${ICON.down}</a>
          <button type="button" class="at-ibtn danger" data-act="del-log" data-id="${log.id}" title="삭제" aria-label="${esc(log.name)} 삭제">${ICON.trash}</button>
        </div>
      </div>
      <div class="at-link" aria-hidden="true">${ICON.link}</div>
      ${mp4 ? vidCard(mp4) : job ? `<div class="at-vid">${progressBlock(job)}</div>`
      : `<label class="at-vid at-slot" data-log="${log.id}" tabindex="0" title="이 log에 맞는 동영상을 끌어 놓거나 눌러서 고르세요">
           <input type="file" accept="${VIDEO_ACCEPT}" hidden>
           ${ICON.up}<span><strong>동영상 붙이기</strong><small>끌어 놓거나 눌러서 고르기</small></span>
         </label>`}
    </li>`;
  }
  function vidCard(v) {
    return `<div class="at-vid has-video">
      <div class="at-player">
        <video data-id="${v.id}" data-ext="${extOf(v.name)}" src="${contentUrl(v.id)}" controls playsinline preload="metadata" title="두 번 누르면 전체 화면"></video>
      </div>
      <div class="at-vid-bar">
        <span class="at-file-ico sm">${ICON.mp4}</span>
        <div class="at-file-main">
          <div class="at-name" title="${esc(v.name)}">${esc(v.name)}</div>
          <div class="at-meta">${fmtSize(v.size)}<span data-role="dur"></span> · ${fmtWhen(v.created_at)}</div>
        </div>
        <div class="at-acts">
          <button type="button" class="at-ibtn" data-act="pop" data-id="${v.id}" title="크게 보기" aria-label="${esc(v.name)} 크게 보기">${ICON.pop}</button>
          <button type="button" class="at-ibtn" data-act="full" data-id="${v.id}" title="전체 화면" aria-label="${esc(v.name)} 전체 화면">${ICON.full}</button>
          <a class="at-ibtn" href="${contentUrl(v.id, true)}" title="내려받기" aria-label="${esc(v.name)} 내려받기">${ICON.down}</a>
          <button type="button" class="at-ibtn danger" data-act="del-mp4" data-id="${v.id}" title="삭제" aria-label="${esc(v.name)} 삭제">${ICON.trash}</button>
        </div>
      </div>
    </div>`;
  }

  // 영상: 길이 표시 · 두 번 누르면 전체 화면 · 재생 못 하는 형식이면 안내
  function wireVideo(v) {
    if (v.dataset.wired) return;
    v.dataset.wired = "1";
    v.addEventListener("loadedmetadata", () => {
      const d = v.closest(".at-vid, .vl-card, .ap-body")?.querySelector('[data-role="dur"]');
      if (d) d.textContent = ` · ${fmtDur(v.duration)}`;
    });
    v.addEventListener("dblclick", (e) => { e.preventDefault(); toggleFull(v); });
    v.addEventListener("error", () => videoFailed(v));
    v.addEventListener("play", () => document.querySelectorAll("video").forEach((o) => o !== v && !o.paused && o.pause()));
  }
  function videoFailed(v) {
    if (!v.error || v.parentElement?.querySelector(".at-novid")) return;
    const id = v.dataset.id;
    const note = h(`<div class="at-novid">
      <strong>이 브라우저에서는 재생할 수 없는 영상입니다</strong>
      <span>${NO_PLAY.includes(v.dataset.ext) ? `${v.dataset.ext.slice(1).toUpperCase()} 파일은 브라우저가 재생하지 못합니다. 내려받아서 보거나, mp4로 변환해 다시 올려 주세요.` : "H.265(HEVC) 같은 형식은 크롬에서 안 열릴 수 있습니다. 내려받아서 보거나, H.264 mp4로 변환해 다시 올려 주세요."}</span>
      <a class="btn" href="${contentUrl(id, true)}">${ICON.down} 내려받기</a>
    </div>`);
    v.hidden = true;
    v.parentElement.appendChild(note);
  }
  function toggleFull(v) {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (v.requestFullscreen) v.requestFullscreen().then(() => v.play().catch(() => {})).catch(() => {});
    else if (v.webkitEnterFullscreen) { v.webkitEnterFullscreen(); v.play().catch(() => {}); }   // iOS
  }

  /* ───────── 칸 안의 동작 ───────── */
  document.addEventListener("click", (e) => {
    const root = e.target.closest(".at");
    if (!root || !cur.el?.contains(root)) return;
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act, id = b.dataset.id, f = cur.files.find((x) => x.id === id);
    const job = b.dataset.job && jobs.get(b.dataset.job);
    if (act === "reload") { cur.loading = true; render(); refresh(); }
    else if (act === "cancel" && job) cancelJob(job);
    else if (act === "retry" && job) retryJob(job);
    else if (act === "drop" && job) { jobs.delete(job.id); render(); }
    else if (act === "view" && f) viewLog(f);
    else if (act === "pop" && f) { pauseAll(); playVideo({ ...f, item_title: cur.title }, { at: currentTime(id) }); }
    else if (act === "full") { const v = cur.el.querySelector(`video[data-id="${CSS.escape(id)}"]`); if (v) toggleFull(v); }
    else if (act === "del-mp4" && f) delMp4(f);
    else if (act === "del-log" && f) delLog(f);
  });
  const currentTime = (id) => cur.el?.querySelector(`video[data-id="${CSS.escape(id)}"]`)?.currentTime || 0;

  async function delMp4(f) {
    const ok = await confirmBox({ title: "mp4를 삭제할까요?", body: `${f.name}\n삭제하면 되돌릴 수 없습니다. 짝이던 log는 그대로 남습니다.`, yes: "삭제", danger: true });
    if (!ok) return;
    try { await api.remove(f.id); toast("mp4를 삭제했습니다"); } catch (e) { toast(e.message); }
    refresh();
  }
  async function delLog(f) {
    const pair = cur.files.find((x) => x.id === f.mp4_id);
    const ok = await confirmBox({
      title: pair ? "log와 짝 mp4를 같이 삭제할까요?" : "log를 삭제할까요?",
      body: pair ? `${f.name}\n${pair.name}\n둘 다 지워지고 되돌릴 수 없습니다.` : `${f.name}\n삭제하면 되돌릴 수 없습니다.`,
      yes: pair ? "둘 다 삭제" : "삭제", danger: true,
    });
    if (!ok) return;
    try {
      if (pair) await api.remove(pair.id);
      await api.remove(f.id);
      toast(pair ? "log와 mp4를 삭제했습니다" : "log를 삭제했습니다");
    } catch (e) { toast(e.message); }
    refresh();
  }

  // 파일 고르기(label 안 input)
  document.addEventListener("change", (e) => {
    const inp = e.target;
    if (!(inp instanceof HTMLInputElement) || inp.type !== "file" || !cur.el?.contains(inp)) return;
    const files = [...inp.files];
    inp.value = "";
    const slot = inp.closest(".at-slot"), drop = inp.closest(".at-drop");
    if (slot) addMp4ToLog(files[0], slot.dataset.log);
    else if (drop) addFiles(files, drop.dataset.kind);
  });
  // 키보드: Enter·Space 로 고르기 창 열기
  document.addEventListener("keydown", (e) => {
    const lab = e.target.closest?.(".at-drop, .at-slot");
    if (!lab || !cur.el?.contains(lab) || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    lab.querySelector("input")?.click();
  });

  // 끌어 놓기 — 칸 위에 올리면 강조, 칸 밖(상세 화면 아무 데)에 놓으면 종류를 보고 알아서 나눈다
  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragenter", (e) => {
    if (!hasFiles(e) || !cur.item || !cur.el?.isConnected || cur.el.closest("[hidden]")) return;
    dragDepth++;
    cur.el.querySelector(".at")?.classList.add("is-dragging");
  });
  document.addEventListener("dragleave", (e) => {
    if (!hasFiles(e) || !dragDepth) return;
    if (--dragDepth === 0) cur.el?.querySelector(".at")?.classList.remove("is-dragging");
  });
  document.addEventListener("dragover", (e) => {
    if (!hasFiles(e) || !cur.item) return;
    const zone = e.target.closest?.(".at-drop, .at-slot");
    if (zone && cur.el.contains(zone)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      cur.el.querySelectorAll(".is-over").forEach((z) => z !== zone && z.classList.remove("is-over"));
      zone.classList.add("is-over");
    } else if (cur.el.querySelector(".at")?.contains(e.target)) {
      e.preventDefault(); e.dataTransfer.dropEffect = "copy";
      cur.el.querySelectorAll(".is-over").forEach((z) => z.classList.remove("is-over"));
    }
  });
  document.addEventListener("drop", (e) => {
    if (!hasFiles(e) || !cur.item) return;
    dragDepth = 0;
    const at = cur.el.querySelector(".at");
    at?.classList.remove("is-dragging");
    cur.el.querySelectorAll(".is-over").forEach((z) => z.classList.remove("is-over"));
    if (!at?.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    const files = [...e.dataTransfer.files];
    const slot = e.target.closest(".at-slot"), drop = e.target.closest(".at-drop");
    if (slot) {
      const v = files.filter((f) => isVideo(f.name));
      if (!v.length) { toast(`이 칸에는 영상(${VIDEO_LABEL})만 놓을 수 있습니다`); return; }
      if (v.length > 1) toast("log 하나에는 mp4 하나만 붙습니다. 첫 번째 파일만 올립니다");
      addMp4ToLog(v[0], slot.dataset.log);
    } else if (drop) addFiles(files, drop.dataset.kind);
    else addFiles(files, null);
  }, true);

  // 파일 검사(종류·크기) 후 올리기 — kind 가 null 이면 확장자로 나눈다
  function check(file, kind) {
    const ext = extOf(file.name);
    const want = kind === "mp4" ? VIDEO_EXT : LOG_EXT;
    if (!want.includes(ext)) return kind === "mp4" ? `${file.name}: 동영상 칸에는 ${VIDEO_LABEL}만 올릴 수 있습니다` : `${file.name}: log 칸에는 .log .txt .zip .gz와 그림(png·jpg·bmp·gif·webp·tif)만 올릴 수 있습니다`;
    if (!file.size) return `${file.name}: 빈 파일입니다`;
    if (file.size > cur.limits[kind]) return `${file.name}: ${kind}는 ${Math.round(cur.limits[kind] / 1024 / 1024)}MB까지 올릴 수 있습니다 (${fmtSize(file.size)})`;
    return "";
  }
  async function addFiles(files, kind) {
    if (!files.length) return;
    const logs = [], mp4s = [], bad = [];
    for (const f of files) {
      const k = kind || (isVideo(f.name) ? "mp4" : "log");
      const err = check(f, k);
      if (err) bad.push(err); else (k === "mp4" ? mp4s : logs).push(f);
    }
    if (bad.length) toast(bad.length === 1 ? bad[0] : `${bad.length}개는 올리지 않았습니다. ${bad[0]}`);
    logs.forEach((file) => startUpload({ item: cur.item, title: cur.title, kind: "log", file }));
    if (logs.length) render();
    if (!mp4s.length) return;
    if (logs.length) { toast("mp4는 log를 다 올린 뒤 그 log 옆 칸에 붙여 주세요"); return; }
    const plan = await matchMp4s(mp4s);
    if (!plan) return;
    plan.forEach(({ file, logId }) => startUpload({ item: cur.item, title: cur.title, kind: "mp4", file, logId }));
    render();
  }
  function addMp4ToLog(file, logId) {
    if (!file) return;
    const err = check(file, "mp4");
    if (err) { toast(err); return; }
    startUpload({ item: cur.item, title: cur.title, kind: "mp4", file, logId });
    render();
  }

  // 「mp4 저장」 칸에 놓은 영상을 어느 log에 붙일지 — 이름이 같거나 이름 속 시각이 같으면 바로, 아니면 물어본다
  async function matchMp4s(mp4s) {
    const free = freeLogs();
    if (!free.length) {
      toast(pairs().length ? "모든 log에 이미 mp4가 붙어 있습니다. log를 먼저 올려 주세요" : "log를 먼저 올려 주세요. mp4는 log에 짝지어 붙입니다");
      cur.el.querySelector('.at-drop[data-kind="log"]')?.classList.add("is-hint");
      setTimeout(() => cur.el?.querySelector(".is-hint")?.classList.remove("is-hint"), 1600);
      return null;
    }
    const left = [...free], plan = [];
    for (const file of mp4s) {
      const i = left.findIndex((l) => stem(l.name) === stem(file.name) || (stamp(file.name) && stamp(l.name) === stamp(file.name)));
      plan.push({ file, logId: i >= 0 ? left.splice(i, 1)[0].id : null, auto: i >= 0 });
    }
    if (plan.every((p) => p.logId)) return plan;
    if (mp4s.length === 1 && free.length === 1) { plan[0].logId = free[0].id; return plan; }
    return pickLogs(plan, free);
  }

  /* ───────── 대화 상자(확인 · log 고르기) ───────── */
  function dialog(html, cls = "") {
    const d = h(`<dialog class="dlg dlg-sm at-dlg ${cls}">${html}</dialog>`);
    // 이 화면의 Esc(상세 화면 닫기)까지 같이 눌리지 않게 막는다 — 대화 상자만 닫힌다
    d.addEventListener("keydown", (e) => { if (e.key === "Escape") e.stopPropagation(); });
    d.addEventListener("close", () => setTimeout(() => d.remove(), 0));
    document.body.appendChild(d);
    d.showModal();
    return d;
  }
  function confirmBox({ title, body, yes = "확인", danger = false }) {
    return new Promise((resolve) => {
      const d = dialog(`<form method="dialog">
        <div class="dlg-head"><h2>${esc(title)}</h2></div>
        <p class="at-dlg-body">${esc(body).replace(/\n/g, "<br>")}</p>
        <div class="dlg-actions">
          <button type="submit" class="btn" value="no">취소</button>
          <button type="submit" class="btn ${danger ? "danger-fill" : "primary"}" value="yes">${esc(yes)}</button>
        </div></form>`);
      d.querySelector('[value="no"]').focus();
      d.addEventListener("close", () => resolve(d.returnValue === "yes"));
    });
  }
  function pickLogs(plan, free) {
    return new Promise((resolve) => {
      const opts = (sel) => `<option value="">고르세요</option>` + free.map((l) => `<option value="${l.id}"${l.id === sel ? " selected" : ""}>${esc(l.name)}</option>`).join("");
      const d = dialog(`<form method="dialog" class="at-pick">
        <div class="dlg-head"><h2>mp4를 어느 log에 붙일까요?</h2></div>
        <p class="at-dlg-body">log 하나에 mp4 하나가 짝이 됩니다. 영상이 없는 log만 보입니다.</p>
        <ul class="at-pick-list">${plan.map((p, i) => `<li>
          <span class="at-pick-file">${ICON.mp4}<span title="${esc(p.file.name)}">${esc(p.file.name)}</span></span>
          <span class="at-pick-arrow" aria-hidden="true">→</span>
          <select data-i="${i}" aria-label="${esc(p.file.name)}를 붙일 log">${opts(p.logId)}</select>
        </li>`).join("")}</ul>
        <p class="at-pick-err" role="alert"></p>
        <div class="dlg-actions">
          <button type="submit" class="btn" value="no">취소</button>
          <button type="submit" class="btn primary" value="yes">올리기</button>
        </div></form>`);
      const err = d.querySelector(".at-pick-err");
      d.querySelector("form").addEventListener("submit", (e) => {
        if (e.submitter?.value !== "yes") return;
        const sel = [...d.querySelectorAll("select")].map((s) => s.value);
        const picked = sel.filter(Boolean);
        if (picked.length < sel.length) { e.preventDefault(); err.textContent = "모든 mp4에 log를 골라 주세요"; return; }
        if (new Set(picked).size < picked.length) { e.preventDefault(); err.textContent = "같은 log를 두 번 고를 수 없습니다"; return; }
        sel.forEach((v, i) => { plan[i].logId = v; });
      });
      d.querySelector("select")?.focus();
      d.addEventListener("close", () => resolve(d.returnValue === "yes" ? plan : null));
    });
  }

  /* ───────── 영상 크게 보기(팝업) ───────── */
  function playVideo(v, { fullscreen = false, at = 0, onClose } = {}) {
    const d = dialog(`<div class="ap">
        <div class="ap-head">
          <div class="ap-title">
            <strong title="${esc(v.item_title || v.item || "")}">${esc(v.item_title || v.item || "")}</strong>
            <span>${esc(v.name)}${v.log_name ? ` · log ${esc(v.log_name)}` : ""}</span>
          </div>
          <button type="button" class="at-ibtn" data-act="full" title="전체 화면 (F)" aria-label="전체 화면">${ICON.full}</button>
          <a class="at-ibtn" href="${contentUrl(v.id, true)}" title="내려받기" aria-label="내려받기">${ICON.down}</a>
          <button type="button" class="at-ibtn" data-act="close" title="닫기 (Esc)" aria-label="닫기">${ICON.x}</button>
        </div>
        <div class="ap-body"><video data-id="${v.id}" data-ext="${extOf(v.name)}" src="${contentUrl(v.id)}" controls playsinline autoplay preload="auto"></video></div>
        <div class="ap-foot">전체 화면: 두 번 누르기 또는 F 키 &nbsp;/&nbsp; 재생·멈춤: 스페이스 &nbsp;/&nbsp; 5초 이동: ← →</div>
      </div>`, "ap-dlg");
    const vid = d.querySelector("video");
    wireVideo(vid);
    if (at) vid.addEventListener("loadedmetadata", () => { vid.currentTime = at; }, { once: true });
    d.querySelector('[data-act="full"]').onclick = () => toggleFull(vid);
    d.querySelector('[data-act="close"]').onclick = () => d.close();
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });   // 바깥(어두운 곳) 누르면 닫기
    d.addEventListener("keydown", (e) => {
      if (e.target.closest("a, button") && (e.key === " " || e.key === "Enter")) return;
      if (e.key === "f" || e.key === "F") { e.preventDefault(); toggleFull(vid); }
      else if (e.key === " ") { e.preventDefault(); vid.paused ? vid.play() : vid.pause(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); vid.currentTime += 5; }
      else if (e.key === "ArrowLeft") { e.preventDefault(); vid.currentTime -= 5; }
    });
    d.addEventListener("close", () => { vid.pause(); vid.removeAttribute("src"); vid.load(); onClose?.(); });
    if (fullscreen) toggleFull(vid);   // 누른 바로 그때만 전체 화면을 허락받을 수 있다
    return { dialog: d, video: vid };
  }

  /* ───────── log 내용 보기 ───────── */
  const LH = 19;   // 줄 높이(px) — attach.css 의 .lv-row 와 같아야 한다
  const HOT = /\b(error|err|fail(ed|ure)?|alarm|exception|abort|timeout|ng)\b/i;
  // 그림 보기: 서버는 내려받기(attachment)로만 주므로 받아서 blob으로 그린다. 누르면 맞춤 ↔ 원래 크기
  async function viewImage(f) {
    const d = dialog(`<div class="lv">
        <div class="lv-head">
          <span class="at-file-ico img">${ICON.img}</span>
          <div class="ap-title"><strong title="${esc(f.name)}">${esc(f.name)}</strong><span>${f.size ? `${fmtSize(f.size)} · ` : ""}<span data-role="info">읽는 중</span></span></div>
          <a class="at-ibtn" href="${contentUrl(f.id, true)}" title="내려받기" aria-label="내려받기">${ICON.down}</a>
          <button type="button" class="at-ibtn" data-act="close" title="닫기 (Esc)" aria-label="닫기">${ICON.x}</button>
        </div>
        <div class="iv-scroll" tabindex="0">
          <div class="lv-wait"><img src="${SPIN}" width="28" height="28" alt="">그림을 불러오는 중</div>
        </div>
      </div>`, "lv-dlg iv-dlg");
    d.querySelector('[data-act="close"]').onclick = () => d.close();
    const box = d.querySelector(".iv-scroll"), info = d.querySelector('[data-role="info"]');
    const fail = (msg) => {
      box.innerHTML = `<div class="lv-wait"><span>${esc(msg)}</span><a class="btn" href="${contentUrl(f.id, true)}">${ICON.down} 내려받기</a></div>`;
      info.textContent = "미리 보기 없음";
    };
    const type = IMG_TYPE[extOf(f.name)];
    if (!type) { fail("tif 그림은 브라우저가 보여 주지 못합니다. 내려받아서 보세요"); return; }
    let url;
    try {
      const r = await fetch(contentUrl(f.id));
      if (!r.ok) throw new Error(r.status === 404 ? "서버에서 파일을 찾지 못했습니다" : `그림을 불러오지 못했습니다(${r.status})`);
      url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type }));
    } catch (e) { fail(e.message === "Failed to fetch" ? "그림을 불러오지 못했습니다. 네트워크를 확인해 주세요" : e.message); return; }
    d.addEventListener("close", () => URL.revokeObjectURL(url));
    if (!d.open) return;
    const img = new Image();
    img.alt = f.name;
    img.className = "iv-img";
    img.onload = () => {
      box.querySelector(".lv-wait")?.remove();
      info.textContent = `${img.naturalWidth} × ${img.naturalHeight} · 눌러서 원래 크기`;
    };
    img.onerror = () => fail("그림 파일이 깨졌거나 브라우저가 읽지 못하는 형식입니다");
    img.onclick = () => {
      const big = box.classList.toggle("actual");
      info.textContent = `${img.naturalWidth} × ${img.naturalHeight} · 눌러서 ${big ? "창에 맞추기" : "원래 크기"}`;
    };
    img.src = url;
    box.appendChild(img);
    box.focus();
  }
  async function viewLog(f) {
    if (isImage(f.name)) return viewImage(f);
    const d = dialog(`<div class="lv">
        <div class="lv-head">
          <span class="at-file-ico">${ICON.log}</span>
          <div class="ap-title"><strong title="${esc(f.name)}">${esc(f.name)}</strong><span>${f.size ? `${fmtSize(f.size)} · ` : ""}<span data-role="lines">읽는 중</span></span></div>
          <a class="at-ibtn" href="${contentUrl(f.id, true)}" title="내려받기" aria-label="내려받기">${ICON.down}</a>
          <button type="button" class="at-ibtn" data-act="close" title="닫기 (Esc)" aria-label="닫기">${ICON.x}</button>
        </div>
        <div class="lv-tools" hidden>
          <div class="lv-search">
            <input type="search" placeholder="찾기 (Enter 다음 · Shift+Enter 이전)" aria-label="log에서 찾기" spellcheck="false">
            <span class="lv-hits" aria-live="polite"></span>
            <button type="button" class="at-ibtn" data-act="prev" title="이전" aria-label="이전 찾기">↑</button>
            <button type="button" class="at-ibtn" data-act="next" title="다음" aria-label="다음 찾기">↓</button>
          </div>
          <button type="button" class="lv-chip" data-act="hot" title="Error, Fail, Alarm이 들어간 줄로 차례로 이동">오류 줄 <b data-role="hot"></b></button>
        </div>
        <div class="lv-main">
          <nav class="lv-toc" aria-label="모듈" hidden></nav>
          <div class="lv-scroll" tabindex="0"><div class="lv-inner"><div class="lv-rows"></div></div>
            <div class="lv-wait"><img src="${SPIN}" width="28" height="28" alt="">log를 불러오는 중</div>
          </div>
        </div>
      </div>`, "lv-dlg");
    d.querySelector('[data-act="close"]').onclick = () => d.close();
    let text;
    try { text = await fetchLogText(f); }
    catch (e) {
      d.querySelector(".lv-wait").innerHTML = `<span>${esc(e.message)}</span><a class="btn" href="${contentUrl(f.id, true)}">${ICON.down} 내려받기</a>`;
      d.querySelector('[data-role="lines"]').textContent = "미리 보기 없음";
      return;
    }
    if (!d.open) return;
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    d.querySelector(".lv-wait").remove();
    d.querySelector(".lv-tools").hidden = false;
    d.querySelector('[data-role="lines"]').textContent = `${lines.length.toLocaleString()}줄`;

    const scroll = d.querySelector(".lv-scroll"), inner = d.querySelector(".lv-inner"), rows = d.querySelector(".lv-rows");
    const gutter = String(lines.length).length;
    let maxLen = 0;
    for (const l of lines) if (l.length > maxLen) { maxLen = l.length; if (maxLen > 4000) break; }
    inner.style.height = `${lines.length * LH}px`;
    inner.style.width = `calc(${Math.min(maxLen, 4000) + gutter + 3}ch + 24px)`;
    inner.style.setProperty("--gut", `${gutter}ch`);
    const hot = []; lines.forEach((l, i) => HOT.test(l) && hot.push(i));
    d.querySelector('[data-role="hot"]').textContent = hot.length.toLocaleString();
    if (!hot.length) d.querySelector('[data-act="hot"]').disabled = true;

    // 모듈 목록: ==== 줄 사이에 낀 제목
    const toc = [];
    for (let i = 1; i < lines.length - 1; i++) {
      if (/^={8,}\s*$/.test(lines[i - 1]) && /^={8,}\s*$/.test(lines[i + 1]) && lines[i].trim()) toc.push({ i, t: lines[i].trim() });
    }
    const nav = d.querySelector(".lv-toc");
    if (toc.length > 1) {
      nav.hidden = false;
      nav.innerHTML = `<div class="lv-toc-h">모듈 ${toc.length}</div>` + toc.map((s) => `<button type="button" data-line="${s.i}" title="${esc(s.t)} — ${s.i + 1}번째 줄">${esc(s.t)}</button>`).join("");
      nav.addEventListener("click", (e) => { const b = e.target.closest("[data-line]"); if (b) goLine(+b.dataset.line, false); });
    }

    let q = "", hits = [], hi = -1, focusLine = -1;
    const draw = () => {
      const top = scroll.scrollTop, hgt = scroll.clientHeight;
      const a = Math.max(0, Math.floor(top / LH) - 30), b = Math.min(lines.length, Math.ceil((top + hgt) / LH) + 30);
      // 찾은 글자 강조: 원문을 찾은 곳 기준으로 잘라 조각마다 escape(escape 한 뒤에 찾으면 &amp; 같은 것이 깨진다)
      const re = q ? new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi") : null;
      let html = "";
      for (let i = a; i < b; i++) {
        const body = re ? lines[i].split(re).map((part, k) => (k % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join("") : esc(lines[i]);
        const cls = (HOT.test(lines[i]) ? " hot" : "") + (i === focusLine ? " cur" : "") + (/^={8,}/.test(lines[i]) ? " sep" : "");
        html += `<div class="lv-row${cls}" style="transform:translateY(${i * LH}px)"><span class="lv-no">${i + 1}</span>${body || " "}</div>`;
      }
      rows.innerHTML = html;
      if (re) re.lastIndex = 0;
      // 지금 보이는 모듈을 목록에서 표시
      if (toc.length > 1) {
        const mid = Math.floor((top + hgt / 3) / LH);
        let k = -1; for (let j = 0; j < toc.length && toc[j].i <= mid; j++) k = j;
        nav.querySelectorAll("button").forEach((btn, j) => btn.classList.toggle("on", j === k));
      }
    };
    let raf = 0;
    scroll.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
    const goLine = (i, center = true) => {
      focusLine = i;
      scroll.scrollTop = Math.max(0, i * LH - (center ? scroll.clientHeight / 2 - LH : 4));
      draw();
    };
    draw();

    const input = d.querySelector(".lv-search input"), hitsEl = d.querySelector(".lv-hits");
    const showHit = () => { hitsEl.textContent = q ? (hits.length ? `${hi + 1} / ${hits.length.toLocaleString()}` : "없음") : ""; if (hi >= 0) goLine(hits[hi]); else draw(); };
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        q = input.value.trim();
        const ql = q.toLowerCase();
        hits = q ? lines.reduce((acc, l, i) => (l.toLowerCase().includes(ql) && acc.push(i), acc), []) : [];
        const from = Math.floor(scroll.scrollTop / LH);
        hi = hits.length ? Math.max(0, hits.findIndex((x) => x >= from)) : -1;
        showHit();
      }, 180);
    });
    const step = (dir) => { if (!hits.length) return; hi = (hi + dir + hits.length) % hits.length; showHit(); };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      // Esc: 찾는 글자가 있으면 먼저 지우고, 비어 있으면 창을 닫는다
      else if (e.key === "Escape") {
        e.preventDefault();
        if (input.value) { input.value = ""; input.dispatchEvent(new Event("input")); } else d.close();
      }
    });
    d.querySelector('[data-act="next"]').onclick = () => step(1);
    d.querySelector('[data-act="prev"]').onclick = () => step(-1);
    let hk = -1;
    d.querySelector('[data-act="hot"]').onclick = () => {
      if (!hot.length) return;
      const from = focusLine >= 0 ? focusLine : Math.floor(scroll.scrollTop / LH) - 1;
      hk = hot.findIndex((x) => x > from); if (hk < 0) hk = 0;
      goLine(hot[hk]);
    };
    d.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); input.focus(); input.select(); }
    });
    input.focus();
  }
  async function fetchLogText(f) {
    const ext = extOf(f.name);
    if (ext === ".zip") throw new Error("zip 파일은 미리 볼 수 없습니다. 내려받아서 풀어 보세요");
    let r;
    try { r = await fetch(contentUrl(f.id)); } catch { throw new Error("log를 불러오지 못했습니다. 네트워크를 확인해 주세요"); }
    if (!r.ok) throw new Error(r.status === 404 ? "서버에서 파일을 찾지 못했습니다" : `log를 불러오지 못했습니다(${r.status})`);
    let buf;
    if (ext === ".gz") {
      if (!("DecompressionStream" in window)) throw new Error("이 브라우저는 .gz를 풀 수 없습니다. 내려받아서 보세요");
      buf = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    } else buf = await r.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch { return new TextDecoder("euc-kr").decode(buf); }   // 장비 log는 CP949 인 경우가 많다
  }

  /* ───────── 상세 화면이 닫히면 영상 멈춤 ───────── */
  const nv = document.getElementById("nnView");
  if (nv) new MutationObserver(() => { if (nv.hidden) pauseAll(); }).observe(nv, { attributes: true, attributeFilter: ["hidden"] });

  window.Attach = {
    open, close, refresh, playVideo, viewLog, api, contentUrl, wireVideo, toggleFull,
    fmt: { size: fmtSize, when: fmtWhen, dur: fmtDur, esc }, ICON, SPIN,
  };
})();
