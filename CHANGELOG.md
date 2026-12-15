# CHANGELOG

## [현재] — 전체 리빌드 완료 + 성향 분석/추천 추가

---

### Phase 0 — 기반 정리

**버그 수정 및 환경 정리**

- `frontend/src/App.jsx`
  - `http://localhost:5001` 하드코딩 → `import.meta.env.VITE_API_URL` 환경변수로 교체 (Docker 환경 URL 버그 수정)
  - `fetchReadBooks`, `fetchClubs`, `handleRegisterUser`, `handleRegisterBook`, `handleCreateClub` 등 5곳에서 single quote → 백틱으로 수정 (URL 보간 미작동 버그)
  - `dangerouslySetInnerHTML` 제거, `stripHtml()` 유틸 함수로 대체 (Naver API HTML 태그 XSS 방지)
- `frontend/vite.config.js` — 로컬 개발용 프록시 추가 (`/api` → `localhost:5001`)
- `backend/.env.example` 신규 생성 (템플릿)
- `backend/.env` — `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `ANTHROPIC_API_KEY` 키 추가

---

### Phase 1 — 핵심 기능 MVP

**AI 모델 전환 (Gemini → Claude)**

- `/api/books/analyze` 엔드포인트를 Claude API로 교체
- 응답 구조 변경: `analysis` + `pages` + `questions.thematic` + `questions.perspective_shift`

**관점 전환 질문 (Perspective Shift)**

- 주제 기반 질문 3개 + 관점 전환 질문 2개를 단일 Claude 호출로 생성
- 관점 전환: 과학/물리학, 경제학, 역사적 맥락, 타 문화권, 저자 반대 논리 등 6가지 렌즈 중 선택

**커뮤니티 기능 구현**

- `posts`, `post_likes`, `comments` 테이블 추가
- `GET /api/community/posts` — 좋아요 수, 댓글 수, 내가 좋아요 눌렀는지 포함
- `POST /api/community/posts` — 글 작성
- `POST /api/community/posts/:id/like` — 좋아요 토글
- 프론트엔드: 글쓰기 모달, 하트 filled/unfilled 상태, 날짜 표시

**독서모임 참여 기능**

- `club_members` 테이블 추가
- `POST /api/clubs/:id/join`, `DELETE /api/clubs/:id/leave`, `GET /api/clubs/joined`
- 프론트엔드: 모임 상세 모달에 참여/탈퇴 토글 버튼

---

### Phase 2 — LangGraph 전환

**백엔드를 Node.js/Express → Python FastAPI + LangGraph으로 완전 교체**

디렉토리 신규 생성: `agent/`

```
agent/
├── main.py              # FastAPI 진입점, lifespan으로 DB 풀 초기화
├── state.py             # LangGraph State TypedDict 정의
├── db.py                # psycopg2 ThreadedConnectionPool + 테이블 초기화
├── routers/             # FastAPI 라우터
│   ├── books.py         # 책 검색, 분석, 서재 CRUD
│   ├── clubs.py         # 모임 CRUD + 참여/탈퇴
│   ├── community.py     # 커뮤니티 글/좋아요
│   └── users.py         # 유저 등록
├── graphs/
│   └── book_analysis.py # 책 분석 LangGraph 그래프
├── nodes/
│   ├── fetch_blog_reviews.py      # Naver Blog API 호출
│   ├── validate_reviews.py        # 리뷰 품질 판단 + 조건부 엣지 라우팅 함수
│   ├── analyze_and_questions.py   # Claude: 분석 + 주제 질문 생성
│   └── generate_shift_questions.py # Claude: 관점 전환 질문 생성
├── requirements.txt
└── Dockerfile
```

**책 분석 LangGraph 그래프 구조**

```
START
  → fetch_blog_reviews   (Naver Blog API, 재시도 시 키워드 변형)
  → validate_reviews     (리뷰 품질 판단)
      ├─ insufficient & retry_count < 2 → fetch_blog_reviews (재시도)
      └─ sufficient → analyze_and_questions
                          → generate_shift_questions
                              → END
```

핵심 개념: StateGraph, 조건부 엣지(add_conditional_edges), 노드(partial state dict 반환)

**docker-compose.yml**

- `backend` 서비스 → `agent` 서비스로 교체
- `env_file: ./backend/.env` 공유

---

### Phase 3 — 대화형 Q&A

**ConversationState 정의**

`state.py`에 `QATurn`, `ConversationState` TypedDict 추가

**대화형 Q&A LangGraph 그래프**

```
START
  → analyze_user_answer   (Claude: 답변에서 사용자 관점 추출)
  → generate_followup     (Claude: 관점 기반 개인화 후속 질문 생성)
  → END
```

**세션 API**

- `POST /api/sessions` — 토론 세션 생성, 첫 질문 저장
- `POST /api/sessions/:id/answer` — 답변 제출 → 그래프 실행 → 후속 질문 반환
- `GET /api/sessions/:id` — 세션 전체 Q&A 이력 조회

**DB 추가**: `reading_sessions`, `session_qa` 테이블

**프론트엔드**

- 분석 모달에 "토론 시작하기" 버튼 추가
- 채팅 형식의 Q&A 모달: AI 질문 버블 / 사용자 답변 버블 / 텍스트 입력창 / Enter 전송

---

### Phase 4 — 녹음 분석

**RecordingState 정의**

`state.py`에 `RecordingState` TypedDict 추가

**녹음 분석 LangGraph 그래프**

```
START
  → transcribe_audio          (OpenAI Whisper API: 음성 → 텍스트)
  → analyze_discussion        (Claude: 토론 요약 + 핵심 주제 추출)
  → generate_recording_questions (Claude: 다음 모임 후속 질문 4개 생성)
  → END
```

**녹음 API**

- `POST /api/recordings` — 오디오 파일 업로드 (multipart/form-data), Whisper 전사 후 Claude 분석, 결과 DB 저장
- `GET /api/recordings/:id` — 분석 결과 조회

**DB 추가**: `recordings`, `recording_analyses` 테이블

**프론트엔드**

- "녹음 분석" 탭 추가 (4번째 탭)
- 드래그앤드롭 + 클릭 파일 업로드 (MP3, MP4, WAV, OGG, WebM 지원)
- 분석 결과 화면: 전사 텍스트, 토론 요약, 핵심 주제 태그, 다음 모임 후속 질문

**의존성 추가**: `openai>=1.0.0`, `python-multipart>=0.0.9`

**환경변수 추가**: `OPENAI_API_KEY` (Whisper API 사용)

---

### Phase 4 추가 — 화자 분리 (Speaker Diarization)

**pyannote.audio 기반 화자 분리**

- `agent/nodes/diarize_speakers.py` — pyannote/speaker-diarization-3.1 모델로 화자 구간 추출
  - 싱글턴 패턴으로 모델 1회 로드 후 재사용 (`_pipeline` 모듈 전역)
  - `asyncio.to_thread()` 로 CPU-bound 작업을 스레드 풀에서 실행 (이벤트 루프 블로킹 방지)
- `agent/nodes/identify_user_speaker.py` — 등록된 목소리 샘플과 화자 임베딩 코사인 유사도 비교
  - pyannote/embedding 모델로 각 화자 클립 임베딩 추출 (`Inference` 클래스)
  - pydub으로 화자별 오디오 클립 추출 (~10초), scipy로 코사인 유사도 계산, 임계값 0.5
  - Whisper 세그먼트와 pyannote 세그먼트를 시간 overlap으로 정렬 → "나: ..." 레이블 전사 생성
- `RecordingState` 업데이트: `transcript_segments`, `diarized_segments`, `user_speaker_label`, `labeled_transcript`, `user_contributions` 필드 추가

**녹음 분석 그래프 5노드로 확장**

```
START
  → transcribe_audio          (Whisper verbose_json + timestamp_granularities)
  → diarize_speakers          (pyannote: 화자 구간 분리)
  → identify_user_speaker     (임베딩 코사인 유사도로 본인 화자 식별)
  → analyze_discussion        (화자 레이블 적용 전사 텍스트로 Claude 분석)
  → generate_recording_questions
  → END
```

**목소리 샘플 등록 API**

- `POST /api/users/{user_id}/voice-sample` — 오디오 파일 업로드, `uploads/voice_samples/user_{id}.{ext}`에 저장, DB 업데이트
- `users` 테이블에 `voice_sample VARCHAR(500)` 컬럼 추가

**Dockerfile 업데이트**

- `libsndfile1`, `ffmpeg` 시스템 패키지 추가
- torch/torchaudio CPU 전용 먼저 설치 (`--index-url https://download.pytorch.org/whl/cpu`, ~4GB 절감)

**의존성 추가**: `pyannote.audio>=3.1.0`, `scipy>=1.11.0`, `soundfile>=0.12.0`, `pydub>=0.25.0`

**환경변수 추가**: `HUGGINGFACE_TOKEN` (pyannote 모델 다운로드 — huggingface.co에서 약관 동의 필요)

**프론트엔드**

- 헤더 유저 프로필 옆 마이크 아이콘 버튼 → 클릭 시 오디오 파일 선택 → `POST /api/users/:id/voice-sample` 업로드
- 녹음 분석 결과 화면에 "화자별 전사 텍스트" (`labeled_transcript`) 우선 표시
- 화자 식별 성공 시 "내 발언" 섹션 (`user_contributions`) 별도 표시

---

### Phase 3 추가 — 독서 성향 분석 + 책 추천

**독서 성향 분석 LangGraph 그래프**

```
START
  → analyze_tendency  (Claude: Q&A 이력에서 독서 성향 패턴 추출)
  → END
```

- `GET /api/tendency/:user_id` — 사용자의 누적 Q&A 최대 50개를 분석해 성향 리포트 반환
- 리포트 구성: 성향 요약 / 자주 쓰는 관점 키워드 / 잘하는 영역 / 성장 가능 영역
- 프론트엔드: 책쌓기 탭 "내 독서 성향 분석" 버튼 → 모달 (그린/옐로 2열 카드)

**책 추천 LangGraph 그래프**

```
START
  → extract_preferences     (Claude: 읽은 책 목록에서 취향 요약 + 검색 키워드 추출)
  → search_book_candidates  (Naver Book API: 키워드 3개로 후보 최대 15권 수집, 읽은 책 제외)
  → rank_recommendations    (Claude: 취향과 후보 비교해 4권 선정 + 추천 이유)
  → END
```

- `GET /api/recommendations/:user_id` — 서재 기반 맞춤 도서 4권 추천
- 프론트엔드: 책쌓기 탭 "추천 도서 보기" 버튼 → 하단 인라인 섹션 (클릭 시 분석 모달 연동)

**state.py 추가**: `TendencyState`, `RecommendationState` TypedDict

---

## 현재 전체 API 엔드포인트

| Method | Path | 설명 |
|--------|------|------|
| GET | `/health` | 헬스 체크 |
| GET | `/api/books/search` | 책 검색 (Naver) |
| GET | `/api/books/analyze` | 책 분석 + 질문 생성 (LangGraph) |
| GET | `/api/books/read` | 서재 목록 |
| POST | `/api/books/read` | 서재에 책 추가 |
| GET | `/api/clubs` | 모임 목록 |
| POST | `/api/clubs` | 모임 개설 |
| GET | `/api/clubs/joined` | 내가 참여한 모임 목록 |
| POST | `/api/clubs/:id/join` | 모임 참여 |
| DELETE | `/api/clubs/:id/leave` | 모임 탈퇴 |
| GET | `/api/community/posts` | 커뮤니티 글 목록 |
| POST | `/api/community/posts` | 글 작성 |
| POST | `/api/community/posts/:id/like` | 좋아요 토글 |
| POST | `/api/users` | 유저 등록 |
| POST | `/api/sessions` | 토론 세션 생성 |
| POST | `/api/sessions/:id/answer` | 답변 제출 + 후속 질문 |
| GET | `/api/sessions/:id` | 세션 Q&A 이력 |
| POST | `/api/recordings` | 녹음 업로드 + 분석 |
| GET | `/api/recordings/:id` | 분석 결과 조회 |
| GET | `/api/tendency/:user_id` | 독서 성향 분석 |
| GET | `/api/recommendations/:user_id` | 맞춤 도서 추천 |

---

## 전체 DB 스키마 (현재)

```sql
users               -- 유저 (이름, 성별, 나이, 위치, 좌표)
read_books          -- 서재 (책 메타데이터 + 읽은 날짜)
clubs               -- 독서모임 (위치, 카테고리, 인원)
club_members        -- 모임 참여 (club_id, user_id)
posts               -- 커뮤니티 글
post_likes          -- 좋아요 (user_id, post_id)
comments            -- 댓글
reading_sessions    -- AI 토론 세션
session_qa          -- 세션 Q&A 이력 (질문, 답변, 순서)
recordings          -- 녹음 파일 메타 + 전사 텍스트
recording_analyses  -- 녹음 분석 결과 (요약, 주제, 후속 질문)
```

---

## 트러블슈팅 & 개선 기록

이 섹션부터는 위 Phase 로그("뭘 만들었다")와 다르게, **변경 전 상태 / 문제 / 원인 / 변경 내용**을 묶어서 기록합니다.
앞으로 작업할 때도 이 형식으로 계속 추가합니다.

### 다이브룸 — 시간 종료됐는데 "예정" 배지가 그대로 뜸

- **변경 전**: `DiveTab.jsx`에서 방 상태가 `scheduled`면 무조건 "예정" 배지를 표시.
- **문제**: `scheduled_at + 독서시간 + 토론시간`이 이미 지났는데도 방 상태 자체는 아직 `scheduled`로 남아있는 경우가 있어서, 실제로는 시간이 끝난 방인데 목록에는 "예정"이라고 뜸.
- **원인**: 배지 표시 조건이 DB의 `status` 컬럼만 보고, 현재 시각과 비교하는 계산을 안 했음.
- **변경 내용**: `isTimeUp` 계산(현재시각이 `scheduled_at + reading + discussion`을 지났는지)을 추가해서, 지났으면 "시간 종료" 배지로 바꿔 표시.

### PendingTimeConfirmModal — 예상 시간 표기가 두 군데서 따로 움직임

- **변경 전**: 상단에 "예상 시간"을 별도로 표시하고, 그 아래 분 단위 입력창이 또 따로 있었음.
- **문제**: 사용자가 아래 입력창의 시간을 수정해도 위쪽 "예상 시간" 표시는 그대로 남아있어서, 둘이 다른 값을 나타내는 것처럼 헷갈림.
- **원인**: 두 표시가 서로 다른 state를 참조하고 있었음(하나는 초기 추정값 고정, 하나는 사용자 입력값).
- **변경 내용**: `fmtMinutes(totalMin)` 헬퍼를 추가해서 상단 표시도 아래 입력창과 **같은 `minutes` state**로 계산하도록 통일. 이제 입력을 바꾸면 위 표시도 같이 바뀜.

### Docker 환경에서 코드를 수정해도 화면에 반영이 안 됨

- **변경 전**: `vite.config.js`에 파일 변경 감지 관련 설정이 없었음.
- **문제**: Docker(특히 Windows의 바인드 마운트) 환경에서는 기본 파일 시스템 이벤트 감지가 안 먹혀서, 컨테이너 안에서 코드를 고쳐도 브라우저에 반영되지 않음.
- **원인**: Vite의 기본 HMR 파일 감시 방식이 Docker 바인드 마운트의 파일 변경 이벤트를 못 받음(polling 방식이 아니라서).
- **변경 내용**: `DOCKER=true` 환경변수가 있을 때만 `watch: { usePolling: true }`, `hmr: { clientPort: 8080 }`를 켜도록 조건 추가. `docker-compose.yml`의 frontend 서비스에 `DOCKER=true` 추가.

### 책쌓기 — 완독한 책을 페이지 수 배지가 있는 리스트/카드로만 보여줌

- **변경 전**: "책쌓기" 화면이 리스트 보기만 있고, 각 책에 페이지 수 배지(`{book.pages||250}p`)를 붙여서 보여줬음.
- **문제**: (1) 카드형으로 보고 싶다는 요청, (2) 카카오 책 검색 API 자체에 페이지 수 필드가 없어서 `250`(더미값)으로 표시되는 책이 많았음 — 즉 배지가 부정확한 정보를 보여주는 상태.
- **원인**: 페이지 수 데이터 자체가 불완전한데, UI가 그걸 전제로 설계돼 있었음.
- **변경 내용**: 리스트를 6열 카드 그리드로 재설계하고, 페이지 수에 의존하지 않는 방식으로 전환 — 완독한 책을 나뭇잎처럼 매다는 SVG 나무 시각화를 새로 만듦(아래 항목에서 계속 발전).

### 책쌓기 나무 시각화 — 여러 차례 다듬은 과정

나무 시각화는 한 번에 완성된 게 아니라 아래 문제들을 순서대로 고치며 지금 모습이 됐습니다.

- **겹침 문제**: 황금각 스파이럴로만 잎(책)을 배치하니 캐노피가 좁을 때 잎끼리 절반 넘게 겹침 → 같은 층 안에서 이미 배치된 잎과 너무 가까우면 반지름을 늘리고 각도를 틀어 자리를 찾는 충돌 회피 로직 추가.
- **포도송이처럼 뭉치는 문제**: 책이 많아질수록 한 덩어리로만 뭉쳐서 나무가 안 자라고 옆으로만 퍼짐 → 8권마다 새 "층"을 만들어 나무가 위로 자라도록 티어 구조 추가.
- **조작 불편**: 확대된 상태에서 사용자가 위치/확대를 조절할 수 없었음 → 드래그(팬) + 마우스 휠 줌 추가(처음엔 Ctrl+휠로 넣었다가, "Ctrl 없이 휠만으로도 되게 해달라"는 요청으로 변경).
- **시각적 디테일**: 나무 몸통 옆에 불필요한 선이 보이고, 책 테두리가 전부 같은 초록색이라 밋밋하고, 캐노피에 불필요한 블러 광원 효과가 있었음 → 몸통 옆 선 제거, 책 테두리 색을 `leafGreen()` 함수로 잎마다 살짝씩 다른 초록 계열로 랜덤화, 글로우 효과 제거.
- **호버 시 가려짐**: 마우스를 올려도 다른 잎에 가려서 잘 안 보임 → hover한 잎을 앞으로 가져오고(z-index) 확대 + 제목 툴팁을 보여주도록 추가.

### 카드/그리드 — 특정 책 카드만 갑자기 커지는 버그

- **변경 전**: 책쌓기 리스트 보기(그리드)에서 책 하나가 유독 카드 하나만 다른 것보다 커 보임(특히 오른쪽 끝).
- **문제**: 이미지가 과도하게 큰 책이 있으면 그 칸만 커지면서 그리드 전체 균형이 깨짐.
- **원인**: CSS 그리드 아이템의 기본값 `min-width: auto` 때문에, 안에 든 `<img>` 원본 크기가 그리드 칸 너비보다 커지는 걸 그리드가 못 막음(그리드 아이템은 기본적으로 자기 콘텐츠보다 작아질 수 없음).
- **변경 내용**: 해당 그리드 아이템에 `minWidth: 0`을 추가해서 콘텐츠 크기와 무관하게 그리드가 칸 너비를 강제할 수 있게 함.

### Docker — 컨테이너가 Docker Desktop만 켜도 자동으로 실행됨

- **변경 전**: `docker-compose.yml`의 `db` 서비스에 `restart: always`가 걸려 있었음.
- **문제**: `docker compose up`을 한 적이 없어도, Docker Desktop을 그냥 실행만 하면 이 프로젝트의 DB 컨테이너가 알아서 켜져 있었음(원하지 않는 동작).
- **원인**: `restart: always`는 "컨테이너가 꺼지면 항상 다시 켜라"는 뜻인데, 이게 Docker 자체의 시작(데몬 재시작) 시점에도 적용돼서 컴포즈를 안 띄웠는데도 컨테이너가 살아있었음. `docker inspect`로 기존 컨테이너에 이 정책이 이미 박혀있는 걸 확인(compose 파일만 고쳐서는 기존 컨테이너에 반영 안 됨, 재생성 필요).
- **변경 내용**: `db` 서비스에서 `restart: always` 제거. 기존 컨테이너는 `docker compose up -d db`로 재생성해야 새 정책이 적용됨.

### 보안 점검 — 전체 코드/DB 점검 후 발견된 문제들

전체 코드 점검 요청에 따라 발견·수정한 보안 이슈들입니다.

- **계정 탈취 가능 버그**: `set_initial_password`(비밀번호 없는 계정에 처음 비밀번호 설정) 엔드포인트가 **공개 표시 이름(`name`)으로 계정을 조회**하고 있었음 → 누구든 다른 사람의 공개 닉네임만 알면 그 계정에 비밀번호를 걸고 탈취할 수 있는 구조. **변경**: 인증된 호출자(`Depends(get_current_user_id)`)의 **자기 계정만** 건드리도록 수정, 요청 바디의 `name` 필드 제거.
- **속도 제한(rate limit)이 사실상 꺼져 있던 문제**: `slowapi`의 `Limiter`는 설정돼 있었지만, FastAPI 앱에 `SlowAPIMiddleware`를 등록하는 코드가 빠져 있어서 **아무 라우트에도 실제로 적용되지 않고 있었음**(설정은 있는데 동작은 안 하는 상태). **변경**: 미들웨어 등록 + 로그인/회원가입/AI 호출 등 주요 엔드포인트에 `@limiter.limit(...)` 추가.
- **인증 없이/타인 명의로 호출 가능했던 엔드포인트**: `/api/sessions`, `/api/recommendations/{user_id}`, `/api/tendency/{user_id}`가 클라이언트가 보낸 `user_id`를 그대로 믿고 조회·저장했음 → 로그인 안 한 사람도 호출 가능했고, 로그인한 사람도 **남의 user_id를 넣어서** 남의 AI 분석을 공짜로 돌리거나 데이터를 볼 수 있었음. **변경**: 토큰에서 나온 `caller_id`만 신뢰하도록 수정, `tendency`/`recommendations`는 `caller_id != user_id`면 403.
  - 이 수정과 동시에, 프론트가 이 엔드포인트들을 호출할 때 **애초에 `Authorization` 헤더를 안 보내고 있던 것**도 같이 발견 → 보안만 고치면 로그인한 정상 사용자 기능이 그대로 깨지는 상황이라, 헤더 추가도 같이 처리.
- **Dockerfile이 프로덕션에 안 맞는 상태**: 컨테이너가 root로 실행되고, `--reload`가 항상 켜져 있었음(개발용 옵션이 운영에도 그대로 들어가는 구조). **변경**: 비root 유저(`appuser`) 추가, `--reload`는 `$UVICORN_EXTRA_ARGS` 환경변수로 조건부 적용.

### 책 검색 — 카카오에 없는 페이지 수를 보조 API가 있어도 못 채워주던 문제

- **변경 전**: 카카오 검색 결과와 OpenLibrary 보조 조회 결과를 합칠 때, 같은 ISBN이 중복되면 **나중 것을 그냥 버리는** 방식이었음.
- **문제**: 카카오 API는 구조적으로 페이지 수(`pages`) 필드가 없음. OpenLibrary 쪽엔 있는 경우가 있는데, 중복 제거 로직이 그 값을 버려버려서 결과적으로 페이지 수가 계속 비어 있었음.
- **원인**: "중복이면 버린다"였지, "중복이면 빈 칸을 채운다"가 아니었음.
- **변경 내용**: `_merge_book_sources()`를 만들어서, 먼저 나온 항목을 유지하되 **비어있는 필드만 나중 소스의 값으로 채우는(backfill)** 방식으로 교체. 같은 로직으로 이후 YES24 API를 세 번째 검색 소스로 추가(YES24는 `pages`를 직접 제공해서 커버리지가 더 좋아짐).

### 알림 — "모임 시작 전" 알림이 없다고 생각했는데, 사실은 다른 타이밍의 알림만 있었음

- **변경 전**: 다이브룸 목록에 "곧 시작!" 표시가 있긴 했음.
- **문제**: 이게 실제 푸시 알림이 아니라, **그 화면을 보고 있을 때만** 로컬에서 뜨는 수동적인 표시였음(앱을 안 보고 있으면 아무 것도 안 옴). 사용자가 "이거 말하는 거 아니지 않냐"고 지적한 게 맞았음.
- **원인**: 진짜 알림(기기 OS 레벨 푸시)이 아니라 탭이 열려 있을 때만 보이는 UI 요소였음.
- **변경 내용**: VAPID 기반 Web Push를 처음부터 구축 — `py_vapid`/`pywebpush`로 키 생성·발송, `APScheduler`로 1분마다 "시작 10분 전인 방"을 찾아 참가자 전원에게 푸시 발송, 프론트에 서비스워커(`sw.js`) + 구독/해지 토글 버튼 추가. DB에 `push_subscriptions` 테이블과 `dive_rooms.reminder_sent` 컬럼 추가(중복 발송 방지).

### 코드 정리 — 인증 헤더가 27곳에 각자 다르게 흩어져 있던 문제

- **변경 전**: `Authorization: Bearer ${user.token}` 헤더를 만드는 코드가 `App.jsx` 안에 약 27곳 제각각 흩어져 있었음.
- **문제**: 버그는 아니었지만, 한 곳만 패턴이 다르거나 빠지면 그 호출만 조용히 인증 없이 나가는 실수가 나기 쉬운 구조였음(실제로 위 보안 점검에서 그런 사례가 발견됨).
- **변경 내용**: `authHeaders(user, extra)` 헬퍼 하나로 통일, 27곳 전부 교체. (깃허브에 "코드 정리"로 커밋)

### 코드 정리 — 모달 닫기 버튼 스타일이 모달마다 조금씩 달랐던 문제

- **변경 전**: 모달 8개가 닫기(X) 버튼 스타일을 각자 인라인으로 따로 정의하고 있었음 — 디자인 토큰 값이 비슷하지만 완전히 똑같지는 않았음.
- **변경 내용**: `MODAL_CLOSE_BUTTON_STYLE` 상수로 통일하고 8개 모달에 적용(시각적으로 많이 다른 `ClubModal`/`BookModal`은 의도적으로 제외). (깃허브에 "모달정리"로 커밋)

### 소셜 로그인 — 버튼은 있는데 눌러도 "준비 중입니다"만 뜸

- **변경 전**: 카카오/네이버/구글 로그인 버튼과 백엔드 OAuth 콜백 로직은 이미 구현돼 있었음.
- **문제**: 프론트가 버튼 클릭 시 참조하는 `VITE_KAKAO_CLIENT_ID` 등 환경변수가 `docker-compose.yml`에 **값 없이 비어있는 채로**만 있어서, 실제로는 한 번도 로그인 페이지로 못 넘어가고 있었음(코드는 맞는데 설정값이 없는 상태).
- **변경 내용**: 환경변수에 실제 클라이언트 ID를 채우도록 안내/적용. ("소셜 로그인 관련" 커밋)

### 모바일 — 친구 기능·소셜 로그인 버튼 자체가 없음

- **변경 전**: 백엔드(`/api/friends/*`, `/api/auth/*/callback`)는 이미 다 구현돼 있었는데, 모바일 앱에는 친구 목록/요청 화면도, 소셜 로그인 버튼도 **전혀 없었음**(grep 0건으로 확인).
- **원인**: 웹 쪽 기능이 먼저 만들어지고 모바일 포팅이 그 뒤를 못 따라간 상태.
- **변경 내용**: `friends.tsx`(친구 목록/받은 요청), `user/[id].tsx`(상대 프로필 + 친구 요청 액션), `profile.tsx`에 소셜 로그인 버튼 3종, `community.tsx` 게시글 작성자 탭→프로필 이동 추가.
  - 추가로, 모바일은 리다이렉트 URI가 `bookstory://oauth-callback` 같은 **커스텀 스킴**이어야 해서, 백엔드 `oauth.py`의 콜백 3개가 웹 기본값(`FRONTEND_URL`) 대신 **클라이언트가 보낸 redirect_uri를 쓸 수 있도록** 파라미터를 추가해야 했음(이게 없으면 모바일에서는 토큰 교환 자체가 실패함 — OAuth 스펙상 authorize 요청과 토큰 교환 요청의 redirect_uri가 정확히 같아야 함).

### 모바일 — "AI 페르소나 대화가 없다"고 판단했는데 실제론 있었음

- **변경 전**: 코드 점검 없이 "모바일엔 AI와의 토론 준비 대화 기능이 없다"고 보고함.
- **문제**: 실제로 코드를 열어보니 올빼미 캐릭터와의 채팅 UI, API 연동이 **이미 다 구현돼 있었음** — 이전 보고가 틀렸던 것. 진짜로 빠진 건 웹에 있는 "독서 종료 10분 전 자동으로 대화창 열기" 동작 하나뿐이었음.
- **변경 내용**: `dive-room/[id].tsx`에 그 자동 오픈 트리거(`phase === 'reading' && remaining <= 10분`)만 추가해서 웹과 동작을 맞춤.

### 모바일 — 바코드 스캔 자체가 없음

- **변경 전**: 웹에는 ZXing 기반 바코드 스캔이 있었지만, 모바일에는 카메라 관련 네이티브 모듈조차 설치돼 있지 않았음.
- **변경 내용**: `expo-camera` 설치 + 카메라 권한 설정(`app.json`), `BarcodeScanModal.tsx` 신규 작성(ISBN-13 `978/979` 패턴만 인식), `search.tsx`에 스캔 버튼 추가. 백엔드 `/api/books/by-isbn`(YES24 우선, 카카오 폴백)을 그대로 재사용.

### 모바일 — 책쌓기가 옛날 방식(단순 책더미)에 머물러 있었음

- **변경 전**: 모바일 "책쌱기" 화면은 `tower/list` 토글의 단순 책더미(`BookSpine`)만 있었고, 웹에서 이번에 새로 만든 SVG 나무(층 구조, 겹침 방지, 팬/줌)는 전혀 반영이 안 돼 있었음.
- **변경 내용**: 나무 레이아웃 계산 로직을 `bookTreeLayout.ts`로 그대로 포팅(순수 수학이라 플랫폼 무관하게 재사용 가능), `react-native-svg` + `react-native-gesture-handler`로 렌더링. 터치 환경이라 호버가 없는 대신 **탭하면 확대+맨 앞으로** 오는 방식으로 대체.

### 카카오맵 API 키가 소스코드에 그대로 하드코딩돼 있었음

- **변경 전**: `frontend/index.html`에 카카오맵 JS SDK 키가 평문으로 박혀 있었음(`appkey=995cb2d47983...`).
- **문제**: 도메인 제한이 걸린 공개용 키라 심각한 보안 취약점은 아니지만, 키 교체·환경별(로컬/운영) 분리가 안 되는 구조였음.
- **변경 내용**: Vite의 `%VITE_KAKAO_MAPS_KEY%` HTML 치환 기능을 이용해 env로 분리. `frontend/.env`(실값, gitignore)·`.env.example`(템플릿) 추가, `docker-compose.yml`·`DEPLOYMENT.md`에도 반영.

### 모바일 — 모임 목록에 거리(km) 표시 자리는 있는데 항상 비어 있음

- **변경 전**: `clubs.tsx`에 `club.distance != null`일 때 "~km"를 보여주는 UI는 있었지만, **그 distance 값을 계산하는 코드가 모바일 어디에도 없었음**(always `undefined`).
- **원인**: 웹에서만 거리 계산(`getDistance` + 정렬)을 했고, 모바일로 포팅이 안 됨.
- **변경 내용**: 웹과 동일한 하버사인 공식을 `mobile/utils/distance.ts`로 포팅해서 실제로 계산·정렬되게 함.

### 동네모임 거리 추천이 실제 거리와 무관하게 뒤섞여 보임

- **변경 전**: 거리 계산이 정확한 위도/경도(`lat`/`lng`) 좌표에만 의존했고, 좌표가 없으면 무조건 거리를 999999로 처리해서 정렬에서 전부 동률 처리됨.
- **문제**: 사용자가 "위치를 텍스트로 타이핑만 하고 자동완성 목록에서 항목을 클릭하지 않으면" 좌표가 비어있는데, 이게 꽤 흔한 입력 패턴이었음 — 좌표 없는 사용자/모임이 전부 동률(999999)로 묶여서, 그 안에서는 DB가 반환한 순서 그대로 나와 거리와 무관하게 뒤섞인 것처럼 보임. 모바일은 한 술 더 떠서 모임 생성 화면에 애초에 위치 자동완성 자체가 없어서 좌표가 **절대** 채워질 수 없는 구조였음.
- **원인**: "정확한 좌표가 있어야만 거리 계산 가능"이라는 전제가 너무 엄격했음. 반면 사용자는 "영등포구"처럼 구 이름 단위로만 알아도 충분히 "가까운 동네" 판단이 가능하다고 지적.
- **변경 내용**: `getClubDistance(user, club)` 추가 — ① 둘 다 정확한 좌표가 있으면 기존처럼 정밀 계산, ② 아니면 위치 텍스트에서 **서울 25개 자치구 이름**을 인식해 그 구의 중심좌표로 대체 계산(좌표 핀을 안 찍어도 동작), ③ 그것도 안 되면 거리 모름으로 처리. 웹·모바일 양쪽에 동일하게 적용.

### 전체 재점검(백엔드/웹/모바일 병렬 리뷰) — 보안 이슈 6건 수정

이 세션에서 쌓인 작업을 백엔드·웹·모바일로 나눠 전체 재점검한 뒤, 그중 보안에 해당하는 6건을 수정.

- **`GET /api/users/{user_id}`가 인증 없이 개인정보를 그대로 노출**
  - **변경 전**: `_public_user()`가 `password_hash`만 제거하고 나머지는 전부 반환.
  - **문제**: `lat`/`lng`(정확한 집 위치), `email`, `oauth_id`, 음성샘플 경로까지 `user_id`만 알면(순차 증가하는 정수라 그냥 긁으면 됨) 누구나 조회 가능했음. 이번 세션에 추가한 모바일 `getProfile()`/웹 `UserLibraryModal`이 둘 다 이 엔드포인트를 씀.
  - **원인**: 블랙리스트(제거할 필드만 지정) 방식이라, 새 컬럼이 추가될 때마다 터지는 구조였음.
  - **변경 내용**: `_public_profile()`을 새로 만들어 화이트리스트(`id`/`name`/`location`/`profile_image`)로 전환. 본인에게 로그인/가입/수정 응답으로 돌려주는 `_public_user()`는 그대로 유지(용도가 다름).

- **독서 통계 공개 토글(`stats_public`)이 서버에서 실제로는 안 지켜짐**
  - **변경 전**: `/api/users/{id}/stats`와 `/api/reading/stats/{id}`(같은 역할을 하는 중복 엔드포인트가 두 개 있었음) 둘 다 `stats_public` 값을 응답에 담아주기만 하고, 그 값으로 실제 수치를 가리진 않았음.
  - **문제**: 사용자가 프로필에서 "비공개"로 꺼놔도 책 수/독서 시간이 그대로 노출됨.
  - **변경 내용**: 두 엔드포인트 다 호출자가 본인이 아니고 `stats_public`이 꺼져 있으면 수치를 `null`로 가림.

- **`/api/sessions/{id}/answer`에 인증 체크가 통째로 빠짐**
  - **변경 전**: 세션 소유자 확인 없이 `session_id`만 맞으면 누구나 답변 제출 가능.
  - **문제**: 로그인 없이도 남의 Q&A 세션에 답변을 보내 그때마다 유료 Claude 호출을 돌릴 수 있었음 — `recommendations`/`tendency`를 고칠 때 같이 고쳐야 했는데 빠졌던 형제 엔드포인트.
  - **변경 내용**: 세션에 주인(`user_id`)이 있으면 그 사람만 답변 가능하도록 체크 추가(주인 없는 비로그인 세션은 기존처럼 그대로 허용). 같은 문제가 있던 `GET /api/sessions/{id}`도 함께 수정. 이 과정에서 프론트(`App.jsx`)의 `handleSubmitAnswer`가 애초에 `Authorization` 헤더를 안 보내고 있던 것도 발견해 같이 추가(안 그러면 로그인한 본인도 403 맞음).

- **Rate limiter가 배포 환경(Render)에서 전원을 한 사람처럼 취급할 수 있었음**
  - **변경 전**: `uvicorn` 실행 커맨드에 `--proxy-headers` 옵션이 없었음.
  - **문제**: 리버스 프록시 뒤에서는 모든 요청의 `request.client.host`가 프록시 자신의 IP로 찍혀서, IP 기준 rate limit(로그인/가입 등)이 사실상 무의미해짐.
  - **변경 내용**: `agent/Dockerfile`의 CMD에 `--proxy-headers --forwarded-allow-ips='*'` 추가 — 프록시가 보낸 `X-Forwarded-For`를 신뢰해 실제 클라이언트 IP로 복원.

- **`users.name`에 DB 유니크 제약이 없어서 중복 계정 생성 가능**
  - **변경 전**: 이름 중복 체크가 "조회 후 삽입"(check-then-insert)뿐이라 동시 가입 레이스에 취약했고, OAuth 자동가입 경로는 중복 체크 자체가 없었음.
  - **문제**: 이름으로 로그인을 조회하는 구조라, 같은 이름의 계정이 여러 개 생기면 로그인이 꼬일 수 있음 — 예전 계정탈취 버그와 같은 근본 원인.
  - **변경 내용**: `users.name`에 부분 유니크 인덱스 추가(기존 중복 데이터가 있어도 전체 마이그레이션이 안 죽도록 savepoint로 격리). `register_user`는 유니크 위반 시 409로 변환, OAuth `_get_or_create`는 닉네임이 겹치면 `oauth_id` 뒷자리를 붙여 재시도.

- **카카오/구글 OAuth가 이메일 인증 여부를 안 보고 계정을 자동 연결**
  - **변경 전**: provider가 돌려준 이메일이 있으면 무조건 그 이메일을 쓰는 기존 계정에 연결.
  - **문제**: provider의 이메일 인증 플래그를 안 봐서, 미인증 이메일 클레임으로 기존 계정에 로그인될 이론상 경로가 있었음.
  - **변경 내용**: 카카오는 `is_email_verified`, 구글은 `verified_email` 플래그를 확인해서, 인증된 경우에만 기존 계정에 자동 연결. 네이버는 별도 플래그가 없어 이메일 존재 자체를 인증된 것으로 간주(네이버 계정 특성상 타당).

나머지(스케줄러 멀티워커 중복 알림, 알림 발송 윈도우가 틱에 1:1로 묶인 문제, 바코드 스캐너 카메라 재시작, 나무 줌 리스너 끊김, 모바일 친구 끊기 확인창 누락, 핀치줌 워클릿 에러 가능성 등)은 보안 범주가 아니라서 이번 수정에서는 제외 — 다음 차례에 처리.

### 전체 재점검 — 기능 버그 수정

위 재점검에서 보안이 아닌 "실사용에 문제" 범주로 분류했던 것들을 마저 수정.

- **모바일 `user/[id].tsx`: 이미 친구인 사람의 "친구" 배지를 누르면 확인 없이 바로 절교됨**
  - **변경 전**: `handleFriendAction`의 세 번째 분기(`else if (friendStatus.id)`)가 "내가 보낸 요청 취소"와 "친구 끊기"를 구분 안 하고 같이 처리.
  - **문제**: `status === 'accepted'`도 `id`가 있으니 똑같이 이 분기로 빠져서, 버튼 라벨은 그냥 "친구"인데 누르면 바로 삭제됨. `friends.tsx`는 확인창이 있는데 이 화면만 빠져 있었음.
  - **변경 내용**: `accepted` 상태일 때는 `Alert.alert` 확인창을 먼저 띄우고, 확인해야만 삭제하도록 분리.
- **모바일: 방금 보낸 친구 요청을 취소할 방법이 없음**
  - **변경 전**: `sendRequest()` 호출 후 응답을 버리고 로컬 state를 `{ status: 'pending', is_requester: true }`로만 채워서 `id`가 없었음.
  - **문제**: 취소하려면 `friendStatus.id`가 있어야 하는데 없어서, 화면을 나갔다 들어오기 전까진 취소 버튼이 아무 반응이 없었음.
  - **변경 내용**: `friendsApi.sendRequest`에 응답 타입을 지정하고, 생성된 요청의 `id`를 그대로 로컬 state에 반영.
- **모바일 나무 시각화 핀치줌이 런타임에 터질 가능성**
  - **변경 전**: `clamp()`가 평범한 함수인데, Reanimated 워클릿(`onUpdate`) 안에서 호출됨.
  - **문제**: Reanimated 바벨 플러그인이 제스처 콜백 자체는 자동으로 워클릿화하지만, 그 안에서 참조하는 다른 함수까지 자동으로 워클릿화해주진 않아서 UI 스레드에서 `clamp` 참조 에러가 날 수 있었음.
  - **변경 내용**: `clamp` 함수 본문 첫 줄에 `'worklet'` 지시어 추가. 겸사겸사 `computeBookTreeLayout(books)`가 탭/줌 같은 무관한 렌더에도 매번 재계산되던 것도 `useMemo`로 정리.
- **웹 바코드 스캐너가 15~30초마다 카메라를 재시작함(깜빡임)**
  - **변경 전**: `handleBarcodeDetected`가 `App.jsx` 렌더마다 새로 만들어지는 평범한 함수.
  - **문제**: `BarcodeScanModal`의 `useEffect`가 이 함수를 의존성으로 물고 있는데, `App.jsx`가 친구요청 폴링(15초)·다이브룸 폴링(20~30초) 때문에 계속 재렌더되면서 그때마다 카메라 스트림이 통째로 재시작됨.
  - **변경 내용**: `handleBookClick`/`handleBarcodeDetected`를 `useCallback`으로 고정.
- **웹 나무 시각화: 리스트뷰↔타워뷰 왔다갔다 하면 휠 줌이 멈춤**
  - **변경 전**: 휠 리스너를 붙이는 `useEffect`의 의존성이 `completedBooks.length > 0`뿐.
  - **문제**: 뷰 토글로 뷰포트 div가 재마운트돼도 `completedBooks.length`의 참/거짓은 안 바뀌어서 effect가 재실행 안 되고, 리스너는 이미 사라진 이전 DOM 노드에 붙은 채로 남음.
  - **변경 내용**: 의존성 배열에 `viewMode` 추가.
- **웹 푸시 구독 실패를 조용히 무시함**
  - **변경 전**: `/api/push/subscribe` POST의 응답 상태를 확인 안 함.
  - **문제**: 서버 저장이 실패해도 브라우저는 구독된 채로 남아 "알림 켜짐"으로 보이지만 실제로는 아무 것도 안 옴.
  - **변경 내용**: 응답이 실패하면 브라우저 구독도 되돌리고(`sub.unsubscribe()`) 에러를 던져 토스트로 알림.
- **리마인더 스케줄러가 밀린 틱을 영영 놓침 / 한 방 처리 실패가 나머지 방까지 막음**
  - **변경 전**: 알림 대상 조회가 "정확히 10~11분 전" 1분 슬라이스였고, 방 하나 처리 중 에러가 나면 `for` 루프 전체가 멈췄음.
  - **문제**: 틱이 한 번이라도 밀리면 그 방은 그 슬라이스가 다시 안 와서 알림을 영영 못 받음. 또 한 방에서 웹푸시 이외의 에러(DB 일시 오류 등)가 나면 그 틱의 나머지 방들도 같이 스킵됨.
  - **변경 내용**: 조회 조건을 "아직 안 보냈고 10분 이내로 다가온 모든 방"(+ 너무 오래된 건 제외하는 하한)으로 바꿔 매 틱마다 따라잡게 하고, 방 단위로 try/except를 둘러 한 방의 실패가 나머지에 번지지 않게 함.
- **OpenLibrary의 ISBN-10/13 우선순위가 카카오·YES24와 달라 페이지 수 병합이 조용히 실패**
  - **변경 전**: `_ol_to_naver`가 OpenLibrary가 내려주는 ISBN 목록의 `[0]`번을 그냥 사용.
  - **문제**: 카카오·YES24 변환 함수는 둘 다 13자리를 우선하는데 OpenLibrary만 안 그래서, 같은 책인데 ISBN 자릿수가 달라 `_merge_book_sources()`의 문자열 매칭이 실패하고 `pages` 보강이 안 붙는 경우가 있었음.
  - **변경 내용**: 다른 두 소스와 같은 방식으로 13자리를 우선 선택하도록 수정.
- **친구 요청 동시 경합 시 반대 방향 중복 행이 남을 수 있음**
  - **변경 전**: `UNIQUE(requester_id, addressee_id)`가 방향이 있는 제약이고, 앱 레벨 중복 체크도 check-then-insert.
  - **문제**: A→B와 B→A를 거의 동시에 보내면 둘 다 체크를 통과해 반대 방향 중복 행 두 개가 남을 수 있었음.
  - **변경 내용**: `LEAST/GREATEST` 기반 양방향 유니크 인덱스 추가(기존 중복 있어도 안전하게 savepoint로 격리), `send_request`는 유니크 위반 시 409로 변환.
- **관리자 PIN 비교가 타이밍 공격에 노출**
  - **변경 전**: `body.password != ADMIN_ENTRY_PASSWORD`로 단순 비교.
  - **변경 내용**: `secrets.compare_digest`로 상수 시간 비교로 교체.
- **다이브룸 AI 대화 자동 오픈이 진행 중인 대화를 덮어씀**
  - **변경 전**: "독서 종료 10분 전" 자동 오픈 시점에 메시지 배열을 무조건 오프닝 멘트 하나로 교체(웹·모바일 공통).
  - **문제**: 사용자가 이미 수동으로 대화창을 열어 몇 마디 나눈 상태였다면 그 내용이 통째로 사라짐.
  - **변경 내용**: 메시지가 비어있을 때만 오프닝 멘트를 채우도록 수정.

**이번에도 제외한 것**: 모바일 커스텀 스킴(`bookstory://`) 리다이렉트를 구글 OAuth가 받아줄지는 코드로 확정할 수 없어서(구글 콘솔 클라이언트 타입 문제) 보류 — 실기기 테스트 필요. 스케줄러 멀티워커 중복 알림은 지금 단일 워커라 당장 영향 없어 보류.
