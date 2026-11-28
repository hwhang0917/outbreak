// The page's two languages. English is the source: every string is written in English
// where it is used and looked up here for its Korean. What has no Korean stays English.
// The feed's posts and the news desk's headlines are composed in the simulation in English;
// each keeps its line and what filled it, and is said again here in Korean.

import type { Post } from './sim/feed.ts'
import type { Headline } from './sim/news.ts'

export type Language = 'en' | 'ko'
let language: Language = 'en'

const KO: Record<string, string> = {
  // The bars and the menu.
  'Menu': '메뉴', 'New game': '새 게임', 'Options': '설정', 'Pause (P)': '일시정지 (P)', 'Resume (P)': '계속 (P)',
  'Rotate left (Q)': '왼쪽으로 회전 (Q)', 'Rotate right (E)': '오른쪽으로 회전 (E)',
  'Hand: drag the view, click a person (H)': '손: 화면 이동, 사람 선택 (H)', 'Zombie: click to place one, or to turn a person (Z)': '좀비: 클릭해서 배치하거나 사람을 감염 (Z)',
  'Fire: click to light a building (F)': '불: 건물에 불 지르기 (F)', 'Move the camera here': '카메라를 이곳으로 이동', 'Strains (G)': '변이 (G)', 'Zomstagram (I)': '좀스타그램 (I)', 'News (N)': '뉴스 (N)',
  'Death report': '사망 보고서', 'Send the army': '군대 투입', 'Legend': '범례', 'Death report (K)': '사망 보고서 (K)', 'Send the army (M)': '군대 투입 (M)', 'Legend (L)': '범례 (L)', 'More speeds': '더 빠른 속도', 'Newest posts': '최신 게시물', 'Open this in its window': '해당 창에서 보기', 'healthy': '건강', 'day': '일차', 'The people in detail': '인구 상세', 'Speed (+ and −)': '속도 (+, −)',
  'paused': '일시정지', 'No news yet.': '아직 뉴스가 없습니다.', 'No posts yet.': '아직 게시물이 없습니다.',
  // The New Game window and the options.
  'Seed': '시드', 'Reroll': '다시 뽑기', 'Map size': '맵 크기', 'Population': '인구', 'Police': '경찰', 'Start': '시작', 'Cancel': '취소',
  'Small': '소형', 'Medium': '중형', 'Large': '대형', 'Extra large': '초대형', 'Huge': '거대',
  'Name the buildings on the map': '지도에 건물 이름 표시', 'Language': '언어',
  // Windows.
  'The people': '인구 현황', 'Strains': '변이', 'News': '뉴스', 'Residents': '주민', 'Services': '공공 인력', 'Right now': '현재 상황',
  'alive': '생존', 'bitten': '감염', 'zombies': '좀비', 'dead': '사망', 'police': '경찰', 'medics': '의료진', 'guards': '교도관', 'firefighters': '소방관',
  'soldiers': '군인', 'open calls': '접수된 신고', 'strapped in the wards': '병동에 결박', 'fires burning': '화재',
  'seed': '시드',
  // The danger.
  'peaceful': '평온', 'minor': '경미', 'alert': '경계', 'police lines': '경찰 통제선', 'lockdown': '봉쇄', 'overrun': '함락',
  'zone sterilised': '구역 소독 완료', 'quarantine · no one is coming': '격리 · 아무도 오지 않는다', 'quarantine': '격리', 'ruin · every one for themselves': '붕괴 · 각자도생',
  // The person window.
  'man': '남성', 'woman': '여성', 'coins': '돈', 'belly': '배', 'rest': '휴식', 'fear': '공포', 'hunger': '굶주림',
  'none of their own': '개인 재산 없음', 'worth nothing now': '이제 쓸모없음', 'broke': '빈털터리', 'starving': '아사 직전', 'hungry': '배고픔', 'fed': '배부름',
  'days': '일', 'asleep': '수면 중', 'exhausted': '탈진', 'tired': '피곤', 'rested': '충분히 쉼',
  'calm': '차분', 'uneasy': '불안', 'shaken': '동요', 'frightened': '겁먹음', 'terrified': '공포에 질림',
  'h to starve': '시간 후 아사', 'armed': '무장', 'a criminal': '범죄자', 'wanted': '수배 중', 'conviction': '전과', 'convictions': '전과', 'days left': '일 남음',
  'bitten ×': '물림 ×', 'turns in': '변이까지', 'Family of': '가족', 'Lives alone': '혼자 삶', 'The care home': '요양원', 'in the room': '명이 한 방', '(dead)': '(사망)',
  'Go to': '이동', 'Follow': '따라가기', 'Move the camera to this person': '이 사람에게 카메라 이동', 'Keep the camera on this person': '카메라가 이 사람을 따라감',
  // What someone is doing.
  'Dead:': '사망:', 'unknown': '알 수 없음', 'Strapped to a ward bed.': '병동 침대에 결박됨.', 'Chasing someone.': '누군가를 쫓는 중.', 'Wandering.': '배회 중.',
  'On fire, running.': '불이 붙어 달리는 중.', 'Running for shelter.': '대피처로 달리는 중.', 'Hiding.': '숨는 중.', 'On patrol.': '순찰 중.',
  'Engaging a zombie.': '좀비와 교전 중.', 'Standing by.': '대기 중.', 'Answering a call.': '신고 출동 중.', 'Going to collect someone.': '누군가를 데리러 가는 중.',
  'Carrying someone.': '누군가를 옮기는 중.', 'Being carried.': '실려 가는 중.', 'In a ward bed.': '병동 침대에 있음.', 'Holding a line.': '통제선을 지키는 중.',
  'In a cell.': '유치장에 있음.', 'Called up: going to the armory.': '소집됨: 무기고로 가는 중.', 'Going for the armory.': '무기고로 향하는 중.',
  'Down with burns, waiting for a medic.': '화상으로 쓰러져 의료진을 기다리는 중.', 'Collapsed.': '쓰러짐.', 'Fighting a fire.': '화재 진압 중.', 'Mending the damage.': '수리 중.',
  'Asleep in bed.': '침대에서 자는 중.', 'Asleep on the floor.': '바닥에서 자는 중.', 'Off to': '가는 곳:', 'At': '현재 위치:',
  'the street': '거리', 'home': '집', 'work': '직장', 'a shop to loot': '약탈할 상점', 'a shop': '상점', 'a building': '건물',
  // Jobs.
  'accountant': '회계사', 'clerk': '사무원', 'analyst': '분석가', 'manager': '관리자', 'designer': '디자이너', 'shopkeeper': '가게 주인', 'barista': '바리스타',
  'baker': '제빵사', 'cashier': '계산원', 'farmer': '농부', 'farmhand': '농장 일꾼', 'grower': '재배자', 'student': '학생', 'care nurse': '요양 간호사',
  'homemaker': '주부', 'writer': '작가', 'between jobs': '구직 중', 'retired': '은퇴', 'police officer': '경찰관', 'paramedic': '구급대원', 'prison guard': '교도관',
  'firefighter': '소방관', 'soldier': '군인', 'builder': '건축 기사', 'zombie, was a': '좀비 (전직:',
  // Causes of death.
  'shot as a zombie': '좀비 상태로 사살', 'starved as a zombie': '좀비 상태로 아사', 'put down in the ward': '병동에서 안락사', 'starved': '아사',
  'a heart attack': '심장마비', 'murdered': '피살', 'eaten while carried': '이송 중 잡아먹힘', 'burned': '불에 타 죽음', 'executed by the army': '군에 의해 처형',
  'shot by a resident': '주민에게 사살',
  'dead of': '사망 / 전체', 'turned and still walking': '변이 후 활동 중', 'By cause': '원인별', 'The services lost, of those they opened with': '공공 인력 손실',
  'Close': '닫기', 'Set up again': '새 게임 설정', 'See the report': '보고서 보기', 'Zone sterilised': '구역 소독 완료', 'No survivors': '생존자 없음',
  'The city lasted': '도시가 버틴 시간:', 'and': '', 'hours': '시간',
  // The army.
  'Military dispatch': '군대 투입', 'Once called, the army cannot be recalled, and the city is sealed.': '한번 투입된 군대는 되돌릴 수 없으며 도시는 봉쇄됩니다.',
  'Strength of the force': '병력 규모', 'Send them in': '투입', 'Patrol': '정찰대', 'Platoon': '소대', 'Company': '중대', 'Battalion': '대대', 'Full mobilisation': '총동원',
  'squad': '분대', 'squads': '분대',
  // The strains.
  'Runner': '러너', 'Instant': '즉시 감염', 'Instant infection': '즉시 감염', 'Swarm': '군집', 'The strain': '변이주', 'mutated': '변이됨', 'base': '기본',
  'Speed': '속도', 'Infectivity': '감염력', 'Coordination': '협동',
  'Pick a mutation to switch it on or off. It changes every zombie at once.': '변이를 골라 켜거나 끕니다. 모든 좀비에게 한꺼번에 적용됩니다.',
  'The leg muscles no longer tire. Zombies run at a person\'s pace instead of shambling.': '다리 근육이 지치지 않습니다. 좀비가 비틀거리지 않고 사람처럼 달립니다.',
  'The infection takes at once. A bite turns its victim on the spot: no clock, no ward, no cure.': '감염이 즉시 진행됩니다. 물리면 그 자리에서 변합니다. 잠복기도, 병동도, 치료도 없습니다.',
  'One mind. The horde shares what any of it sees and roams together; the starving break away to hunt alone.': '하나의 의식. 무리가 본 것을 공유하며 함께 움직입니다. 굶주린 개체는 떨어져 나가 혼자 사냥합니다.',
  // The stock window.
  'Armory': '무기고', 'Fridge': '냉장고', 'Care home fridge': '요양원 냉장고', 'weapons on the rack': '거치대의 무기', 'meals on the shelves': '진열대의 식량',
  'coins in the till': '금고의 돈', 'open: the keeper is in': '영업 중: 주인이 있음', 'shut: nobody at the counter': '닫힘: 계산대에 아무도 없음',
  'meals in the fridge': '냉장고의 식량', 'people it feeds': '먹이는 사람 수',
  // Notes, the legend, and the buildings' names.
  'The army has already been sent.': '군대는 이미 투입되었습니다.', 'There is no outbreak to send the army to yet.': '아직 군대를 투입할 감염 사태가 없습니다.',
  'No room for a zombie there.': '그곳에는 좀비를 놓을 자리가 없습니다.', 'A street will not burn.': '거리는 불에 타지 않습니다.', 'Nothing there will burn.': '그곳에는 탈 것이 없습니다.',
  'person': '사람', 'person, scared': '겁먹은 사람', 'person, bitten': '물린 사람', 'criminal, with loot': '약탈품을 든 범죄자', 'zombie': '좀비',
  'runner strain': '러너 변이', 'instant strain': '즉시 감염 변이', 'swarm strain': '군집 변이', 'police line': '경찰 통제선', 'medic': '의료진',
  'fire, burning': '화재', 'burnt': '불탄 자리', 'dead zombie': '죽은 좀비', 'shot': '총격', 'chosen person': '선택한 사람',
  'police station': '경찰서', 'hospital': '병원', 'care home': '요양원', 'prison': '교도소', 'fire station': '소방서', 'farm': '농장',
  'Offices': '사무실', 'Shop': '상점', 'Cafe': '카페', 'Restaurant': '식당', 'Kitchen': '주방', 'cook': '요리사', 'waiter': '종업원', 'meals in the larder': '식료품 저장고의 식량',
  'the cook is in': '요리사가 있음', 'no cook in the kitchen': '주방에 요리사가 없음', 'someone is at the counter': '계산대에 사람이 있음', 'Drinking a coffee.': '커피를 마시는 중.', 'Eating out.': '외식 중.', 'Cooking.': '요리 중.', 'Waiting at table.': '서빙 중.', 'Farm': '농장', 'Police station': '경찰서', 'Hospital': '병원', 'College': '대학', 'Care home': '요양원', 'Prison': '교도소',
  // The feed's lines and where they are said, then the news desk's headlines (src/sim/feed.ts, src/sim/news.ts).
  'in the street': '거리에서',
  'at the door': '문 앞에서',
  'at home': '집에서',
  'in a shop': '상점에서',
  'in the fields': '밭에서',
  'in the hospital': '병원에서',
  'at work': '직장에서',
  'there is something wrong with that person {where}': '{where} 저 사람 뭔가 이상해',
  'saw one. an actual one. {where}. running': '봤어. 진짜로 봤어. {where}. 도망치는 중',
  'do NOT go out {where} right now': '지금 절대 나오지 마. {where} 난리야',
  'it bit me. it actually bit me': '물렸어. 진짜로 물렸어',
  'bitten {where}. it hurts. it really hurts': '{where} 물렸어. 아파. 너무 아파',
  'they say I am clear. I can go home': '이상 없대. 집에 가도 된대',
  'the ward let me out. I am still me': '병동에서 퇴원했어. 나는 아직 나야',
  'police everywhere {where}, going to look': '{where} 경찰이 쫙 깔렸네. 구경 간다',
  'what is going on {where}?': '{where} 무슨 일이야?',
  'shopping done': '장보기 끝',
  'queue at the shop was fine today': '오늘은 상점 줄이 괜찮았음',
  'called the police. they said someone is coming': '경찰에 신고했어. 누가 온대',
  'on hold with the police at {hour}. great': '{hour}에 경찰 통화 대기 중. 참 좋네',
  'shots {where}. an officer put one down': '{where} 총소리. 경찰이 하나 쓰러뜨렸어',
  'they are shooting {where}': '{where} 총 쏘고 있어',
  'the medics have me. going to the hospital': '구급대원이 날 데려가는 중. 병원으로 간다',
  'on a stretcher. the {job} thing can wait': '들것에 실려 가는 중. {job} 일은 나중에',
  'at work. {hour} and already tired': '출근 완료. {hour}인데 벌써 피곤함',
  'another day as a {job}': '오늘도 {job}의 하루',
  'THEY ARE THROUGH THE WALL': '놈들이 벽을 뚫었다',
  'the wall just gave way. they are inside': '벽이 방금 무너졌어. 놈들이 안에 들어왔어',
  'nothing in the fridge. going out': '냉장고가 텅 비었어. 나간다',
  'hungry. the fridge is bare': '배고파. 냉장고에 아무것도 없어',
  'took what I needed. not proud': '필요한 만큼만 가져왔어. 자랑은 아니야',
  'the shop was open. nobody there. I took food': '상점이 열려 있었고 아무도 없었어. 먹을 걸 가져왔어',
  'someone broke in and cleared our fridge': '누가 들어와서 우리 냉장고를 털어 갔어',
  'we have been burgled. the food is gone': '도둑맞았어. 식량이 다 없어졌어',
  'I have not eaten in two days': '이틀째 아무것도 못 먹었어',
  'so hungry I cannot think': '배고파서 생각도 안 나',
  'arrested. for FOOD': '체포됐어. 고작 먹을 것 때문에',
  'in the back of a police car': '경찰차 뒷좌석에 있음',
  'they gave me a rifle. me, a {job}': '나한테 소총을 줬어. {job}인 나한테',
  'called up. armed. going home to guard the door': '소집됐어. 무장했어. 집에 가서 문을 지킨다',
  'got a rifle from the station. nobody stopped me': '경찰서에서 소총을 챙겼어. 아무도 안 막더라',
  'the armory is open to anyone now': '이제 무기고는 아무나 들어갈 수 있어',
  'the rack is bare. nothing left': '총기 거치대가 텅 비었어. 남은 게 없어',
  'ran all the way to the station for nothing': '경찰서까지 뛰어갔는데 헛걸음이었어',
  'I shot one. my hands will not stop shaking': '하나 쐈어. 손이 계속 떨려',
  'one less {where}': '{where} 하나 줄였다',
  'payday': '월급날',
  'paid. rent is still rent': '월급 받음. 월세는 여전히 월세',
  'card declined. cash gone. now what': '카드는 거절, 현금은 바닥. 이제 어쩌지',
  'cannot afford a meal': '밥 한 끼 사 먹을 돈이 없어',
  'if they will not sell it I will take it': '안 판다면 그냥 가져가겠어',
  'done asking nicely': '좋게 부탁하는 건 끝났어',
  'harvest delivered to the shop': '수확물을 상점에 배달함',
  'forty meals dropped at the shop. back aches': '상점에 40인분 내려놓음. 허리 아파',
  'the guards are gone. walking out': '교도관들이 사라졌어. 걸어 나간다',
  'out of the prison. heading home': '교도소에서 나왔어. 집으로 간다',
  'just saw a crime {where}. going home': '방금 {where} 범죄를 목격했어. 집에 간다',
  'heard it happen {where}. shaking': '{where} 그 소리를 들었어. 떨린다',
  'chest... cannot breathe': '가슴이... 숨을 못 쉬겠어',
  'something is wrong with my heart': '심장이 뭔가 이상해',
  'a medic brought me back. I owe them everything': '구급대원이 날 살려냈어. 평생의 은인이야',
  'I was gone for a moment, they say': '내가 잠깐 죽었었대',
  'we lost a patient in the ward tonight': '오늘 밤 병동에서 환자 한 명을 잃었다',
  'had to put one down. they were a person an hour ago': '하나를 처리해야 했다. 한 시간 전만 해도 사람이었는데',
  'took a rifle off a body. forgive me': '시신에서 소총을 가져왔어. 용서해 줘',
  'there was a gun by the body. it is mine now': '시신 옆에 총이 있었어. 이제 내 거야',
  'the army is here! going out to them': '군대가 왔다! 그쪽으로 나간다',
  'soldiers {where}. we are saved': '{where} 군인들이다. 우린 살았어',
  'THE SOLDIERS ARE SHOOTING PEOPLE': '군인들이 사람을 쏘고 있다',
  'they are not here to save us. they shot {first}': '우릴 구하러 온 게 아니야. {first}을(를) 쐈어',
  'fire {where}! smoke over the roofs': '{where} 불이야! 지붕 위로 연기가 올라와',
  'something is burning {where}': '{where} 뭔가 타고 있어',
  'pulled someone out of the flames. they will live': '불길 속에서 사람을 끌어냈어. 살 수 있대',
  'put a person out. a person': '사람 몸에 붙은 불을 껐어. 사람한테',
  'wall mended. good as new': '벽 수리 완료. 새것 같음',
  'another repair done': '수리 하나 더 끝',
  'called the fire brigade': '소방서에 신고했어',
  'the brigade says they are on the way': '소방대가 오는 중이래',
  'quiet day': '조용한 하루',
  'nice weather for it': '날씨 참 좋다',
  'thinking about dinner': '저녁 뭐 먹지',
  'the {job} life': '{job}의 삶',
  'nothing ever happens here': '여긴 아무 일도 안 일어나',
  'is it true about the bites?': '물린다는 얘기 진짜야?',
  'keeping the door locked tonight': '오늘 밤은 문 잠그고 있을 거야',
  'everyone looks nervous {where}': '{where} 다들 불안해 보여',
  'heard sirens again': '또 사이렌 소리가 들려',
  'is anyone still out there?': '아직 밖에 누구 있어?',
  'we are not going to make it': '우린 못 버틸 거야',
  'if you read this, stay inside': '이 글을 본다면 안에 있어',
  'it is so quiet now': '이제 너무 조용해',
  'there are rifles in every other house now': '이제 두 집 건너 한 집엔 소총이 있어',
  'heard shots all night. ours, I hope': '밤새 총소리가 났어. 우리 쪽이길',
  'QUARANTINE': '격리 조치',
  'EMERGENCY BROADCAST: stay indoors, bar your doors, help is not coming': '긴급 방송: 실내에 머물고 문을 막으십시오. 구조대는 오지 않습니다',
  'Danger rises: {0}': '위험 단계 상승: {0}',
  'Danger eases: {0}': '위험 단계 완화: {0}',
  'Horde breaks through a wall': '좀비 떼가 벽을 뚫다',
  'Prison break: inmates walk out as the guards fall': '탈옥: 교도관들이 쓰러지자 수감자들이 걸어 나오다',
  'Mob breaks into the police armory': '군중이 경찰 무기고에 난입',
  'Police call up the men of the district: report to the station': '경찰, 지역 남성 소집령: 경찰서로 집결',
  'The call-up is over': '소집령 종료',
  'First bite reported: victim "attacked by a stranger"': '첫 물림 사고 신고: 피해자 "낯선 사람에게 공격당했다"',
  'The bitten are turning, doctors confirm': '물린 사람들이 변하고 있다, 의료진 확인',
  'Starvation toll reaches {0}': '아사자 {0}명에 이르러',
  'Murder in the street: toll now {0}': '거리에서 살인 사건: 희생자 {0}명',
  'Rifle stolen from the police armory overnight': '밤사이 경찰 무기고에서 소총 도난',
  'Heart attack toll reaches {0}': '심장마비 사망자 {0}명에 이르러',
  'Fire claims a life: toll now {0}': '화재로 인명 피해: 사망자 {0}명',
  'Fire breaks out; brigade called': '화재 발생, 소방대 출동',
  'Police make {0} arrests in an hour': '경찰, 한 시간 동안 {0}명 체포',
  'Looting spreads across the city': '약탈이 도시 전역으로 번지다',
  'Police fire {0} shots in an hour': '경찰, 한 시간 동안 {0}발 발포',
  'Residents take up rifles': '주민들이 소총을 들다',
  'Residents open fire in the streets': '주민들이 거리에서 발포',
  'Hunger: hundreds leave home for food': '굶주림: 수백 명이 식량을 찾아 집을 나서다',
  'Crime wave as the hungry turn to theft': '굶주린 이들이 절도에 나서며 범죄 급증',
  'Fright grips the city after a spate of crime': '잇따른 범죄에 도시가 공포에 휩싸이다',
  'Purses empty: many cannot buy a meal': '지갑이 비었다: 끼니를 못 사는 시민 다수',
  'Shop shelves bare across the city': '도시 전역의 상점 진열대가 비다',
  'Bite victim recovers in hospital': '물림 피해자, 병원에서 회복',
  'Medics revive a collapsed pensioner': '의료진, 쓰러진 노인을 소생시키다',
  'The last zombie has fallen': '마지막 좀비가 쓰러지다',
  'Good harvest reaches the shops': '풍작의 수확물이 상점에 도착',
  'Council votes to repaint the benches': '시의회, 벤치 재도색 의결',
  'Mild and dry, say forecasters': '온화하고 건조한 날씨 예보',
  'Local eleven draw nil-nil again': '지역 축구팀, 또 0 대 0 무승부',
  'Market stall wins prize for largest marrow': '시장 노점, 가장 큰 호박으로 수상',
  'Roadworks on the ring road to last "a little longer"': '순환도로 공사 "조금 더" 이어질 예정',
  'Library extends opening hours': '도서관 개관 시간 연장',
  'Fire station': '소방서', 'Park': '공원', 'Day': '일차', 'am': '오전', 'pm': '오후',
}

export const setLanguage = (to: Language): void => {
  language = to
  document.documentElement.lang = to
}
export const getLanguage = (): Language => language
// The Korean for an English string, when Korean is on and there is one.
export const t = (text: string): string => language === 'ko' ? KO[text] ?? text : text

export const hasKorean = (text: string): boolean => text in KO

// A post in the language of the page. Shouting has no capitals in Korean: the marks alone carry it.
export function postText(post: Post): string {
  if (language === 'en') return post.text
  const hour = `${t(post.hour < 12 ? 'am' : 'pm')} ${post.hour % 12 || 12}시`
  const text = t(post.line).replace('{where}', t(post.where)).replace('{job}', t(post.job)).replace('{first}', post.first).replace('{hour}', hour)
  return post.shout ? `${text}!!!` : text
}
// A headline in the language of the page, its figures put back where the line has them.
export const headlineText = (h: Headline): string =>
  language === 'en' ? h.text : t(h.line).replace(/\{(\d)\}/g, (_, k) => t(String(h.values[Number(k)])))

// The page's fixed text: an element marked data-i18n shows its English text's translation,
// and one marked data-i18n-title has its title and its label translated.
export function translatePage(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.dataset.en ??= el.textContent ?? ''
    el.textContent = t(el.dataset.en)
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    el.dataset.enTitle ??= el.title
    el.title = t(el.dataset.enTitle)
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.title)
  }
}
