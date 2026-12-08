# NOTE 반영 연동 API (서버 구현 요청)

웍스옵스 대화 화면 오른쪽 **NOTE 패널**(대화 1건당 NOTE 1개)에서 `반영`을 누르면,
화면은 확인 대화상자를 거쳐 확정 기록(버전 +1, 이전 버전은 이력)을 남기고 아래 요청을 보낸다.
서버는 이 내용을 해당 현상의 **대응 대책**으로 벡터 DB에 넣어, 이후 비슷한 증상 질문의 근거로 검색되게 한다.

- 화면(이 저장소)은 공개 정적 페이지라 벡터 DB 주소·키를 갖지 않는다. 임베딩·DB 쓰기는 모두 서버가 한다.
- 서버가 이 경로를 아직 제공하지 않으면(404/405) NOTE 패널에 "검색 DB 연동 대기 — 반영 서버 준비 전 · 다시 보내기"가 표시된다. 확정 기록 자체는 브라우저에 남는다.
- PRD 6장의 `GET/PUT /api/conversations/{id}/note`, `POST /api/conversations/{id}/note/commit`(대화·NOTE 서버 저장)이 생기면 화면의 저장 위치를 그쪽으로 옮긴다. 아래 요청은 그중 "반영 대상 시스템 연동" 부분이다.

## 요청

`POST https://issue.intekplus.dev/demo/api/notes` · `Content-Type: application/json`

| 필드 | 타입 | 설명 |
|---|---|---|
| `conversation_id` | string | 대화 ID. **`conversation_id` + `version`** 으로 멱등 처리(같은 버전 재전송은 덮어쓰기) |
| `title` | string | 대화 제목(첫 질문 요약) |
| `version` | int | 반영 버전(1부터, 반영할 때마다 +1) |
| `content` | string (≤10000) | 반영한 NOTE 본문 — 현장 조치·확인 내용·대응 대책 |
| `committed_by` | string | 반영자 이름 |
| `committed_at` | string (ISO 8601) | 반영 시각 |
| `questions` | string[] | 대화의 질문들(현상 맥락) |
| `evidence_issue_ids` | string[] | 대화 답변에 나온 이슈 ID(`ISS-0901` 등) |
| `nnote_refs` | string[] | 질문에 넣은 NNOTE 수신 항목 ID |

## 응답

- 성공: `200` `{"ok": true, "id": "<저장된 문서 ID>"}`
- 실패: `4xx/5xx` `{"error": "<사용자에게 보여 줄 짧은 문장>"}` — 화면은 `error` 문장을 연동 상태에 보여 준다.

## 서버 쪽 권장 처리

1. **마스킹** — `content`의 토큰·비밀번호·고객 식별정보를 저장 전에 가린다(PRD 7장 보안).
2. **임베딩 문서** — `questions` + `content`를 한 문서로 임베딩하고, `evidence_issue_ids`·`version`·`committed_at`을 메타데이터로 둔다. 새 버전이 오면 같은 대화의 이전 버전 문서는 검색에서 내린다.
3. **출처 구분** — 현장 NOTE는 이슈관리대장 원본과 구분되는 출처(예: `source=field_note`)로 저장해, 답변에서 "현장 조치 NOTE"로 따로 인용되게 한다.
4. **남용 방지** — 공개 데모 경로이므로 요청 크기 제한과 IP별 빈도 제한을 둔다. 반영자 이름은 지금은 사용자가 입력한 값이라 인증된 신원이 아니다(로그인 도입 시 서버가 채운다).

---

# 거절 저장 API (서버 구현 요청)

NOTE 패널 맨 아래 `RAG반영` 옆 `거절`을 누르면(언제나 누를 수 있다 — 지라등록·조치결과가 없어도 된다), 그 이슈는 **RAG(벡터 DB)에 넣지 않고** 서버에 기록만 남긴다.
화면은 거절된 이슈를 사이드바 `거절된 이슈` 목록(질문 히스토리 아래)에 모아 보여 준다.

- 서버가 이 경로를 아직 제공하지 않으면(404/405) NOTE 패널에 "서버 저장 대기 — 거절 저장 서버 준비 전 · 다시 보내기"가 표시된다. 거절 표시 자체는 브라우저에 남는다.
- 거절된 이슈를 나중에 `RAG반영` 하면 화면에서 거절 표시는 지워지고 위 `/notes` 흐름을 따른다(거절 취소 요청은 아직 보내지 않는다).

## 요청

`POST https://issue.intekplus.dev/demo/api/rejections` · `Content-Type: application/json`

| 필드 | 타입 | 설명 |
|---|---|---|
| `conversation_id` | string | 대화(이슈진행) ID. **`conversation_id` + `version`** 으로 멱등 처리 |
| `title` | string | 대화 제목 |
| `version` | int | 거절할 때의 NOTE 반영 버전 |
| `rejected_by` | string | 거절한 사람(사용자 설정 이름 — 인증된 신원 아님) |
| `rejected_at` | string (ISO 8601) | 거절 시각 |
| `content` | string (≤10000) | 반영된 NOTE 본문 |
| `jira_key` | string | 지라등록으로 만든 Jira 이슈 키(없으면 빈 문자열) |
| `jira_result` | string | 불러온 Jira 조치결과(없으면 빈 문자열) |
| `questions` | string[] | 대화의 질문들 |
| `nnote_refs` | string[] | 이 대화에 쓰인 NNOTE 수신 항목 ID |

## 응답

- 성공: `200` `{"ok": true, "id": "<저장된 기록 ID>"}`
- 실패: `4xx/5xx` `{"error": "<사용자에게 보여 줄 짧은 문장>"}`

## 서버 쪽 처리

- 임베딩·벡터 DB 쓰기를 **하지 않는다**. 단순 저장(파일·DB 테이블)만 한다.
- `/notes` 와 같이 마스킹·요청 크기 제한·IP별 빈도 제한을 둔다.

---

# RecOn 수신 정보 삭제 API (서버 구현 요청)

RecOn 수신 정보 항목을 눌러 연 옆 창 오른쪽 위 `삭제`를 누르면, 확인 대화상자를 거쳐 아래 요청을 보낸다.

`DELETE https://recon.intekplus.dev/nnote/{id}` · 쿠키 인증(`credentials: include`)

- 성공: `2xx` — 서버 목록(`GET /nnote`)과 스트림에서 그 항목을 뺀다.
- 지금 서버 CORS 는 `GET, PATCH, OPTIONS` 만 허용해 요청이 막힌다. 그동안 화면은 그 항목을 **이 브라우저에서만** 숨긴다(`issue-rag-nnote-v1` 의 `deleted_at`). 다른 PC·앱에는 계속 보인다.
- 서버 준비 시: `access-control-allow-methods` 에 `DELETE` 추가, 삭제는 소프트 삭제(기록 보존) 권장, 남용 방지를 위해 인증된 사용자만 허용.
