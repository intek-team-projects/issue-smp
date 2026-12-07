# 로그 · 영상 첨부 (log ↔ mp4 1:1)

RecOn 수신 항목(이슈)마다 log와 mp4를 하나씩 짝지어 저장하고, 화면에서 바로 재생합니다.

## 화면

| 위치 | 파일 | 하는 일 |
|---|---|---|
| RecOn 수신 정보 상세 → 「로그 · 영상」 칸 | `attach.js`, `attach.css` | log 저장(그림 포함), 동영상 저장(짝 log 고르기), 칸 안 재생, 크게 보기(팝업), 전체 화면, log 내용 보기, 그림 보기, 내려받기, 삭제 |
| 동영상 목록 | `videos.html`, `videos.js` | 모든 동영상 카드 목록. 누르면 전체 화면 재생, 짝 log 보기, 찾기, 정렬. 제목을 누르면 이슈 팝업(수신 정보 원문 + 그 이슈의 로그 · 영상 칸, 「ARGO에서 열기」) |
| 연결 | `index.html`, `app.js` 1줄 | `openNnDlg()` 끝에서 `Attach.open(id, title)` 호출 |
| 보안 정책 | `vercel.json` | `media-src https://issue.intekplus.dev` 추가(영상 재생) |

- 동영상을 「동영상 저장」 칸에 놓으면 이름이 같거나 이름 속 시각(예: `HoldLog_20260929_143405`)이 같은 log에 자동으로 붙습니다. 못 찾으면 어느 log에 붙일지 묻습니다.
- log 내용 보기: `====` 사이 모듈 이름으로 목록을 만들고, 찾기와 Error/Fail/Alarm 줄 강조를 지원합니다. 큰 log도 보이는 줄만 그립니다.
- 그림: log 칸에 png, jpg, bmp, gif, webp, tif도 올릴 수 있습니다. 누르면 그림 보기 창이 열리고, 그림을 누르면 창에 맞추기와 원래 크기가 바뀝니다. tif는 브라우저가 못 그려서 내려받기로 안내합니다. 그림도 log처럼 동영상 하나와 짝이 됩니다.
- 영상은 mp4 말고도 mov, m4v, webm, mkv, avi, wmv를 받습니다. 서버가 파일 머리로 형식을 확인합니다. avi와 wmv는 브라우저가 재생하지 못해서 칸에 「내려받기」 안내가 뜹니다. H.265 mp4도 크롬에서는 안 열릴 수 있습니다.
- 큰 파일은 16MB 조각으로 나눠 4개씩 동시에 보냅니다(Cloudflare 요청당 100MB 제한). 끊기면 빠진 조각만 다시 보냅니다.

## 서버

API: `https://issue.intekplus.dev/demo/api/attachments` (issue-demo 서비스의 attachments.py). DB 위치와 표 구조는 공개 저장소라 여기에 적지 않습니다. 담당자에게 물어보세요.
한도: log 50MB, mp4 500MB, 항목당 50개.

## API

| 요청 | 설명 |
|---|---|
| `GET ?item=ID` | 항목의 파일 목록. log에는 `mp4_id`, mp4에는 `log_id` |
| `GET /videos` | 모든 mp4 (짝 log 이름, 이슈 제목 포함) |
| `POST /uploads` | `{item, item_title, kind, name, size, log_id?}` → `{upload_id, chunk, chunks}`. mp4는 `log_id` 필수 |
| `PUT /uploads/{uid}/{i}` | 조각 본문(순서 상관없음) |
| `POST /uploads/{uid}/complete` | 합치기. 빠진 조각이 있으면 409 `{missing:[...]}` |
| `GET /{id}/content` | 재생·내려받기, Range 지원 |
| `PUT /{id}/link` | mp4를 다른 log로 옮기기 `{log_id}` |
| `DELETE /{id}` | 삭제. 짝 mp4가 있는 log는 409 (mp4 먼저) |
