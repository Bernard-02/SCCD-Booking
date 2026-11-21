/**
 * 手機底部分頁列（2026-11-19，md 以下取代 Footer，由 Footer 掛上）：空間／設備／清單／訂單／我的＝租借流程由左到右
 * （2026-11-21 Bernard：原本的「首頁」拆成空間、設備兩格，不用每次進型錄再選；手機沒有型錄頁了）。
 * 通知的鈴鐺只在「我的」的 Header 右邊，所以通知頁亮著的也是「我的」；語言、外部連結、後台、登出在「我的」（components/profile/MobileSettings）。
 * 通知頁整頁推進來時這一列不跟著動：自己一個 view-transition-name（utils/pageSlide）。
 * 選中＝白字＋實心 icon，未選中灰字（hover＝選中的樣子）。
 * 高度 68px（上 16px 是跟頁面內容的間距，2026-11-19 從 8px 加大；原本的手機 Footer 是 60px）。
 */

import { Link, useLocation } from 'react-router-dom'
import { useCart } from '../../hooks/useCart'
import { cartItemCount } from '../cart/cartHelpers'
import { useT } from '../../stores/langStore'

const BottomNav = () => {
  const t = useT()
  const { pathname, search } = useLocation()
  const { cart } = useCart()
  const count = cartItemCount(cart)
  // 訂單、我的是同一頁的兩個分頁（ProfilePage，?tab=me＝我的）
  const me = new URLSearchParams(search).get('tab') === 'me'
  const tabs = [
    { to: '/space', icon: 'meeting_room', label: t('Space', '空間'), active: pathname === '/space' },
    { to: '/equipment', icon: 'photo_camera', label: t('Equipment', '設備'), active: pathname === '/equipment' },
    { to: '/cart', icon: 'shopping_cart', label: t('Cart', '清單'), active: pathname === '/cart' },
    { to: '/profile', icon: 'receipt_long', label: t('Orders', '訂單'), active: pathname === '/profile' && !me },
    { to: '/profile?tab=me', icon: 'account_circle', label: t('Profile', '我的'), active: (pathname === '/profile' && me) || pathname === '/notifications' }
  ]

  return (
    <nav className="grid grid-cols-5 [view-transition-name:bottom-nav]" aria-label={t('Main', '主選單')}>
      {tabs.map(({ to, icon, label, active }) => (
        <Link
          key={to}
          to={to}
          aria-current={active ? 'page' : undefined}
          className={`flex flex-col items-center gap-1.5 pt-4 pb-2.5 text-2xs leading-4 ${active ? 'text-white' : 'text-gray-light hover:text-white'}`}
        >
          <span className="relative flex">
            {/* font-variation-settings 是整組覆寫，所有軸都要帶（同 EquipmentGrid 的收藏）。
                icon 20px（預設 24）：省下的 4px 給 icon 與文字的間距，整列高度不變。大小寫在 style：index.css 的 .material-symbols-outlined 不分層，text-* 蓋不過 */}
            <span className="material-symbols-outlined" style={{ fontSize: 20, fontVariationSettings: `'FILL' ${active ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 20` }}>{icon}</span>
            {to === '/cart' && count > 0 && (
              <span className="font-english absolute -top-1 -right-2 min-w-4 h-4 px-1 rounded-full bg-white text-black text-2xs leading-4 text-center">{count}</span>
            )}
          </span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export default BottomNav
