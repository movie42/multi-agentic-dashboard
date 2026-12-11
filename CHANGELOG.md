# Changelog

버전은 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다. `package.json`의 `version`이 데스크톱 앱(sia.app) 버전으로 그대로 들어갑니다.

## [1.0.1] - 2026-12-11

### 변경

- 앱 이름을 Agent Control에서 sia로 바꿈: 앱 번들 `sia.app`, 창 제목, MCP 서버 이름 `sia`(도구는 `mcp__sia__*`), 데몬 메시지 접두 `[sia]`, 환경 변수 `SIA_*`
- 데이터 폴더 `~/.local/share/agent-control`, 앱 데이터 폴더(`Agent Control`), 번들 ID, 스킬 이름 `ac-worktree`, `docs/agent-control`는 아직 예전 이름 그대로 둠. 예전 접두 · 도구 이름 · 환경 변수도 계속 읽음

## [1.0.0] - 2026-12-11

Next.js를 걷어내고 화면과 API 서버를 나눴습니다.

### 바뀜

- 화면은 Vite로 빌드합니다. 창 주소를 보고 화면 8개 중 하나를 불러옵니다.
- API 54개는 Hono로 만든 Node 서버가 받습니다. 주소와 응답은 그대로입니다.
- 데스크톱 앱은 서버 묶음 하나가 화면 파일과 API를 같이 내줍니다.
- `bun run dev`는 Vite 개발 서버를 띄웁니다. 주소는 전과 같은 `127.0.0.1:3100`이고, API도 같은 주소에서 받습니다.
- `bun run build`는 `dist/server`에 서버 묶음과 화면 파일을 만듭니다. `bun run start`는 그 묶음을 띄웁니다.
- e2e가 화면에 넘기는 데몬 주소 환경 변수가 `NEXT_PUBLIC_RUNNER_ORIGIN`에서 `VITE_RUNNER_ORIGIN`으로 바뀌었습니다.
- 개발 서버의 세션 캐시 기본 위치가 `.next/cache/agent-control`에서 `node_modules/.cache/agent-control`로 바뀌었습니다.

### 삭제

- `next`, `eslint-config-next`, `server-only` 패키지와 `next.config.ts`, `proxy.ts`, `app/` 폴더

## [0.1.0] - 2026-11-03

첫 버전.

### 추가

- 에이전트를 `내 차례` / `에이전트 작업 중` / `쉬는 중`으로 나눈 차례별 목록, 줄마다 답장 · 이동 버튼
- worktree별 flow 작업 단계를 보여 주는 단계별 보기
- 프로젝트 화면에서 기능 문서(`feature.json`) 단위 worktree 묶음, `rebase 필요` · `같은 파일 수정` · `공용 작업 대기` 경고, 새 세션 · 터미널로 버튼
- Claude Code 권한 요청과 `AskUserQuestion` 질문을 카드에서 바로 답하는 권한 요청 훅
- 카드의 빠른 답장, 이미지 · 파일 첨부(Finder 선택 · 드래그 앤 드롭 · 붙여넣기)
- 지난 Claude 세션 찾기와 Orca에서 다시 열기
- 알림, Dock 개수 표시, ⌘K 검색 팔레트, 키보드 단축키
- Electron 데스크톱 앱, `⌃⌥Space`로 열기 · 숨기기

[1.0.1]: https://github.com/movie42/multi-agentic-dashboard/releases/tag/v1.0.1
[1.0.0]: https://github.com/movie42/multi-agentic-dashboard/releases/tag/v1.0.0
[0.1.0]: https://github.com/movie42/multi-agentic-dashboard/releases/tag/v0.1.0
