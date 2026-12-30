/**
 * 個人資料頁面
 * 左：分頁選單（訂單／個人資料）；訂單＝圓角卡片 accordion，展開直接看明細（取代原 /order 詳情頁），
 * 右上角為使用說明；姓名改顯示在 Footer 的 Profile icon 旁。
 * 分頁放在網址（/profile＝訂單、/profile?tab=me＝個人資料）：手機沒有左選單，由底部分頁列的「訂單」「我的」各自連過來（2026-11-19）。
 * 手機的「我的」（2026-11-20 Bernard 定）：上面帳號狀態置中，下面一串選單（MobileSettings：個人資料／語言／其他連結／登出，不畫線），
 * 前三個點進內頁（?view=info｜lang｜links，Header 左邊換成返回箭頭，標題在箭頭下面一列）；個人資料的內頁＝這裡的欄位。桌機照舊一頁：帳號狀態＋欄位。
 */

import { BTN, CHIP, TAP } from '@/components/common/btn'
import React, { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import Header, { ME_VIEWS } from '../components/layouts/Header'
import Footer from '../components/layouts/Footer'
import MobileSettings from '../components/profile/MobileSettings'
import ExtendDialog from '../components/profile/ExtendDialog'
import ModifyOrderDialog, { type ModifyLine } from '../components/profile/ModifyOrderDialog'
import ChangePickupDialog from '../components/profile/ChangePickupDialog'
import EditProfileDialog from '../components/profile/EditProfileDialog'
import OrderDetail, { formatDateRange } from '../components/profile/OrderDetail'
import type { Receipt, OrderStatus } from '../components/profile/OrderDetail'
import OrderReceipt, { downloadReceiptPdf } from '../components/profile/OrderReceipt'
import Collapse from '../components/common/Collapse'
import { navItemCls, NAV_ITEM } from '../components/common/navItem'
import Toast from '../components/common/Toast'
import ConfirmDialog from '../components/common/ConfirmDialog'
import InfoDialog, { type InfoDialogTab } from '../components/common/InfoDialog'
import InfoPage from '../components/common/InfoPage'
import { useDetailPage } from '../components/common/DetailPage'
import { NumberedList } from '../components/common/SectionsContent'
import { changePassword, fetchBackendAccess, updateMyPhone } from '../services/authService'
import { fetchMyOrders, extendMyOrderPartial, fetchClosedDates, fetchDutySlots, modifyMyOrder, changeMyPickup, cancelMyOrder, penaltyOwed } from '../services/ordersService'
import type { OrderRow } from '../services/ordersService'
import { loadItemImages, useItemName } from '../services/equipmentService'
import { classLabel } from '../utils/gradeUtils'
import { AWAITING_PICKUP_META, FilterMenu, STATUS_META, SearchBox, Select } from '../components/admin/adminUi'
import { monthsTouched, slotClosed, slotEnd, slotLabel, pendingMsRemaining, pendingDeadline, lastPayTime, dateTimeLabel, displayOrderStatus, effectiveReturnDeadline, overduePenalty, overdueBusinessDays, SUSPENSION_OVERDUE_DAYS, isWithinExtendWindow, type DutySlot } from '../utils/timeUtils'
import { useSuspension } from '../hooks/useSuspension'
import { useToast } from '../hooks/useToast'
import { useT } from '../stores/langStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { zipLines } from '../data/siteContent'
import { useSiteContent } from '../services/contentService'

// 訂單狀態的英文（顏色與中文用後台的 STATUS_META）
const STATUS_EN: Record<OrderStatus, string> = { pending: 'Pending', 'in-progress': 'In Progress', overdue: 'Overdue', returned: 'Returned', canceled: 'Canceled' }
// 待繳罰款＝同「未完成歸還」的 error 色（2026-12-15 Bernard，原本品牌粉；下面那行「待繳罰款 NT$」本來就是 error）
const FINE_DUE_META = { color: 'var(--color-error)', en: 'Fine Due', zh: '待繳罰款' }
// 訂單頁的狀態篩選＝卡片上會出現的每一種狀態標籤（多了待取件、待繳罰款），照流程排
type StatusKey = OrderStatus | 'pickup' | 'fine'
const STATUS_FILTERS: StatusKey[] = ['pending', 'pickup', 'in-progress', 'overdue', 'fine', 'returned', 'canceled']
const statusLabel = (k: StatusKey) =>
  k === 'pickup' ? AWAITING_PICKUP_META : k === 'fine' ? FINE_DUE_META : { en: STATUS_EN[k], zh: STATUS_META[k].zh }

// 訂單頁的月份篩選：1～12 月、不分年（借用期間碰到哪幾個月看 timeUtils.monthsTouched）
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

type ProfileSection = 'history' | 'profile'

/** 修改訂單用：同設備合併（取件後同一設備可能分「已點交」與「待點交」兩列） */
const toModifyLines = (r: Receipt): ModifyLine[] => {
  const map = new Map<string, ModifyLine>()
  for (const i of r.items) {
    const l = map.get(i.id) ?? { id: i.id, name: i.name, deposit: i.deposit, quantity: 0, held: 0 }
    l.quantity += i.quantity
    if (!i.pickupPending) l.held += i.quantity
    // 分時段的設備（雷切機）借的日子：已點交＋待點交兩列的合起來
    if (i.days) l.days = [...new Set([...(l.days ?? []), ...i.days])].sort()
    map.set(i.id, l)
  }
  return [...map.values()]
}

const ProfilePage: React.FC = () => {
  const t = useT()
  const [searchParams, setSearchParams] = useSearchParams()
  const currentSection: ProfileSection = searchParams.get('tab') === 'me' ? 'profile' : 'history'
  const setCurrentSection = (s: ProfileSection) => setSearchParams(s === 'profile' ? { tab: 'me' } : {}, { replace: true })
  // 手機「我的」的內頁（null＝選單那一頁）；桌機沒有內頁
  const isMobile = useIsMobile()
  const rawView = searchParams.get('view') ?? ''
  const view = isMobile && currentSection === 'profile' && ME_VIEWS[rawView] ? rawView : null
  const { logout } = useAuth()
  const navigate = useNavigate()
  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }
  // 學會成員的後台入口（登入滿 12 小時的也顯示，點了會要求重新登入）
  const [hasBackend, setHasBackend] = useState(false)
  useEffect(() => { void fetchBackendAccess().then(a => setHasBackend(!!a && a !== 'none')) }, [])
  // 菜單項目
  const menuItems = [
    { id: 'history' as ProfileSection, en: 'Orders', zh: '訂單', icon: 'receipt_long' },
    { id: 'profile' as ProfileSection, en: 'Info', zh: '個人資料', icon: 'person' }
  ]

  return (
    <div className="bg-black text-white h-dvh flex flex-col overflow-hidden">
      <Header />

      {/* Main Content */}
      <main className="flex-1 pt-[calc(var(--gutter)+4rem)] max-md:pt-[calc(var(--gutter)+3rem)] flex flex-col overflow-hidden">
        <div className="container h-full flex flex-col">
          {/* 左右分割佈局 */}
          <div className="flex flex-1 overflow-hidden pt-4 pb-4 max-md:flex-col max-md:pt-0 max-md:-mt-1">
            {/* 左側：功能選單（佔 3）。手機不顯示：分頁在底部分頁列，後台與登出在 MobileSettings */}
            <div className="w-[30%] max-md:hidden flex-shrink-0 pr-3 flex flex-col items-start">
              {/* 選中的分頁＝白底黑字圓角矩形（同訂單卡片展開時的反白）；inline-flex＝各項同寬、以最長的為準；
                  樣式共用 components/common/navItem.ts */}
              <nav className="inline-flex flex-col gap-2 flex-1">
                {menuItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setCurrentSection(item.id)}
                    className={navItemCls(currentSection === item.id)}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{item.icon}</span>
                    <span>{t(item.en, item.zh)}</span>
                  </button>
                ))}
                {hasBackend && (
                  <button onClick={() => navigate('/admin/orders')} className={navItemCls(false)}>
                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>admin_panel_settings</span>
                    <span>{t('Admin', '後台')}</span>
                  </button>
                )}
                {/* 登出：放同一欄底部，緊貼 Footer 的 Profile 頭像上方；hover 紅字＋灰底（同後台側欄，危險動作不用選中的白底） */}
                <button onClick={handleLogout} className={`mt-auto ${NAV_ITEM} pl-3 pr-4 text-gray-light hover:text-error hover:bg-gray-dark`}>
                  <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>logout</span>
                  <span>{t('Log out', '登出')}</span>
                </button>
              </nav>
            </div>

            {/* 右側：內容區域 */}
            {/* 捲動區往上多 4px、內容再補回來：最上面那列的鍵盤焦點框（外擴 4px）才不會被切掉。訂單頁補在黏住的那列上 */}
            <div className="flex-1 min-h-0 md:-mt-1 pl-12 pr-6 max-md:pl-0 max-md:pr-0 overflow-y-auto">
              <div id="content-area" className={currentSection === 'history' ? '' : 'pt-1'}>
                {/* 手機內頁的標題：Header 的返回箭頭下面一列、靠左（同通知頁）。標題到第一行字都是 24px：語言／其他連結的列自己上面有 12px */}
                {view && <h1 className={`text-white text-md ${view === 'info' ? 'mb-6' : 'mb-3'}`}>{t(...ME_VIEWS[view])}</h1>}
                {/* 根據當前選擇的section渲染內容 */}
                {currentSection === 'history' && <RentalHistorySection />}
                {currentSection === 'profile' && (
                  <ProfileDataSection part={!isMobile ? undefined : view === 'info' ? 'fields' : view ? 'none' : 'status'} />
                )}
                {currentSection === 'profile' && isMobile && view !== 'info' && (
                  <MobileSettings view={view} hasBackend={hasBackend} onBackend={() => navigate('/admin/orders')} onLogout={handleLogout} />
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}

// 工作時計算與訂單狀態判定統一在 utils/timeUtils.ts
// 訂單卡 ⋯ 選單的動作（'' ＝沒選，Select 的 value 固定空字串）
type OrderAction = '' | 'receipt' | 'extend' | 'modify' | 'pickup' | 'cancel'

const pickupDayOf = (r: Receipt) => r.pickupDate ?? r.rentalDates[0]
const depositEndOf = (r: Receipt) => (r.depositDate && r.depositSlot ? slotEnd(r.depositDate, r.depositSlot) : null)

// 使用說明（訂單頁右上；PDF 收據另有一份中英並列）
const USER_GUIDE = [
  { en: 'Please bring this receipt to the SA during business hours to pay the deposit and complete your reservation.', zh: '請在系學會營業時間內携帶此收據繳交押金以完成預約程序。' },
  { en: 'Cash payments only. No change given.', zh: '僅接受現金交易，恕不找零。' },
  { en: 'On the return date, please present this receipt at the SA to retrieve your deposit.', zh: '歸還日到期時，憑藉此收據至系學會索取押金。' }
]

// 手機（InfoPage）第一行字跟 Header ⓘ「說明」頁的段落標題同高（2026-12-30 Bernard；同 AboutContent）
const GUIDE_TOP = 'max-md:pt-4.25'

// 延期規則（2026-12-13 Bernard）：同延期視窗右上角 ⓘ 那份，文字從 site_content 讀（後台「文字內容」可改）
const ExtendGuide: React.FC = () => {
  const t = useT()
  const content = useSiteContent()
  const example = content('extend.example')
  return (
    <div className={GUIDE_TOP}>
      <NumberedList items={zipLines(content('extend.rules'))} />
      <p className="text-xs text-gray-light leading-relaxed mt-4">{t(example.en, example.zh)}</p>
    </div>
  )
}

// 使用說明視窗：同 Header 的 ⓘ（InfoDialog），左邊分類、右邊內容（2026-12-18 Bernard，原本兩段疊在一個確認框裡）
type GuideTab = 'deposit' | 'extend'
const GUIDE_TABS: InfoDialogTab<GuideTab>[] = [
  { id: 'deposit', en: 'Deposit & return', zh: '押金與歸還', Content: () => <div className={GUIDE_TOP}><NumberedList items={USER_GUIDE} /></div> },
  { id: 'extend', en: 'Extension rules', zh: '延期規則', Content: ExtendGuide },
]

// 上次讀到的訂單（模組層）：切分頁／換頁再進來先顯示這份、背景重抓，不會先空一下；依學號分開，換帳號看不到上一個人的
let receiptsCache: { studentId?: string; receipts: Receipt[] } | null = null
// 公休日、值班時段也留一份：不然訂單先畫出來，「請於…前繳交押金」那行、狀態等它們抓到才補上＝閃一下（2026-12-12 Bernard）
let closedCache: ReadonlySet<string> = new Set()
let dutiesCache: DutySlot[] | null = null

// 租借歷史區塊
const RentalHistorySection: React.FC = () => {
  const t = useT()
  const { currentUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // null＝還沒讀到：什麼都不顯示，不要先出現「尚無訂單記錄」
  const [allReceipts, setAllReceipts] = useState<Receipt[] | null>(() =>
    receiptsCache && receiptsCache.studentId === currentUser?.studentId ? receiptsCache.receipts : null)
  const [modifying, setModifying] = useState<Receipt | null>(null) // 修改訂單（情境 3）
  const [changingPickup, setChangingPickup] = useState<Receipt | null>(null) // 公休改取件日
  const [searchParams, setSearchParams] = useSearchParams()
  const [now, setNow] = useState(new Date()) // 用於倒數計時更新
  const [closedDates, setClosedDates] = useState(closedCache) // 臨時公休日
  const [duties, setDuties] = useState(dutiesCache) // 值班時段：待繳費的單算實際能繳的最後時間
  const [isExtendDialogOpen, setIsExtendDialogOpen] = useState(false)
  const [extendingReceipt, setExtendingReceipt] = useState<Receipt | null>(null)
  const [openOrder, setOpenOrder] = useState<string | null>(null) // accordion：一次展開一張
  const [guideTab, setGuideTab] = useState<GuideTab | null>(null) // null＝使用說明關著（桌機）
  const isMobile = useIsMobile()
  const guidePage = useDetailPage(undefined, 'guide') // 手機：整頁推進來
  const [printing, setPrinting] = useState<Receipt | null>(null)  // 正在產生 PDF 的收據
  // 搜尋＋篩選（2026-12-06 Bernard）：搜尋比對單號、品項名稱（中英）、日期、使用原因；篩選＝種類、狀態（多選，沒選＝全部）、月份（借用期間碰到那個月）
  const [query, setQuery] = useState('')
  const [types, setTypes] = useState<ReadonlySet<string>>(new Set())
  const [statuses, setStatuses] = useState<ReadonlySet<string>>(new Set())
  const [monthSel, setMonthSel] = useState<ReadonlySet<string>>(new Set())
  const itemName = useItemName()
  const { showToast, toastElement } = useToast()
  const receiptRef = useRef<HTMLDivElement>(null)

  // 收據模板渲染到畫面外後再擷取成 PDF
  useEffect(() => {
    if (!printing || !receiptRef.current) return
    downloadReceiptPdf(receiptRef.current, printing.rentalNumber)
      .catch(err => {
        console.error('PDF generation failed:', err)
        alert(t('Couldn’t generate the receipt. Please try again later.', '收據生成失敗，請稍後再試'))
      })
      .finally(() => setPrinting(null))
  }, [printing])

  // 從 Supabase 讀取自己的訂單（RLS 只回本人的），組成畫面用的 Receipt 形狀
  const loadOrders = React.useCallback(async () => {
    try {
      const [orders, images, closed] = await Promise.all([fetchMyOrders(), loadItemImages(), fetchClosedDates()])
      accountStatus(currentUser?.studentId, orders, closed) // 切到「我的」時帳號狀態直接有

      const itemImage = (item: OrderRow['order_items'][number]): string => {
        if (item.item_type === 'equipment') {
          return images[item.item_id] || '/Images/Extension Cord.webp'
        }
        if (item.item_type === 'classroom') return images[item.item_id] || `/Images/${item.item_id}.webp`
        return '/Area/A5F Area Booking.svg'
      }

      const receipts: Receipt[] = orders.map(order => ({
        borrowerName: currentUser?.name || '',
        rentalDates: [order.start_date, order.end_date],
        rentalNumber: order.rental_number,
        totalDeposit: order.deposit_total,
        items: order.order_items.map(item => ({
          id: item.item_id,
          name: item.name,
          category: item.item_type as Receipt['items'][number]['category'],
          quantity: item.quantity,
          deposit: order.as_teacher ? 0 : item.deposit, // 老師名義不顯示押金金額，免得以為還要繳
          image: itemImage(item),
          bookingType: order.booking_type,
          changedAt: item.changed_at,
          pickupPending: item.pickup_pending,
          days: item.days
        })),
        createdAt: order.created_at,
        status: order.status,
        reason: order.reason,
        hasExtended: order.has_extended,
        depositPaidAt: order.deposit_paid_at,
        depositDate: order.deposit_date,
        depositSlot: order.deposit_slot,
        pickupSlot: order.pickup_slot,
        pickupDate: order.pickup_date,
        itemsUpdatedAt: order.items_updated_at,
        asTeacher: order.as_teacher,
        teacher: order.teacher,
        refunded: order.refunded,
        penaltyTotal: order.penalty_total,
        penaltyOwed: penaltyOwed(order),
        extendRequest: order.extend_request
      }))

      receiptsCache = { studentId: currentUser?.studentId, receipts }
      setAllReceipts(receipts)
    } catch (error) {
      console.error('讀取訂單失敗:', error)
      setAllReceipts(prev => prev ?? [])
    }
  }, [currentUser])

  useEffect(() => {
    loadOrders()
    fetchClosedDates().then(c => setClosedDates(closedCache = c))
    fetchDutySlots().then(d => setDuties(dutiesCache = d))
  }, [loadOrders])

  // 從日期列「修改訂單」跳過來（同類別已有未歸還單）：訂單載入後直接開修改視窗，只開一次
  const editTarget = (location.state as { editOrder?: string } | null)?.editOrder
  useEffect(() => {
    if (!editTarget) return
    const r = allReceipts?.find(x => x.rentalNumber === editTarget)
    if (!r) return
    setModifying(r)
    navigate(location.pathname, { replace: true, state: null })
  }, [editTarget, allReceipts, navigate, location.pathname])

  // 從通知的「修改取件日」跳過來（/profile?pickup=單號）：訂單載入後直接開視窗，只開一次
  const pickupTarget = searchParams.get('pickup')
  useEffect(() => {
    if (!pickupTarget) return
    const r = allReceipts?.find(x => x.rentalNumber === pickupTarget)
    if (!r) return
    setChangingPickup(r)
    setSearchParams({}, { replace: true })
  }, [pickupTarget, allReceipts, setSearchParams])

  const handleConfirmPickup = async (date: string, slot: string) => {
    if (!changingPickup) return null
    const res = await changeMyPickup(changingPickup.rentalNumber, date, slot)
    if (!res.ok) return res.message ?? t('Couldn’t change the pickup date. Please try again.', '修改失敗，請再試一次')
    setChangingPickup(null)
    await loadOrders()
    return null
  }

  // 儲存修改：失敗回傳原因由對話框顯示（視窗保留，內容不丟）。
  // 成功跳 toast＋復原（2026-12-04 Bernard）：復原＝把改之前的品項原樣再存一次（同一支 modify_my_order，規則照擋；
  // 中間被別人借走就復原不了，跳原因）
  const handleConfirmModify = async (items: { item_id: string; quantity: number; days?: string[] }[]) => {
    if (!modifying) return null
    const { rentalNumber } = modifying
    const before = toModifyLines(modifying).map(l => ({ item_id: l.id, quantity: l.quantity, ...(l.days ? { days: l.days } : {}) }))
    const res = await modifyMyOrder(rentalNumber, items)
    if (!res.ok) return res.message ?? t('Update failed, please try again', '修改失敗，請再試一次')
    setModifying(null)
    await loadOrders()
    showToast(t(`Order ${rentalNumber} updated`, `已更新訂單 ${rentalNumber}`), 'success', {
      label: t('Undo', '復原'),
      run: async () => {
        const back = await modifyMyOrder(rentalNumber, before)
        await loadOrders()
        if (back.ok) showToast(t(`Changes to ${rentalNumber} undone`, `已復原訂單 ${rentalNumber}`), 'success')
        else showToast(back.message ?? t('Couldn’t undo. Please edit the order again.', '復原失敗，請再修改一次'))
      }
    })
    return null
  }

  // 每分鐘更新一次時間，觸發倒數計時重繪
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date())
    }, 60000) // 1分鐘更新一次

    return () => clearInterval(timer)
  }, [])

  // 處理延期按鈕點擊（鈕只在 canExtend 時才畫，條件見 renderReceiptItem）
  const handleExtendClick = (receipt: Receipt) => {
    setExtendingReceipt(receipt)
    setIsExtendDialogOpen(true)
  }

  // 送出延期申請（RPC：資料庫端驗證僅限租借中、未延期過、1-7 天、撞期）。2026-11-14 起不是直接生效：
  // 學生到學會確認、學會按通過才真的延（全勾＝整單延、部分＝拆子單）；沒確認就照原歸還日歸還
  const handleConfirmExtend = async (extendDays: number, itemIds: number[]) => {
    if (!extendingReceipt) return

    const result = await extendMyOrderPartial(extendingReceipt.rentalNumber, extendDays, itemIds)
    if (!result.ok) {
      console.error('延期失敗:', result.message)
      alert(result.message || t('Extension failed. Please try again.', '延期失敗，請再試一次'))
      return
    }

    await loadOrders()
    setIsExtendDialogOpen(false)
    setExtendingReceipt(null)
    showToast(t('Extension requested. Visit the SA before the return date to confirm — it only takes effect once approved.', '延期申請已送出，請在原歸還日前到系學會確認，通過後才成立'), 'success')
  }

  // 自己取消還沒繳押金的單（已繳的要到學會退押金，不開放）：先跳確認框，取消後佔用馬上釋放
  const [canceling, setCanceling] = useState<Receipt | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const handleConfirmCancel = async () => {
    if (!canceling || cancelBusy) return
    setCancelBusy(true)
    const res = await cancelMyOrder(canceling.rentalNumber)
    setCancelBusy(false)
    setCanceling(null)
    if (res.ok) showToast(t(`Order ${canceling.rentalNumber} canceled`, `已取消訂單 ${canceling.rentalNumber}`), 'success')
    else showToast(res.message || t('Couldn’t cancel the order. Please try again.', '取消失敗，請再試一次'))
    await loadOrders()
    window.dispatchEvent(new Event('notificationUpdated'))
  }

  // 取消延期
  const handleCancelExtend = () => {
    setIsExtendDialogOpen(false)
    setExtendingReceipt(null)
  }

  // 狀態標籤：顏色與中文同後台（adminUi 的 STATUS_META，2026-12-01 對齊；已取消原本 gray-mid 白字，改成後台的 gray-light 黑字），這裡只補英文
  const getStatusInfo = (status: OrderStatus) => ({ ...STATUS_META[status], en: STATUS_EN[status] })

  // 種類標籤：類別＋類型併成一個，同清單頁（設備・小量／設備・大量／空間・個人／空間・團體；2026-12-04 Bernard，原本只寫小量、看不出是設備還是空間）。
  // 設備沒有團體（設備頁的大量＝mass-personal），所以原本的「大量 - 個人」只寫大量；空間單的 booking_type 'little' 是個人、'mass-group' 是團體
  const getBookingTypeLabel = (type?: string, isEquip = true) => isEquip
    ? (type === 'little' || !type ? { en: 'Equipment · Light', zh: '設備・小量' } : { en: 'Equipment · Mass', zh: '設備・大量' })
    : (type === 'mass-group' ? { en: 'Space · Group', zh: '空間・團體' } : { en: 'Space · Personal', zh: '空間・個人' })

  // 渲染倒數計時
  const renderCountdown = (receipt: Receipt, status: OrderStatus) => {
    // 大量設備：已繳押金待取件 → 顯示取件時段；尚未繳 → 倒數下方附預約的繳押金／取件時段
    const pickupText = receipt.pickupSlot ? slotLabel({ date: pickupDayOf(receipt), slot: receipt.pickupSlot }) : ''
    if (status === 'pending' && receipt.depositPaidAt) {
      return (
        <div className="text-right mt-2 max-md:text-left max-md:mt-1">
          {/* 大量設備有預選取件時段；其他單收完押金、設備還沒交付時（2026-11-14 收押金與取件分開）只提示去取件 */}
          {/* 橘字＝同「待取件」chip 的顏色（2026-12-08 Bernard，原本 cyan） */}
          <span className={`text-sm ${receipt.pickupSlot ? 'font-english' : ''}`} style={{ color: AWAITING_PICKUP_META.color }}>
            {receipt.pickupSlot ? <>{t('Pickup', '取件')} {pickupText}</>
              : receipt.totalDeposit > 0 ? t('Deposit paid — pick up at the SA', '押金已繳，請至系學會取件')
              : t('Pick up at the SA', '請至系學會取件') /* 免押金（系秘、老師名義） */}
          </span>
        </div>
      )
    }
    if (status === 'pending') {
      // 待繳費：寫實際能繳的最後時間點＝24 工作時期限前最後一班值班結束（2026-12-07 Bernard，原本「距離繳交押金 N hrs」）。
      // 期限常落在半夜或週末（週五凌晨送的單期限是下週一凌晨），倒數會讓學生以為週一還來得及。值班時段還沒載入先不寫，免得閃一下期限本身
      const depositEnd = depositEndOf(receipt)
      const deadline = pendingDeadline(receipt.createdAt, closedDates, depositEnd)
      if (now >= deadline || !duties) return null // 已過期，狀態會變為 canceled
      const payBy = lastPayTime(receipt.createdAt, deadline, duties, closedDates) ?? deadline
      // 大量設備送單時預約了繳押金時段：還沒過就寫那個時段，錯過了才退回最後期限——同一件事只寫一次
      // （2026-12-12 Bernard：原本黃字寫最後期限、下面灰字又寫一次預約的時段，兩個「繳押金」日期不同）
      const booked = depositEnd && now < depositEnd ? slotLabel({ date: receipt.depositDate!, slot: receipt.depositSlot! }) : null
      const by = <span className="font-english">{booked ?? dateTimeLabel(payBy)}</span>
      const on = booked ? 'on' : 'by'
      const before = booked ? '' : '前'

      return (
        <div className="text-right mt-2 max-md:text-left max-md:mt-1">
          <span className={`text-sm ${now >= payBy ? 'text-gray-light' : 'text-yellow'}`}>
            {now >= payBy ? t('Past the deadline — will be canceled automatically', '已過繳交時間，將自動取消')
              : receipt.asTeacher ? t(<>Bring your proof to the SA {on} {by}</>, <>請於 {by} {before}到系學會核對證明</>)
              : t(<>Pay the deposit {on} {by}</>, <>請於 {by} {before}繳交押金</>)}
          </span>
          {receipt.pickupSlot && (
            <div className="text-xs text-gray-light mt-1">
              {t('Pickup', '取件')} <span className="font-english">{pickupText}</span>
            </div>
          )}
        </div>
      )
    } else if (status === 'in-progress') {
      // In-Progress: 距離有效歸還期限倒數（歸還日 19:00，撞公休順延到下個營業日）
      const dates = [...receipt.rentalDates].sort()
      const endDateStr = dates[dates.length - 1]
      const deadline = effectiveReturnDeadline(endDateStr, closedDates)

      const msRemaining = deadline.getTime() - now.getTime()

      if (msRemaining <= 0) return null // 已逾期

      // 取件後新增、待點交的設備：24 工作時內要來領（起算＝第一次新增），逾時自動取消
      const addedAt = receipt.items.filter(i => i.pickupPending && i.changedAt).map(i => i.changedAt!).sort()[0]
      const addMs = addedAt ? pendingMsRemaining(addedAt, now, closedDates) : 0

      const days = Math.floor(msRemaining / (1000 * 60 * 60 * 24))
      const hours = Math.floor(msRemaining / (1000 * 60 * 60))
      const minutes = Math.floor(msRemaining / (1000 * 60))

      let timeText = ''
      if (days >= 1) timeText = `${days} day`
      else if (hours >= 1) timeText = `${hours} h`
      else timeText = `${minutes} min`

      return (
        <div className="text-right mt-2 max-md:text-left max-md:mt-1">
          <span className="font-english text-sm text-cyan">
            {t('Due in', '距離逾期')} {timeText}
          </span>
          {/* 延期申請送出了但學會還沒確認：歸還日還是原本那天 */}
          {receipt.extendRequest && (
            <div className="text-xs mt-1 text-yellow">
              {t(
                <>Extension requested (+<span className="font-english">{receipt.extendRequest.days}</span> days) — confirm at the SA</>,
                <>已申請延期 <span className="font-english">{receipt.extendRequest.days}</span> 天，到系學會確認後才成立</>
              )}
            </div>
          )}
          {addMs > 0 && (
            <div className="text-xs mt-1 text-yellow">
              {t('Added items to pick up · ', '新增設備待點交・剩 ')}<span className="font-english">{Math.ceil(addMs / 3_600_000)} hrs{t(' left', '')}</span>
            </div>
          )}
        </div>
      )
    } else if (status === 'overdue') {
      // Overdue: 顯示累計罰款試算（最終金額歸還時由系學會確認）
      const dates = [...receipt.rentalDates].sort()
      const endDateStr = dates[dates.length - 1]
      const penalty = overduePenalty(endDateStr, receipt.totalDeposit, closedDates, now)

      if (penalty <= 0) return null

      return (
        <div className="text-right mt-2 max-md:text-left max-md:mt-1">
          <span className="font-english text-sm text-error">
            {t('Penalty', '累計罰款')} NT$ {penalty.toLocaleString()}
          </span>
        </div>
      )
    } else if (receipt.penaltyOwed) {
      return (
        <div className="text-right mt-2 max-md:text-left max-md:mt-1">
          <span className="font-english text-sm text-error">
            {t('Fine due', '待繳罰款')} NT$ {receipt.penaltyOwed.toLocaleString()}
          </span>
        </div>
      )
    }
    return null
  }

  // 渲染收據項目
  const renderReceiptItem = (receipt: Receipt) => {
    // 顯示狀態：資料庫為準；pending 額外做逾時判定（cron 掃描前的即時顯示）
    // 已預繳押金待取件不走 24 工作時逾時判定（不會被自動取消）
    const awaitingPickup = receipt.status === 'pending' && !!receipt.depositPaidAt
    const status = awaitingPickup ? 'pending' : displayOrderStatus(receipt.status, receipt.createdAt, closedDates, now, depositEndOf(receipt))
    // 公休撞到取件時段：要改取件日，沒改取件日 19:00 後自動取消
    const pickupBlocked = status === 'pending' && !!receipt.pickupSlot && slotClosed(pickupDayOf(receipt), receipt.pickupSlot, closedDates)

    // 差額沒繳清這筆單還沒結束，不顯示「已歸還」
    const statusInfo = receipt.penaltyOwed
      ? FINE_DUE_META
      : awaitingPickup ? AWAITING_PICKUP_META : getStatusInfo(status)
    // 可延期＝租借中、未延期過、沒有還在等學會確認的申請（申請也只能乙次，2026-12-15 Bernard）、且未逾「前三天」期限
    const endDate = receipt.rentalDates[receipt.rentalDates.length - 1]
    const canExtend = status === 'in-progress' && !receipt.hasExtended && !receipt.extendRequest && isWithinExtendWindow(endDate)
    const bookingType = receipt.items.length > 0 ? receipt.items[0].bookingType : 'little'
    const bookingTypeLabel = getBookingTypeLabel(bookingType, receipt.items[0]?.category === 'equipment')
    // 可修改＝設備單（小量／大量）且待繳押金／已繳待取件／租借中（情境 3：改原單，不另開新單）
    const canModify =
      receipt.items[0]?.category === 'equipment' && bookingType !== 'mass-group' &&
      (status === 'pending' || status === 'in-progress')

    const isOpen = openOrder === receipt.rentalNumber
    const toggle = () => setOpenOrder(isOpen ? null : receipt.rentalNumber)
    // icon 操作鈕：跟著卡片文字色（反白時變黑），不可用＝30% 透明
    const iconBtnCls = `flex items-center ${TAP} ${BTN}`

    return (
      <div
        key={receipt.rentalNumber}
        className={`group rounded-2xl border-[1.5px] overflow-hidden ${
          isOpen ? 'bg-white text-black border-white' : 'border-gray-mid text-white hover:bg-white hover:text-black hover:border-white'
        }`}
      >
        {/* 摘要列：點擊展開／收合；hover 或展開時整張白底黑字。
            上下看起來一樣寬＝31（2026-12-13 Bernard，量過；壓到 24 他嫌比左右擠）：
            下照舊 24＋日期列（text-md）基線下的 7px＝31；上 22＋單號（text-xl 32px、行高 1.4）字頂上的 9px＝31，
            右邊操作區補 9px，icon 對齊單號的字；右下的提示墊 3px，中文字底對齊日期數字的底 */}
        <div onClick={toggle} className="flex justify-between gap-6 p-6 pt-[22px] cursor-pointer max-md:relative max-md:flex-col max-md:gap-3 max-md:p-4">
          {/* 左：單號 → 種類＋狀態 → 日期與押金 */}
          <div>
            <div className="font-english text-xl">{receipt.rentalNumber}</div>
            <div className="flex items-center gap-2 mt-2">
              <span className={`${CHIP} bg-gray-dark text-white`}>
                {t(bookingTypeLabel.en, bookingTypeLabel.zh)}
              </span>
              {/* 有色底 chip 黑字（同後台 StatusChip） */}
              <span
                className={`${CHIP} text-black`}
                style={{ backgroundColor: statusInfo.color }}
              >
                {t(statusInfo.en, statusInfo.zh)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-1 mt-4 text-md max-md:text-sm">
              <span className="font-english">{formatDateRange(receipt.rentalDates)}</span>
              {/* 老師名義不收押金：寫出來，外面就看得出是哪種單（2026-12-13 Bernard，原本 NT$ 0） */}
              {receipt.asTeacher
                ? <span className="text-sm">{t('No deposit (Teacher)', '免押金（老師名義）')}</span>
                : <span className="font-english">NT$ {receipt.totalDeposit.toLocaleString()}</span>}
            </div>
          </div>

          {/* 右：⋯ 操作選單＋展開 chevron；下方倒數（hover 反白時一律轉黑字）。
              操作收進 ⋯（2026-12-13 Bernard，原本一排 icon）：點了往下彈出 icon＋文字的選單（共用 Select 的 more），能用的才列——
              延期＝租借中、未延期過、今天 ≤ 歸還日前三天（isWithinExtendWindow）；修改＝設備單（空間單不開放）且待繳押金／待取件／租借中；
              取消＝還沒繳押金（已繳的要到學會退押金），紅字排最後。
              手機：全部靠左，⋯ 與 chevron 釘在卡片右上角、跟單號同一條中線（2026-12-12 Bernard）；倒數接在日期下面 */}
          <div className="flex flex-col items-end justify-between pt-[9px] max-md:contents">
            <div className="flex items-center gap-5 max-md:absolute max-md:top-5 max-md:right-4" onClick={(e) => e.stopPropagation()}>
              <Select<OrderAction>
                value=""
                more
                aria-label={t('Actions', '操作')}
                options={[
                  { value: 'receipt', icon: 'download', label: t('Download receipt', '下載收據'), disabled: printing !== null },
                  ...(canExtend ? [{ value: 'extend' as const, icon: 'more_time', label: t('Extend', '延期') }] : []),
                  ...(canModify ? [{ value: 'modify' as const, icon: 'edit', label: t('Edit order', '修改訂單') }] : []),
                  ...(pickupBlocked ? [{ value: 'pickup' as const, icon: 'event_repeat', label: t('Change pickup date', '修改取件日') }] : []),
                  ...(status === 'pending' && !receipt.depositPaidAt ? [{ value: 'cancel' as const, icon: 'cancel', label: t('Cancel order', '取消訂單'), danger: true }] : [])
                ]}
                onChange={a => {
                  if (a === 'receipt') setPrinting(receipt)
                  else if (a === 'extend') handleExtendClick(receipt)
                  else if (a === 'modify') setModifying(receipt)
                  else if (a === 'pickup') setChangingPickup(receipt)
                  else if (a === 'cancel') setCanceling(receipt)
                }}
              />
              <button
                type="button"
                onClick={toggle}
                aria-expanded={isOpen}
                aria-label={t('Details', '明細')}
                className={iconBtnCls}
              >
                <span className={`material-symbols-outlined transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}>expand_more</span>
              </button>
            </div>
            <div className={`mb-[3px] max-md:mb-0 max-md:empty:hidden ${isOpen ? '[&_*]:!text-black' : 'group-hover:[&_*]:!text-black'}`}>
              {renderCountdown(receipt, status)}
              {/* 橘字＝同上一行與「待取件」chip，前面 warning icon 標出這是要處理的特殊情況（2026-12-08 Bernard，原本 error 紅、沒 icon） */}
              {pickupBlocked && (
                <div className="flex justify-end items-start gap-1 mt-1 text-xs text-orange max-md:justify-start">
                  <span className="material-symbols-outlined flex-shrink-0" style={{ fontSize: '16px', marginTop: '1px' }} aria-hidden="true">warning</span>
                  <span className="text-right max-md:text-left">
                    {t('Your pickup slot falls on a closure. Change it, or the order will be canceled.', '取件時段遇到公休，請修改取件日，沒改會自動取消')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 展開：訂單明細（往下展開動畫） */}
        <Collapse open={isOpen}>
          <div className="mx-6 py-6 border-t border-gray-light max-md:mx-4 max-md:py-4">
            <OrderDetail receipt={receipt} />
          </div>
        </Collapse>
      </div>
    )
  }

  // 卡片上的那個狀態標籤（同 renderReceiptItem 的順序：待繳罰款 > 待取件 > 狀態，待繳費另做逾時判定）
  const statusKeyOf = (r: Receipt): StatusKey =>
    r.penaltyOwed ? 'fine' : r.status === 'pending' && r.depositPaidAt ? 'pickup'
      : displayOrderStatus(r.status, r.createdAt, closedDates, now, depositEndOf(r))
  const typeOf = (r: Receipt) => getBookingTypeLabel(r.items[0]?.bookingType, r.items[0]?.category === 'equipment')
  const typeFilters = ([['little', true], ['mass-personal', true], ['little', false], ['mass-group', false]] as const)
    .map(([ty, eq]) => getBookingTypeLabel(ty, eq))
  const q = query.trim().toLowerCase()
  // 三組篩選各看訂單的哪個值；同一組多選＝或、不同組＝且
  const facets = {
    type: { sel: types, of: (r: Receipt) => [typeOf(r).zh] },
    status: { sel: statuses, of: (r: Receipt) => [statusKeyOf(r)] },
    month: { sel: monthSel, of: (r: Receipt) => monthsTouched(r.rentalDates[0], r.rentalDates[r.rentalDates.length - 1]) }
  }
  type Facet = keyof typeof facets
  // skip＝不看那一組（算那組還有哪些選項選得到）
  const passes = (r: Receipt, skip?: Facet) =>
    (Object.keys(facets) as Facet[]).every(k => k === skip || !facets[k].sel.size || facets[k].of(r).some(v => facets[k].sel.has(v)))
    && (!q || [r.rentalNumber, formatDateRange(r.rentalDates), r.reason ?? '', ...r.items.flatMap(i => [i.name, itemName(i.id, i.name)])]
      .join(' ').toLowerCase().includes(q))
  const shown = (allReceipts ?? []).filter(r => passes(r))
  // 選得到的選項（2026-12-07 Bernard：清單裡沒有的不給點，點了也篩不出東西）＝搜尋＋其他兩組條件下，還有訂單是這個值
  const reachable = (k: Facet) => new Set((allReceipts ?? []).filter(r => passes(r, k)).flatMap(facets[k].of))
  const reach = { type: reachable('type'), status: reachable('status'), month: reachable('month') }
  const flip = (setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, k: string) =>
    setter(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })

  return (
    <div>
      {/* 上面一列：搜尋框＋篩選鈕＋使用說明（2026-12-06 Bernard：搜尋在說明左邊，桌機手機同）；捲動時 sticky 黏在頂部，黑底＋pb 蓋住捲上來的訂單卡。
          篩選鈕點了往下彈出選單（FilterMenu，2026-12-07 Bernard：同後台的下拉），第一層種類／狀態／月份，點進去勾選；有篩選時標粉點。使用說明點了開彈窗（同 Header 的 ⓘ：左邊分類、右邊內容） */}
      <div className="sticky top-0 z-10 bg-black pt-1 pb-6">
        <div className="flex items-center justify-end gap-2">
          <SearchBox value={query} onChange={setQuery} placeholder={t('Search orders', '搜尋訂單')} className="w-56 max-md:flex-1 max-md:min-w-0" />
          <FilterMenu
            aria-label={t('Filter', '篩選')}
            resetText={t('Reset', '重置')}
            onReset={() => { setTypes(new Set()); setStatuses(new Set()); setMonthSel(new Set()) }}
            groups={[
              { key: 'type', label: t('Type', '種類'), icon: 'category', selected: types, onToggle: k => flip(setTypes, k),
                options: typeFilters.map(l => ({ value: l.zh, label: t(l.en, l.zh), disabled: !reach.type.has(l.zh) })) },
              { key: 'status', label: t('Status', '狀態'), icon: 'flag', selected: statuses, onToggle: k => flip(setStatuses, k),
                options: STATUS_FILTERS.map(k => { const l = statusLabel(k); return { value: k, label: t(l.en, l.zh), disabled: !reach.status.has(k) } }) },
              // 月份 1～12 月、不分年（2026-12-07 Bernard），也多選：借用期間碰到其中一個月就列出來
              { key: 'month', label: t('Month', '月份'), icon: 'calendar_month', selected: monthSel, onToggle: m => flip(setMonthSel, m),
                options: MONTHS.map((en, i) => ({ value: String(i + 1), label: t(<>{en}</>, <><span className="font-english">{i + 1}</span>月</>), disabled: !reach.month.has(String(i + 1)) })) }
            ]}
          />
          <button
            type="button"
            onClick={e => isMobile ? guidePage.open('deposit', e.currentTarget) : setGuideTab('deposit')}
            className={`flex items-center gap-2 ml-4 max-md:ml-2 text-sm text-white whitespace-nowrap ${BTN}`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>menu_book</span>
            {t('User Guide', '使用說明')}
          </button>
        </div>
      </div>
      {isMobile
        ? <InfoPage detail={guidePage} tabs={GUIDE_TABS} title={t('User Guide', '使用說明')} />
        : <InfoDialog tabs={GUIDE_TABS} tab={guideTab} onTabChange={setGuideTab} onClose={() => setGuideTab(null)} fit />}

      {/* 所有訂單 */}
      {allReceipts === null ? null : allReceipts.length === 0 ? (
        <p className="text-gray-mid text-md">{t('No orders yet', '尚無訂單記錄')}</p>
      ) : shown.length === 0 ? (
        <p className="text-gray-mid text-md">{t('No matching orders', '沒有符合的訂單')}</p>
      ) : (
        <div className="flex flex-col gap-8">
          {shown.map(r => renderReceiptItem(r))}
        </div>
      )}

      {/* PDF 收據模板：只在下載時渲染到畫面外，供 html2canvas 擷取 */}
      {printing && (
        <div style={{ position: 'absolute', top: '-9999px', left: '-9999px' }}>
          <OrderReceipt ref={receiptRef} receipt={printing} />
        </div>
      )}

      {/* 取消訂單：先確認（危險動作，Enter 不當確認） */}
      <ConfirmDialog
        isOpen={canceling !== null}
        title="取消訂單"
        titleEn="Cancel order"
        message={`確定取消訂單 ${canceling?.rentalNumber ?? ''}？保留的設備／空間會馬上釋放給其他人借，取消後無法復原，要借請重新下單。`}
        messageEn={`Cancel order ${canceling?.rentalNumber ?? ''}? The reserved items will be released to others right away. This can’t be undone — you’ll need to book again.`}
        confirmText="Cancel order"
        confirmTextZh="取消訂單"
        cancelText="Keep order"
        cancelTextZh="不取消"
        variant="danger"
        confirmDisabled={cancelBusy}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setCanceling(null)}
      />
      {toastElement}

      {changingPickup && (
        <ChangePickupDialog
          rentalNumber={changingPickup.rentalNumber}
          startDate={changingPickup.rentalDates[0]}
          onConfirm={handleConfirmPickup}
          onCancel={() => setChangingPickup(null)}
        />
      )}

      {/* 修改訂單對話框（情境 3） */}
      {modifying && (
        <ModifyOrderDialog
          rentalNumber={modifying.rentalNumber}
          startDate={modifying.rentalDates[0]}
          endDate={modifying.rentalDates[modifying.rentalDates.length - 1]}
          isMass={modifying.items[0]?.bookingType === 'mass-personal'}
          picked={modifying.status === 'in-progress'}
          depositPaid={modifying.status !== 'pending' || !!modifying.depositPaidAt}
          lines={toModifyLines(modifying)}
          onConfirm={handleConfirmModify}
          onCancel={() => setModifying(null)}
        />
      )}

      {/* 延期對話框 */}
      {extendingReceipt && (
        <ExtendDialog
          isOpen={isExtendDialogOpen}
          orderNumber={extendingReceipt.rentalNumber}
          typeLabel={typeOf(extendingReceipt)}
          currentEndDate={extendingReceipt.rentalDates[extendingReceipt.rentalDates.length - 1]}
          onConfirm={handleConfirmExtend}
          onCancel={handleCancelExtend}
        />
      )}
    </div>
  )
}

// 遮蓋部分內容顯示（Airbnb 式）：手機保留前 4 後 3；Email 保留 local 前 2 + 完整網域
const maskPhone = (p: string): string =>
  p.length < 7 ? p : `${p.slice(0, 4)}${'*'.repeat(p.length - 7)}${p.slice(-3)}`

const maskEmail = (e: string): string => {
  const [local, domain] = e.split('@')
  if (!domain) return e
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(3, local.length - 2))}@${domain}`
}

// 上次算好的帳號狀態（依學號）：從通知頁回來 ProfilePage 會重新掛載，沒有這份會先畫「好寶寶」、抓完才變成第 N 級＝閃一下（2026-12-12 Bernard）。
// 訂單頁抓到訂單時也算一份，從訂單切到「我的」直接畫
let lastStatus: { id?: string; worstOverdueDays: number; owed: number } | null = null
const accountStatus = (id: string | undefined, orders: OrderRow[], closed: ReadonlySet<string>) => {
  const days = orders.filter(o => o.status === 'overdue').map(o => overdueBusinessDays(o.end_date, closed))
  return lastStatus = { id, worstOverdueDays: days.length ? Math.max(...days) : 0, owed: orders.reduce((s, o) => s + penaltyOwed(o), 0) }
}

// 個人資料區塊。part（手機用，不給＝桌機，全部都畫）：'status'＝只有帳號狀態（「我的」那一頁，置中）、'fields'＝只有資料欄位（個人資料內頁）、
// 'none'＝都不畫（語言、其他連結的內頁）。用 hidden 藏、一直掛著：進內頁再回來不會重抓訂單、帳號狀態不會閃一下
const ProfileDataSection: React.FC<{ part?: 'status' | 'fields' | 'none' }> = ({ part }) => {
  const t = useT()
  const { currentUser, updateUser } = useAuth()
  // 手機直接讀登入資料：存了就寫回去（updateUser），切到訂單分頁再回來、重新整理都還在
  const phone = currentUser?.phone || ''
  const [editMode, setEditMode] = useState<'password' | 'phone' | null>(null)
  const [showEmail, setShowEmail] = useState(false) // Email 預設遮著，旁邊眼睛點了看完整的（同密碼欄的顯示／隱藏）
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  // 當前最嚴重逾期單的營業日天數（第 1-6 級標籤即時計算，不入庫）
  const cached = lastStatus?.id === currentUser?.studentId ? lastStatus : null
  const [worstOverdueDays, setWorstOverdueDays] = useState(cached?.worstOverdueDays ?? 0)
  const [owed, setOwed] = useState(cached?.owed ?? 0) // 待繳罰款合計（押金抵完還差的）

  useEffect(() => {
    Promise.all([fetchMyOrders(), fetchClosedDates()])
      .then(([orders, closed]) => {
        const s = accountStatus(currentUser?.studentId, orders, closed)
        setWorstOverdueDays(s.worstOverdueDays)
        setOwed(s.owed)
      })
      .catch(() => {}) // 讀取失敗維持第 1 級顯示，停權仍由 accountLevel 判定
  }, [])

  // 停權：account_level = 5（useSuspension 即時查，不依賴登入快照）；
  // 或即時算已滿 6 天（cron 每小時掃，補上空窗）
  const suspendedByLevel = useSuspension()
  const isSuspended = suspendedByLevel || worstOverdueDays >= SUSPENSION_OVERDUE_DAYS
  const tier = Math.min(worstOverdueDays + 1, 6) // 第 1 級 = 無逾期
  // 逾期等級的顏色（2026-12-12 Bernard）：第 2–3 級黃、4–6 級橘，紅色只給停權
  const tierColor = tier >= 4 ? 'var(--color-orange)' : 'var(--color-yellow)'
  // 狀態卡片右邊的大 icon（2026-12-04 Bernard）：停權 dangerous 紅、逾期 warning＝等級的顏色（2026-12-12 Bernard：同一張卡片一個顏色）、
  // 待繳罰款 warning 橘、正常 check_circle 綠
  const [statusIcon, statusColor] = isSuspended ? ['dangerous', 'var(--color-error)']
    : worstOverdueDays > 0 ? ['warning', tierColor]
    : owed > 0 ? ['warning', 'var(--color-orange)']
    : ['check_circle', 'var(--color-green)']

  // 對話框確認 → 寫入 Supabase（密碼：重新驗證後更新；手機：RPC 只改本人 phone）
  const handleEditConfirm = async (value: string, currentPassword?: string) => {
    if (editMode === 'password') {
      const result = await changePassword(currentUser?.email || '', currentPassword || '', value)
      if (!result.ok) {
        return { ok: false, wrongCurrent: result.wrongCurrent }
      }
      setToastMessage(t('Password updated', '密碼已更新'))
    } else if (editMode === 'phone') {
      const result = await updateMyPhone(value)
      if (!result.ok) return { ok: false }
      updateUser({ phone: value })
      setToastMessage(t('Phone number updated', '手機號碼已更新'))
    }
    setEditMode(null)
    return { ok: true }
  }


  return (
    <div className="md:w-4/5">
      {/* 帳號狀態區塊（英上中下）：停權＞逾期警示（第 2-6 級）＞正常（第 1 級） */}
      {/* 標題與說明之間 16px（gap，不在標題上寫 mb）。
          彈窗那種卡片（gray-darker 底、1.5px 框、16px 圓角、內距 24px），右邊一個大 icon，下面不畫分隔線、隔 40px＝欄位每排的間距（2026-12-04 Bernard）。
          手機同一張卡片（2026-12-06 Bernard，原本置中、沒卡片和 icon），內距 20、icon 間距 16（正常狀態的說明 375 寬才放得下一行）；下面隔 12px＋選單列自己的 12px＝24px 到第一行字；上面多 16＝離 Header 的 icon 40px（2026-12-30 Bernard） */}
      <div className={`account-status-section items-center gap-6 p-6 mb-10 max-md:gap-4 max-md:p-5 max-md:mt-4 max-md:mb-3 bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl ${part && part !== 'status' ? 'hidden' : 'flex'}`}>
      <div className="flex-1 min-w-0 flex flex-col gap-4">
        {isSuspended ? (
          <>
            <div>
              <p className="text-white text-md">
                {t(
                  <>Your account is <span style={{ color: 'var(--color-error)', fontWeight: 600 }}>Suspended</span></>,
                  <>您的帳號<span style={{ color: 'var(--color-error)', fontWeight: 600 }}>已停權</span></>
                )}
              </p>
            </div>
            <div>
              <p className="text-gray-light text-xs">{t('An order was overdue for 6 business days (incomplete return). You can no longer place bookings — please contact the student association.', '有訂單逾期滿 6 個營業日（未完成清潔歸還），已無法送出預約，請儘速聯絡系學會處理歸還與罰款事宜')}</p>
            </div>
          </>
        ) : worstOverdueDays > 0 ? (
          <>
            <div>
              <p className="text-white text-md">
                {t(
                  <>Account status <span style={{ color: tierColor, fontWeight: 600 }}>Level <span className="font-english">{tier}</span></span></>,
                  <>帳號狀態<span style={{ color: tierColor, fontWeight: 600 }}>第 <span className="font-english">{tier}</span> 級</span></>
                )}
              </p>
            </div>
            <div>
              <p className="text-gray-light text-xs">
                {t(
                  `You have an order overdue for ${worstOverdueDays} business day${worstOverdueDays > 1 ? 's' : ''}. At 6 days your account will be suspended — please return it as soon as possible.`,
                  `您有訂單已逾期 ${worstOverdueDays} 個營業日，滿 6 天帳號將停權，請儘速歸還`
                )}
              </p>
            </div>
          </>
        ) : owed > 0 ? (
          <>
            <div>
              <p className="text-white text-md">
                {t(
                  <>You have an unpaid fine of <span className="font-english" style={{ color: 'var(--color-pink)', fontWeight: 600 }}>NT$ {owed.toLocaleString()}</span></>,
                  <>您有待繳罰款 <span className="font-english" style={{ color: 'var(--color-pink)', fontWeight: 600 }}>NT$ {owed.toLocaleString()}</span></>
                )}
              </p>
            </div>
            <div>
              <p className="text-gray-light text-xs">{t('Please pay it at the student association. You cannot place new bookings until it is cleared.', '請至系學會繳清，繳清前無法送出預約')}</p>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-white text-md">
                {t(
                  <>You're in <span style={{ color: 'var(--color-green)', fontWeight: 600 }}>Good Standing</span></>,
                  <>您是個守規矩的<span style={{ color: 'var(--color-green)', fontWeight: 600 }}>好寶寶</span></>
                )}
              </p>
            </div>
            <div>
              <p className="text-gray-light text-xs">{t('You return your rentals right on time, with no overdue records.', '您非常準時地歸還租借，沒有任何逾期記錄')}</p>
            </div>
          </>
        )}
      </div>
        <span className="material-symbols-outlined shrink-0" style={{ fontSize: '48px', color: statusColor }} aria-hidden="true">{statusIcon}</span>
      </div>

      {/* 個人資料欄位；lg 以下一欄一個、每一項之間都是 24px（2026-12-18：原本 md 以下才這樣，1024 以下兩欄中間 96px，Email 擠到從中間斷行） */}
      <div className={`space-y-10 max-lg:space-y-6 ${part && part !== 'fields' ? 'hidden' : ''}`}>
        {/* 第一行：姓名和班級 */}
        <div className="grid grid-cols-2 gap-24 max-lg:grid-cols-1 max-lg:gap-6">
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Name', '姓名')}</label>
            <p className="font-chinese text-white text-sm">{currentUser?.name || '阿志'}</p>
          </div>
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Class', '班級')}</label>
            <p className="font-chinese text-white text-sm">
              {/* 班級以學生資料為準（grade＋class_name，同後台會員管理；Google 首次登入由學號給初值） */}
              {classLabel(currentUser?.year, currentUser?.className) || '—'}
            </p>
          </div>
        </div>

        {/* 第二行：帳號和密碼 */}
        <div className="grid grid-cols-2 gap-24 max-lg:grid-cols-1 max-lg:gap-6">
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Student ID', '學號')}</label>
            <p className="font-english text-white text-sm">{currentUser?.studentId || 'A111144001'}</p>
          </div>
          {currentUser?.provider === 'google' ? (
            // Google 帳號沒有密碼：顯示登入方式，不能改
            <div>
              <label className="text-gray-light text-xs block mb-2">{t('Sign-in', '登入方式')}</label>
              <p className="font-english text-white text-sm">Google</p>
            </div>
          ) : (
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Password', '密碼')}</label>
            <div className="flex items-center gap-3">
              {/* 密碼僅存雜湊，無法顯示明文；此處固定遮罩，變更走右側編輯 */}
              <span className="font-english text-white text-sm flex-1">••••••••</span>
              <button
                onClick={() => setEditMode('password')}
                className={`text-white flex items-center ${TAP} ${BTN}`}
                aria-label={t('Change password', '修改密碼')}
                title={t('Change password', '修改密碼')}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>edit</span>
              </button>
            </div>
          </div>
          )}
        </div>

        {/* 第三行：手機號碼和Email */}
        <div className="grid grid-cols-2 gap-24 max-lg:grid-cols-1 max-lg:gap-6">
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Phone', '手機號碼')}</label>
            <div className="flex items-center gap-3">
              <p className="font-english text-white text-sm flex-1">
                {phone ? maskPhone(phone) : t('Not set', '未設定')}
              </p>
              <button
                onClick={() => setEditMode('phone')}
                className={`text-white flex items-center ${TAP} ${BTN}`}
                aria-label={phone ? t('Edit phone', '修改手機號碼') : t('Add phone', '設定手機號碼')}
                title={phone ? t('Edit phone', '修改手機號碼') : t('Add phone', '設定手機號碼')}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>edit</span>
              </button>
            </div>
          </div>
          <div>
            <label className="text-gray-light text-xs block mb-2">{t('Email', '電子郵件')}</label>
            {/* 排法同手機號碼那一欄（右邊一顆 icon 鈕）；眼睛＝顯示／隱藏完整的 Email，圖示同登入頁密碼欄 */}
            <div className="flex items-center gap-3">
              <p className="font-english text-white text-sm flex-1 min-w-0 break-all">
                {(e => showEmail ? e : maskEmail(e))((currentUser?.email || `${currentUser?.studentId}@gm2.usc.edu.tw`).toLowerCase())}
              </p>
              <button
                onClick={() => setShowEmail(v => !v)}
                className={`text-white flex items-center ${TAP} ${BTN}`}
                aria-label={showEmail ? t('Hide email', '隱藏電子郵件') : t('Show email', '顯示電子郵件')}
                aria-pressed={showEmail}
                title={showEmail ? t('Hide email', '隱藏電子郵件') : t('Show email', '顯示電子郵件')}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{showEmail ? 'visibility_off' : 'visibility'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 修改密碼／手機對話框 + 通知 */}
      <EditProfileDialog
        isOpen={editMode !== null}
        mode={editMode ?? 'password'}
        currentPhone={phone}
        onConfirm={handleEditConfirm}
        onCancel={() => setEditMode(null)}
      />
      {toastMessage && <Toast message={toastMessage} onClose={() => setToastMessage(null)} />}
    </div>
  )
}

export default ProfilePage
