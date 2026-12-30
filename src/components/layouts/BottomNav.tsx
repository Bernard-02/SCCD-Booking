/**
 * 手機底部分頁列（2026-11-19，md 以下取代 Footer，由 Footer 掛上）：空間／設備／清單／訂單／我的＝租借流程由左到右
 * （2026-11-21 Bernard：原本的「首頁」拆成空間、設備兩格，不用每次進型錄再選；手機沒有型錄頁了）。
 * 通知頁不是分頁：從哪一頁的鈴鐺點進去就亮那一格（Header 的 openNotifPage 帶 state.from；直接開網址的亮「我的」）；語言、外部連結、後台、登出在「我的」（components/profile/MobileSettings）。
 * 通知頁整頁推進來時這一列不跟著動：自己一個 view-transition-name（utils/pageSlide）。
 * 選中＝白字＋實心 icon，未選中灰字（hover、按下＝選中的樣子；觸控沒有 hover，按下才看得到反應，2026-12-13 Bernard 照 HIG 加）。
 * 高度 62px：上下各 10px（2026-11-29 Bernard；原本上 16 是跟頁面內容的間距，日期列等改成自己留下邊距後收回來）。
*/

import { Link, useLocation } from 'react-router-dom'
import { useCart } from '../../hooks/useCart'
import { cartItemCount } from '../cart/cartHelpers'
import { useT } from '../../stores/langStore'

const BottomNav = () => {
  const t = useT()
  const location = useLocation()
  const { cart, bundles } = useCart()
  const count = cartItemCount(cart, bundles)
  // 訂單、我的是同一頁的兩個分頁（ProfilePage，?tab=me＝我的）
  const from: string = location.pathname === '/notifications' ? location.state?.from ?? '/profile?tab=me' : location.pathname + location.search
  const [pathname, search] = from.split('?')
  const me = new URLSearchParams(search).get('tab') === 'me'
  const tabs = [
    { to: '/space', icon: 'meeting_room', label: t('Space', '空間'), active: pathname === '/space' },
    { to: '/equipment', icon: 'photo_camera', label: t('Equipment', '設備'), active: pathname === '/equipment' },
    { to: '/cart', icon: 'shopping_cart', label: t('Cart', '清單'), active: pathname === '/cart' },
    { to: '/profile', icon: 'receipt_long', label: t('Orders', '訂單'), active: pathname === '/profile' && !me },
    { to: '/profile?tab=me', icon: 'account_circle', label: t('Profile', '我的'), active: pathname === '/profile' && me }
  ]

  return (
    <nav className="grid grid-cols-5 [view-transition-name:bottom-nav]" aria-label={t('Main', '主選單')}>
      {tabs.map(({ to, icon, label, active }) => (
        <Link
          key={to}
          to={to}
          aria-current={active ? 'page' : undefined}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-2xs leading-4 ${active ? 'text-white' : 'text-gray-light hover:text-white active:text-white'}`}
        >
          <span className="relative flex">
            {/* font-variation-settings 是整組覆寫，所有軸都要帶（同 EquipmentGrid 的收藏）。
                icon 24px（2026-12-06 從 20 改回：同 Material 3 底部列；icon 與文字間距 6 → 2，整列高度不變）。大小寫在 style：index.css 的 .material-symbols-outlined 不分層，text-* 蓋不過 */}
            <span className="material-symbols-outlined" style={{ fontSize: 24, fontVariationSettings: `'FILL' ${active ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24` }}>{icon}</span>
            {/* 蓋在 icon 上的小徽章（2026-12-06 Bernard 嫌 20px 的 BADGE 太大）：16px 高＝Material 3 大徽章、左緣在 icon 中線；
                字 11px＝HIG 最小字級（2026-12-13 Bernard，原本 10px）；黑框隔開選中的白色 icon，不然白底黏成一塊 */}
            {to === '/cart' && count > 0 && (
              <span className="absolute -top-1 left-3 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-lg bg-white text-black text-[11px] font-english leading-none ring-2 ring-black">{count}</span>
            )}
          </span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export default BottomNav
