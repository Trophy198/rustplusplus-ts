# rustplusplus v2 TODO

항목 순서는 `alle_playground`를 따릅니다. 체크한 항목은 `main`에 구현된 기능입니다. 부분 이식은 남은 범위를 함께 적었습니다. **Rust+ 제한** 표시는 체크 여부와 별개로, 현재 공식 서버에서 받을 수 없는 데이터나 사용할 수 없는 동작을 뜻합니다. [마커 변경](https://rust.facepunch.com/news/power-trip) · [CCTV 및 상자·폭발 마커 변경](https://rust.facepunch.com/news/r-u-s-t)

## Slash commands
- [x] smartalarm
- [x] alias
- [x] blacklist
- [x] camera — **main 구현** `/camera id`로 개인 CCTV·드론·터렛의 현재 화면을 사진으로 조회. 서버에 접속하지 않은 페어링 계정이 필요하며 HD 보기는 미지원
- [x] cctvcodes
- [x] craft — **main 구현** `/craft`에서 아이템 이름·단축 이름 또는 ID와 제작 횟수로 재료와 시간을 조회
- [x] credentials — 등록한 Discord 서버에만 페어링·알림 적용. 여러 서버에서 쓰려면 각각 `/credentials add`
- [x] decay — **main 구현** `/decay`로 아이템·건축 부재·탈것의 HP별 예상 부식 시간 조회
- [x] despawn — **main 구현** `/despawn`에서 이름·단축 이름 또는 아이템 ID로 바닥에 떨어진 아이템의 기본 소멸 시간 조회
- [x] help
- [x] item — **main 구현** `/item`에서 이름·단축 이름·ID로 아이템 정보를, 건축 부재·탈것 이름으로 부식과 유지 비용 등 등록된 수치를 조회
- [x] leader — **main 구현** `/leader member`로 팀원에게 위임. 현재 리더의 서버 페어링 사용
- [x] map
- [ ] market — **부분 이식** `/market search`는 실제 수신한 마커의 판매·구매 주문을 조회. **Rust+ 제한** 공식 서버의 전체 자판기 마커 미제공. 주문 구독 미이식
- [x] players — **main 구현** `/players name`은 Rust+ 팀원의 접속 상태와 서버 전체 인원수를 표시합니다. `/players link`로 서버 ID를 연결하고 `.env`에 `RPP_BATTLEMETRICS_TOKEN`을 설정하면 공개 온라인 명단을 이름 또는 `/players playerid`로 검색할 수 있습니다. `/players history`에서는 연결 후 관측한 공개 ID의 접속 시간·이름 변경을 조회합니다. 공개 명단 이탈은 오프라인 여부를 확정하지 않습니다.
- [x] recycle — **main 구현** `/recycle`로 재활용기 종류별 1개 산출물·확률과 지정 수량의 최종 재료 기대값 조회
- [x] research — **main 구현** `/research`로 연구대 비용, 필요한 작업대 등급과 테크 트리의 개별·누적 해금 비용 조회
- [x] reset
- [x] role — **main 구현** 전체 역할·관리자 역할과 `/role channel`의 채널별 역할. 채널 역할은 전체 역할을 대체하며 그 채널의 버튼에도 적용. servers·settings는 관리자 전용
- [x] stack — **main 구현** `/stack`으로 이름·단축 이름·아이템 ID에 해당하는 한 슬롯의 기본 중첩 한도 조회
- [x] storagemonitor
- [x] smartswitch
- [x] upkeep — **main 구현** `/upkeep`으로 아이템 또는 건축 부재 하나의 유지 재료와 수량 범위 조회
- [x] uptime — **main 구현** `/uptime bot`은 Discord 준비 이후, `/uptime server`는 선택한 서버에 마지막으로 Rust+ 연결이 성립한 이후의 시간
- [x] voice
- [x] web — `/web password·link·disable`로 디스코드 서버별 팀 타임라인 웹 페이지 접속 관리

## In-Game commands
- [x] afk
- [x] alive
- [x] cargo — **Rust+ 제한** 화물선 위치와 입출항
- [x] chinook — **Rust+ 제한** CH47 위치와 이벤트
- [x] connection
- [x] craft — **main 구현** `!craft 아이템 [횟수]` 또는 `!제작`으로 저장소의 제작법 조회
- [x] death
- [x] decay — **main 구현** `!decay 대상 [HP]` 또는 `!부식`으로 등록된 환경별 부식 시간 조회
- [x] deepsea — **Rust+ 제한** 자판기 마커로 추정하던 활성 시간
- [x] despawn — **main 구현** `!despawn 아이템` 또는 `!소멸 아이템`으로 동일한 소멸 시간 조회
- [ ] events — **Rust+ 제한** 아래 RustPlus events의 마커 기반 이벤트
- [x] heli — **Rust+ 제한** 순찰 헬기 위치와 격추
- [x] large — **Rust+ 제한** 대형 오일리그 중무장 과학자 호출과 상자 타이머
- [x] leader — **main 구현** `!leader`로 자신에게, `!leader 이름` 또는 `!leader SteamID`로 팀원에게 위임
- [x] marker
- [ ] market — **부분 이식** `!market search <all|sell|buy> <아이템>` 또는 `!마켓 search`. **Rust+ 제한** 공식 서버의 전체 자판기 마커 미제공. 주문 구독 미이식
- [x] mute
- [x] note
- [x] offline
- [x] online
- [x] player — **main 구현** `!player 이름` 또는 `!players`로 온라인 이름을 검색합니다. BattleMetrics를 사용할 수 없으면 Rust+ 팀원 명단에서 검색합니다.
- [x] pop
- [x] prox
- [x] recycle — **main 구현** `!recycle` 또는 `!재활용`으로 수량·재활용기 종류에 따른 최종 재료 기대값 조회
- [x] research — **main 구현** `!research` 또는 `!연구`로 이름·단축 이름·아이템 ID에 해당하는 연구 비용 조회
- [x] send
- [x] small — **Rust+ 제한** 소형 오일리그 중무장 과학자 호출과 상자 타이머
- [x] stack — **main 구현** `!stack` 또는 `!스택`으로 한 슬롯의 기본 중첩 한도 조회
- [x] steamid — **main 구현** `!steamid`는 팀 채팅 발신자의 Steam ID를, `!steamid 이름`은 현재 팀원의 Steam ID를 표시합니다. 이름 일부로도 검색할 수 있습니다.
- [x] team
- [x] time
- [x] timer
- [x] translate — `!tr`로 영어에서 번역, `!trf`로 출발어·도착어 지정, `!tr language`로 언어 코드 조회
- [x] travellingvendor — **Rust+ 제한** 이동 상인 위치
- [x] tts — `!tts 메시지` 또는 `!읽어줘 메시지`로 Discord 팀 채팅 채널에 발신자 이름과 본문을 TTS로 전송
- [x] unmute
- [x] upkeep — **main 구현** `!upkeep` 또는 `!유지시간`으로 현재 Rust 서버에 등록된 공구함별 남은 보호 시간과 모니터 상태 조회
- [x] uptime — **main 구현** `!uptime`은 봇과 현재 Rust+ 연결의 경과 시간을 함께 표시합니다. 재연결하면 서버 연결 시간만 다시 시작합니다.
- [x] wipe — `!wipe`로 초기화 후 경과 시간 조회. Rust+ 서버의 `wipeTime`이 증가하면 Discord 활동 채널에 새 와이프 시각과 수신 가능한 지도를 게시. 첫 관측·같은 와이프 재연결은 알림 생략. `#settings`에서 전체 멘션 설정

## Other not prioritised new commands
- [x] monument — 게임 내 `!monument` 또는 `!기념물`로 발신자에게 가장 가까운 기념물 이름과 마커까지의 직선거리(m)를 조회. 격자 안이면 위치도 표시

## Setup functions
- [x] Smart switches
- [x] Smart alarms — 여러 서버 동시 연결 지원. 연결하지 않은 서버의 알람은 페어링한 사람이 계정을 등록한 Discord 서버가 하나일 때 자동으로, 여러 개면 설정을 켠 곳에만 알림
- [x] Storage monitors
- [x] Smart switch groups — **main 구현** 서버·개별 스위치 카드의 그룹 만들기 버튼, 여러 스위치 동시 선택, 재연결 및 `/reset channel` 후 복구. `/switchgroup`에서 생성·편집·삭제와 멤버 추가·제거
- [x] Guild category
- [x] Guild channels
- [x] Server list
- [x] Settings menu
- [x] Trackers — 서버 카드에서 생성, Discord 트래커 채널 복구·새로고침·삭제. 토큰 없이 Rust+ 팀원 상태를 조회하고 BattleMetrics ID는 공개 온라인 명단과 대조

## Battlemetrics
- [x] Class — 연결한 서버의 공개 명단 전체에서 ID별 등장·이탈·이름 변경·관측 접속 시간을 보관. `/players history`에서 현재·이전 이름 또는 ID로 조회하며 트래커 카드 없이도 수집
- [x] handler — `/players`·`!player` 요청과 트래커 자동 갱신에서 공개 명단을 조회. 한 주기에 같은 BattleMetrics 서버는 한 번만 조회

## Modules
- [x] Rustlabs — 제작·재활용·연구·부식·소멸·중첩·유지 비용, `/item detail:durability|smelting` 상세 조회. 아이템 정의·중첩 한도·최대 내구도는 Steam에서 자동 갱신. RustLabs 도구별 수치·제련법은 저장본 기준
- [x] CCTV — **Rust+ 제한** 오일리그 등 고정 CCTV 원격 시청. 코드 목록은 계속 사용할 수 있고, 개인 카메라는 해당 서버에서 게임을 종료한 계정으로 시청 가능
- [x] Items — 아이템 ID·이름·단축 이름과 유사 이름으로 저장소의 아이템 목록 조회

## RustPlus

### Classes
- [x] Time
- [x] Team
- [x] TeamMember
- [x] Info
- [x] MapMarkers — **Rust+ 제한** 자판기·이벤트·상자·폭발 마커
- [x] Map

### Handlers
- [x] Smart switch
- [x] Smart alarm
- [x] Storage monitor
- [x] Smart switch groups — **main 구현** Discord 카드에서 ON/OFF, 이름·명령어 편집, 스위치 추가·제거, 멤버별 상태 확인. 게임에서 `!그룹명령 status`, `!그룹명령 on`, `!그룹명령 off` 지원. `!그룹명령 on 30s`는 상태가 확인된 멤버를 30초 뒤 OFF로 전환. 새 그룹 제어, 멤버 변경, 재연결 시 예약 취소
- [x] inGame command handler
- [x] discord command handler
- [x] information channel — **Rust+ 제한** 제거된 마커에 의존하는 이벤트 표시
- [x] inGame chat handler
- [x] team chat handler
- [x] team handler — 요청 계정의 `teamChanged`로 팀원·리더와 Discord 팀 카드 즉시 갱신. 재연결 첫 명단은 조용히 복구하고 중복 방송·이전 폴링 응답으로 같은 알림이 반복되는 것을 방지
- [x] time handler
- [ ] vending machine handler — **Rust+ 제한** 자판기 마커 수신

### RustPlus events

**Rust+ 제한** 아래 이벤트는 기존 구현이 사용한 마커가 제거되어 공식 Rust+로 감지할 수 없습니다.

- [x] Vending Machine spawned
- [x] Vending Machine despawned
- [x] CH47 spawned
- [x] CH47 despawned
- [x] CH47 destroyed
- [x] Locked crate dropped
- [x] Heavy scientists called to oil rig
- [x] Locked crate unlocked at oil rig
- [x] cargoship spawned
- [x] cargoship despawned
- [x] cargoship leaving
- [x] cargoship docking
- [x] cargoship docked
- [x] cargoship undocking
- [x] cargoship locked crate spawned
- [x] patrol helicopter spawned
- [x] patrol helicopter despawned
- [x] patrol helicopter destroyed
- [x] patrol helicopter leaving
- [x] travelling vendor spawned
- [x] travelling vendor despawned

## Trackers
- [x] Class — 트래커의 **기록** 버튼에서 연속 관측한 접속 시간, 이름 변경, 팀원 접속·종료 또는 공개 명단 등장·이탈 확인. 기록은 재시작 후에도 유지
- [x] Handler — 60초 주기 카드 갱신. Rust+ 팀원 접속·종료는 기존 활동 알림에 트래커 이름을 합산. BattleMetrics는 연속 조회에서 확인된 공개 명단 등장·이탈을 알림. 카드별 전체 멘션·게임 팀 채팅 설정


## Other todo:
- [x] gInstance.newsReceiver — Discord 서버별 Rust 뉴스 수신 계정을 자동 선택. 관리자는 `/credentials news`에서 조회·지정하거나 `auto`로 복귀. 지정 계정의 인증이 만료되거나 멤버가 떠나면 유효한 계정으로 대체
