# 조치 노트 반영 API (서버 구현 요청)

웍스옵스 화면의 답변 아래 **조치 노트**에서 `반영`을 누르면 아래 요청을 보낸다.
서버는 이 내용을 해당 현상의 **대응 대책**으로 벡터 DB에 넣어, 이후 비슷한 증상 질문의 근거로 검색되게 한다.

- 화면(이 저장소)은 공개 정적 페이지라 벡터 DB 주소·키를 갖지 않는다. 임베딩·DB 쓰기는 모두 서버가 한다.
- 서버가 이 경로를 아직 제공하지 않으면(404/405) 화면은 "반영 서버가 아직 준비되지 않았습니다"를 띄우고 노트를 브라우저에 임시 저장해 둔다.

## 요청

`POST https://issue.intekplus.dev/demo/api/notes` · `Content-Type: application/json`

| 필드 | 타입 | 설명 |
|---|---|---|
| `note_id` | string | 화면이 만든 노트 ID. 같은 ID로 다시 오면 **덮어쓰기(upsert)** 한다(수정 후 재반영). |
| `conversation_id` | string | 화면의 대화 ID |
| `symptom` | string (≤300) | 현상 — 기본값은 사용자 질문, 사용자가 다듬을 수 있다 |
| `action` | string (≤2000) | 현장에서 실제로 한 조치 내용(필수) |
| `result` | enum | `해결` · `임시 조치` · `미해결` |
| `action_date` | string `YYYY-MM-DD` | 조치일(기본값: 오늘) |
| `question` | string | 원래 질문 전문 |
| `answer` | string (≤8000) | 그 질문에 대한 답변(맥락용) |
| `evidence_issue_ids` | string[] | 답변에 나온 이슈 ID(`ISS-0901` 등) |
| `nnote_refs` | string[] | 질문에 넣은 NNOTE 수신 항목 ID |

## 응답

- 성공: `200` `{"ok": true, "id": "<저장된 문서 ID>"}`
- 실패: `4xx/5xx` `{"error": "<사용자에게 보여 줄 문장>"}` — 화면은 `error` 문장을 그대로 보여 준다.

## 서버 쪽 권장 처리

1. **마스킹** — `symptom`·`action`의 토큰·비밀번호·고객 식별정보를 저장 전에 가린다(PRD 7장 보안).
2. **임베딩 문서** — `symptom` + `action` + `result`를 한 문서로 임베딩하고, `evidence_issue_ids`·`action_date`·`note_id`를 메타데이터로 둔다.
3. **검증·출처 구분** — 사용자가 쓴 현장 노트는 이슈관리대장 원본과 구분되는 출처(예: `source=field_note`)로 저장해, 답변에서 "현장 조치 노트"로 따로 인용되게 한다.
4. **남용 방지** — 공개 데모 경로이므로 요청 크기 제한과 IP별 빈도 제한을 둔다.
