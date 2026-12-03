// 지금 브라우저가 어느 Jira 계정으로 연결돼 있는지 — 화면에 이름을 보여 줄 때 쓴다
import { getSession, oauthReady } from "../../lib/jira-auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const s = await getSession(req, res).catch(() => null);
  res.status(200).json(s ? { connected: true, name: s.name, site: s.site } : { connected: false, available: oauthReady() });
}
