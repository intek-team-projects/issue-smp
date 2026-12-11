# issue-smp

반도체 머신비전 검사장비 SW 이슈관리대장(**합성 데이터**) 질의응답 공개 데모 화면입니다.

- 정적 페이지(HTML·CSS·JS)만 있습니다. 빌드 과정이 없습니다.
- 질문은 데모 API(`https://issue.intekplus.dev/demo/api/ask`)로 보냅니다. 검색·집계와 답변 생성은 그 서버가 맡습니다.
- 이 저장소에는 API 키, 토큰, 데이터가 없습니다. 이 저장소에 넣으면 안 됩니다(공개 저장소).

## Vercel 배포

1. Vercel → Add New → Project → 이 저장소 Import
2. Framework Preset: **Other**, Build Command: 비움, Output Directory: 비움(루트)
3. Deploy — 환경변수는 필요 없습니다

## 로컬 실행

```
npm install
npm run dev     # http://localhost:3000 — 화면 + api/*.js 함께 실행
```

- AI 필드 확인·Jira 등록을 쓰려면 저장소 루트의 `.env`(git 제외)에 `CLAUDE_KEY`, `JIRA_DOMAIN`, `JIRA_EMAIL`, `JIRA_TOKEN`, `JIRA_PROJECT`, `JIRA_ISSUE_TYPE`을 넣습니다. 배포 환경은 Vercel 환경 변수에 같은 이름으로 넣습니다.
- 시험: `npm test`

## Jira 등록은 각자 자기 계정으로

배포 사이트에서는 공용 토큰 대신 사람마다 자기 Jira 계정을 연결합니다(Atlassian OAuth 2.0). 처음 등록할 때 「Jira 연결」 단추가 나오고, 연결한 뒤 만드는 이슈는 그 사람 이름으로 남습니다.

- Vercel 환경 변수: `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET`(Secret). 필요하면 `JIRA_SITE`(기본 `sciamat.atlassian.net`).
- Atlassian 개발자 콘솔 앱 `issue-smp`: 권한 `read:jira-work`·`write:jira-work`·`read:jira-user`, 콜백 `https://issue-smp.vercel.app/api/jira/callback`, 배포 상태 「Sharing within organization」.
- 연결 정보는 서버에 저장하지 않습니다. 암호화한 쿠키로 각자 브라우저에만 둡니다. `JIRA_CLIENT_SECRET`을 바꾸면 모든 연결이 풀립니다.
- 로컬에서 연결까지 시험하려면 콘솔 앱에 `http://localhost:3000/api/jira/callback`을 콜백으로 더 넣고 `.env`에 `JIRA_REDIRECT_URI`를 같은 값으로 넣습니다. 연결이 없고 `JIRA_TOKEN`이 있으면 예전처럼 토큰 주인 이름으로 등록됩니다.

## Jira 사이트 고르기(설정)

사이드바 아래 「Jira 연결」(연결되면 「Jira 연결완료」) 또는 ⚙ 설정에서 이슈를 만들 Jira 사이트를 고릅니다(브라우저마다 저장).

| 사이트 | 공용(봇) 토큰 환경 변수 |
|---|---|
| sciamat.atlassian.net | `JIRA_DOMAIN`, `JIRA_EMAIL`, `JIRA_TOKEN`, `JIRA_PROJECT`(기본 TCW), `JIRA_ISSUE_TYPE`(기본 일반요청) |
| do-intekplus.atlassian.net | `ATLASSIAN_DOMAIN`, `JIRA_BOT_EMAIL`, `JIRA_API_TOKEN`, `JIRA_DO_PROJECT`(기본 TCM2 · [Template] CX Management), `JIRA_DO_ISSUE_TYPE`(기본 Issue&VOC) |

- 고른 사이트에 개인 계정(OAuth)으로 연결돼 있으면 그 계정으로, 아니면 그 사이트 공용 토큰으로 만듭니다. 고른 사이트에 접속 정보가 없으면 다른 사이트로 대신 만들지 않습니다.
- `JIRA_DEFAULT_SITE`: 고르지 않았을 때 쓸 사이트(기본 `sciamat`).
