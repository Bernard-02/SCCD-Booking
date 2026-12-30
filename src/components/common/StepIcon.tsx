/** 數量的 − ＋：20px icon、沒有框，桌機手機同（2026-12-30 Bernard）。按鈕那層接 btn.ts 的 STEP_BOX */
const StepIcon = ({ name }: { name: 'remove' | 'add' }) => (
  <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">{name}</span>
)

export default StepIcon
