/*
 * 종목 목록. 새 종목을 만들면 games/<폴더>/index.html 을 만들고 여기에 한 줄 추가.
 * ready: false 인 종목은 메인 화면에 '준비 중'으로 표시된다.
 */
window.SO = window.SO || {};
window.SO.GAMES = [
  { id: 'alpine', name: '알파인 대회전', icon: '⛷️', desc: '좌우로 카빙하며 깃발 사이를 통과!', ready: true },
  { id: 'ski-jump', name: '스키점프', icon: '🎿', desc: '끝에서 점프! 균형 잡고 텔레마크 착지', ready: true },
  { id: 'speed-skating', name: '스피드스케이팅', icon: '💨', desc: '왼발·오른발 리듬을 타고 500m 질주', ready: true },
  { id: 'moguls', name: '모굴 스키', icon: '🏔️', desc: '범프마다 무릎 흡수, 점프대에서 공중 기술!', ready: true },
  { id: 'bobsleigh', name: '봅슬레이', icon: '🛷', desc: '힘껏 밀고 올라타서 커브를 타고 내려가기', ready: true },
  { id: 'curling', name: '컬링', icon: '🥌', desc: '조준·힘 조절·회전 후 영차영차 스위핑!', ready: true },
  { id: 'halfpipe', name: '하프파이프', icon: '🏂', desc: '바닥에서 펌핑, 공중에서 스와이프 트릭!', ready: true },
  { id: 'biathlon', name: '바이애슬론', icon: '🎯', desc: '심박을 조절하며 달리고, 숨 참고 사격!', ready: true },
  { id: 'hockey', name: '아이스하키 슛아웃', icon: '🏒', desc: '좌우로 골리를 속이고 휙! 슛', ready: true },
  { id: 'figure', name: '피겨스케이팅', icon: '⛸️', desc: '음악에 맞춰 노트를 치고 점프·스핀!', ready: true },
];
