/**
 * BackButton 組件
 * 返回上一頁的箭頭（設備／空間／清單／通知頁共用，放在頁面標題上方）。
 * 手機（md 以下）：設備／空間／通知頁的箭頭在 Header 左邊（Header 自己掛一顆），頁面裡的這顆用 className="max-md:hidden" 藏掉。
 * 直接開網址、沒有站內上一頁時改回型錄，避免離開網站。
 */

import { BTN, TAP } from '@/components/common/btn'
import { useNavigate } from 'react-router-dom'
import { useT } from '../../stores/langStore'
import { slidePage } from '../../utils/pageSlide'

// slide＝這一頁是整頁推進來的（手機的通知頁），返回時整頁往右退出去
const BackButton = ({ className = '', slide = false }: { className?: string; slide?: boolean }) => {
  const navigate = useNavigate()
  const t = useT()
  // React Router 在 history.state.idx 記錄站內第幾頁，0＝進站第一頁
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/catalog'))
  const goBack = () => (slide ? slidePage('pop', back) : back())

  // mb-3.5＝24px 間距扣掉 TAP 下方多撐的 10px：箭頭＋間距共 48px，跟型錄頁標題上方的 pt-12 一樣高，點進來標題不動
  return (
    <button type="button" onClick={goBack} aria-label={t('Back', '返回')} className={`inline-flex ${TAP} mb-3.5 max-lg:-mb-2.5 text-white ${BTN} ${className}`}>
      <span className="material-symbols-outlined">arrow_back</span>
    </button>
  )
}

export default BackButton
