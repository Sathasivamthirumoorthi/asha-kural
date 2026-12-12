# Form decision trees: every condition in the HBNC and ANC forms

Rendered version: the artifact page. Sources: `frontend/assets/hbnc_home_visit.v1.json`, `anc_home_visit.v1.json`, `frontend/src/validation.js` (isVisible), `danger_rules.js`, `beneficiary.js`, `anc.js`, `schedule.js`, `app.js`.

## Where conditions live

| Kind | Where | Count |
|---|---|---|
| Show / hide | hidden_if, hidden_unless, shown_from_week in the template; isVisible() in validation.js | 5 answers + week of pregnancy |
| Auto-filled | breath count sets E7; visit date, ASHA name; EDD from LMP; a death carried from the card or an earlier visit | 6 fields |
| Danger alerts | danger_rules in the template; danger_rules.js | 20 HBNC + 17 ANC rules |
| Card rules | beneficiary.js and anc.js | home birth, C-section, first pregnancy |
| Schedule | schedule.js | visit days and status |

Rules that apply everywhere: an unanswered question counts as "not no", so the baby questions show until A1 is answered. Hidden answers are kept in the draft but dropped when the visit is confirmed. Worker-only fields (section D, names, notes) are never filled by voice or AI.

## HBNC newborn visit: which questions show

Is the baby alive? (A1) controls most of the form. A "no" brings up the death details and hides every baby question in A, C and E. The mother's questions always show. Referral details and the DPT 1 age show only after a "yes".

```mermaid
flowchart TD
    START(["HBNC home visit (Annexure 1c)"]) --> VD["visit_date · auto: today"]
    VD --> CAR{"Still birth on the card, or baby<br/>not alive at an earlier visit?"}
    CAR -- "yes" --> PRE["baby_alive starts as No<br/>(+ death details), marked<br/>'from the card or an earlier visit'"]
    CAR -- "no" --> A1
    PRE --> A1{"A1 baby_alive<br/>Is the baby alive?"}
    A1 -- "no" --> DEATH["SHOWN: death details<br/>baby_death_date<br/>baby_death_time<br/>baby_death_place"]
    A1 -- "no" --> SKIP["HIDDEN, with a note per section:<br/>'N questions skipped: Is the baby alive? is No'<br/>PDF prints N/A in these rows<br/>A4–A6 · all of C (C1–C7)<br/>all of E (E1–E8 + breath count)<br/>DPT 1 questions"]
    A1 -- "yes, or not answered yet" --> BABY_A
    DEATH --> MOTHER
    A1 -- "any answer" --> MOTHER["Mother: always shown<br/>A2 mother_meals_per_day<br/>A3 mother_pads_per_day<br/>B1 mother_temp_f<br/>B2 mother_foul_discharge_fever<br/>B3 mother_abnormal_speech_fits<br/>B4 mother_low_milk<br/>B5 mother_breast_problem"]
    BABY_A["Baby care (A)<br/>A4 baby_kept_warm<br/>A5 baby_fed_properly<br/>A6 baby_cry_or_low_urine"] --> BABY_C["Baby exam (C)<br/>C1 baby_eyes_pus · C2 baby_weight_kg<br/>C3 baby_temp_f · C4 baby_jaundice<br/>C5 baby_bcg · C6 baby_opv · C7 baby_hepb"]
    BABY_C --> SEPSIS["Sepsis signs (E)<br/>E1 limbs_limp · E2 feeding_less<br/>E3 cry_weak · E4 abdomen_vomit<br/>E5 cold_or_fever · E6 chest_indrawing<br/>E8 umbilical_pus"]
    SEPSIS --> BR{"breath_count_per_min<br/>taken? (60 s timer)"}
    BR -- "count more than 60" --> E7Y["E7 sepsis_fast_breathing = yes<br/>(set by the app)"]
    BR -- "count 60 or less" --> E7N["E7 sepsis_fast_breathing = no<br/>(set by the app)"]
    BR -- "not taken" --> E7A["E7 answered by hand"]
    MOTHER --> D1
    E7Y --> D1
    E7N --> D1
    E7A --> D1
    D1{"D1 baby_referred · worker only"} -- "yes" --> D1F["baby_referral_date<br/>baby_referral_reason<br/>baby_referral_place"]
    D1 -- "no / blank" --> D2
    D1F --> D2{"D2 mother_referred · worker only"}
    D2 -- "yes" --> D2F["mother_referral_date<br/>mother_referral_reason<br/>mother_referral_place"]
    D2 -- "no / blank" --> SIGN
    D2F --> SIGN["asha_name · auto<br/>facilitator_name · worker only"]
    SIGN --> ALV{"baby_alive = no?"}
    ALV -- "yes: DPT skipped" --> NOTES
    ALV -- "no" --> DPT{"dpt1_received<br/>DPT 1 given?"}
    DPT -- "yes" --> DPTAGE["dpt1_age_days"]
    DPT -- "no / blank" --> NOTES
    DPTAGE --> NOTES["worker_notes · worker only"]
    NOTES --> FIN(["Confirm: hidden answers are dropped"])
    class A1,D1,D2,DPT,BR,ALV,CAR ctrl
    class SKIP hide
    class D1F,D2F worker

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| A1 baby_alive = no | shows | baby_death_date, baby_death_time, baby_death_place |
| A1 baby_alive = no | hides | A4, A5, A6 · C1–C7 · E1–E6, breath_count_per_min, E7, E8 · dpt1_received, dpt1_age_days (23 fields) |
| breath_count_per_min | sets | E7 sepsis_fast_breathing: yes if more than 60, else no |
| D1 baby_referred = yes | shows | baby_referral_date, _reason, _place |
| D2 mother_referred = yes | shows | mother_referral_date, _reason, _place |
| dpt1_received = yes (baby alive) | shows | dpt1_age_days |

## HBNC newborn visit: danger and advice alerts

Each answer is checked against the form's own wording. A hidden question is skipped. An empty or "don't know" answer is listed as not checked, never as safe. When several alerts fire, Refer is shown first.

```mermaid
flowchart LR
    subgraph Mother
    direction LR
    m1["A2 meals per day"] -- "less than 4" --> m1o["Advise: full meals"]
    m2["A3 pads per day"] -- "more than 5" --> m2o["Refer mother"]
    m3["B1 mother temp"] -- "above 102 °F" --> m3o["Refer mother"]
    m4["B2 foul discharge + fever"] -- "yes" --> m4o["Refer mother"]
    m5["B3 abnormal speech / fits"] -- "yes" --> m5o["Refer mother"]
    m6["B4 low milk"] -- "yes" --> m6o["Advise: feed more, attachment"]
    m7["B5 breast problem"] -- "yes" --> m7o["Advise: breast care"]
    end

    subgraph Baby
    direction LR
    b0["A1 baby alive"] -- "no" --> b0o["Record date, time, place of death"]
    b1["A4 kept warm"] -- "no" --> b1o["Advise"]
    b2["A5 fed properly"] -- "no" --> b2o["Advise"]
    b3["A6 crying / low urine"] -- "yes" --> b3o["Advise: feed every 2 h"]
    b4["C1 eyes pus"] -- "yes" --> b4o["Advise: see form p.20"]
    w["C2 weight"] -- "less than 2.5 kg" --> wo1["Advise: warmth, feeding"]
    w -- "less than 1.8 kg" --> wo2["Refer to SNCU"]
    w -- "not more than last visit" --> wo3["Refer to SNCU"]
    w -- "no earlier weight" --> wo4["Weight gain NOT CHECKED"]
    t["C3 baby temp"] -- "less than 97 °F" --> to1["Advise: keep warm"]
    t -- "less than 95.9 °F" --> to2["Advise: warm, pre-warmed bed"]
    t -- "above 99 °F" --> to3["Refer to SNCU"]
    j["C4 jaundice = yes"] --> jd{"Visit day 1, or yes on day-1 visit,<br/>or day after 14?"}
    jd -- "yes" --> jo["Refer to SNCU"]
    jd -- "no" --> jn["No alert"]
    s["E1–E8 sepsis signs"] --> sc{"Count yes answers<br/>(E1–E3 only if new since last visit)"}
    sc -- "2 or more" --> so2["Refer to SNCU now"]
    sc -- "1" --> so1["Visit every day"]
    sc -- "0" --> so0["No alert"]
    end
    class jd,sc ctrl
    class m2o,m3o,m4o,m5o,wo2,wo3,to3,jo,so2 refer
    class m1o,m6o,m7o,b1o,b2o,b3o,b4o,wo1,to1,to2 advise
    class so1 watch
    class wo4,jn,so0,b0o hide

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| Weight less than 1.8 kg | fires | both the 2.5 kg advice and the 1.8 kg referral |
| Temp less than 95.9 °F | fires | both cold advices |
| Sepsis E1–E3 | counts | only if that sign was not yes on the previous visit |
| Weight gain | needs | a weight from an earlier visit |

## HBNC new-birth card (1a) and visit schedule

Place and mode of delivery on the card decide the visit days: 7 for a home birth, 6 for a facility birth, 5 after a C-section. These three fields and the delivery date lock once a visit is saved.

```mermaid
flowchart TD
    C(["New birth card (Annexure 1a)"]) --> DT{"delivery_date"}
    DT -- "in the future" --> E1["Error"]
    DT -- "more than 48 days ago" --> E2["Error: HBNC visits are over"]
    DT -- "OK" --> P{"delivery_place"}
    P -- "home" --> PH["Discharge dates disabled<br/>and cleared"]
    P -- "public / private" --> PF["discharge_date_mother / _baby<br/>optional · not before delivery, not in future"]
    PH --> M{"delivery_mode"}
    PF --> M
    M -- "C-section, place = home" --> E3["Error: a C-section<br/>is not done at home"]
    M -- "C-section, facility" --> V5["5 visits: days 7, 14, 21, 28, 42"]
    M -- "normal / assisted, facility" --> V6["6 visits: days 3, 7, 14, 21, 28, 42"]
    M -- "normal / assisted, home" --> V7["7 visits: days 1, 3, 7, 14, 21, 28, 42"]
    V5 --> ST
    V6 --> ST
    V7 --> ST
    ST{"For each visit day"} -- "visit saved" --> S1["Done"]
    ST -- "day after today" --> S2["Upcoming"]
    ST -- "day is today" --> S3["Due"]
    ST -- "latest day reached,<br/>baby day 48 or less" --> S4["Overdue"]
    ST -- "otherwise" --> S5["Missed"]
    LOCK["Once a visit is saved:<br/>delivery_date, place, mode locked"]
    SB{"still_birth"} -- "yes" --> SBV["Visits stay (mother care);<br/>each starts with baby_alive = No"]
    C -.-> SB
    V7 -.-> LOCK
    class DT,P,M,ST,SB ctrl
    class E1,E2,E3 err
    class PH hide
    class S1 ok
    class S3 advise
    class S4 refer

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| delivery_place = home | clears | discharge_date_mother, discharge_date_baby |
| delivery_mode = c_section + place home | blocks | saving the card |
| still_birth = yes | starts every visit with | baby_alive = No and death date = delivery date: mother-only visits |

## ANC pregnancy visit: which questions show

Two things control other questions: Woman referred? (a "yes" brings up the referral date, reason and place) and the week of pregnancy on the visit date (Baby moving? is asked only from week 20). Every other question shows at every check-up.

```mermaid
flowchart TD
    START(["ANC home visit"]) --> VD["visit_date · auto: today"]
    VD --> A["A. Ask the woman · always shown<br/>anc_checkup_done · ifa_daily · calcium_daily<br/>td_dose: none / Td1 / Td2 or booster<br/>meals_per_day"]
    A --> WK{"Week of pregnancy on visit date<br/>(from LMP on the card)"}
    WK -- "20 or more, or LMP unknown" --> BM["baby_moving"]
    WK -- "under 20" --> BMH["baby_moving hidden, no alert<br/>note: asked from week 20<br/>PDF record prints N/A"]
    BM --> B
    BMH --> B["B. Danger signs · always shown<br/>bleeding · headache_vision · fits<br/>swelling · fever · abdominal_pain<br/>leaking_water · breathless · very_pale"]
    B --> C["C. From the MCP card · always shown, may stay empty<br/>weight_kg · bp_systolic · bp_diastolic · hb_g_dl"]
    C --> D{"woman_referred · worker only"}
    D -- "yes" --> DF["referral_date<br/>referral_reason<br/>referral_place"]
    D -- "no / blank" --> E
    DF --> E["E. Ready for the birth · always shown<br/>birth_place_planned: govt / private / not decided<br/>transport_ready · money_saved · benefit_registered"]
    E --> SIGN["asha_name · auto<br/>worker_notes · worker only"]
    SIGN --> FIN(["Confirm"])
    class D,WK ctrl
    class BMH hide
    class DF worker

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| week of pregnancy under 20 | hides | baby_moving (field rule shown_from_week: 20) |
| woman_referred = yes | shows | referral_date, referral_reason, referral_place |

## ANC pregnancy visit: danger and advice alerts

Any danger sign answered yes means refer. The BP upper and lower rules show as one alert. Hb under 7 fires both the referral and the advice.

```mermaid
flowchart LR
    subgraph DS["Danger signs"]
    direction LR
    d1["bleeding"] -- "yes" --> r1["Refer"]
    d2["headache_vision"] -- "yes" --> r2["Refer"]
    d3["fits"] -- "yes" --> r3["Refer"]
    d4["swelling"] -- "yes" --> r4["Refer"]
    d5["fever"] -- "yes" --> r5["Refer"]
    d6["abdominal_pain"] -- "yes" --> r6["Refer"]
    d7["leaking_water"] -- "yes" --> r7["Refer"]
    d8["breathless"] -- "yes" --> r8["Refer"]
    d9["very_pale"] -- "yes" --> r9["Refer for Hb test"]
    d10["baby_moving (from week 20)"] -- "no" --> r10["Refer"]
    end
    subgraph MCP["MCP card numbers"]
    direction LR
    bp1["bp_systolic"] -- "140 or more" --> rbp["Refer to MO (one alert)"]
    bp2["bp_diastolic"] -- "90 or more" --> rbp
    hb["hb_g_dl"] -- "below 7" --> rhb["Refer to MO"]
    hb -- "below 11" --> ahb["Advise: IFA, recheck Hb"]
    end
    subgraph CARE["Care"]
    direction LR
    c1["ifa_daily"] -- "no" --> a1["Advise: 1 IFA a day"]
    c2["meals_per_day"] -- "less than 4" --> a2["Advise: extra meal"]
    c3["anc_checkup_done"] -- "no" --> a3["Advise: next VHSND"]
    c4["calcium_daily = no<br/>td_dose = none"] --> a4["No alert"]
    end
    class r1,r2,r3,r4,r5,r6,r7,r8,r9,r10,rbp,rhb refer
    class ahb,a1,a2,a3 advise
    class a4 hide

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| baby_moving = no | fires | a referral; the question is not asked before week 20 |

## ANC pregnancy card and check-up schedule

The last period date (LMP) sets the week of pregnancy, the EDD and the four check-up windows. It locks once a check-up is saved. A first pregnancy hides the question about earlier problems.

```mermaid
flowchart TD
    C(["New pregnancy card"]) --> G{"gravida"}
    G -- "first (g1)" --> GH["past_problem hidden and cleared"]
    G -- "second / third or more / blank" --> GS["past_problem asked"]
    GH --> L
    GS --> L{"lmp_date"}
    L -- "empty" --> LE0["Error: required"]
    L -- "in the future" --> LE1["Error"]
    L -- "more than 42 weeks ago" --> LE2["Error: check the date"]
    L -- "OK" --> EDD["EDD = LMP + 280 days<br/>week = full weeks since LMP"]
    EDD --> W{"Check-up windows"}
    W --> W1["ANC 1: weeks 0–12"]
    W --> W2["ANC 2: weeks 14–26"]
    W --> W3["ANC 3: weeks 28–34"]
    W --> W4["ANC 4: weeks 36–40"]
    W1 & W2 & W3 & W4 --> ST{"For each check-up"}
    ST -- "saved" --> S1["Done"]
    ST -- "window not started" --> S2["Upcoming"]
    ST -- "inside window" --> S3["Due"]
    ST -- "latest window passed,<br/>week 42 or less" --> S4["Overdue"]
    ST -- "otherwise" --> S5["Missed"]
    AGE["age_years: 14–50 if given"]
    C -.-> AGE
    class G,L,W,ST ctrl
    class LE0,LE1,LE2 err
    class GH hide
    class S1 ok
    class S3 advise
    class S4 refer

    classDef ctrl fill:#fde7b0,stroke:#9a6b00,color:#10131a
    classDef hide fill:#eceef2,stroke:#8a8f99,stroke-dasharray:4 3,color:#3a3f48
    classDef worker fill:#d7e6f7,stroke:#0b4f8a,color:#10131a
    classDef refer fill:#f7d4d7,stroke:#c1121f,color:#10131a
    classDef advise fill:#fdeccc,stroke:#b86e00,color:#10131a
    classDef watch fill:#e6dcf5,stroke:#6a3fb0,color:#10131a
    classDef ok fill:#d8efdc,stroke:#2b7a3d,color:#10131a
    classDef err fill:#c1121f,stroke:#7a0b14,color:#ffffff
```

| Condition | Effect | Fields |
|---|---|---|
| gravida = g1 | hides + clears | past_problem |
| lmp_date | sets | EDD, week of pregnancy, check-up windows; locked after the first saved check-up |

## Findings (five fixed in v1.13.2 and v1.13.4)

| Form | Type | Finding | Detail |
|---|---|---|---|
| HBNC | Fixed | DPT 1 still asked after a newborn death | Fixed in v1.13.2: dpt1_received and dpt1_age_days now hide when baby_alive = no. |
| HBNC | Note | A hidden parent does not hide its children | isVisible() looks only at the controlling answer. Any future child of a hidden question needs the same hidden_if as its parent, as dpt1_age_days now has. |
| HBNC | Fixed | A death was asked again at every later visit | Fixed in v1.13.4: later visits start with baby_alive = No and the death details, so only the mother is examined. The visits stay: the mother still needs them. |
| HBNC | Fixed | Still birth on the card changed nothing | Fixed in v1.13.4: every visit starts with baby_alive = No (death date = delivery date). The card still asks breastfeeding and birth weight. |
| HBNC | Gap | Jaundice since day 1 cannot be seen for facility births | The referral needs a day-1 visit. Facility births start on day 3 and C-sections on day 7, so jaundice on days 3 to 14 never alerts for them. |
| HBNC | Decide | Baby referral (D1) still asked after a death | Maybe on purpose: the baby may have been referred before dying. |
| ANC | Fixed | Baby not moving referred at any week | Fixed in v1.13.2: new field rule shown_from_week: 20. Before week 20 the question is hidden and gives no alert. |
| ANC | Decide | Birth readiness asked at every check-up | Section E matters most in the third trimester. shown_from_week can now do this if wanted. |
| ANC | Decide | No alert for calcium not taken or no Td | IFA has an advice rule, calcium_daily = no and td_dose = none have none. |
| Both | Fixed | Skipped questions gave no reason, blank on paper | Fixed in v1.13.4: each section says why its questions were skipped; PDFs print N/A, so blank still means not asked. |
| Both | Note | The server does not re-check these rules | Visibility and card rules run on the phone. The server accepts what it is sent; the phone drops hidden answers on confirm. |
