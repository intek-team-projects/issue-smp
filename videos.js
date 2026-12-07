/* 동영상 목록(videos.html) — 모든 mp4를 카드로 보여 주고, 누르면 전체 화면으로 재생한다. 서버 호출·플레이어는 attach.js(window.Attach). */
(() => {
  "use strict";
  const A = window.Attach, { esc, size, when, dur } = A.fmt;
  const grid = document.getElementById("vlGrid"), qEl = document.getElementById("vlQ"), sortEl = document.getElementById("vlSort");
  const KEY = "argo.videos.sort";
  let all = [];
  sortEl.value = localStorage.getItem(KEY) || "new";

  async function load() {
    try {
      all = (await A.api.videos()).items;
      render();
    } catch (e) {
      grid.innerHTML = `<div class="vl-empty"><strong>목록을 불러오지 못했습니다</strong>${esc(e.message)}<br><button type="button" class="btn" id="vlRetry" style="margin-top:12px">다시 불러오기</button></div>`;
      document.getElementById("vlRetry").onclick = () => { grid.innerHTML = '<div class="vl-skel"></div><div class="vl-skel"></div>'; load(); };
    }
  }

  const titleOf = (v) => v.item_title || v.item;
  function render() {
    const q = qEl.value.trim().toLowerCase();
    let list = all.filter((v) => !q || [v.item_title, v.item, v.name, v.log_name].some((s) => String(s || "").toLowerCase().includes(q)));
    const sort = sortEl.value;
    if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
    if (sort === "issue") list = [...list].sort((a, b) => titleOf(a).localeCompare(titleOf(b), "ko", { numeric: true }) || a.name.localeCompare(b.name, "ko", { numeric: true }));
    document.getElementById("vlTotal").textContent = all.length ? (q ? `${list.length} / ${all.length}개` : `${all.length}개`) : "";
    if (!all.length) {
      grid.innerHTML = `<div class="vl-empty"><strong>아직 올린 영상이 없습니다</strong>ARGO에서 RecOn 수신 정보를 열고, 「로그 · 영상」 칸에 log와 mp4를 올리면 여기에 모입니다.</div>`;
      return;
    }
    if (!list.length) {
      grid.innerHTML = `<div class="vl-empty"><strong>「${esc(qEl.value.trim())}」 에 맞는 영상이 없습니다</strong>이슈 제목, 파일 이름, log 이름으로 찾을 수 있습니다.</div>`;
      return;
    }
    let html = "", group = null;
    for (const v of list) {
      if (sort === "issue" && titleOf(v) !== group) {
        group = titleOf(v);
        const n = list.filter((x) => titleOf(x) === group).length;
        html += `<h2 class="vl-group"><button type="button" class="vl-issue-btn" data-act="issue" data-item="${esc(v.item)}" title="이슈 보기">${esc(group)}</button><small>${n}개</small></h2>`;
      }
      html += card(v);
    }
    grid.innerHTML = html;
    grid.querySelectorAll(".vl-thumb").forEach((b) => io.observe(b));
  }
  function card(v) {
    return `<article class="vl-card" data-id="${v.id}">
      <button type="button" class="vl-thumb" data-act="play" data-id="${v.id}" title="눌러서 전체 화면으로 재생" aria-label="${esc(v.name)} 전체 화면으로 재생">
        <span class="vl-play">${A.ICON.play}</span>
        <span class="vl-dur" data-role="dur"></span>
      </button>
      <div class="vl-body">
        <button type="button" class="vl-title vl-issue-btn" data-act="issue" data-item="${esc(v.item)}" title="${esc(titleOf(v))} (눌러서 이슈 보기)">${esc(titleOf(v))}</button>
        <div class="vl-sub" title="${esc(v.name)}">${esc(v.name)}</div>
        <div class="vl-foot">
          <span class="at-meta">${size(v.size)} · ${when(v.created_at)}</span>
          ${v.log_id ? `<button type="button" class="vl-log" data-act="log" data-id="${v.log_id}" data-name="${esc(v.log_name || "")}" title="짝 log 내용 보기">${A.ICON.log}<span>${esc(v.log_name || "log")}</span></button>` : ""}
        </div>
      </div>
    </article>`;
  }

  // 미리 보기 장면: 화면에 보이는 카드만, 두 개씩 차례로(서버에 한꺼번에 몰리지 않게)
  const queue = [];
  let running = 0;
  const io = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    queue.push(e.target);
    pump();
  }), { rootMargin: "200px" });
  function pump() {
    while (running < 2 && queue.length) {
      const btn = queue.shift();
      if (!btn.isConnected) continue;
      running++;
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "metadata";
      v.dataset.id = btn.dataset.id;
      let done = false;
      const finish = () => { if (done) return; done = true; running--; pump(); };
      v.addEventListener("loadedmetadata", () => { const d = btn.querySelector('[data-role="dur"]'); if (d) d.textContent = dur(v.duration); });
      v.addEventListener("loadeddata", () => { v.classList.add("ready"); finish(); });
      v.addEventListener("error", finish);
      setTimeout(finish, 15000);
      v.src = `${A.contentUrl(btn.dataset.id)}#t=0.5`;
      btn.prepend(v);
    }
  }

  grid.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "play") {
      const v = all.find((x) => x.id === b.dataset.id);
      if (!v) return;
      // 목록에서 누르면 바로 전체 화면 — 전체 화면을 빠져나오면 목록으로 돌아온다
      const { dialog } = A.playVideo(v, { fullscreen: true, onClose: () => b.focus() });
      let wasFull = false;
      const onFs = () => {
        if (document.fullscreenElement) wasFull = true;
        else if (wasFull) { document.removeEventListener("fullscreenchange", onFs); if (dialog.open) dialog.close(); }
      };
      document.addEventListener("fullscreenchange", onFs);
      dialog.addEventListener("close", () => document.removeEventListener("fullscreenchange", onFs));
    }
    if (b.dataset.act === "log") A.viewLog({ id: b.dataset.id, name: b.dataset.name || "log", size: 0 });
    if (b.dataset.act === "issue") openIssue(b.dataset.item, b);
  });

  /* ───────── 이슈 팝업: 제목을 누르면 RecOn 수신 정보 원문과 그 이슈의 로그 · 영상 칸을 띄운다 ───────── */
  // 수신 정보는 ARGO 화면(app.js)과 같은 곳에서 읽는다. ARGO에서 편집한 내용(이 브라우저에 저장)이 있으면 그걸 보여 준다
  const NNOTE_API = "https://xnotes.intekplus.dev";
  let issues = null;   // Promise<Map<id, 항목>>
  const getIssues = () => fetch(`${NNOTE_API}/nnote`, { credentials: "include" })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((j) => new Map((Array.isArray(j) ? j : j.items || []).map((x) => [String(x.id), x])));
  // 수신 서버가 잠깐 응답하지 않을 때가 있어서 한 번은 1초 뒤 다시 묻는다
  const loadIssues = () => issues || (issues = getIssues()
    .catch(() => new Promise((r) => setTimeout(r, 1000)).then(getIssues))
    .catch((e) => { issues = null; throw e; }));
  const editedBody = (id) => { try { return JSON.parse(localStorage.getItem("issue-rag-nnote-v1") || "{}")[id]?.body; } catch { return undefined; } };
  const pad = (n) => String(n).padStart(2, "0");
  const fullTime = (t) => { const x = new Date(t); return isNaN(x) ? "" : `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`; };

  async function openIssue(item, from) {
    const v = all.find((x) => x.item === item);
    const title = v ? titleOf(v) : item;
    const dlg = document.createElement("dialog");
    dlg.className = "dlg vl-issue";
    dlg.setAttribute("aria-labelledby", "vlIssueTitle");
    dlg.innerHTML = `<div class="vl-issue-top">
        <span class="nv-kicker">RecOn 수신 정보</span>
        <button type="button" class="at-ibtn" data-act="close" title="닫기 (Esc)" aria-label="닫기">${A.ICON.x}</button>
      </div>
      <div class="vl-issue-scroll">
        <h2 id="vlIssueTitle">${esc(title)}</h2>
        <dl class="dlg-meta" data-role="meta"><dt>수신 시각</dt><dd><span class="vl-issue-dim">불러오는 중</span></dd></dl>
        <div class="dlg-body vl-issue-body" data-role="body"><span class="vl-issue-dim"><img src="${A.SPIN}" width="18" height="18" alt=""> 원문을 불러오는 중</span></div>
        <div class="vl-issue-attach"></div>
      </div>
      <div class="dlg-actions">
        <button type="button" class="btn" data-act="close">닫기</button>
        <a class="btn primary vl-issue-go" href="./?nn=${encodeURIComponent(item)}" title="ARGO 화면에서 이 수신 정보를 열어 이슈진행 · 물어보고 진행하기를 고릅니다">ARGO에서 열기</a>
      </div>`;
    document.body.appendChild(dlg);
    dlg.querySelectorAll('[data-act="close"]').forEach((b) => (b.onclick = () => dlg.close()));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });   // 바깥(어두운 곳) 누르면 닫기
    dlg.addEventListener("close", () => {
      A.close();
      dlg.remove();
      from?.isConnected && from.focus();
      reloadIfChanged();   // 팝업에서 영상을 지우거나 새로 붙였으면 목록에도 반영
    });
    dlg.showModal();
    A.open(item, title, dlg.querySelector(".vl-issue-attach"));

    fillIssue(dlg, item);
  }
  async function fillIssue(dlg, item) {
    const meta = dlg.querySelector('[data-role="meta"]'), body = dlg.querySelector('[data-role="body"]');
    try {
      const it = (await loadIssues()).get(item);
      if (!dlg.open) return;
      if (!it) {
        meta.innerHTML = `<dt>항목 ID</dt><dd>${esc(item)}</dd>`;
        body.innerHTML = `<span class="vl-issue-dim">수신 정보 목록에 이 항목이 없습니다. 지워졌거나 오래돼서 빠졌을 수 있습니다. 아래 로그 · 영상은 그대로 볼 수 있습니다.</span>`;
        dlg.querySelector(".vl-issue-go").remove();
        return;
      }
      if (it.title) dlg.querySelector("#vlIssueTitle").textContent = it.title;
      const dev = [it.source_device, it.model].filter(Boolean).join(" · ");
      const who = String(it.uploader || it.uploader_name || it.author || it.author_name || it.created_by || it.user_name || it.writer || "").trim();
      meta.innerHTML = `<dt>수신 시각</dt><dd>${esc(fullTime(it.received_at))}</dd>`
        + `<dt>출처 장비</dt><dd>${esc(dev || "-")}</dd>`
        + (who ? `<dt>올린 사람</dt><dd>${esc(who)}</dd>` : "");
      const edited = editedBody(item);
      body.textContent = edited ?? it.body ?? "";
      if (edited != null) body.insertAdjacentHTML("afterend", '<p class="vl-issue-note">ARGO에서 편집한 내용입니다</p>');
    } catch {
      if (!dlg.open) return;
      meta.innerHTML = `<dt>항목 ID</dt><dd>${esc(item)}</dd>`;
      body.innerHTML = `<span class="vl-issue-dim">수신 정보 원문을 불러오지 못했습니다.</span> <button type="button" class="btn vl-issue-retry">다시 불러오기</button>`;
      body.querySelector(".vl-issue-retry").onclick = () => {
        body.innerHTML = `<span class="vl-issue-dim"><img src="${A.SPIN}" width="18" height="18" alt=""> 원문을 불러오는 중</span>`;
        fillIssue(dlg, item);
      };
    }
  }
  async function reloadIfChanged() {
    try {
      const items = (await A.api.videos()).items;
      const sig = (l) => l.map((v) => `${v.id}:${v.log_id}`).join();
      if (sig(items) !== sig(all)) { all = items; render(); }
    } catch { /* 목록은 그대로 둔다 */ }
  }

  let t;
  qEl.addEventListener("input", () => { clearTimeout(t); t = setTimeout(render, 120); });
  sortEl.addEventListener("change", () => { localStorage.setItem(KEY, sortEl.value); render(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== qEl && !document.querySelector("dialog[open]")) { e.preventDefault(); qEl.focus(); }
  });
  load();
})();
