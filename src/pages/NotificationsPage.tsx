/**
 * 通知頁（2026-11-11）：手機上 Header 鈴鐺不開下拉面板，改進這頁、返回鈕回上一頁；桌機仍是下拉面板（直接開網址也能看）。
 * 手機的返回箭頭在 Header（沒有鈴鐺），這頁自己的返回鈕 md 以下藏起來；標題「通知」在箭頭下面一列靠左（這頁的 h1；手機 mb 8px＋清單自己的 16px＝到第一行字 24px，同「我的」的內頁）；
 * 從 Header 的鈴鐺進來時整頁（連 Header）從右邊蓋上來、返回時往右退出去，底部分頁列不動（utils/pageSlide）。
 * 進來抓清單後隨即全部標已讀（畫面上的未讀點留到離開），回上一頁 Header 重抓就沒紅點。
 */

import React from 'react'
import { useLocation } from 'react-router-dom'
import Header from '../components/layouts/Header'
import Footer from '../components/layouts/Footer'
import BackButton from '../components/common/BackButton'
import { NotificationList } from '../components/common/NotificationPanel'
import { useAuth } from '../contexts/AuthContext'
import { fetchMyNotifications, markAllNotificationsRead } from '../services/notificationsService'
import type { AppNotification } from '../services/notificationsService'
import { useT } from '../stores/langStore'

const NotificationsPage: React.FC = () => {
  const t = useT()
  const { isAuthenticated } = useAuth()
  // null＝讀取中，不先閃「沒有通知」。手機從鈴鐺進來時 Header 把已經抓到的清單帶過來（滑進來時就有內容），下面照樣重抓
  const [items, setItems] = React.useState<AppNotification[] | null>(useLocation().state?.items ?? null)

  React.useEffect(() => {
    if (!isAuthenticated) { setItems([]); return }
    fetchMyNotifications()
      .then(list => {
        setItems(list)
        if (list.some(n => !n.read)) markAllNotificationsRead()
      })
      .catch(err => { console.error('讀取通知失敗:', err); setItems([]) })
  }, [isAuthenticated])

  return (
    <div className="bg-black text-white h-dvh overflow-hidden flex flex-col">
      <Header />
      <main className="flex-1 pt-[calc(var(--gutter)+4rem)] max-md:pt-[calc(var(--gutter)+3rem)] overflow-hidden flex flex-col">
        <div className="container max-md:hidden">
          <BackButton />
        </div>
        <div className="container flex-1 min-h-0 overflow-y-auto">
          <h1 className="text-white text-xl mb-6 max-lg:mt-4 max-lg:text-md max-md:mt-0 max-md:mb-2">{t('Notification', '通知')}</h1>
          {items && (
            // 整頁版：每則不留左右 padding，文字對齊橫線（下拉面板才需要內距）；hover 底色也拿掉
            <div className="[&>.p-4]:px-0 [&>.p-4:hover]:bg-transparent">
              <NotificationList items={items} />
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}

export default NotificationsPage
