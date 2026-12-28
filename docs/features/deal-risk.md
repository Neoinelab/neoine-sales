# 경고·파생 값·경고 기준   (feature 코드: RK, 상태: 확정(2026-11-20 사용자 확인))

> 이 문서는 **이미 구현된 동작**을 정본 명세로 옮긴 것입니다(2026-11-10). 근거는 작업 트리의 코드입니다.
> - backend: `domain/deal/{risk.py,status_entry.py,entities.py}`, `domain/alert/{thresholds.py,settings.py}`, `application/alert/*`, `application/deal/{views.py,list_deals.py,update_deal.py,history_writer.py}`, `infra/db/{deal_derived.py,deal_risk.py,deal_search.py,alert_settings_repository.py,models_alert.py}`, `web/routers/alert_settings.py`, `web/schemas/{alert_settings.py,deal_response.py}`
> - frontend: `shared/ui/RiskBadge.tsx`, `shared/model/risk.ts`, `features/deals/list/{DealsPage.tsx,DealRowItem.tsx}`, `features/deals/detail/{SummaryBar.tsx,ActionTable.tsx}`, `features/admin/deal-management/AlertSettingsForm.tsx`, `data/alerts.ts`, `gateway/http/alerts.ts`, `test/fake/gateway/{alerts.ts,views.ts}`
>
> 이전 계획(P3, 2026-10-17)과 Next Action 상태 분리(2026-10-20)의 결정을 따른다. 계획과 코드가 다른 곳은 코드를 따랐다.

## 1. 개요

- 목적: 영업이 손봐야 할 Deal을 눈에 띄게 한다.
  - 기한초과: Open인 Next Action의 Due Date가 지났다(종료한 Next Action은 보지 않는다).
  - 미업데이트: 오래 Action이 없다.
  - Status 체류 일수: 지금 Status에 며칠째 머무는지.
  - 이 값들의 기준인 Next Action 기준 행과 최종 업데이트 시각.
  - admin이 미업데이트 기준 일수를 정한다.
- 사용자(역할): 경고·파생 값과 경고 기준 조회는 로그인한 모든 역할(`admin`·`sales`·`user`). 경고 기준 변경은 `admin`만.
- 범위
  - Deal 응답의 파생 필드 `next_action`·`last_updated_on`·`risk`·`status_changed_on`·`status_days`의 계산 규칙
  - 경고 판정식(기한초과·미업데이트·종결 제외)과 Deal 목록 `overdue`·`stale` 필터가 같은 판정으로 고른다는 규칙
  - `deals.status_changed_on` 기록 규칙(어느 저장이 진입일을 옮기는가)
  - `GET·PUT /api/v1/alert-settings`와 Admin > Deal 관리 > "경고 기준" 탭
  - 화면의 경고 배지·행 색·목록 범례, 상세 요약 바의 체류 일수·경고 배지, Action 표의 기한초과 배지
- 범위 밖
  - 목록 필터 UI(체크박스·URL)와 필터의 다른 조건 결합·쿼리 형식 오류 → DL
  - 목록 정렬(기본 정렬이 `last_updated_at`이라는 사실은 DL이 이 문서의 RK-R2를 가리킨다), 최종 업데이트 기간 필터 → DL
  - Next Action 상태 변경 API·Action 검색 → NA. Action 등록·수정·삭제 자체 → AC(`acted_on`은 등록·수정 때 정한다, AC-R39)
  - Status·Forecast 동기화 규칙과 변경 적용 → DD. Deal 등록·수정 검증 → DE
  - Dashboard 주의 필요 타일 → DSH, Reports의 `deal.risk`·`deal.status_days`·`deal.status_changed_at` 필드 → RQ. 둘 다 이 문서의 판정(RK-R3~R7·R10)을 쓴다
  - 업무 날짜·업무일 시작·응답 시각 표기 → TM(TM-R4·R5·R8), 상대 시각 표시 → TM-R15
  - Deal 관리 화면의 탭 틀·탭 순서 → CD-R17
  - 사용자 삭제 시 퇴사 처리 판정 → US-R17(US-058)
  - 공통 401·CSRF·Problem 형식 → PL
- 관련 화면·메뉴: Deals 목록(`/deals`) 범례·행, Deal 상세(`/deals/:code`) 요약 바·Actions 탭 표, Admin > Deal 관리(`/admin/deal?tab=alert`).

## 2. 명세 (SDD)

### 2.1 용어

| 용어 | 뜻 |
| --- | --- |
| Next Action 기준 행 | 한 Deal의 Action 가운데 Next Action이 있는 행 중에서 Deal을 대표해 보이는 행이다(RK-R1, 2026-11-20 변경). 지난 Open Next Action 행이 있으면 그중 Due가 가장 이른 행이고, 없으면 Next Action이 있는 가장 최근 행이다. 이 행을 쓰는 곳은 Deal의 `next_action` 표시(행 id `next_action.action_id` 포함), Next Action 상태 필터(DL-R11), CSV(DL-R35), Action 등록 때 이전 Next Action 종료 대상(AC-R7)이다. 기한초과 판정 자체는 이 행 하나로 하지 않고 Open Next Action 행 전부로 한다(RK-R4) |
| Open Next Action 행 | Next Action이 있고 상태가 `open`인 Action. 기준 행인지와 무관하다. 기한초과 판정의 대상이다 |
| 지난 Open Next Action 행 | Open Next Action 행 가운데 Due Date가 오늘보다 앞인 행. Due가 오늘인 행은 들지 않는다. 기준 행을 고를 때(RK-R1 ①) 먼저 보는 후보다 |
| 가장 이른 Open Due(`earliest_open_due`) | 그 Deal의 Open Next Action 행들의 Due Date 중 가장 이른 날짜. 그런 행이 없으면 null. 저장하지 않는 파생 값이다 |
| 진행사항만 Action | Next Action이 없는(`next_action` null) Action. 기준 행이 될 수 없다 |
| 최종 업데이트일(`last_updated_on`) | 그 Deal의 모든 Action 수행일(`acted_on`) 중 가장 늦은 날짜. Action이 없으면 Deal 등록일(`created_at`의 업무 날짜) |
| 경고(Risk) | `overdue`(기한초과)·`stale`(미업데이트)·`overdue_stale`(둘 다)·없음(null) |
| 종결 Forecast | Forecast key가 `won` 또는 `lost`. 이름이 아니라 key로 판정한다 |
| 오늘 | 요청 시각의 업무 날짜(TM-R4) |
| 경고 기준(`stale_days`) | 미업데이트 기준 일수. 1~365 정수, 저장 전 기본 14 |
| Status 진입일(`status_changed_on`) | Deal이 현재 Status에 들어온 업무 날짜(TM-R4) |
| 체류 일수(`status_days`) | 오늘 − 진입일(일), 음수면 0 |

### 2.2 데이터 모델

- `alert_settings`(단일 행, 시드 없음): `id SMALLINT PK`(CHECK `id = 1`, 이름 `single_row`), `stale_days SMALLINT`(CHECK `BETWEEN 1 AND 365`, 이름 `stale_days_range`), `updated_at TIMESTAMPTZ`, `updated_by_user_id BIGINT` FK `users.id` ON DELETE RESTRICT, 인덱스 `ix_alert_settings_updated_by_user_id`. 행이 없으면 기본값 14다. 저장은 `id = 1` upsert다.
- `deals.status_changed_on DATE NOT NULL`. 도메인은 `StatusEntry(status_key, changed_on: date)`로 들고 `Deal.status_changed_on`으로 노출한다.
- 저장하지 않는 파생 값: `next_action`, `last_updated_on`, `earliest_open_due`, `risk`, `status_days`. 조회할 때마다 계산한다(SQL `infra/db/deal_derived.py`의 `LATEST_ACTED`, 요청의 업무 날짜를 받는 기준 행 부분 질의 `latest_next(today)`(순서 식 `basis_order(today)`), 가장 이른 Open Due 상관 서브쿼리이고, 도메인은 `pick_next_action_basis`·`compute_risk`·`status_days`다). `earliest_open_due`는 응답에 나가지 않고 Port `DealListItem.earliest_open_due: date | None`으로만 전달된다(2026-11-18).
- 스키마·데이터 변경은 없다. 2026-11-18 기한초과 규칙 변경은 판정 로직만, 2026-11-20 기준 행 규칙 변경은 조회 순서와 응답의 `next_action.action_id`만 바꾼다. 새 인덱스도 없다(기존 `ix_deal_actions_deal_id_acted_on`으로 Deal별 Action을 찾는다).
- 도메인 객체
  - `AlertThresholds(stale_days)`: 1~365 정수만(bool 거절), `default()` = 14.
  - `StoredAlertSettings(thresholds, updated_at, updated_by)`.
  - `Risk` StrEnum `overdue`·`stale`·`overdue_stale`.
  - `RiskBasis(today, stale_days)`: 목록 필터·Dashboard·Reports용. `stale_days < 1`이면 `ValueError`(프로그래밍 오류).
- 마이그레이션: 날짜 전환 리비전 `b4d7e2a9c613`(SC-R20)이 `deals.status_changed_at`을 `status_changed_on`으로 바꾼다(RK-R22).

### 2.3 비즈니스 규칙

Next Action 기준 행과 최종 업데이트
- **RK-R1** Next Action 기준 행(2026-11-20 변경)은 그 Deal의 Action 중 `next_action`이 있는 행에서 아래 순서로 고른 첫 행이다. 오늘은 그 요청의 업무 날짜(TM-R4)다.
  1. 지난 Open Next Action 행(상태 `open`이고 `due_date` < 오늘)이 하나라도 있으면, 그 행들 가운데 `due_date`가 가장 이른 행이다. `due_date`가 같으면 `id`가 큰 행(나중에 등록한 행)이다. 이 단계에서는 수행일을 보지 않는다.
  2. 지난 Open Next Action 행이 없으면, `acted_on` 내림차순으로 놓고 같으면 `id` 내림차순(같은 날은 나중에 등록한 행, AC-R43)으로 놓았을 때 첫 행(Next Action이 있는 가장 최근 행)이다. 이 단계에서는 상태(`open`·`done`·`not_done`)가 선택에 영향이 없으므로 종료된 행도 기준 행이 된다.
  - ①은 Forecast(종결 여부)와 경고 기준을 보지 않는다. 그래서 종결(Won·Lost) Deal도 지난 Open Next Action이 있으면 그 행을 보이고, 이때 `risk`는 RK-R3대로 null이다(2026-11-20 사용자 결정 Q1).
  - 기한초과(RK-R4)인 Deal의 `next_action`은 항상 상태가 `open`이고 Due가 오늘보다 앞이며, 그 Due는 가장 이른 Open Due(`earliest_open_due`)와 같다. 기한초과가 아니면 `next_action`은 예전과 같은 가장 최근 행이다.
  - Due가 오늘인 Open 행은 ①에 들지 않는다(RK-R4의 경계와 같음). 날짜가 바뀌어 Due가 어제가 되면, 저장된 값이 그대로여도 다음 요청부터 기준 행이 바뀐다.
  - 지난 Open 행을 종료(NA)·Due 수정·삭제하면 남은 행으로 다시 고른다. 종료한 행을 Open으로 되돌리면 그 행은 다시 ①의 후보가 된다.
  - 진행사항만 Action은 더 최근이어도 기준 행을 바꾸지 않는다.
  - Deal 응답 `next_action`은 기준 행의 `{text, due_date, status, action_id}`이고, 기준 행이 없으면 `null`이다. `action_id`는 기준 행 Action의 id(JSON 정수)다(2026-11-20 추가, Q3).
  - 같은 요청 안에서는 다음이 모두 같은 기준 행을 쓴다: 목록 행·상세·쓰기 응답의 `next_action`, Next Action 상태 필터(DL-R11), CSV(DL-R35), Action 등록의 이전 Next Action 종료 대상(AC-R7, Q2).
  - 정의는 한 곳에 둔다: domain `pick_next_action_basis`(Fake와 계약 기준)와 SQL `basis_order`(목록 질의와 종료 대상 조회가 함께 씀). 화면은 기준 행을 계산하지 않고 서버가 준 `action_id`를 쓴다(AC-R26).
  - 지난 날짜로 등록한 Action도 ②에서 같은 순서로 비교한다(등록 순서가 아님, AC-R38).
- **RK-R2** `last_updated_on`(날짜)은 그 Deal의 모든 Action(진행사항만 Action 포함) `acted_on`의 최댓값이고, Action이 없으면 Deal 등록일(`created_at`의 업무 날짜, TM-R4)이다.
  - Deal 수정은 값을 바꾸지 않는다: 폼 저장·변경 적용·인라인 수정·연락처 변경 반영·첨부 업로드/삭제 모두 해당하며, 이것들은 `updated_at`만 바꾼다.
  - `acted_on`은 Action 등록·수정에서 정해지므로(AC-R34, AC-R45) Next Action 상태 변경과 수행일을 바꾸지 않는 Action 수정은 값을 바꾸지 않고, 수정으로 수행일을 바꾸면 다시 계산된다(AC-R46). 지난 날짜 Action은 더 늦은 Action이 있으면 이 값을 바꾸지 않는다(AC-R38). 수행일은 Deal 등록일 이상이라(AC-R35) 이 값은 Deal 등록 시각보다 앞선 날짜가 되지 않는다.
  - Action을 지우면 남은 Action 기준으로 다시 계산한다. 하나도 없으면 등록 시각이다.
  - 같은 Deal의 목록 행과 상세는 같은 `next_action`·`last_updated_on`을 준다.

경고 판정
- **RK-R3** Forecast key가 `won`·`lost`인 Deal은 `risk`가 항상 `null`이다. 기한·갱신과 무관하고 경고 기준과도 무관하다. 다른 Forecast key(`pipeline`·`upside`·`best`·`commit` 등 직접 만든 key 포함)는 판정한다.
- **RK-R4** 기한초과(`overdue`)는 그 Deal의 Open Next Action 행(`next_action_status = 'open'`) 가운데 `due_date`가 오늘보다 앞인 행이 하나라도 있을 때다. 같은 말로, 가장 이른 Open Due(`earliest_open_due`)가 오늘보다 앞일 때다(2026-11-18 변경).
  - 기준 행 하나가 아니라 모든 Open Next Action 행으로 판정한다. 기한초과인 Deal에서는 기준 행(RK-R1 ①)이 곧 Due가 가장 이른 지난 Open 행이다. 그래서 화면에 보이는 `next_action`과 기한초과 배지가 같은 행을 가리킨다(2026-11-20).
  - 종료(수행 `done`)·종료(미수행 `not_done`)한 Next Action은 Due가 지났어도 기한초과를 만들지 않는다.
  - 종료한 Next Action을 Open으로 되돌리면(NA-R2) 다시 판정 대상이 된다.
  - Due Date가 오늘이거나 미래면 아니다. Open Next Action 행이 없으면(Action 없음·진행사항만 Action·모두 종료) 아니다.
  - Action 수정으로 Due를 바꾸거나 Action을 지우면 남은 Open Next Action으로 다시 판정한다.
  - 저장된 데이터는 바꾸지 않는다(판정만 바뀜). 그래서 배포 시점부터, 이전 Next Action을 종료하지 않고 새 Action을 남긴 Deal은 예전 Open 행의 Due가 지났으면 기한초과가 되고, 기한이 지난 뒤 종료한 Deal은 기한초과에서 빠진다.
- **RK-R5** 미업데이트(`stale`)는 `(오늘 − last_updated_on).days ≥ stale_days`일 때다. Forecast가 `won` 또는 `lost`이거나 Status가 `contract_completed`이면 미업데이트에서 제외한다.
  - 날짜 단위로 세고 시각은 보지 않는다.
  - 예(기준 14): 마지막 갱신 후 13일째는 아니고 14일째부터 미업데이트다.
  - 예(기준 1): 어제 갱신이면 미업데이트, 오늘 갱신이면 아니다.
  - Next Action 상태는 미업데이트에 영향이 없다.
- **RK-R6** 응답 `risk`: 기한초과이면서 미업데이트면 `"overdue_stale"`, 기한초과만이면 `"overdue"`, 미업데이트만이면 `"stale"`, 둘 다 아니면 `null`이다.
- **RK-R7** 계산 시점과 기준
  - 서버가 요청마다 그 요청의 서버 시각으로 계산한다(저장하지 않음). Deal 응답을 돌려주는 모든 경로가 같은 규칙이다: 목록 행, 상세, 등록·수정 응답, 변경 적용 응답의 `deal`.
  - 경고 기준은 요청당 한 번 읽어 그 요청의 모든 행과 필터에 쓴다. 저장된 값이 없으면 14다.
  - 경고 기준을 바꾸면 다음 요청부터 바로 반영된다(기존 Deal도 다시 판정).
  - 화면은 서버 `risk`를 그대로 쓰고 브라우저에서 다시 계산하지 않는다.
- **RK-R8** 목록 경고 필터: `GET /deals`의 `overdue=true`·`stale=true`는 RK-R3~R5와 같은 판정으로 Deal을 고른다(같은 요청의 오늘과 경고 기준). 응답 `risk`와 어긋나지 않는다.
  - `overdue`만 켜면 `risk ∈ {overdue, overdue_stale}`인 Deal, `stale`만 켜면 `risk ∈ {stale, overdue_stale}`인 Deal이다.
  - 둘 다 켜면 어느 하나라도 해당하는 Deal이다(OR).
  - 종결 Deal은 어느 필터에도 걸리지 않는다. `total`은 필터 결과 건수다.
  - SQL도 RK-R5의 제외 조건과 `last_updated_on < 오늘 − (stale_days − 1)` 날짜 비교를 적용한다.
  - SQL의 기한초과 조건은 `EXISTS(deal_actions WHERE deal_id = Deal AND next_action_status = 'open' AND due_date < 오늘)`이며 RK-R4와 같다. Deals 목록 필터, Dashboard 기한초과 수(DSH-R9), Reports `deal.risk`(RQ-R24)가 이 한 식(`infra/db/deal_risk.py`)을 쓴다.
  - 다른 조건과의 AND, 쿼리 값 형식(422)은 DL이 맡는다.

Status 진입일과 체류 일수
- **RK-R9** `status_changed_on`(진입일)의 기록
  - 등록 때는 등록 요청의 업무 날짜다.
  - 그 뒤 Deal을 저장할 때 Status key가 저장된 진입 기록의 key와 다르면 진입일이 그 요청의 업무 날짜로 바뀌고, 같으면 그대로다. 해당 경로:
    - 폼 수정(`PATCH /deals/{code}`). 종결 값으로 Status가 바뀌는 경우 포함.
    - 변경 적용(`POST /deals/{code}/changes`). Forecast Won 선택으로 Status가 계약완료로 함께 바뀌는 경우와 Won 이탈 때 고른 Status 포함(동기화 규칙 DD).
    - Action 등록의 `status_change`(AC).
  - 진입일을 바꾸지 않는 것: Forecast만 변경, 다른 필드만 변경, 같은 Status를 다시 보냄, Status 변경 없는 Action 등록, 연락처 변경 반영에 따른 수정 시각 갱신.
- **RK-R10** `status_days = max(0, (오늘 − status_changed_on).days)`다. 진입 당일은 0이다. 종결 Deal도 계산한다(경고와 달리 제외하지 않음).

경고 기준
- **RK-R11** 경고 기준은 시스템 전체 값 하나(`stale_days`)다. 1~365 정수이며 저장한 적이 없으면 14다.
- **RK-R12** `GET /alert-settings`는 로그인한 모든 역할에게 200 `{stale_days, updated_at, updated_by}`(키는 정확히 이 셋)를 준다.
  - 저장 전이면 `{14, null, null}`이다.
  - `updated_by`는 `UserRef`이고, 저장자가 퇴사했으면 퇴사 표시(`resigned: true`)다.
- **RK-R13** `PUT /alert-settings`는 admin만 쓸 수 있다. 본문은 `{"stale_days": <정수>}`이고 그 밖의 필드는 거절한다.
  - 판정 순서(PL-R4): ① 401 → ② CSRF 403 → ③ admin 아님 403 `forbidden`(본문이 틀려도 403) → ④ 형식 422 `request-validation` → ⑤ 범위 422 `invalid-value`.
    - ④ 형식: 누락, 문자열 `"7"`, 소수 `7.5`, bool `true`, `null`, 알 수 없는 필드.
    - ⑤ 범위: 0·366·음수 등 1~365 밖 정수. 문구 "미업데이트 기준은 1~365일 사이의 정수로 입력하세요."
  - 성공하면 200이고 GET과 같은 모양이다. `updated_at`은 서버 시각, `updated_by`는 요청한 admin이다.
  - 마지막 저장이 이긴다(값·저장자·시각을 모두 바꿈). 같은 값을 다시 저장해도 저장자·시각이 바뀐다.
  - 실패하면 저장된 값은 그대로다.
- **RK-R14** `updated_by_user_id`는 users FK RESTRICT다. 그래서 경고 기준을 저장한 사용자는 삭제 대신 퇴사 처리된다(판정은 US-R17).

화면(frontend)
- **RK-R15** 경고 배지(`RiskBadge`)
  - `null`이면 아무것도 그리지 않는다. `overdue`는 "기한초과"(`badge risk-overdue`), `stale`은 "미업데이트"(`badge risk-stale`), `overdue_stale`은 두 배지를 모두 보인다. 색만으로 구분하지 않는다.
  - 목록 행 클래스(`riskRowClass`): `overdue`·`overdue_stale`은 `risk-overdue`(기한초과 우선), `stale`은 `risk-stale`, 그 밖은 없음이다.
- **RK-R16** Deals 목록
  - 필터 바 아래에 범례(`aria-label="Risk 범례"`) 두 줄을 둔다:
    - "기한초과" 배지 + "Open인 Next Action의 Due Date가 지났습니다"
    - "미업데이트" 배지 + "{N}일 이상 미업데이트"(N = 저장된 경고 기준). 기준을 읽는 중이거나 읽지 못하면 "기준일 이상 미업데이트".
  - 각 행은 이름 옆에 경고 배지를 두고 행 클래스를 붙인다.
  - Due 칸에 `overdue` 클래스를 붙이는 조건은 셋이다: 서버 `risk`가 기한초과(`overdue`·`overdue_stale`)이고, 그 행 `next_action`(기준 행)의 상태가 `open`이고, 그 Due가 앱 시계(서버 동기 시계, TM)의 오늘보다 앞이다. RK-R1 ①에 따라 기한초과 Deal의 `next_action`은 지난 Open 행이므로 Due 칸이 강조된다. 앱 시계와 서버 업무 날짜가 자정 경계에서 다를 때만 강조가 빠질 수 있다. 종결 Deal은 `risk`가 null이라 지난 Open 행을 보여도 강조하지 않는다. Next Action 칸에는 붙이지 않는다.
  - 최종 업데이트 칸은 앱 시계의 오늘을 기준으로 한 상대 일수("오늘"·"어제"·"N일 전", 30일 이상이면 날짜, TM-R15의 일 단위 표기)이고 `title`은 `YYYY-MM-DD`다.
  - 목록에는 체류 일수 열·문구가 없다.
- **RK-R17** Deal 상세 요약 바
  - Status 옆에 "{status_days}일째"를 보이고 `title`은 진입일 `YYYY-MM-DD`(서버 값 그대로)다.
  - Next Action 줄은 기준 행의 텍스트·"Due {날짜}"·상태 라벨을 보인다. 없으면 "없음"이다. 줄 끝에 경고 배지(Deal 단위 서버 `risk`)를 둔다(Action이 없어도 미업데이트면 보임). "기한초과" 배지가 보이면 Next Action 줄은 기한이 지난 Open Next Action 가운데 Due가 가장 이른 것(RK-R1 ①)이다(2026-11-20).
  - 최종 업데이트는 상대 일수(RK-R16과 같음)이고 `title`은 `YYYY-MM-DD`다.
- **RK-R18** Actions 탭 표의 기한초과 배지
  - 서버 `risk`가 `overdue`·`overdue_stale`일 때, 상태가 `open`이고 Due Date가 앱 시계(서버 동기 시계, TM)의 오늘보다 앞인 **모든** 행의 Due 칸에 "기한초과" 배지를 단다(2026-11-18 변경, 기준 행만이 아님).
  - 종료(수행)·종료(미수행) 행, Next Action이 없는 행, Due가 오늘 이후인 행에는 배지가 없다.
  - `risk`가 `null`이나 `stale`이면 어떤 행에도 배지가 없다(종결 Deal 포함). 브라우저 `Date`로 판정하지 않고 앱 시계(`useToday`)만 쓴다.
- **RK-R19** 경고 기준 탭(Deal 관리 `/admin/deal?tab=alert`, admin 화면, 탭 틀은 CD-R17)
  - 화면 구성: 영역 `aria-label="경고 기준"`, 폼 `aria-label="경고 기준 변경"`, 라벨 "미업데이트 기준(일)"의 숫자 칸(`min=1`·`max=365`·`step=1`, 처음 값은 저장된 값).
  - 안내 문구: "마지막 업데이트 후 이 일수 이상 지나면 Deal에 '미업데이트' 표시가 붙습니다. (1~365일)".
  - 입력이 1~365 정수가 아니면(빈 값·범위 밖·소수) `aria-invalid`를 켜고 "미업데이트 기준은 1~365일 사이의 정수로 입력하세요."를 보이며 "저장"을 비활성으로 한다.
  - 저장된 값과 같거나 저장 중이어도 "저장"은 비활성이다.
  - 저장 기록이 있으면 "마지막 저장 {사용자 표시} · {formatDateTime(updated_at)}"를 보인다.
  - 읽는 중이면 "불러오는 중…"이다. 읽기·저장 오류는 오류 배너에 서버 `detail`을 보인다. 입력을 바꾸면 저장 오류를 지운다.
  - sales·user에게는 탭과 폼이 없다(Admin 화면 접근은 PL).
- **RK-R20** 경고 기준 저장에 성공하면 경고 기준·Deal 목록/상세·Dashboard 캐시를 무효화한다. 그래서 목록 범례 숫자와 행 경고가 새 기준으로 바뀐다. 실패하면 Deal 캐시는 그대로다.
- **RK-R21** 게이트웨이
  - HTTP `alerts.get`/`save`는 `GET`/`PUT /api/v1/alert-settings`를 부르고 `{staleDays, updatedAt, updatedBy}`로 바꾼다.
  - 422 문장은 메시지 그대로 넘기고, 403·401은 그 상태의 `ApiError`다.
  - HTTP Deal 매퍼는 서버 `risk`·`statusChangedOn`·`statusDays`를 그대로 옮기고 다시 계산하지 않는다.
  - Fake 게이트웨이는 `shared/model/risk.ts`의 `computeRisk`·`statusDays`로 서버와 같은 규칙을 흉내 낸다. `computeRisk`의 기한 입력은 `earliestOpenDue`(그 Deal의 Open Next Action Due 중 가장 이른 날짜, 없으면 null)다(RK-R4).
  - HTTP Deal 매퍼는 `next_action.action_id`를 `nextAction.actionId`(number)로 옮긴다. Fake의 `nextAction`(`actionId` 포함)·Next Action 상태 필터·이전 Next Action 종료 대상은 Fake 전용 `test/fake/gateway/nextActionBasis.ts`가 RK-R1과 같은 순서로 고른다(오늘 = Fake 시계의 업무 날짜). 앱 코드(`shared/model`)에는 기준 행 계산이 없다(2026-11-20).
- **RK-R23** Not Closed 표시(프런트 전용, 2026-12-28 초안): Forecast가 종결(`won`·`lost`)이 아닌 Open인데 Expected Close(`revenue_date`)가 오늘(앱 시계, TM)보다 앞인 Deal은 Deals 목록 행에서 "Not Closed" 배지(`badge risk-not-closed`, 빨강)를 이름 옆에 붙이고 행 배경을 붉게(`tr.risk-not-closed`) 한다.
  - Expected Close가 오늘이거나 이후면 표시하지 않는다. Won·Lost는 과거여도 표시하지 않는다(RK-R3). 서버 `risk`와 무관한 별도 표시이며 API·DB는 바뀌지 않는다(RK-R7의 "다시 계산하지 않음"은 `risk`에 한정).
  - 기한초과·미업데이트와 함께 해당하면 세 배지를 나란히 붙이고(Not Closed → 기한초과 → 미업데이트 순), 행 배경은 Not Closed(빨강)가 우선이다.
  - 배지 색: 기한초과 노랑, 미업데이트 주황, Not Closed 빨강. 행 배경도 같은 계열(기한초과 노랑, 미업데이트 주황, Not Closed 빨강, 우선순위 Not Closed > 기한초과 > 미업데이트). 이 변경으로 기한초과가 빨강에서 노랑으로, 미업데이트가 노랑에서 주황으로 바뀐다(RK-R15·RK-051 대체).
  - 범례(`aria-label="Risk 범례"`)에 "Not Closed" 줄을 추가한다: "Open인데 Expected Close가 지났습니다".
- **RK-R22** 기존 데이터 변환(리비전 `b4d7e2a9c613`, SC-R20): `status_changed_on`은 저장된 `status_changed_at`을 업무 시간대(서버 OS 로컬)로 바꾼 날짜다(예: `2026-11-12T15:30:00Z`는 Asia/Seoul에서 2026-11-13). 채운 뒤 NOT NULL로 바꾼다. 행 수는 그대로이고 시각만 버린다. downgrade는 `status_changed_at`을 그 날짜의 업무 시간대 00:00으로 되살린다(NOT NULL). 체류 일수는 변환 전과 같다.

### 2.4 상태와 전이

경고는 저장된 상태가 아니라 조회 시점의 계산 결과다(RK-R7).

| 조건(종결 아님) | 기한초과 아님 | 기한초과 |
| --- | --- | --- |
| 미업데이트 아님 | `null` | `overdue` |
| 미업데이트 | `stale` | `overdue_stale` |

종결(`won`·`lost`)은 항상 `null`이다. Status 진입일은 Status key가 바뀌는 저장에서만 앞으로 간다(RK-R9).

### 2.5 권한

| 행동 | 미인증 | user | sales | admin |
| --- | --- | --- | --- | --- |
| `GET /alert-settings` | 401 | 가능 | 가능 | 가능 |
| `PUT /alert-settings` | 401 | 403 | 403 | 가능 |
| Deal 파생 값·경고 조회(목록·상세) | 401 | 가능 | 가능 | 가능 |
| 경고 기준 탭 화면 | 로그인 화면 | 없음 | 없음 | 가능 |

### 2.6 API 계약 (`/api/v1`)

| 메서드·경로 | 요청 | 성공 | 오류 |
| --- | --- | --- | --- |
| GET `/alert-settings` | — | 200 `AlertSettingsResponse` | 401 `unauthenticated` |
| PUT `/alert-settings` | `AlertSettingsRequest` `{"stale_days": 7}` | 200 `AlertSettingsResponse` | 401, 403 `csrf`, 403 `forbidden`(admin 전용 문구, PL), 422 `request-validation`, 422 `invalid-value` |

- `AlertSettingsResponse`: `{"stale_days": 7, "updated_at": "2026-10-17T10:00:00+09:00" | null, "updated_by": UserRef | null}`.
- `AlertSettingsRequest`: `stale_days: StrictInt`(필수), 알 수 없는 필드 거절(`RequestModel`).
- 라우터: `APIRouter(prefix="/api/v1/alert-settings", tags=["settings"])`, PUT에 `require_admin`. 유스케이스: `GetAlertSettings(uow_factory)`, `UpdateAlertSettings(uow_factory, clock)`. Port: `AlertSettingsRepository.get() -> StoredAlertSettings | None`, `save(thresholds, *, updated_by, now) -> StoredAlertSettings`.
- Deal 응답(`DealRowResponse`·`DealDetailResponse`, 경로는 DE·DD·DL 소유)의 이 feature 필드(모두 required):
  - `next_action: {text: string, due_date: date, status: "open"|"done"|"not_done", action_id: integer} | null` — `action_id`는 기준 행 Action id다. 객체 안에서 required이고 null이 아니다(2026-11-20, 하위 호환 추가)
  - `last_updated_on: date`
  - `risk: "overdue"|"stale"|"overdue_stale"|null`
  - `status_changed_on: date`
  - `status_days: integer`
  - 두 날짜 필드는 `YYYY-MM-DD`다.
- API 모양 변경 없음(2026-11-18): `risk` 값의 판정만 RK-R4로 바뀌고 `next_action`은 계속 기준 행이다.
- 2026-11-20: `next_action`이 가리키는 행이 RK-R1로 바뀌고 `next_action`에 `action_id`가 추가된다. 키 추가뿐이므로 하위 호환 추가다(openapi `NextActionResponse`에 required integer 하나). 요청·오류 type은 바뀌지 않는다.
- 새 오류 type 없음.

### 2.7 화면 동작

RK-R15~R21.

### 2.8 오류와 메시지

| 상황 | 상태·type | 문구 |
| --- | --- | --- |
| 경고 기준 범위 밖 정수 | 422 `invalid-value` | 미업데이트 기준은 1~365일 사이의 정수로 입력하세요. |
| 경고 기준 형식 오류(누락·문자열·소수·bool·null·알 수 없는 필드) | 422 `request-validation` | 공통 문구(PL-R12) |
| sales·user의 경고 기준 변경 | 403 `forbidden` | admin 전용 공통 문구(PL-R7, `ADMIN_DENIED`) |
| 화면: 입력이 1~365 정수가 아님 | 칸 아래 오류 | 미업데이트 기준은 1~365일 사이의 정수로 입력하세요. |
| 프로그래밍 오류: `RiskBasis(stale_days < 1)` | `ValueError` | stale_days는 1 이상이어야 합니다. |
| 프로그래밍 오류: 시간대 없는 시각 | `InvalidValueError` | TM-R1 |

## 3. Business use case

### RK-UC1 Deal의 파생 값 보기
- 행위자: 로그인한 사용자
- 사전 조건: Deal이 있다
- 기본 흐름: 목록·상세·쓰기 응답을 받으면 서버가 요청 시각의 오늘과 저장된 경고 기준으로 기준 행·최종 업데이트·경고·체류 일수를 계산해 준다(RK-R1~R7, R10)
- 결과: 같은 Deal은 목록·상세에서 같은 값

### RK-UC2 경고 Deal만 골라 보기
- 행위자: 로그인한 사용자
- 기본 흐름: 목록을 `overdue`·`stale`로 조회하면 응답 `risk`와 같은 판정으로 고른다(RK-R8)
- 결과: 필터 결과와 행의 경고가 일치하고 `total`이 맞다

### RK-UC3 Status 진입일 기록
- 행위자: sales·admin(저장하는 사람), 시스템
- 기본 흐름: 등록·폼 수정·변경 적용·Action 등록에서 Status key가 바뀌면 그 요청의 업무 날짜를 진입일로 남긴다(RK-R9)
- 대안: Status가 그대로면 진입일 유지
- 결과: 체류 일수가 새 Status 기준으로 0부터 다시 센다

### RK-UC4 경고 기준 조회·변경
- 행위자: 조회는 모든 역할, 변경은 admin
- 기본 흐름: admin이 경고 기준 탭에서 1~365 정수를 저장하면 값·저장자·시각이 남고 Deal 경고가 즉시 새 기준을 따른다(RK-R11~R13, R19, R20)
- 예외: sales·user 403, 범위 밖 422 `invalid-value`, 형식 오류 422 `request-validation`, 미인증 401
- 결과: 마지막 저장이 이긴다

### RK-UC5 화면에서 경고 알아보기
- 행위자: 로그인한 사용자
- 기본 흐름: 목록 범례·배지·행 색·Due 강조, 상세 요약 바의 "N일째"·경고 배지, Actions 표의 기한초과 배지로 서버 값을 보인다(RK-R15~R18)
- 결과: 색과 텍스트로 함께 구분, 브라우저 시계와 무관

## 4. BDD 테스트 케이스

| 코드 | 케이스 | 규칙·UC | 층 | 테스트 위치 |
| --- | --- | --- | --- | --- |
| RK-001 | Next Action 기준 행은 Next Action이 있는 가장 최근 Action이고 더 최근의 진행사항만 Action은 대신하지 않는다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_a_later_progress_only_action_does_not_replace_the_next_action`<br>`application/test_list_deals_derived.py::test_the_latest_action_provides_the_next_action_and_the_update_date`<br>`gateway/contract/actionsStatus.contract.ts` |
| RK-002 | 수행일이 같으면 id가 큰 Action이 기준 행이다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_equal_acted_on_makes_the_larger_id_the_next_action_basis` |
| RK-003 | Next Action이 한 번도 없으면 next_action은 null이다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_deal_with_only_progress_only_actions_is_never_overdue`<br>`application/test_list_deals_derived.py::test_a_deal_without_actions_has_no_next_action_and_its_registration_date` |
| RK-004 | 최종 업데이트일은 등록 순서와 무관하게 가장 늦은 Action 수행일이다(진행사항만 포함) | RK-R2, RK-UC1 | backend | `application/test_list_deals_derived.py::test_the_latest_action_provides_the_next_action_and_the_update_date`, `application/test_list_deals_derived.py::test_the_action_with_the_latest_acted_on_wins_regardless_of_registration_order`, `application/test_list_deals_derived.py::test_an_action_older_than_the_deal_update_still_sets_the_update_time`, `gateway/contract/actionsStatus.contract.ts` <br><br><br> |
| RK-005 | Action이 없으면 최종 업데이트일은 등록일이고 Deal 수정은 반영하지 않는다 | RK-R2, RK-UC1 | backend | `application/test_list_deals_derived.py::test_a_deal_without_actions_has_no_next_action_and_its_registration_date`<br>`application/test_list_deals_derived.py::test_a_deal_edit_does_not_move_the_update_time` |
| RK-006 | 유일한 Action을 지우면 최종 업데이트일이 등록일로 돌아간다 | RK-R2, RK-UC1 | backend | `application/test_deal_last_updated_actions.py::test_deleting_the_only_action_returns_last_updated_to_the_registration_date` |
| RK-007 | Action 내용 수정과 Next Action 상태 변경은 최종 업데이트를 바꾸지 않는다 | RK-R2, RK-UC1 | backend | `application/test_deal_last_updated_actions.py::test_editing_an_action_keeps_last_updated`<br>`application/test_deal_last_updated_actions.py::test_changing_the_next_action_status_keeps_last_updated` |
| RK-008 | 같은 Deal의 목록 행과 상세는 같은 파생 값을 준다 | RK-R2, RK-R7, RK-UC1 | backend | `application/test_deal_views_risk.py::test_list_and_detail_agree_on_the_same_deal`<br>`application/test_list_deals_derived.py::test_the_detail_carries_the_same_derived_values` |
| RK-009 | Open인 Next Action의 Due Date가 오늘보다 앞이면 기한초과다 | RK-R4, RK-R6, RK-UC1 | backend | `application/test_deal_views_risk.py::test_action_due_before_today_makes_the_deal_overdue`<br>`domain/test_deal_risk.py::test_due_yesterday_is_overdue` |
| RK-010 | Due Date가 오늘이거나 내일이면 기한초과가 아니다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_risk.py::test_action_due_today_is_not_overdue`<br>`domain/test_deal_risk.py::test_due_today_is_not_overdue`<br>`domain/test_deal_risk.py::test_due_tomorrow_is_not_overdue` |
| RK-011 | Next Action이 있는 Action이 없으면 기한초과가 아니다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_risk.py::test_deal_without_actions_is_never_overdue`<br>`domain/test_deal_risk.py::test_no_action_is_not_overdue` |
| RK-012 | 더 최근에 진행사항만 Action이 있어도 Open Next Action의 Due로 기한초과를 판정한다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_overdue_uses_the_latest_row_that_has_a_next_action` |
| RK-013 | 기한 지난 Next Action을 종료(수행)·종료(미수행)하면 기한초과가 풀린다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py` |
| RK-014 | 기준 14일에서 13일째는 정상이고 14일째부터 미업데이트다 | RK-R5, RK-UC1 | backend | `domain/test_deal_risk.py::test_stale_from_exactly_stale_days`<br>`domain/test_deal_risk.py::test_not_stale_one_day_before`<br>`domain/test_deal_risk.py::test_stale_far_beyond_the_boundary` |
| RK-015 | 기준 1일이면 어제 갱신은 미업데이트, 오늘 갱신은 정상이다 | RK-R5, RK-UC1 | backend | `domain/test_deal_risk.py::test_stale_days_of_one_makes_yesterday_stale_and_today_fresh` |
| RK-016 | 오늘과 갱신 날짜는 서버 시간대의 업무 날짜로 센다 | RK-R5, RK-R10, RK-UC1 | backend | `application/test_deal_views_risk.py::test_today_and_entry_dates_use_the_local_calendar`<br>`domain/test_deal_risk.py::test_stale_is_the_difference_of_dates_not_of_elapsed_hours`<br>`domain/test_resolve_acted_on.py::test_a_request_time_without_a_timezone_is_rejected`<br>`application/test_list_deals_derived.py::test_a_deal_without_actions_uses_the_business_date_of_registration_not_the_utc_date`<br>외 1건 |
| RK-017 | 기한초과이면서 미업데이트면 overdue_stale, 하나만이면 그 값이다 | RK-R6, RK-UC1 | backend | `application/test_deal_views_risk.py::test_list_and_detail_agree_on_the_same_deal`<br>`domain/test_deal_risk.py::test_overdue_and_stale_is_overdue_stale`<br>`domain/test_deal_risk.py::test_overdue_only_is_not_marked_stale` |
| RK-018 | Won·Lost Deal은 기한이 지나고 오래돼도 경고가 없다 | RK-R3, RK-UC1 | backend | `application/test_deal_views_risk.py::test_closed_deal_has_no_risk_in_list_and_detail`<br>`domain/test_deal_risk.py::test_won_and_lost_have_no_risk`<br>`domain/test_deal_risk.py::test_open_forecasts_keep_their_risk`<br>`domain/test_deal_risk.py::test_closed_forecast_is_decided_by_key` |
| RK-019 | Next Action 상태는 미업데이트 판정에 영향이 없다 | RK-R5, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_stale_ignores_the_status_of_the_next_action` |
| RK-020 | 진행사항만 Action을 등록하면 미업데이트가 풀리고 기준일이 다시 지나면 미업데이트다 | RK-R2, RK-R5, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py::test_progress_only_action_refreshes_stale`<br>`application/test_deal_views_next_action_basis.py::test_a_progress_only_action_frees_the_deal_from_stale_until_the_limit_passes_again` |
| RK-021 | Deal을 수정해도 미업데이트가 풀리지 않는다 | RK-R2, RK-R5, RK-UC1 | backend | `application/test_deal_views_risk.py::test_editing_the_deal_does_not_clear_stale` |
| RK-022 | 경고는 저장된 경고 기준으로 계산하고 저장 전이면 14일이다 | RK-R7, RK-R11, RK-UC1 | backend | `application/test_deal_views_risk.py::test_list_rows_carry_risk_from_saved_threshold`<br>`domain/test_alert_thresholds.py::test_default_is_fourteen_days`<br>`domain/test_deal_risk.py::test_custom_stale_days_is_used`<br>`application/test_deal_views_risk.py::test_get_deal_uses_default_threshold_without_settings` |
| RK-023 | 경고 기준을 바꾸면 다음 조회부터 바로 반영된다 | RK-R7, RK-UC4 | backend | `application/test_deal_views_risk.py::test_changing_the_saved_threshold_applies_to_the_same_deals_at_once` |
| RK-024 | 목록은 경고 기준을 요청당 한 번 읽어 모든 행에 쓴다 | RK-R7, RK-UC1 | backend | `application/test_deal_views_risk.py::test_list_reads_the_threshold_once_for_all_rows` |
| RK-025 | 등록·수정·변경 적용 응답도 요청 시각 기준의 경고·체류 일수를 준다 | RK-R7, RK-R10, RK-UC1 | backend | `application/test_deal_views_risk.py::test_register_response_has_zero_days_and_no_risk`<br>`application/test_deal_views_risk.py::test_update_response_is_computed_at_the_request_time`<br>`application/test_deal_views_risk.py::test_apply_change_response_carries_risk_and_days`<br>`application/test_deal_views_risk.py::test_update_response_without_a_status_change_keeps_counting_the_days` |
| RK-026 | Deal 응답은 risk·status_changed_on·status_days를 정해진 모양으로 준다 | RK-R6, RK-R10, RK-UC1 | backend | `web/test_deal_response_risk.py::test_row_and_detail_expose_risk_status_changed_on_and_status_days`, `web/test_deal_response_risk.py::test_each_risk_value_is_serialized_as_its_key`, `web/test_deal_response_risk.py::test_no_risk_is_serialized_as_null`, `web/test_deal_response_risk.py::test_status_changed_on_is_the_deal_entry_date_not_the_update_time` <br><br><br><br>외 1건 |
| RK-027 | overdue 필터는 기한초과 Deal만 고르고 종결 Deal은 빠진다 | RK-R8, RK-UC2 | backend | `application/test_deal_query_risk.py::test_either_flag_makes_the_query_want_risk`<br>`application/test_list_deals_risk_filter.py::test_the_overdue_filter_returns_only_overdue_rows_with_a_matching_total` |
| RK-028 | stale 필터는 미업데이트 Deal만 고른다 | RK-R8, RK-UC2 | backend | `application/test_deal_query_risk.py::test_either_flag_makes_the_query_want_risk`<br>`application/test_list_deals_risk_filter.py::test_the_stale_filter_returns_only_stale_rows_with_a_matching_total` |
| RK-029 | 두 필터를 함께 켜면 어느 하나라도 해당하는 Deal이다 | RK-R8, RK-UC2 | backend | `application/test_deal_query_risk.py::test_risk_filters_default_to_no_condition`<br>`application/test_list_deals_risk_filter.py::test_both_filters_together_return_a_deal_matching_either`<br>`application/test_list_deals_risk_filter.py::test_without_the_filters_every_deal_is_listed` |
| RK-030 | 필터는 같은 요청의 업무 날짜와 저장된 경고 기준(없으면 14)을 쓴다 | RK-R8, RK-R7, RK-UC2 | backend | `application/test_deal_query_risk.py::test_with_risk_basis_fills_the_basis_only_when_a_risk_filter_is_set`<br>`application/test_list_deals_risk_filter.py::test_list_uses_the_business_today_and_the_saved_stale_days`<br>`application/test_list_deals_risk_filter.py::test_list_does_not_flag_a_deal_one_day_short_of_the_saved_stale_days`<br>`application/test_list_deals_risk_filter.py::test_list_uses_the_default_stale_days_when_nothing_is_saved` |
| RK-031 | 미업데이트 필터의 날짜 경계는 경고 판정과 일치한다 | RK-R8, RK-R5, RK-UC2 | backend | `domain/test_risk_basis.py::test_stale_before_matches_compute_risk_at_the_day_boundary`<br>`domain/test_risk_basis.py::test_stale_before_with_one_day_means_before_today`<br>`domain/test_risk_basis.py::test_stale_before_agrees_with_compute_risk_for_each_offset`<br>`domain/test_risk_basis.py::test_risk_basis_rejects_stale_days_below_one` |
| RK-032 | 등록하면 진입일이 등록일이고 체류 0일·경고 없음이다 | RK-R9, RK-R10, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_register_deal_records_the_entry_on_the_registration_date`, `domain/test_deal_status_entry.py::test_create_records_entry_at_registration` <br> |
| RK-033 | 폼 수정으로 Status가 바뀌면 진입일이 그 요청의 업무 날짜가 된다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_update_deal_status_change_moves_status_changed_on`, `domain/test_deal_status_entry.py::test_touch_after_status_change_records_now`, `domain/test_deal_status_entry.py::test_a_second_status_change_moves_the_entry_again` <br><br> |
| RK-034 | 폼 수정에서 Forecast만·다른 필드만·같은 Status 재전송은 진입일을 바꾸지 않는다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_update_deal_forecast_only_keeps_it`, `domain/test_deal_status_entry.py::test_touch_without_status_change_keeps_entry_when_only_forecast_changes`, `application/test_status_changed_on_paths.py::test_update_deal_other_fields_keep_it`, `application/test_status_changed_on_paths.py::test_update_deal_resending_the_same_status_keeps_it` <br><br><br><br>외 2건 |
| RK-035 | 폼 수정에서 종결 값으로 Status가 바뀌면 진입일이 바뀐다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_update_deal_with_closing_values_moves_it` |
| RK-036 | 변경 적용으로 Status를 바꾸면 진입일이 바뀌고 Forecast·금액·같은 Status는 그대로다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_apply_change_status_moves_it`, `domain/test_deal_status_entry.py::test_apply_sync_forecast_only_change_keeps_status_entry`, `application/test_status_changed_on_paths.py::test_apply_change_forecast_only_keeps_it`, `application/test_status_changed_on_paths.py::test_apply_change_amount_keeps_it` <br><br><br><br>외 1건 |
| RK-037 | Forecast Won으로 계약완료가 함께 바뀌거나 Won에서 다른 Status로 나가면 진입일이 바뀐다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_apply_change_forecast_won_moves_it_with_contract_completed`, `domain/test_deal_status_entry.py::test_apply_sync_closing_moves_status_entry`, `application/test_status_changed_on_paths.py::test_apply_change_leaving_won_moves_it_to_the_chosen_status`, `domain/test_deal_status_entry.py::test_apply_sync_reopening_a_closed_deal_moves_status_entry` <br><br><br> |
| RK-038 | Action 등록은 Status를 바꿀 때만 진입일을 옮긴다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_register_action_with_status_change_moves_it`, `application/test_status_changed_on_paths.py::test_register_action_with_forecast_change_keeps_it`, `application/test_status_changed_on_paths.py::test_register_action_with_closing_moves_it`, `application/test_status_changed_on_paths.py::test_register_action_without_status_change_keeps_it` <br><br><br> |
| RK-039 | 연락처 변경 반영으로 수정 시각이 바뀌어도 진입일은 그대로다 | RK-R9, RK-UC3 | backend | `application/test_status_changed_on_paths.py::test_contact_update_touch_keeps_it` |
| RK-040 | 체류 일수는 진입 업무 날짜부터 센 일수이고 당일·미래는 0이다 | RK-R10, RK-UC1 | backend | `application/test_deal_views_risk.py::test_status_days_counts_from_status_changed_on`, `domain/test_deal_status_days.py::test_entered_today_is_zero_days`, `domain/test_deal_status_days.py::test_entered_three_days_ago_is_three`, `domain/test_deal_status_days.py::test_entered_yesterday_is_one_day` <br><br><br><br>외 2건 |
| RK-041 | Status가 바뀌면 체류 일수가 0부터 다시 시작하고 Forecast만 바뀌면 이어진다 | RK-R10, RK-R9, RK-UC3 | backend | `application/test_deal_views_risk.py::test_status_change_resets_the_days_but_forecast_only_change_does_not` |
| RK-042 | 종결 Deal도 체류 일수를 보인다 | RK-R10, RK-UC1 | backend | `application/test_deal_views_risk.py::test_closed_deal_still_shows_status_days` |
| RK-043 | 저장한 적이 없으면 모든 역할이 경고 기준 14일과 빈 저장 기록을 읽는다 | RK-R11, RK-R12, RK-UC4 | backend | `application/test_alert_settings.py::test_get_without_saved_row_returns_default`<br>`web/test_alert_settings_routes.py::test_get_is_open_to_every_role_and_defaults_to_fourteen_days` |
| RK-044 | admin이 저장하면 값·저장자·서버 시각이 응답에 나오고 다시 읽어도 같다 | RK-R12, RK-R13, RK-UC4 | backend | `application/test_alert_settings.py::test_get_returns_the_saved_values_and_the_saver_reference`<br>`web/test_alert_settings_routes.py::test_get_after_an_admin_saved_shows_the_value_the_time_and_the_saver`<br>`application/test_alert_settings.py::test_update_saves_and_returns_actor_and_time`<br>`web/test_alert_settings_routes.py::test_put_by_admin_returns_the_saved_result` |
| RK-045 | 경계값 1일과 365일은 저장된다 | RK-R11, RK-R13, RK-UC4 | backend | `application/test_alert_settings.py::test_update_accepts_the_bounds`<br>`domain/test_alert_thresholds.py::test_bounds_are_one_and_365`<br>`web/test_alert_settings_routes.py::test_put_accepts_the_bounds`<br>`domain/test_alert_thresholds.py::test_values_inside_the_range_are_accepted` |
| RK-046 | 범위 밖 정수는 422 invalid-value 고정 문구이고 저장된 값은 그대로다 | RK-R13, RK-UC4 | backend | `application/test_alert_settings.py::test_update_out_of_range_saves_nothing`<br>`domain/test_alert_thresholds.py::test_values_outside_the_range_are_rejected_with_the_fixed_message`<br>`web/test_alert_settings_routes.py::test_put_out_of_range_is_invalid_value_and_keeps_the_stored_value`<br>`application/test_alert_settings.py::test_update_out_of_range_keeps_the_previous_value` |
| RK-047 | 정수가 아니거나 필드가 없거나 모르는 필드가 있으면 422 request-validation이다 | RK-R13, RK-UC4 | backend | `application/test_alert_settings.py::test_update_rejects_a_bool_as_the_value`<br>`domain/test_alert_thresholds.py::test_bool_is_rejected_even_though_it_is_an_int`<br>`web/test_alert_settings_routes.py::test_put_string_or_float_or_bool_is_request_validation`<br>`domain/test_alert_thresholds.py::test_non_integers_are_rejected`<br>외 2건 |
| RK-048 | sales·user의 변경은 본문과 무관하게 403이고 값은 그대로다 | RK-R13, RK-UC4 | backend | `web/test_alert_settings_routes.py::test_put_by_sales_or_user_is_forbidden_and_saves_nothing`<br>`web/test_alert_settings_routes.py::test_put_by_a_non_admin_with_a_bad_body_is_still_403` |
| RK-049 | 다른 admin이 다시 저장하면 값·저장자·시각이 모두 마지막 저장으로 바뀐다 | RK-R13, RK-UC4 | backend | `application/test_alert_settings.py::test_last_save_wins` |
| RK-050 | 저장자가 퇴사했으면 저장자가 퇴사로 표시된다 | RK-R12, RK-R14, RK-UC4 | backend | `application/test_alert_settings.py::test_get_shows_a_resigned_saver_as_resigned` |
| RK-051 | 화면: 경고 배지는 텍스트로 구분하고 행 색은 기한초과가 우선이다 | RK-R15, RK-UC5 | frontend | `features/deals/list/DealsPage.test.tsx > marks overdue, not-updated and both with badge text and row classes`<br>`shared/ui/Badges.test.tsx > renders nothing for no risk`<br>`features/deals/list/DealsPage.test.tsx > shows no risk on a healthy deal and on closed deals`<br>`shared/ui/Badges.test.tsx > uses text labels, not only color`<br>외 2건 |
| RK-052 | 화면: 목록 범례는 저장된 기준 일수를 보이고 읽는 동안에는 숫자 없이 보인다 | RK-R16, RK-UC5 | frontend | `features/deals/list/DealsPage.alerts.test.tsx > omits the threshold number while the alert settings are loading, then shows the saved one`<br>`features/deals/list/DealsPage.test.tsx > explains the risk colors with a legend, not by color alone` |
| RK-053 | 화면: 경고 기준을 저장하면 목록 범례와 행 경고가 새 기준으로 바뀐다 | RK-R20, RK-R16, RK-UC4 | frontend | `data/alerts.test.tsx > refreshes the cached deal list risk after a successful save`<br>`features/deals/list/DealsPage.alerts.test.tsx > writes the saved threshold into the legend and recolors rows after the save`<br>`data/alerts.test.tsx > leaves the cached deal list untouched when the save is rejected` |
| RK-054 | 화면: 목록에는 체류 일수가 없다 | RK-R16, RK-UC5 | frontend | `features/deals/list/DealsPage.alerts.test.tsx > has no stay-days column or text in the list (the stay is shown on the detail only)` |
| RK-055 | 화면: 기한초과 행은 Due 칸만 강조한다 | RK-R16, RK-UC5 | frontend | `features/deals/list/DealsPage.columns.test.tsx > marks an overdue Next Action date and not a normal one` |
| RK-056 | 화면: 상세 Status 옆에 "N일째"와 진입일 툴팁을 보인다 | RK-R17, RK-UC5 | frontend | `features/deals/detail/SummaryBar.stay.test.tsx > shows "N일째" next to Status with the entry time in the tooltip`<br>`features/deals/detail/SummaryBar.stay.test.tsx > shows the tooltip as the wall time of the serialized offset when the change time is UTC`<br>`features/deals/detail/SummaryBar.stay.test.tsx > restarts from 0일째 right after the status changes` |
| RK-057 | 화면: 상세 Next Action 줄에 경고 배지를 보이고 Action이 없어도 미업데이트를 보인다 | RK-R17, RK-UC5 | frontend | `features/deals/detail/SummaryBar.stay.test.tsx > shows the stale badge on a deal that has no action at all` |
| RK-058 | 화면: Actions 표의 기한초과 배지는 서버 경고가 기한초과일 때만 붙는다 | RK-R18, RK-UC5 | frontend | `features/deals/detail/ActionTable.risk.test.tsx > shows no row badge when the server risk is null even though the due date is past the clock`<br>`features/deals/detail/ActionTable.risk.test.tsx > shows no row badge when the server risk is only stale`<br>`features/deals/detail/ActionTable.risk.test.tsx > shows the badge on the current action row only when the server risk is overdue`<br>`features/deals/detail/ActionTable.risk.test.tsx > shows the badge when the server risk is overdue_stale`<br>외 1건<br>`features/deals/detail/ActionsTab.test.tsx > marks the overdue due date of the current next action` |
| RK-059 | HTTP Deal 매퍼는 서버 경고·체류 일수를 다시 계산하지 않는다 | RK-R21, RK-R7, RK-UC5 | frontend | `gateway/http/mappers/deal.test.ts > uses the server risk %s as it is`<br>`gateway/http/mappers/deal.test.ts > does not recompute risk from the UTC-looking timestamps (an old deal with server risk null stays null)`<br>`gateway/http/mappers/deal.test.ts > maps the status entry time and the stay days from the server` |
| RK-060 | 화면: 경고 기준 탭은 주소로 열리고 현재 값(기본 14)과 저장 기록 없음을 보인다 | RK-R19, RK-UC4 | frontend | `features/admin/deal-management/AlertSettingsForm.test.tsx > is the last (sixth) tab of Deal management, after the Vendor tab`<br>`features/admin/deal-management/AlertSettingsForm.test.tsx > shows the current threshold (default 14) and that nothing was saved yet`<br>`features/admin/deal-management/AlertSettingsForm.test.tsx > opens directly from ?tab=alert for the admin` |
| RK-061 | 화면: 새 값을 저장하면 저장자와 시각을 보이고 다시 열어도 유지된다 | RK-R19, RK-UC4 | frontend | `features/admin/deal-management/AlertSettingsForm.test.tsx > saves a new value, shows who saved it and keeps the value after reload` |
| RK-062 | 화면: 1~365 정수가 아니거나 저장된 값과 같으면 저장할 수 없다 | RK-R19, RK-UC4 | frontend | `features/admin/deal-management/AlertSettingsForm.test.tsx > disables save and explains the range for %s`<br>`features/admin/deal-management/AlertSettingsForm.test.tsx > disables save and explains the range for an empty input`<br>`features/admin/deal-management/AlertSettingsForm.test.tsx > allows the boundary %s`<br>`features/admin/deal-management/AlertSettingsForm.test.tsx > keeps save disabled while the input equals the saved value and enables it for another valid value` |
| RK-063 | 화면: 서버가 거절하면 서버 문구를 보인다 | RK-R19, RK-R21, RK-UC4 | frontend | `features/admin/deal-management/AlertSettingsForm.test.tsx > shows the server sentence when the server refuses the value` |
| RK-064 | 화면: sales에게는 경고 기준 탭이 없다 | RK-R19, RK-UC4 | frontend | `features/admin/deal-management/AlertSettingsForm.test.tsx > is hidden from sales: the tab and the form do not exist` |
| RK-065 | HTTP 경고 기준 게이트웨이는 응답을 바꾸고 오류를 그대로 넘긴다 | RK-R21, RK-UC4 | frontend | `gateway/http/alerts.test.ts > get reads /alert-settings and maps the default (never saved) settings`<br>`gateway/http/alerts.test.ts > get maps the saved time and the saver to a UserRef`<br>`gateway/http/alerts.test.ts > save PUTs {stale_days} and returns the stored settings`<br>`gateway/http/alerts.test.ts > save passes the server 422 sentence through as the message (validation kind)`<br>외 1건 |
| RK-066 | Fake 게이트웨이는 경고 기준·경고·체류 일수를 서버와 같은 규칙으로 낸다 | RK-R21, RK-R3~R5, RK-R9~R13 | frontend | `shared/model/risk.test.ts > T-RISK-01 Due가 오늘이면 기한초과가 아니다`<br>`test/fake/gateway/alerts.test.ts > answers the default 14 days, never saved, to every role`<br>`test/fake/gateway/statusEntry.test.ts > starts at registration with statusDays 0`<br>`shared/model/risk.test.ts > T-RISK-02 Due가 어제면 기한초과다`<br>외 28건 |
| RK-067 | Action이 없으면 최종 업데이트일은 업무 시간대 기준 Deal 등록일이다(UTC 날짜가 아님) | RK-R2 | backend | `application/test_list_deals_derived.py`, `repositories/test_deal_derived_values_contract.py` |
| RK-068 | Deal 응답은 last_updated_on·status_changed_on 날짜를 주고 last_updated_at·status_changed_at 키가 없다 | RK-R2, RK-R9, RK-R7 | backend | `web/test_deal_response_risk.py` |
| RK-069 | 마이그레이션은 Status 진입 시각을 업무 날짜로 채워 NOT NULL로 바꾸고 downgrade는 00:00으로 되살린다 | RK-R22 | backend | `infra/schema/test_business_dates_migration.py`, `infra/schema/test_deal_status_changed_on_schema.py` |
| RK-070 | 가장 최근 Next Action은 종료됐지만 그보다 앞선 Open Next Action의 Due가 지났으면 기한초과이고 next_action은 그 지난 Open Next Action이다 | RK-R4, RK-R1, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py` |
| RK-071 | 종료한 Next Action을 Open으로 되돌리면 Due가 지났을 때 다시 기한초과다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py` |
| RK-072 | Open Next Action이 여럿이면 하나라도 Due가 지나면 기한초과이고 모두 오늘 이후면 아니다 | RK-R4, RK-UC1 | backend | `domain/test_deal_risk.py`<br>`application/test_deal_views_next_action_basis.py` |
| RK-073 | 기한 지난 Open Next Action의 Due를 오늘 이후로 고치거나 그 Action을 지우면 기한초과가 풀린다 | RK-R4, RK-UC1 | backend | `application/test_deal_views_next_action_basis.py` |
| RK-074 | overdue 필터와 Dashboard 기한초과 수는 종료한 기한 지난 Deal을 빼고 예전 Open Next Action이 기한 지난 Deal을 넣는다 | RK-R8, RK-R4, RK-UC2 | backend | `application/test_list_deals_risk_filter.py`<br>`application/test_get_dashboard_summary.py` |
| RK-075 | 실제 DB에서 목록 행 risk·overdue 필터·Reports deal.risk가 Open Next Action 기준 판정과 같다 | RK-R8, RK-R4, RK-UC2 | backend | `repositories/test_deal_risk_filter_contract.py`<br>`repositories/test_report_query_derived_contract.py` |
| RK-076 | 화면: Actions 표는 서버 risk가 기한초과일 때 Open이고 Due가 지난 모든 행에 배지를 달고 종료 행에는 달지 않는다 | RK-R18, RK-UC5 | frontend | `features/deals/detail/ActionTable.risk.test.tsx` |
| RK-077 | 화면: 기한초과 Deal의 목록 Next Action·Due 칸은 지난 Open Next Action이고 Due 칸을 강조하며, 종결 Deal은 지난 Open을 보여도 강조하지 않는다 | RK-R16, RK-R1, RK-UC5 | frontend | `features/deals/list/DealsPage.columns.test.tsx` |
| RK-078 | 화면: 목록 범례의 기한초과 설명은 "Open인 Next Action의 Due Date가 지났습니다"다 | RK-R16, RK-UC5 | frontend | `features/deals/list/DealsPage.test.tsx` |
| RK-079 | computeRisk와 Fake 게이트웨이는 Open Next Action 중 가장 이른 Due로 기한초과를 판정한다 | RK-R21, RK-R4 | frontend | `shared/model/risk.test.ts`<br>`test/fake/gateway/deals.read.test.ts` |
| RK-080 | 기한초과 Deal의 next_action은 지난 Open Next Action 중 Due가 가장 이른 행이고 목록·상세가 같다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_overdue_basis.py` |
| RK-081 | 지난 Open Next Action의 Due가 같으면 id가 큰 행이고 수행일은 보지 않는다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_overdue_basis.py` |
| RK-082 | 지난 Open Next Action을 모두 종료하면 next_action은 다시 가장 최근 Next Action 행이고, 하나를 Open으로 되돌리면 그 행이 된다 | RK-R1, RK-UC1 | backend | `application/test_deal_views_overdue_basis.py` |
| RK-083 | Due가 오늘인 Open 행은 지난 행이 아니고 다음 날 요청부터 기준 행이 된다 | RK-R1, RK-R4, RK-UC1 | backend | `application/test_deal_views_overdue_basis.py` |
| RK-084 | 종결(Won·Lost) Deal도 지난 Open Next Action이 있으면 그 행을 보이고 risk는 null이다 | RK-R1, RK-R3, RK-UC1 | backend | `application/test_deal_views_overdue_basis.py` |
| RK-085 | 실제 DB에서 목록 행·상세의 next_action(action_id 포함)과 이전 Next Action 종료 대상 조회가 Fake와 같은 기준 행을 고른다 | RK-R1, RK-UC1 | backend | `repositories/test_deal_next_action_basis_contract.py`, `repositories/test_deal_action_next_action_basis_contract.py` |
| RK-086 | 기준 행 선택 함수(backend domain·frontend Fake)는 지난 Open 우선·Due 오름차순·id 내림차순, 없으면 수행일·id 내림차순이다 | RK-R1, RK-R21 | both | `domain/test_next_action_basis.py`(backend), `test/fake/gateway/nextActionBasis.test.ts` |
| RK-087 | 화면: 상세 요약 바 Next Action 줄은 기한초과 배지와 같은 지난 Open Next Action을 보인다 | RK-R17, RK-R1, RK-UC5 | frontend | `features/deals/detail/SummaryBar.basis.test.tsx` |
| RK-088 | Fake 게이트웨이의 Deal 목록·상세 nextAction(actionId 포함)은 서버와 같은 기준 행을 고른다 | RK-R21, RK-R1 | frontend | `test/fake/gateway/nextActionBasis.test.ts`<br>`features/deals/detail/ActionForm.basisFromServer.test.tsx` |
| RK-089 | Deal 응답 next_action.action_id는 기준 행 Action id이고 openapi에 required integer로 있으며 기준 행이 없으면 next_action이 null이다 | RK-R1, 2.6, RK-UC1 | backend | `web/test_deal_response_next_action_id.py` |
| RK-090 | HTTP Deal 매퍼는 next_action.action_id를 nextAction.actionId로 그대로 옮긴다 | RK-R21 | frontend | `gateway/http/mappers/deal.test.ts` |
| RK-091 | 화면: Open Forecast이고 Expected Close가 오늘보다 앞이면 "Not Closed" 배지와 붉은 행 배경을 보인다 | RK-R23, RK-UC5 | frontend | `features/deals/list/DealsPage.notClosed.test.tsx > shows the Not Closed badge and row class for an open deal past its Expected Close` |
| RK-092 | 화면: Expected Close가 오늘이거나 이후인 Open Deal은 Not Closed 표시가 없다 | RK-R23, RK-UC5 | frontend | `features/deals/list/DealsPage.notClosed.test.tsx > shows no Not Closed mark when Expected Close is today or later` |
| RK-093 | 화면: Won·Lost Deal은 Expected Close가 지났어도 Not Closed 표시가 없다 | RK-R23, RK-R3, RK-UC5 | frontend | `features/deals/list/DealsPage.notClosed.test.tsx > shows no Not Closed mark on won and lost deals even when Expected Close has passed` |
| RK-094 | 화면: Not Closed는 기한초과·미업데이트와 함께 나란히 붙고 행 배경은 Not Closed가 우선이다 | RK-R23, RK-UC5 | frontend | `features/deals/list/DealsPage.notClosed.test.tsx > shows all three badges in order and prefers the Not Closed row class` |
| RK-095 | 화면: 배지 색은 기한초과 노랑·미업데이트 주황·Not Closed 빨강이고 범례에 Not Closed 줄이 있다 | RK-R23, RK-R15, RK-R16, RK-UC5 | frontend | `features/deals/list/DealsPage.notClosed.test.tsx > lists Not Closed in the legend and colors the badges yellow, orange and red` |

### RK-001 Next Action 기준 행은 Next Action이 있는 가장 최근 Action이고 더 최근의 진행사항만 Action은 대신하지 않는다
- Given Deal에 Next Action "계약서 검토"(Due 오늘+30일) Action이 있고, 그 뒤에 진행사항만 Action "전화 통화"가 등록되었다
- When 목록과 상세를 조회한다
- Then 두 응답의 `next_action`은 `{text: "계약서 검토", due_date: 오늘+30일, status: "open"}`이다

### RK-002 수행일이 같으면 id가 큰 Action이 기준 행이다
- Given 같은 `acted_on`에 Next Action이 있는 Action 두 건이 있고 나중 행(id가 큼)의 Next Action이 "나중"이다
- When 상세를 조회한다
- Then `next_action.text`는 "나중"이다

### RK-003 Next Action이 한 번도 없으면 next_action은 null이다
- Given Action이 없는 Deal과, 진행사항만 Action만 있는 Deal이 있다
- When 상세를 조회한다
- Then 두 Deal 모두 `next_action`이 `null`이고 `risk`가 기한초과가 아니다

### RK-004 최종 업데이트일은 등록 순서와 무관하게 가장 늦은 Action 수행일이다
- Given Deal에 수행일이 등록+5일인 Action과, 그 뒤에 등록한 수행일이 등록+2일인 Action이 있다
- When 목록을 조회한다
- Then `last_updated_on`은 등록+5일이고 `next_action`은 그 행의 값이다. 진행사항만 있는 Action뿐이어도 그 수행일이 최종 업데이트일이다

### RK-005 Action이 없으면 최종 업데이트일은 등록일이고 Deal 수정은 반영하지 않는다
- Given Action이 없는 Deal을 등록하고 60초 뒤(또는 15일 뒤) 이름·금액을 수정했다
- When 상세를 조회한다
- Then `last_updated_on`은 `created_at`의 업무 날짜다

### RK-006 유일한 Action을 지우면 최종 업데이트일이 등록일로 돌아간다
- Given 등록 5일 뒤 Action 하나를 남긴 Deal이다
- When 그 Action을 삭제한 뒤 목록을 조회한다
- Then `last_updated_on`은 Deal 등록일이다

### RK-007 Action 내용 수정과 Next Action 상태 변경은 최종 업데이트를 바꾸지 않는다
- Given 등록+1일에 수행한 Action이 있는 Deal이다
- When 등록+3일에 그 Action의 내용을 수정하거나 Next Action 상태를 `done`으로 바꾼다
- Then `last_updated_on`은 여전히 등록+1일이다

### RK-008 같은 Deal의 목록 행과 상세는 같은 파생 값을 준다
- Given Action이 있고 기한초과인 Deal이다
- When 목록과 상세를 같은 시각에 조회한다
- Then `next_action`·`last_updated_on`·`risk`·`status_days`가 같다

### RK-009 Open인 Next Action의 Due Date가 오늘보다 앞이면 기한초과다
- Given 서버 시간대가 Asia/Seoul이고 Deal의 기준 행이 Open이며 Due가 어제다
- When 목록과 상세를 조회한다
- Then 두 응답의 `risk`가 `"overdue"`다

### RK-010 Due Date가 오늘이거나 내일이면 기한초과가 아니다
- Given 기준 행 Due가 오늘(또는 내일)이고 최근에 갱신했다
- When 상세를 조회한다
- Then `risk`는 `null`이다

### RK-011 Next Action이 있는 Action이 없으면 기한초과가 아니다
- Given Action이 없는 Deal이 등록 직후다
- When 상세를 조회한다
- Then `risk`는 `null`이다

### RK-012 더 최근에 진행사항만 Action이 있어도 Open Next Action의 Due로 기한초과를 판정한다
- Given Open이고 Due가 내일인 Next Action 뒤에 진행사항만 Action이 등록되었다
- When 2일 뒤 상세를 조회한다
- Then `risk`는 `"overdue"`다

### RK-013 기한 지난 Next Action을 종료(수행)·종료(미수행)하면 기한초과가 풀린다
- Given 최근 갱신한 Deal 두 개에 각각 Next Action이 하나뿐이고 그 Due가 어제(기한초과)다
- When 한 Deal은 그 Next Action 상태를 `done`으로, 다른 Deal은 `not_done`으로 바꾼 뒤 목록과 상세를 조회한다
- Then 두 Deal 모두 `risk`는 `null`이고 `next_action.status`는 각각 `"done"`·`"not_done"`이다

### RK-014 기준 14일에서 13일째는 정상이고 14일째부터 미업데이트다
- Given 경고 기준이 기본 14일이고 Action 없는 Deal이 정오에 등록되었다
- When 13일 뒤와 14일 뒤에 목록을 조회한다
- Then 13일 뒤 `risk`는 `null`, 14일 뒤는 `"stale"`이며 훨씬 뒤(예: 60일)도 `"stale"`이다

### RK-015 기준 1일이면 어제 갱신은 미업데이트, 오늘 갱신은 정상이다
- Given 경고 기준이 1일이다
- When 마지막 갱신이 어제인 Deal과 오늘인 Deal을 판정한다
- Then 각각 `"stale"`, `null`이다

### RK-016 오늘과 갱신 날짜는 서버 시간대의 업무 날짜로 센다
- Given 서버 시간대가 Asia/Seoul이다
- When 마지막 갱신이 `2026-10-01T15:30Z`(서울 10-02)이고 요청 시각이 `2026-10-15T15:00Z`(서울 10-16)인 Deal을 기준 14일로 판정한다
- Then 업무 날짜 차이 14일이므로 `"stale"`이고, 시간대 없는 시각은 거절된다(TM-R1)

### RK-017 기한초과이면서 미업데이트면 overdue_stale, 하나만이면 그 값이다
- Given 기준 행 Due가 내일인 Action을 남긴 Deal이다
- When 20일 뒤 상세를 조회한다
- Then `risk`는 `"overdue_stale"`이다. 기한만 지났고 최근 갱신했으면 `"overdue"`다

### RK-018 Won·Lost Deal은 기한이 지나고 오래돼도 경고가 없다
- Given Due가 오늘인 Action을 남긴 뒤 Forecast를 `won`(계약완료) 또는 `lost`로 바꾼 Deal이다
- When 60일 뒤 목록과 상세를 조회한다
- Then `risk`는 `null`이다. `pipeline`·`upside`·`best`·`commit` 같은 다른 key는 판정한다

### RK-019 Next Action 상태는 미업데이트 판정에 영향이 없다
- Given 마지막 Action이 15일 전이고 그 Next Action 상태가 `done`이다
- When 상세를 조회한다
- Then `risk`는 `"stale"`이다

### RK-020 진행사항만 Action을 등록하면 미업데이트가 풀리고 기준일이 다시 지나면 미업데이트다
- Given 등록 13일 뒤 진행사항만 Action을 등록했다
- When 하루 뒤(등록 14일째)에, 그리고 Action 등록 14일 뒤에 상세를 조회한다
- Then 앞의 조회는 `last_updated_on`이 그 Action 수행일이고 `risk`가 `null`이며, 뒤의 조회는 `"stale"`이다

### RK-021 Deal을 수정해도 미업데이트가 풀리지 않는다
- Given Action 없이 15일이 지난 Deal이다
- When 금액을 수정한 뒤 상세를 조회한다
- Then `risk`는 `"stale"`이고 `last_updated_on`은 등록일이다

### RK-022 경고는 저장된 경고 기준으로 계산하고 저장 전이면 14일이다
- Given 경고 기준이 7일로 저장되어 있다(또는 저장 기록이 없다)
- When 마지막 갱신 후 7일 된 Deal과 13일 된 Deal을 조회한다
- Then 저장 7일이면 둘 다 `"stale"`이고, 저장 기록이 없으면 13일 된 Deal도 `null`이다

### RK-023 경고 기준을 바꾸면 다음 조회부터 바로 반영된다
- Given 8일 지난 Deal(기준 14일에서 `null`)과 15일 지난 Deal(`"stale"`)이 있다
- When admin이 기준을 7일로 저장한 뒤 조회하고, 다시 30일로 저장한 뒤 조회한다
- Then 7일 저장 뒤 8일 된 Deal은 `"stale"`, 30일 저장 뒤 15일 된 Deal은 `null`이다

### RK-024 목록은 경고 기준을 요청당 한 번 읽어 모든 행에 쓴다
- Given Deal 여러 건이 있다
- When 목록을 조회한다
- Then 경고 기준 읽기는 한 번이고 모든 행이 같은 기준으로 판정된다

### RK-025 등록·수정·변경 적용 응답도 요청 시각 기준의 경고·체류 일수를 준다
- Given Due가 내일인 Action을 남기고 3일이 지난 Deal이다
- When 이름을 수정한다(또는 변경 적용을 한다)
- Then 응답의 `risk`는 `"overdue"`, `status_days`는 3이다. 등록 응답은 `status_days` 0, `risk` `null`이다

### RK-026 Deal 응답은 risk·status_changed_on·status_days를 정해진 모양으로 준다
- When Deal 목록 행·상세 응답과 openapi를 만든다
- Then `risk`는 `"overdue"`·`"stale"`·`"overdue_stale"`·`null` 중 하나, `status_changed_on`은 `updated_at`의 날짜가 아닌 진입일(`YYYY-MM-DD`), `status_days`는 정수이며 셋 다 required이다

### RK-027 overdue 필터는 기한초과 Deal만 고르고 종결 Deal은 빠진다
- Given 기한초과만·미업데이트만·둘 다·정상·기한 지난 Lost Deal이 있다
- When `overdue=true`로 목록을 조회한다
- Then 기한초과만·둘 다 Deal만 나오고 `total`은 2이며 모든 행의 `risk`가 `overdue` 또는 `overdue_stale`이다

### RK-028 stale 필터는 미업데이트 Deal만 고른다
- Given RK-027과 같은 Deal들이다
- When `stale=true`로 조회한다
- Then 미업데이트만·둘 다 Deal만 나오고 `total`은 2이다

### RK-029 두 필터를 함께 켜면 어느 하나라도 해당하는 Deal이다
- Given RK-027과 같은 Deal들이다
- When `overdue=true&stale=true`로 조회한다
- Then 기한초과만·미업데이트만·둘 다 Deal 3건이 나오고 `total`은 3이다. 필터가 없으면 모든 Deal이 나온다

### RK-030 필터는 같은 요청의 업무 날짜와 저장된 경고 기준(없으면 14)을 쓴다
- Given 경고 기준이 7일로 저장되어 있다
- When 마지막 갱신 후 7일 된 Deal과 6일 된 Deal이 있을 때 `stale=true`로 조회한다
- Then 7일 된 Deal만 나온다. 저장 기록이 없으면 14일 기준으로 고른다

### RK-031 미업데이트 필터의 날짜 경계는 경고 판정과 일치한다
- Given 서버 시간대가 Asia/Seoul이고 오늘이 2026-10-16, 기준이 14일이다
- When 필터의 기준 날짜(`stale_before`)를 구한다
- Then 2026-10-03이다. 최종 업데이트일이 2026-10-02면 `compute_risk`도 미업데이트로 보고, 2026-10-03이면 정상으로 본다. 기준이 1일이면 오늘이고, 0 이하면 `ValueError`다

### RK-032 등록하면 진입일이 등록일이고 체류 0일·경고 없음이다
- Given sales로 로그인했다
- When Deal을 등록한다
- Then 응답 `status_changed_on`은 오늘, `status_days`는 0, `risk`는 `null`이며 저장된 진입일도 같다

### RK-033 폼 수정으로 Status가 바뀌면 진입일이 그 요청의 업무 날짜가 된다
- Given Status `prospecting`으로 등록하고 5일이 지났다
- When `PATCH`로 `status_key: "introduction"`을 저장한다
- Then `status_changed_on`은 그 요청의 업무 날짜이고 `status_days`는 0이다. 다시 다른 Status로 바꾸면 진입일도 그 요청의 날짜로 다시 옮긴다

### RK-034 폼 수정에서 Forecast만·다른 필드만·같은 Status 재전송은 진입일을 바꾸지 않는다
- Given Status `prospecting`으로 등록하고 5일이 지났다
- When `{forecast_key: "best"}`, `{name: "다른 이름"}`, `{status_key: "prospecting", name: …}` 중 하나를 저장한다
- Then `status_changed_on`은 등록일 그대로다

### RK-035 폼 수정에서 종결 값으로 Status가 바뀌면 진입일이 바뀐다
- Given 진행 중인 Deal이다
- When 폼에서 종결 값(Won·계약완료와 매출 정보)으로 저장한다
- Then `status_changed_on`은 그 요청의 업무 날짜다

### RK-036 변경 적용으로 Status를 바꾸면 진입일이 바뀌고 Forecast·금액·같은 Status는 그대로다
- Given Status `prospecting`으로 등록하고 5일이 지났다
- When `/changes`로 Status를 `introduction`으로 바꾸거나, Forecast만·금액만·같은 Status를 적용한다
- Then Status를 바꾼 경우만 응답 `deal.status_changed_on`이 그 날짜이고 `status_days`가 0이며, 나머지는 등록일·5일 그대로다

### RK-037 Forecast Won으로 계약완료가 함께 바뀌거나 Won에서 다른 Status로 나가면 진입일이 바뀐다
- Given 진행 중인 Deal(또는 Won Deal)이다
- When `/changes`로 Forecast `won`과 종결 값을 적용한다(또는 Won Deal에서 다른 Status를 골라 나간다)
- Then `status_changed_on`은 그 요청의 업무 날짜다

### RK-038 Action 등록은 Status를 바꿀 때만 진입일을 옮긴다
- Given Status `prospecting`으로 등록하고 5일이 지났다
- When `status_change`로 Status를 `introduction`으로 바꾸는 Action, 종결하는 Action, Forecast만 바꾸는 Action, `status_change` 없는 Action 중 하나를 등록한다
- Then 앞의 두 경우는 진입일이 Action 등록 요청의 업무 날짜이고 뒤의 두 경우는 그대로다

### RK-039 연락처 변경 반영으로 수정 시각이 바뀌어도 진입일은 그대로다
- Given Deal의 고객 연락처가 연결되어 있다
- When 연락처 수정이 그 Deal의 수정 시각을 갱신한다
- Then `status_changed_on`은 그대로다

### RK-040 체류 일수는 진입 업무 날짜부터 센 일수이고 당일·미래는 0이다
- Given 서버 시간대가 Asia/Seoul이다
- When 진입일이 오늘, 3일 전, 어제, 미래인 경우의 체류 일수를 구한다
- Then 각각 0, 3, 1, 0이다. 5일 전에 등록한 Deal은 목록·상세 모두 5이다

### RK-041 Status가 바뀌면 체류 일수가 0부터 다시 시작하고 Forecast만 바뀌면 이어진다
- Given 5일 전에 등록한 Deal이다
- When Status를 바꾸고 조회하거나, Forecast만 바꾸고 조회한다
- Then 앞의 경우 `status_days` 0, 뒤의 경우 5이다

### RK-042 종결 Deal도 체류 일수를 보인다
- Given 10일 전에 Won(계약완료)이 된 Deal이다
- When 상세를 조회한다
- Then `risk`는 `null`이고 `status_days`는 10이다

### RK-043 저장한 적이 없으면 모든 역할이 경고 기준 14일과 빈 저장 기록을 읽는다
- Given 경고 기준을 저장한 적이 없고 admin, sales, user 중 하나로 로그인했다
- When `GET /api/v1/alert-settings`를 부른다
- Then 200 `{"stale_days": 14, "updated_at": null, "updated_by": null}`이다

### RK-044 admin이 저장하면 값·저장자·서버 시각이 응답에 나오고 다시 읽어도 같다
- Given admin으로 로그인했다
- When `PUT {"stale_days": 7}`을 보낸다
- Then 200이고 키는 `stale_days`·`updated_at`·`updated_by`뿐이며 `stale_days` 7, `updated_by`는 그 admin의 `UserRef`, `updated_at`은 서버 시각(서버 오프셋)이고, 다시 GET한 본문이 같다

### RK-045 경계값 1일과 365일은 저장된다
- Given admin으로 로그인했다
- When `stale_days` 1 또는 365를 저장한다
- Then 200이고 다시 읽은 값이 같다

### RK-046 범위 밖 정수는 422 invalid-value 고정 문구이고 저장된 값은 그대로다
- Given admin이 21일로 저장해 두었다
- When `stale_days` 0, 366, −1 중 하나를 저장한다
- Then 422 `invalid-value`, `detail`은 "미업데이트 기준은 1~365일 사이의 정수로 입력하세요."이고 다시 읽은 값은 21이다

### RK-047 정수가 아니거나 필드가 없거나 모르는 필드가 있으면 422 request-validation이다
- Given admin으로 로그인했다
- When `stale_days`가 `"7"`, `7.5`, `true`, `null`이거나, 본문이 `{}` 또는 `{"stale_days": 7, "long_stay_days": 30}`인 요청을 보낸다
- Then 422 `request-validation`이고 값은 그대로다

### RK-048 sales·user의 변경은 본문과 무관하게 403이고 값은 그대로다
- Given sales 또는 user로 로그인했다
- When `PUT {"stale_days": 7}`(또는 형식이 틀린 본문)을 보낸다
- Then 403 `forbidden`(admin 전용 문구)이고 값은 14 그대로다

### RK-049 다른 admin이 다시 저장하면 값·저장자·시각이 모두 마지막 저장으로 바뀐다
- Given admin A가 7일로 저장했다
- When 5분 뒤 admin B가 30일로 저장한다
- Then 응답과 다시 읽은 값은 `stale_days` 30, `updated_by` B, `updated_at` B의 저장 시각이다

### RK-050 저장자가 퇴사했으면 저장자가 퇴사로 표시된다
- Given admin B가 경고 기준을 저장했고 이후 퇴사 처리되었다(삭제 요청이 퇴사로 바뀐 판정은 US-058)
- When 경고 기준을 조회한다
- Then `updated_by.id`는 B이고 `resigned`는 `true`다

### RK-051 화면: 경고 배지는 텍스트로 구분하고 행 색은 기한초과가 우선이다
- Given Fake 데이터에 기한초과·미업데이트·둘 다·정상·Won Deal이 있다
- When Deals 목록을 연다(또는 `RiskBadge`를 그린다)
- Then 기한초과 행은 "기한초과"만·`risk-overdue`, 미업데이트 행은 "미업데이트"만·`risk-stale`, 둘 다는 두 배지·`risk-overdue`, 정상·Won 행은 배지·클래스가 없다

### RK-052 화면: 목록 범례는 저장된 기준 일수를 보이고 읽는 동안에는 숫자 없이 보인다
- Given 경고 기준 응답이 아직 오지 않았다
- When Deals 목록을 연다
- Then 범례는 "기준일 이상 미업데이트"이고, 응답이 오면 "14일 이상 미업데이트"가 된다

### RK-053 화면: 경고 기준을 저장하면 목록 범례와 행 경고가 새 기준으로 바뀐다
- Given 목록을 한 번 읽어 캐시에 두었다
- When admin이 경고 기준을 21로 저장한다
- Then 범례가 "21일 이상 미업데이트"로 바뀌고 행 경고가 새 기준으로 다시 그려진다. 저장이 거절되면 캐시된 목록은 그대로다

### RK-054 화면: 목록에는 체류 일수가 없다
- When Deals 목록을 연다
- Then "N일째" 같은 체류 일수 열·문구가 없다

### RK-055 화면: 기한초과 행은 Due 칸만 강조한다
- Given 기한초과 Deal과 정상 Deal이 있다
- When Deals 목록을 연다
- Then 기한초과 행의 Due 칸은 그 날짜와 `overdue` 표시가 있고 Next Action 칸은 표시가 없으며, 정상 행 Due 칸은 표시가 없다

### RK-056 화면: 상세 Status 옆에 "N일째"와 진입일 툴팁을 보인다
- Given Deal의 `statusDays`가 5이고 `statusChangedOn`이 `2026-10-11`이다
- When 상세를 연다
- Then Status 옆에 "5일째"가 보이고 툴팁은 "2026-10-11"이다. Status를 바꾸면 "0일째"가 된다

### RK-057 화면: 상세 Next Action 줄에 경고 배지를 보이고 Action이 없어도 미업데이트를 보인다
- Given Action이 없고 `risk`가 `stale`인 Deal이다
- When 상세를 연다
- Then Next Action 줄에 "없음"과 "미업데이트" 배지가 보인다

### RK-058 화면: Actions 표의 기한초과 배지는 서버 경고가 기한초과일 때만 붙는다
- Given 앱 시계 오늘이 2026-11-18이고 Open이며 Due가 2026-11-10인 행이 있는 Actions 목록이다
- When 서버 `risk`가 `null`·`stale`·`overdue`·`overdue_stale`인 각 경우에 Actions 탭을 연다
- Then `null`·`stale`이면 어떤 행에도 "기한초과" 배지가 없고, `overdue`·`overdue_stale`이면 그 행 Due 칸에 배지가 보인다

### RK-059 HTTP Deal 매퍼는 서버 경고·체류 일수를 다시 계산하지 않는다
- Given 서버 응답의 시각은 오래된 것처럼 보이지만 `risk`가 `null`이고 `status_changed_on`·`status_days`가 있다
- When Deal 응답을 화면 모델로 바꾼다
- Then `risk`는 `null`, `statusChangedOn`·`statusDays`는 서버 값 그대로다

### RK-060 화면: 경고 기준 탭은 주소로 열리고 현재 값(기본 14)과 저장 기록 없음을 보인다
- Given admin으로 로그인했고 저장 기록이 없다
- When `/admin/deal?tab=alert`를 연다
- Then 탭 "경고 기준"이 선택되어 있고(마지막 탭), "미업데이트 기준(일)" 칸이 14이며 "마지막 저장" 문구가 없다

### RK-061 화면: 새 값을 저장하면 저장자와 시각을 보이고 다시 열어도 유지된다
- Given admin이 경고 기준 탭을 열었다
- When 21을 입력하고 "저장"을 누른다
- Then "마지막 저장 {admin 표시} · {시각}"이 보이고, 화면을 다시 열어도 21이다

### RK-062 화면: 1~365 정수가 아니거나 저장된 값과 같으면 저장할 수 없다
- Given admin이 경고 기준 탭을 열었다(저장 값 14)
- When 0, 366, 빈 값을 입력하거나 14를 그대로 둔다
- Then 0·366·빈 값은 칸이 `aria-invalid`이고 "미업데이트 기준은 1~365일 사이의 정수로 입력하세요."가 보이며 "저장"이 비활성이다. 14 그대로면 "저장"이 비활성이고, 1·365는 저장할 수 있다

### RK-063 화면: 서버가 거절하면 서버 문구를 보인다
- Given 서버가 저장을 422로 거절한다
- When "저장"을 누른다
- Then 오류 배너에 서버 `detail`이 보인다

### RK-064 화면: sales에게는 경고 기준 탭이 없다
- Given sales로 로그인했다
- When `/admin/deal?tab=alert`를 연다
- Then "경고 기준" 탭과 "경고 기준 변경" 폼이 없다

### RK-065 HTTP 경고 기준 게이트웨이는 응답을 바꾸고 오류를 그대로 넘긴다
- Given 서버가 기본값, 저장된 값(저장자 포함), 422, 403, 401 응답을 준다
- When HTTP 게이트웨이로 읽고 저장한다
- Then `{staleDays, updatedAt, updatedBy}`로 바뀌고, 저장은 `PUT {stale_days}`이며, 422 문장은 메시지 그대로, 403·401은 그 상태의 `ApiError`다

### RK-066 Fake 게이트웨이는 경고 기준·경고·체류 일수를 서버와 같은 규칙으로 낸다
- Given Fake 게이트웨이와 시계다
- When 경고 기준을 읽고 저장하고(역할별), Deal 경고·체류 일수·진입 시각을 조회·변경한다
- Then 기본 14·admin만 저장·범위 밖 422·경계 1/365가 서버와 같고, `computeRisk`·`statusDays`가 RK-R3~R5·R10과 같으며(Open Next Action 중 가장 이른 Due로 판정·종료 제외, Due 오늘 아님, 14일째 stale, 종결 null, 달력 날짜 기준), 진입 시각은 Status가 바뀔 때만 옮긴다(RK-R9)

### RK-067 Action이 없으면 최종 업데이트일은 업무 시간대 기준 Deal 등록일이다
- Given 업무 시간대는 Asia/Seoul이고, Deal `created_at`은 `2026-11-12T15:30:00Z`이며, Action은 없다
- When 목록과 상세를 읽는다
- Then 둘 다 `last_updated_on`이 2026-11-13이다

### RK-068 Deal 응답은 last_updated_on·status_changed_on 날짜를 주고 last_updated_at·status_changed_at 키가 없다
- When Deal 목록·상세·등록 응답과 OpenAPI 문서를 읽는다
- Then `last_updated_on`·`status_changed_on`은 "YYYY-MM-DD"(required, format date)이고, `last_updated_at`·`status_changed_at` 키는 없다

### RK-069 마이그레이션은 Status 진입 시각을 업무 날짜로 채워 NOT NULL로 바꾸고 downgrade는 00:00으로 되살린다
- Given 기준선 리비전 DB(Asia/Seoul)에 `status_changed_at`이 `2026-11-12T15:30:00Z`, `2026-11-12T10:00:00+09:00`인 Deal 2건이 있다
- When `upgrade head`를 실행한 뒤 다시 `downgrade -1`을 실행한다
- Then upgrade 뒤에는 Deal이 2건 그대로이고, `status_changed_on`은 2026-11-13, 2026-11-12(NOT NULL)이며, `status_changed_at` 컬럼이 없다. downgrade 뒤에는 `status_changed_at`이 `2026-11-13T00:00:00+09:00`, `2026-11-12T00:00:00+09:00`(NOT NULL)이고 `status_changed_on` 컬럼이 없다

### RK-070 가장 최근 Next Action은 종료됐지만 그보다 앞선 Open Next Action의 Due가 지났으면 기한초과이고 next_action은 그 지난 Open Next Action이다
- Given 오늘이 2026-01-10이다. 최근 갱신한 Deal에 01-01 수행 Action A(Next Action "견적 발송", Due 01-05, Open)와 01-09 수행 Action B(Next Action "데모", Due 01-20)가 있고, B만 `done`으로 종료했다
- When 목록과 상세를 조회한다
- Then `risk`는 `"overdue"`다. 두 응답의 `next_action`은 A의 `{text: "견적 발송", due_date: 2026-01-05, status: "open", action_id: A.id}`이다

### RK-071 종료한 Next Action을 Open으로 되돌리면 Due가 지났을 때 다시 기한초과다
- Given 최근 갱신한 Deal의 유일한 Next Action(Due 어제)을 `done`으로 종료해 `risk`가 `null`이다
- When 그 Next Action 상태를 `open`으로 되돌린 뒤 상세를 조회한다
- Then `risk`는 `"overdue"`다

### RK-072 Open Next Action이 여럿이면 하나라도 Due가 지나면 기한초과이고 모두 오늘 이후면 아니다
- Given 오늘이 2026-01-10이고 최근 갱신한 Deal들이다
- When Open Next Action의 Due가 (01-09, 01-30)인 Deal과 (01-10, 01-30)인 Deal을 조회하고, 가장 이른 Open Due가 01-09·01-10·null인 경우를 `compute_risk`로 판정한다
- Then 첫 Deal과 01-09는 `"overdue"`이고, 둘째 Deal과 01-10·null은 `null`이다

### RK-073 기한 지난 Open Next Action의 Due를 오늘 이후로 고치거나 그 Action을 지우면 기한초과가 풀린다
- Given 최근 등록한 Deal 두 개에 각각 Open이고 Due가 어제인 Next Action 하나가 있어 기한초과다
- When 한 Deal은 그 Action의 Due를 내일로 수정하고, 다른 Deal은 그 Action을 삭제한 뒤 상세를 조회한다
- Then 두 Deal 모두 `risk`는 `null`이다

### RK-074 overdue 필터와 Dashboard 기한초과 수는 종료한 기한 지난 Deal을 빼고 예전 Open Next Action이 기한 지난 Deal을 넣는다
- Given 경고 기준 14일이고 최근 갱신한 Deal 셋이다: P(유일한 Next Action의 Due가 지났고 `done`), Q(기준 행은 Due 미래·`done`, 그 앞 Action의 Next Action은 Due가 지났고 Open), R(Open이고 Due 미래)
- When `overdue=true`로 목록을 조회하고 같은 담당자·Vendor 조건으로 Dashboard 요약을 조회한다
- Then 목록은 Q만 나오고 `total`은 1이며 Q 행의 `risk`는 `"overdue"`이고, Dashboard `attention.overdue`도 1이다

### RK-075 실제 DB에서 목록 행 risk·overdue 필터·Reports deal.risk가 Open Next Action 기준 판정과 같다
- Given 실제 DB에 RK-074의 P·Q·R Deal이 있다
- When 저장소로 목록 행을 읽고, `overdue` 필터로 검색하고, Reports에서 `deal.risk` 컬럼과 `deal.risk in [overdue]` 조건으로 조회한다
- Then 목록 행의 `earliest_open_due`는 P null·Q 지난 Due·R 미래 Due이고, 필터·Reports 조건 결과는 Q뿐이며 Reports 경고 값은 Q "기한초과", P·R null이다

### RK-076 화면: Actions 표는 서버 risk가 기한초과일 때 Open이고 Due가 지난 모든 행에 배지를 달고 종료 행에는 달지 않는다
- Given 앱 시계 오늘이 2026-11-18이고 서버 `risk`가 `"overdue"`인 Deal의 Actions가 있다: A(Open, Due 11-10), B(Open, Due 11-12), C(`done`, Due 11-05), D(`not_done`, Due 11-06), E(Open, Due 11-18), F(진행사항만)
- When Actions 탭을 연다
- Then A·B 행 Due 칸에만 "기한초과" 배지가 있고 C·D·E·F 행에는 없다

### RK-077 화면: 기한초과 Deal의 목록 Next Action·Due 칸은 지난 Open Next Action이고 Due 칸을 강조하며, 종결 Deal은 지난 Open을 보여도 강조하지 않는다
- Given Fake 시계의 오늘이 2026-11-18이다. Deal Y에는 Action A(Next Action "견적 발송", Due 11-10, Open)와 그 뒤 Action B(Next Action "데모", Due 11-30, `done`)가 있다. Forecast Won인 Deal W에는 Action C(Next Action "후속 연락", Due 11-12, Open)만 있다
- When Deals 목록을 연다
- Then Y 행은 Next Action "견적 발송", Due 2026-11-10(`overdue` 표시), 상태 Open을 보이고, 이름 옆에 "기한초과" 배지와 `risk-overdue` 행 클래스가 있다. W 행은 "후속 연락"·2026-11-12·Open을 보이지만 Due 칸 표시·경고 배지·행 클래스가 없다

### RK-078 화면: 목록 범례의 기한초과 설명은 "Open인 Next Action의 Due Date가 지났습니다"다
- When Deals 목록을 연다
- Then 범례 "기한초과" 배지 옆 문구는 "Open인 Next Action의 Due Date가 지났습니다"다

### RK-079 computeRisk와 Fake 게이트웨이는 Open Next Action 중 가장 이른 Due로 기한초과를 판정한다
- Given Fake 시계 오늘과 Fake 데이터에 RK-074의 P·Q·R과 같은 Deal이 있다
- When `computeRisk`에 `earliestOpenDue`(어제·오늘·null)를 넣어 판정하고, Fake 게이트웨이로 Deal 목록(`overdue` 필터 포함)과 상세를 읽고, P의 Next Action을 Open으로 되돌린 뒤 다시 읽는다
- Then `computeRisk`는 어제만 기한초과이고, Fake 목록·상세는 Q만 `"overdue"`이며, 되돌린 뒤에는 P도 `"overdue"`다

### RK-080 기한초과 Deal의 next_action은 지난 Open Next Action 중 Due가 가장 이른 행이고 목록·상세가 같다
- Given 오늘이 2026-01-10이다. 최근 갱신한 Deal에 다음 Action이 있다: A(01-01 수행, Next Action "견적 발송", Due 01-06, Open), B(01-03 수행, "제안서", Due 01-04, Open), C(01-09 수행, "데모", Due 01-20, Open)
- When 목록과 상세를 조회한다
- Then 두 응답 모두 `risk`가 `"overdue"`다. `next_action`은 B의 `{text: "제안서", due_date: 2026-01-04, status: "open", action_id: B.id}`이다

### RK-081 지난 Open Next Action의 Due가 같으면 id가 큰 행이고 수행일은 보지 않는다
- Given 오늘이 2026-01-10이다. Deal에 다음 Action이 있다: 먼저 등록한 A(01-08 수행, "가", Due 01-05, Open), 나중에 등록해 id가 큰 B(01-02 수행, "나", Due 01-05, Open), C(01-09 수행, "다", Due 01-30, Open)
- When 상세를 조회한다
- Then `next_action.text`는 "나"이고 `action_id`는 B.id다(수행일이 더 늦은 A가 아니다)

### RK-082 지난 Open Next Action을 모두 종료하면 next_action은 다시 가장 최근 Next Action 행이고, 하나를 Open으로 되돌리면 그 행이 된다
- Given RK-080과 같은 Deal이다(오늘 2026-01-10)
- When B를 `done`, A를 `not_done`으로 종료한 뒤 상세를 조회한다. 이어서 A를 `open`으로 되돌린 뒤 다시 조회한다
- Then 첫 조회의 `next_action`은 C(`text: "데모"`, `status: "open"`, `action_id: C.id`)이고 `risk`는 `null`이다. 둘째 조회의 `next_action`은 A(`text: "견적 발송"`, `due_date: 2026-01-06`, `action_id: A.id`)이고 `risk`는 `"overdue"`다

### RK-083 Due가 오늘인 Open 행은 지난 행이 아니고 다음 날 요청부터 기준 행이 된다
- Given Deal에 Action A(01-02 수행, "견적", Due 2026-01-10, Open)와 그 뒤 Action B(01-09 수행, "데모", Due 01-30, `done`)가 있다
- When 업무 날짜 2026-01-10에 상세를 조회하고, 데이터를 바꾸지 않은 채 2026-01-11에 다시 조회한다
- Then 01-10 조회의 `next_action`은 B(`status: "done"`)이고 `risk`는 기한초과가 아니다. 01-11 조회의 `next_action`은 A(`due_date: 2026-01-10`, `status: "open"`, `action_id: A.id`)이고 `risk`에 기한초과가 있다

### RK-084 종결(Won·Lost) Deal도 지난 Open Next Action이 있으면 그 행을 보이고 risk는 null이다
- Given 오늘이 2026-01-10이다. Forecast `won`(계약완료)인 Deal과 `lost`인 Deal에 각각 Action A(01-01 수행, "후속 연락", Due 01-05, Open)와 그 뒤 Action B(01-09 수행, "감사 메일", Due 01-20, `done`)가 있다
- When 목록과 상세를 조회한다
- Then 두 Deal 모두 `next_action`은 A(`text: "후속 연락"`, `status: "open"`, `action_id: A.id`)이고 `risk`는 `null`이다

### RK-085 실제 DB에서 목록 행·상세의 next_action과 이전 Next Action 종료 대상 조회가 Fake와 같은 기준 행을 고른다
- Given 실제 DB와 Fake 저장소에 같은 Deal들이 있다: RK-080, RK-081, RK-083(Due 오늘인 행), RK-084(Won)과 같은 Deal과, 지난 Open이 없는 Deal(가장 최근 행 `done`)
- When 같은 오늘로 `DealRepository.search`·`get_item`과 `DealActionRepository.next_action_basis`를 부른다. 또 `next_action_status`를 `open`·`closed`로 걸어 검색한다
- Then Deal마다 목록·상세의 `next_action.action_id`와 종료 대상 Action id가 같다. 상태 필터 결과는 그 행의 상태로 갈린다. 실제 DB와 Fake의 결과가 같다

### RK-086 기준 행 선택 함수는 지난 Open 우선·Due 오름차순·id 내림차순, 없으면 수행일·id 내림차순이다
- Given 오늘이 2026-01-10이다. 행 목록에 다음 행이 있다: 지난 Open 두 행(Due 01-05, id 3·7), 지난 Open 한 행(Due 01-08), Due가 오늘인 Open 행, Due가 지난 `done` 행, 진행사항만 있는 행
- When backend domain `pick_next_action_basis`와 frontend Fake `nextActionBasisOf`에 같은 오늘로 이 목록을 넣는다. 지난 Open 세 행을 뺀 목록과 Next Action 행이 없는 목록도 넣는다
- Then 처음 목록은 id 7 행이다. 지난 Open을 뺀 목록은 수행일 내림차순(같으면 id 내림차순) 첫 행이다. Next Action 행이 없으면 없음(None·undefined)이다. 입력 목록은 바뀌지 않는다

### RK-087 화면: 상세 요약 바 Next Action 줄은 기한초과 배지와 같은 지난 Open Next Action을 보인다
- Given Fake 시계의 오늘이 2026-11-18이다. 최근 갱신한 Deal에 Action A(11-01 수행, "견적 발송", Due 11-10, Open)와 그 뒤 Action B(11-15 수행, "데모", Due 11-30, `done`)가 있다
- When Deal 상세를 연다
- Then 요약 바 Next Action 줄은 "견적 발송", "Due 2026-11-10", "Open"과 "기한초과" 배지를 보인다

### RK-088 Fake 게이트웨이의 Deal 목록·상세 nextAction은 서버와 같은 기준 행을 고른다
- Given Fake 시계의 오늘이 2026-01-10이고, Fake 데이터에 RK-080·RK-084와 같은 Deal이 있다
- When Fake 게이트웨이로 목록과 상세를 읽는다. 이어서 RK-080 Deal의 B·A를 종료한 뒤 다시 읽는다
- Then 처음 읽은 `nextAction`은 RK-080 Deal이 B(Open, `actionId` B.id), Won Deal이 A(Open, `risk` null)다. 종료 뒤에는 C(`actionId` C.id)다

### RK-089 Deal 응답 next_action.action_id는 기준 행 Action id이고 openapi에 required integer로 있다
- Given 기준 행이 있는 Deal과 Next Action이 하나도 없는 Deal이 있다
- When 목록 행·상세·등록·수정·변경 적용 응답과 OpenAPI 문서를 만든다
- Then 첫 Deal의 `next_action`은 키가 정확히 `text`·`due_date`·`status`·`action_id`이고, `action_id`는 기준 행 id(JSON 정수)다. 둘째 Deal은 `next_action`이 `null`이다. OpenAPI의 next_action 객체 스키마에서 `action_id`는 required `integer`다

### RK-090 HTTP Deal 매퍼는 next_action.action_id를 nextAction.actionId로 그대로 옮긴다
- Given 서버 Deal 응답의 `next_action`이 `{text: "견적 발송", due_date: "2026-01-05", status: "open", action_id: 41}`이고, 다른 응답은 `next_action: null`이다
- When Deal 응답을 화면 모델로 바꾼다
- Then `nextAction`은 `{text: "견적 발송", dueDate: "2026-01-05", status: "open", actionId: 41}`이고, 다른 응답은 `null`이다

### RK-091 화면: Open Forecast이고 Expected Close가 오늘보다 앞이면 "Not Closed" 배지와 붉은 행 배경을 보인다
- Given 앱 시계 오늘이 2026-01-10이고, Forecast가 Open이며 Expected Close가 2026-01-09인 Deal이 있다
- When Deals 목록을 연다
- Then 그 행 이름 옆에 "Not Closed" 배지(`risk-not-closed`)가 있고 행 클래스가 `risk-not-closed`다

### RK-092 화면: Expected Close가 오늘이거나 이후인 Open Deal은 Not Closed 표시가 없다
- Given 앱 시계 오늘이 2026-01-10이고, Open Deal의 Expected Close가 2026-01-10인 것과 2026-01-11인 것이 있다
- When Deals 목록을 연다
- Then 두 행 모두 "Not Closed" 배지·`risk-not-closed` 클래스가 없다

### RK-093 화면: Won·Lost Deal은 Expected Close가 지났어도 Not Closed 표시가 없다
- Given Expected Close가 오늘보다 앞인 Won Deal과 Lost Deal이 있다
- When Deals 목록을 연다
- Then 두 행 모두 "Not Closed" 배지·`risk-not-closed` 클래스가 없다

### RK-094 화면: Not Closed는 기한초과·미업데이트와 함께 나란히 붙고 행 배경은 Not Closed가 우선이다
- Given Expected Close가 지난 Open Deal이 기한초과이면서 미업데이트다
- When Deals 목록을 연다
- Then 이름 옆에 "Not Closed", "기한초과", "미업데이트" 배지가 이 순서로 있고, 행 클래스는 `risk-not-closed`다(`risk-overdue`·`risk-stale` 아님)

### RK-095 화면: 배지 색은 기한초과 노랑·미업데이트 주황·Not Closed 빨강이고 범례에 Not Closed 줄이 있다
- When Deals 목록을 연다
- Then 범례에 "Not Closed" 배지와 "Open인데 Expected Close가 지났습니다" 설명이 있고, 세 배지의 클래스가 각각 `risk-overdue`(노랑)·`risk-stale`(주황)·`risk-not-closed`(빨강)이며 스타일이 서로 다른 색 변수를 쓴다

## 5. 변경 이력

| 날짜 | 변경 | 영향 테스트 코드 |
| --- | --- | --- |
| 2026-11-10 | 최초 작성: 구현된 경고·파생 값·경고 기준 동작을 정본 명세로 옮김. 규칙 RK-R1~R21, use case RK-UC1~UC5, BDD 케이스 RK-001~RK-066 | RK-001~RK-066(신규) |
| 2026-11-13 | AC 수행일 지정(확정)에 맞춰 RK-R1·R2에 지난 날짜 Action 설명 추가. 정의·동작·케이스 변경 없음, 상태 줄 그대로 | 없음(관련 신규 AC-097·AC-098) |
| 2026-11-13 | 확정(2026-11-13 사용자 확인): 업무 날짜를 date로 저장. 최종 업데이트는 `last_updated_on`, Status 진입일은 `status_changed_on`(용어, 2.2, RK-R1·R2·R5·R8·R9·R10·R16·R17·R21, 2.4, 2.6, UC3), RK-R22 신설(데이터 변환). 응답 필드 이름·타입 변경(호환 깨짐, 사용자 승인). 경고·체류 일수 결과는 같다 | 신규 RK-067~RK-069. 변경 RK-002, RK-004~RK-006, RK-026, RK-031~RK-040, RK-056, 본문에 last_updated_at·statusChangedAt이 있던 케이스 |
| 2026-11-13 | AC 변경(Action 수정 때 수행일 변경, AC-R45·R46)에 맞춰 1장 범위·RK-R2 하위 항목 문구 갱신, RK-007 제목을 '내용 수정'으로. RK 규칙 정의·케이스 동작 불변 | 변경: RK-007(제목만) |
| 2026-11-18 | 확정(2026-11-18 사용자 확인: 행 배지는 앱 시계, 배포 영향 수용): 기한초과는 Open Next Action만, 기준 행이 아니라 Open인 것 중 하나라도 Due가 지나면 기한초과(RK-R4 재정의, Q1·Q2 답). 용어(Open Next Action 행·가장 이른 Open Due), 2.2(파생 값 `earliest_open_due`, 스키마·데이터 변경 없음), RK-R1(종료 기준 행 표시 설명), RK-R8(SQL 기한초과 조건), RK-R16(범례 문구·Due 칸 강조는 기준 행이 Open이고 지났을 때만), RK-R17, RK-R18(Open이고 Due 지난 모든 행에 배지, 앱 시계 사용), RK-R21(Fake 입력 `earliestOpenDue`), 2.6(API 모양 불변). 마이그레이션 없음 | 신규 RK-070~RK-079. 변경 RK-009, RK-011, RK-012(제목·Given), RK-013(결과 반대: 종료하면 풀림), RK-058(기준 행 조건 제거), RK-066(Then 문구). 회귀 확인 RK-010, RK-017, RK-018, RK-027~RK-029, RK-051, RK-055 |
| 2026-11-20 | 확정(2026-11-20 사용자 확인): 사용자 요청 "기한초과 Deal 상세에 실제로 기한이 지난 Next Action이 나오도록". 사용자 결정은 다섯 가지다: 여러 개면 Due가 가장 이른 것, 같은 Due면 큰 id, 목록·CSV·Next Action 상태 필터도 같은 규칙, Q1 종결 Deal도 같은 규칙, Q3 서버가 기준 행 id를 응답에 표시. 바뀐 곳: RK-R1 재정의(지난 Open Next Action 우선, 없으면 가장 최근 행, 응답 `next_action.action_id`), 용어(기준 행·지난 Open Next Action 행), 2.2, RK-R4 하위 항목, RK-R16·R17·R21, 2.6(`action_id` 하위 호환 추가). 마이그레이션 없음 | 신규 RK-080~RK-090. 변경 RK-070(Then: next_action이 지난 Open 행), RK-077(Given·Then). 영향: `next_action` 키 집합을 보는 RK-026·web 응답 테스트와 `nextAction` 객체를 만드는 frontend 도우미(`actionId` 필수). 회귀 확인 RK-001~RK-003, RK-008, RK-012, RK-013, RK-074, RK-076, RK-079 |
| 2026-12-28 | 확정(2026-12-28 사용자 확인): 사용자 요청 "Open인데 Expected Close가 지난 Deal은 목록 행 배경을 붉게, Not Closed 표시를 기한초과·미업데이트처럼 이름 옆에". RK-R23 신설(프런트 전용, API·DB 변경 없음), 배지 색 변경(기한초과 노랑, 미업데이트 주황, Not Closed 빨강, 행 배경도 같은 계열) | 신규 RK-091~RK-095. 변경 RK-051(행 색 우선순위 문구), 범례 관련 RK-052 회귀 확인 |
