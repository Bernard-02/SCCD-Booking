/**
 * 手機底部分頁列（2026-11-19，md 以下取代 Footer，由 Footer 掛上）：空間／設備／清單／訂單／我的＝租借流程由左到右
 * （2026-11-21 Bernard：原本的「首頁」拆成空間、設備兩格，不用每次進型錄再選；手機沒有型錄頁了）。
 * 通知的鈴鐺只在「我的」的 Header 右邊，所以通知頁亮著的也是「我的」；語言、外部連結、後台、登出在「我的」（components/profile/MobileSettings）。
 * 通知頁整頁推進來時這一列不跟著動：自己一個 view-transition-name（utils/pageSlide）。
 * 選中＝白字＋實心 icon，未選中灰字（hover、按下＝選中的樣子；觸控沒有 hover，按下才看得到反應，2026-12-13 Bernard 照 HIG 加）。
 * 高度 62px：上下各 10px（2026-11-29 Bernard；原本上 16 是跟頁面內容的間距，日期列等改成自己留下邊距後收回來）。
 * 「我的」有未讀通知時 icon 右上角一個粉點（2026-12-13 Bernard：鈴鐺在「我的」裡，其他頁看不到有沒有新通知）；在通知頁不顯示。
 */

import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useCart } from '../../hooks/useCart'
import { useAuth } from '../../contexts/AuthContext'
import { fetchMyNotifications } from '../../services/notificationsService'
import { cartItemCount } from '../cart/cartHelpers'
import { useT } from '../../stores/langStore'

// 上次抓到的有沒有未讀：這一列每換一頁就重新掛載，沒這份的話粉點會在抓完前消失、抓完才冒出來＝每次換頁閃一下
let lastUnread = false

const BottomNav = () => {
  const t = useT()
  const { pathname, search } = useLocation()
  const { cart, bundles } = useCart()
  const count = cartItemCount(cart, bundles)
  const { isAuthenticated } = useAuth()
  const onNotifPage = pathname === '/notifications'
  const [unread, setUnread] = useState(lastUnread)
  useEffect(() => {
    if (!isAuthenticated) { setUnread(lastUnread = false); return }
    let alive = true
    // 在通知頁＝正在看（通知頁一打開就全部標已讀），回來時不再亮
    const load = () => fetchMyNotifications()
      .then(list => { if (alive) setUnread(lastUnread = !onNotifPage && list.some(n => !n.read)) })
      .catch(() => {})
    load()
    window.addEventListener('notificationUpdated', load) // 送單、改單後有新通知
    return () => { alive = false; window.removeEventListener('notificationUpdated', load) }
  }, [isAuthenticated, onNotifPage])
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
            {/* 未讀點：同 Header 鈴鐺的 8px 粉點，黑框隔開選中的白色 icon */}
            {to === '/profile?tab=me' && unread && !onNotifPage && (
              <span className="absolute top-0 right-0 w-2 h-2 rounded-full bg-pink ring-2 ring-black">
                <span className="sr-only">{t('Unread notifications', '有未讀通知')}</span>
              </span>
            )}
          </span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export default BottomNav
