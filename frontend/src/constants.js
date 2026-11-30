export const hexColors = [
  '#6C5CE7', '#A78BFA', '#FF9EB5', '#7ED9C3', '#FFB88C',
  '#8B9EFF', '#FFD166', '#C792EA', '#6FCF97', '#F783AC',
];

// 모달 우상단 닫기(X) 버튼 — 거의 모든 모달에서 똑같이 반복되던 스타일을 하나로 모았다.
// 다이브룸 계열(DiveRoomModal/CreateDiveRoomModal)은 border 투명도만 0.15로 살짝 더 진하게 써서
// 그 부분만 호출부에서 덮어쓴다.
export const MODAL_CLOSE_BUTTON_STYLE = {
  background: 'rgba(108, 92, 231,0.08)',
  border: '1px solid rgba(108, 92, 231,0.12)',
  width: '2rem',
  height: '2rem',
  borderRadius: '9999px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  color: '#8F87B8',
};
