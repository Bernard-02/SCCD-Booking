/**
 * Header 組件
 * 桌機：左 logo（回型錄）；右 Info（開 InfoDialog：教學／系學會／關於）、Cart、通知（下拉面板）三個 icon。Profile 與外部連結在 Footer
 * 手機（md 以下，2026-11-19）：不放站名，左 這一頁的標題（2026-11-21 從中間改靠左）、右 Info＋通知（五個分頁都有，訪客點進去寫「登入後查看通知」，2026-12-28 Bernard，原本只在「我的」；點了整頁推進 /notifications）；
 * 點進去的內頁（通知、「我的」的內頁）這一列只有左邊的返回箭頭，標題在頁面裡、箭頭下面一列靠左（各頁自己畫，2026-11-21）。
 * 五個分頁的頁面自己的標題與返回鈕手機上藏起來。空間／設備／清單在底部分頁列（BottomNav）
 */

import { BADGE, BTN, TAP } from '@/components/common/btn'
import React from 'react'
import NotificationPanel from '../common/NotificationPanel'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useCart } from '../../hooks/useCart'
import { cartItemCount } from '../cart/cartHelpers'
import { useAuth } from '../../contexts/AuthContext'
import { fetchMyNotifications, markAllNotificationsRead } from '../../services/notificationsService'
import type { AppNotification as Notification } from '../../services/notificationsService'
import InfoDialog, { INFO_TABS, type InfoTab } from '../common/InfoDialog'
import InfoPage from '../common/InfoPage'
import { useDetailPage } from '../common/DetailPage'
import { useT } from '../../stores/langStore'
import { useIsMobile } from '../../hooks/useIsMobile'
import { usePopExit } from '../../hooks/useDialogExit'
import BackButton from '../common/BackButton'
import { pageReady, slidePage } from '../../utils/pageSlide'

// 手機 Header 左邊的標題（訂單／我的是同一頁的兩個分頁，另外看 ?tab）
const MOBILE_TITLES: Record<string, [en: string, zh: string]> = {
  '/equipment': ['Equipment', '設備'],
  '/space': ['Space', '空間'],
  '/cart': ['Cart', '清單']
}
// 手機「我的」裡點進去的內頁（/profile?tab=me&view=…，components/profile/MobileSettings）：Header 只有返回箭頭，標題由 ProfilePage 畫在下面一列
export const ME_VIEWS: Record<string, [en: string, zh: string]> = {
  info: ['Info', '個人資料'],
  lang: ['Language', '語言'],
  links: ['Links', '其他連結']
}

// 上次抓到的通知：Header 每換一頁就重新掛載，沒這份的話粉點會等抓完才冒出來＝每次換頁閃一下。依學號分開，換帳號看不到上一個人的
let notifCache: { studentId?: string; list: Notification[] } | null = null

const Header: React.FC = () => {
  const t = useT()
  const { pathname, search } = useLocation()
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const onNotifPage = pathname === '/notifications'
  const params = new URLSearchParams(search)
  const onMe = pathname === '/profile' && params.get('tab') === 'me'
  const meView = onMe ? ME_VIEWS[params.get('view') ?? ''] : undefined
  const subPage = onNotifPage || !!meView // 點進去的內頁（不是底部分頁列的五頁）
  const mobileTitle = pathname === '/profile'
    ? (onMe ? t('Profile', '我的') : t('Orders', '訂單'))
    : MOBILE_TITLES[pathname] ? t(...MOBILE_TITLES[pathname]) : 'SCCDSA Booking'
  // 這一頁畫出來了：推頁動畫（utils/pageSlide）等的就是這個（「我的」的內頁只換 ?view，所以也看 search）
  React.useLayoutEffect(pageReady, [pathname, search])
  const { cart, bundles } = useCart()
  const { isAuthenticated, currentUser } = useAuth()
  const [notificationMenuOpen, setNotificationMenuOpen] = React.useState(false)
  const panelExit = usePopExit() // 通知面板收起時縮回去
  const [notifications, setNotifications] = React.useState<Notification[]>(() =>
    isAuthenticated && notifCache?.studentId === currentUser?.studentId ? notifCache?.list ?? [] : [])
  const [infoTab, setInfoTab] = React.useState<InfoTab | null>(null) // null＝InfoDialog 關閉（桌機）
  const infoPage = useDetailPage(undefined, 'info') // 手機：整頁推進來

  // 讀取通知（Supabase，7 天內；已讀狀態存資料庫）
  React.useEffect(() => {
    if (!isAuthenticated) {
      notifCache = null
      setNotifications([])
      return
    }

    let mounted = true
    const studentId = currentUser?.studentId
    const load = () => {
      fetchMyNotifications()
        .then(list => {
          if (!mounted) return
          setNotifications(list)
          // 在通知頁＝正在看（一打開就全部標已讀），返回時粉點不能再閃一下
          notifCache = { studentId, list: onNotifPage ? list.map(n => ({ ...n, read: true })) : list }
        })
        .catch(err => console.error('讀取通知失敗:', err))
    }

    load()
    // 送單成功後（useOrderSubmission dispatch）即時刷新
    window.addEventListener('notificationUpdated', load)
    return () => {
      mounted = false
      window.removeEventListener('notificationUpdated', load)
    }
  }, [isAuthenticated, currentUser, onNotifPage])

  // 計算未讀數量
  const unreadCount = notifications.filter(n => !n.read).length

  // 處理通知點擊
  const handleNotificationClick = (e: React.MouseEvent) => {
    e.preventDefault()
    if (notificationMenuOpen) {
      closeNotificationMenu()
    } else {
      setNotificationMenuOpen(true)
    }
  }

  // 關閉通知選單（X、點選單外、或再點一次鈴鐺）＝看過即全部已讀：本地樂觀更新 + 寫入資料庫
  const closeNotificationMenu = () => {
    setNotificationMenuOpen(false)
    setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    markAllNotificationsRead()
  }


  // 點擊外部關閉下拉選單
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      
      // 處理 Notification Dropdown
      if (notificationMenuOpen && !target.closest('.notification-dropdown-container')) {
        closeNotificationMenu()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [notificationMenuOpen])

  const cartCount = cartItemCount(cart, bundles)

  // Info：桌機開 InfoDialog（左分頁、右內容），手機整頁推進來（InfoPage）
  const infoBtn = (
    <button
      type="button"
      onClick={e => isMobile ? infoPage.open('guide', e.currentTarget) : setInfoTab('guide')}
      className={`flex items-center text-white ${TAP} ${BTN}`}
      aria-label="Info"
    >
      <span className="material-symbols-outlined text-md">info</span>
    </button>
  )

  // 手機：整頁推進通知頁，已經抓到的清單一起帶過去（滑進來時就有內容，不是空的頁面進來後字才出現）；
  // from＝從哪一頁進來的，底部分頁列照樣亮那一格（BottomNav）
  const openNotifPage = (e: React.MouseEvent) => {
    e.preventDefault()
    slidePage('push', () => navigate('/notifications', { state: { items: notifications, from: pathname + search } }))
  }

  // 通知鈴鐺：桌機開下拉面板，手機進通知頁（NotificationsPage）
  const bell = (
    <div className="notification-dropdown-container relative">
      <Link
        to={isMobile ? '/notifications' : '#'}
        onClick={isMobile ? openNotifPage : handleNotificationClick}
        className={`relative flex items-center text-white ${TAP} ${notificationMenuOpen || onNotifPage ? 'cursor-pointer' : BTN}`}
        aria-label="Notification"
      >
        <span className="material-symbols-outlined text-md">
          notifications
        </span>
        {/* 全域紅點：只有在選單關閉、不在通知頁且有未讀訊息時顯示 */}
        {unreadCount > 0 && !notificationMenuOpen && !onNotifPage && (
          <span className="absolute top-2.5 right-2.5 bg-pink rounded-full w-2 h-2"></span>
        )}
      </Link>

      {/* Notification Dropdown */}
      {notificationMenuOpen && (
        <div ref={panelExit} className="pop-in origin-top-right absolute top-full right-0 mt-6" style={{ zIndex: 1000 }}>
          <NotificationPanel items={notifications} onClose={closeNotificationMenu} />
        </div>
      )}
    </div>
  )

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-[1000] mt-[var(--gutter)] bg-transparent">
        <div className="container">
          {isMobile ? (
            <div className="flex items-center justify-between gap-4">
              {/* 內頁（通知、「我的」的內頁）是整頁推進來的：這一列只有返回箭頭（標題在頁面裡、下面一列），右邊不放 icon */}
              {subPage ? <BackButton slide /> : <h1 className="text-white text-md truncate min-w-0">{mobileTitle}{pathname === '/cart' && ` (${cartCount})`}</h1>}
              <div className="flex items-center gap-6">
                {!subPage && infoBtn}
                {!subPage && bell}
              </div>
            </div>
          ) : (
            <div className="flex justify-between items-center">
              <Link to="/catalog" className="font-english font-bold text-white text-md whitespace-nowrap">
                SCCDSA Booking
              </Link>

              <nav className="flex items-center gap-6">
                {infoBtn}

                {/* 型錄（首頁）：很多人不知道點左上站名會回型錄，另外放一顆明顯的（2026-12-01 Bernard）；在型錄頁＝目前所在頁，不加 hover */}
                <Link
                  to="/catalog"
                  className={`flex items-center text-white ${TAP} ${pathname === '/catalog' ? '' : 'hover:opacity-50'}`}
                  aria-label={t('Catalog', '型錄')}
                >
                  <span className="material-symbols-outlined text-md">menu</span>
                </Link>

                {/* Cart：右上角數量徽章 */}
                <Link
                  to="/cart"
                  className={`relative flex items-center text-white ${TAP} ${pathname === '/cart' ? '' : 'hover:opacity-50'}`}
                  aria-label={`${t('Cart', '清單')} (${cartCount})`}
                >
                  <span className="material-symbols-outlined text-md">shopping_cart</span>
                  {cartCount > 0 && (
                    <span className={`${BADGE} absolute top-0 -right-1 bg-white text-black`}>
                      {cartCount}
                    </span>
                  )}
                </Link>

                {bell}
              </nav>
            </div>
          )}
        </div>
      </header>

      {/* Info：使用教學／系學會／關於 */}
      {isMobile
        ? <InfoPage detail={infoPage} tabs={INFO_TABS} title={t('Info', '說明')} />
        : <InfoDialog tabs={INFO_TABS} tab={infoTab} onTabChange={setInfoTab} onClose={() => setInfoTab(null)} />}
    </>
  )
}

export default Header
