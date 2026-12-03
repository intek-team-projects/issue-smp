// Jira 연결 끊기 — 이 브라우저의 연결 쿠키만 지운다(Atlassian 쪽 허용 취소는 계정 설정에서)
import { clearSession, sameOrigin } from "../../lib/jira-auth.js";

export default function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST만 지원합니다" }); return; }
  if (!sameOrigin(req)) { res.status(403).json({ error: "허용되지 않은 요청입니다" }); return; }
  clearSession(req, res);
  res.status(200).json({ ok: true });
}
