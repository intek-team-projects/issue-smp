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
        html += `<h2 class="vl-group">${esc(group)}<small>${n}개</small></h2>`;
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
        <div class="vl-title" title="${esc(titleOf(v))}">${esc(titleOf(v))}</div>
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
  });

  let t;
  qEl.addEventListener("input", () => { clearTimeout(t); t = setTimeout(render, 120); });
  sortEl.addEventListener("change", () => { localStorage.setItem(KEY, sortEl.value); render(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== qEl && !document.querySelector("dialog[open]")) { e.preventDefault(); qEl.focus(); }
  });
  load();
})();
