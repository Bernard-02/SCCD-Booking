/**
 * 設備列表組件
 * 以列表形式顯示設備：容器夠寬是表格（一列直接選數量、加入清單）；
 * 容器窄（card: 變體，手機）是卡片——只列狀態、圖片、名稱、分類、押金、總數量，
 * 右邊的加入鈕直接加 1 件；點列的其他地方＝整頁從右邊推進來的明細，在那裡看其餘欄位、選數量再加入（2026-12-29 Bernard）。
 */

import { BTN, STEP_BOX, TAP, TIP, TIP_HIDDEN } from '@/components/common/btn'
import StepIcon from '@/components/common/StepIcon'
import Collapse from '../common/Collapse'
import DetailPage, { useDetailPage } from '../common/DetailPage'
import ImageLightbox from '../common/ImageLightbox'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { cartGroupKey, EQUIPMENT_CATEGORIES, type CartItem, type Equipment } from '../../types/equipment'
import { calcBundles, SHIFT_RE, shiftBaseName, type Bundle } from '../../utils/bundleUtils'
import ConfirmDialog from '../common/ConfirmDialog'
import { useBookmarkStore } from '../../stores/bookmarkStore'
import { useCart, loginPath, takePendingSelection } from '../../hooks/useCart'
import { useDateSelection } from '../../contexts/DateSelectionContext'
import { useAuth } from '../../contexts/AuthContext'
import { useEquipmentData, useItemName, loadEquipmentData } from '../../services/equipmentService'
import { useEquipmentStock } from '../../hooks/useEquipmentStock'
import { fetchClosedDates } from '../../services/ordersService'
import { toDateKey, rescheduleCategory, reservedFor, readCart } from '../cart/cartHelpers'
import { contiguousRuns, dayKeysBetween, fromDateKey, shiftClosed, shiftPassed } from '../../utils/timeUtils'
import PartialDialog from '../common/PartialDialog'
import ShiftDialog, { type Shift, type SlotState } from './ShiftDialog'
import Toast from '../common/Toast'
import { useT } from '../../stores/langStore'
import { useStaggerOnce } from '../../hooks/useStaggerOnce'

// 分時段設備的名稱結尾：「雷切機（午班）」「雷切機（晚班）」＝bundleUtils.SHIFT_RE（卡片名稱用 bundleUtils.shiftBaseName 去掉結尾，英文的 (Noon)／(Evening) 也去掉）

interface EquipmentGridProps {
  selectedCategory: string
  statusFilters: Set<'available' | 'unavailable' | 'partial'>
  search?: string // 搜尋名稱（中、英文都比對）
  bundleMode?: boolean // true＝只列組合、false＝只列單個設備（設備頁左欄的開關，2026-12-03 Bernard）
}

const EquipmentGrid: React.FC<EquipmentGridProps> = ({ selectedCategory, statusFilters, search = '', bundleMode = false }) => {
  const t = useT()
  const itemName = useItemName()
  // 第一次出現才一列一列浮上來；清單／現況切回來（這個元件會重新掛上）不重播（2026-12-18 Bernard）
  const [staggerCls, staggerEvents] = useStaggerOnce('equipment-list')
  // 數量允許暫存空字串：使用者可先清空再輸入，失焦時若無有效值會回到 1
  // 訪客被導去登入前的選取（數量），回來後還原；add＝當時按加入清單的那一列（設備或組合），登入回來自動加進去
  const [pending] = useState(() => takePendingSelection<{ quantities: Record<string, number | ''>; add?: string }>('equipment'))
  const autoAdd = useRef(pending?.add)
  const [quantities, setQuantities] = useState<Record<string, number | ''>>(() => pending?.quantities ?? {})
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastType, setToastType] = useState<'success' | 'error'>('success')
  const [availabilityAnchor, setAvailabilityAnchor] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (!availabilityAnchor) return
    const dismiss = () => setAvailabilityAnchor(null)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [availabilityAnchor])

  // 統一 toast 入口：錯誤紅底、成功白底
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(message)
    setToastType(type)
  }
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null)

  // 使用認證 hook
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()

  // 卡片模式的明細頁。收起來時：數量回到 1（卡片上看不到數量，直接加入時才不會多加），疊在上面的視窗一起關（手機返回手勢）
  const detail = useDetailPage(id => {
    setQuantities(prev => ({ ...prev, [id]: 1 }))
    setBundleOffer(null)
    setPartialItem(null)
    setShiftItem(null)
  })

  // 使用 bookmark store
  const bookmarkStore = useBookmarkStore()

  // 使用購物車 hook
  const {
    cart,
    addToCart,
    getCartQuantity,
    checkLittleBookingLimit,
    isSuspended,
    bundles
  } = useCart()

  // 使用日期選擇 hook
  const { getCurrentEquipmentDates, setEquipmentDates } = useDateSelection()

  // 獲取當前模式的日期
  const equipmentDates = getCurrentEquipmentDates()

  // 檢查是否已選擇日期
  const hasSelectedDates = equipmentDates.startDate !== null && equipmentDates.endDate !== null

  const startKey = equipmentDates.startDate ? toDateKey(equipmentDates.startDate) : null
  const endKey = equipmentDates.endDate ? toDateKey(equipmentDates.endDate) : null
  const { data: stock, refresh, failed: stockFailed, loading } = useEquipmentStock(startKey, endKey)
  const reservedMap = stock?.reserved ?? {}
  const dailyMap = stock?.daily ?? null
  const [checking, setChecking] = useState(false)
  const checkingRef = useRef(false)
  const blocked = stockFailed || loading || checking
  const failureText = t('Stock unavailable. Refresh the page or retry.', '無法讀取庫存，請重新整理頁面或重試。')
  // 正在開選段 popup 的設備
  const [partialItem, setPartialItem] = useState<Equipment | null>(null)
  // 正在開選時段 popup 的分時段設備（午班那個，卡片的代表）
  const [shiftItem, setShiftItem] = useState<Equipment | null>(null)
  // 分時段的設備（雷切機）只能在營業時間用：那一班沒開的日子（週六日、公休整天、只休那一班）借不到——
  // 選時段的視窗裡那一格不能點（slotState）；送單時 server 再擋一次（submit_orders）。
  // 沒成對的分時段設備（只有午班或只有晚班）沒有選時段的視窗，照一般設備整段借，沒開的日子當成那天被借走
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => { void fetchClosedDates().then(setClosed) }, [])
  const shiftOff = (id: string, day: string): boolean => {
    const m = equipmentData[id]?.name.match(SHIFT_RE)
    return !!m && shiftClosed(day, m[1] === '午班' ? 'noon' : 'evening', closed)
  }

  // 可借數量 = 在庫 − 該時段生效訂單佔用 − 購物車內已加入數量
  const remainingStock = (id: string, releaseHolds: boolean): number => {
    if (rangeDays.some(d => shiftOff(id, d))) return 0
    const stock = equipmentData[id]?.originalQuantity ?? 0
    const { reserved = 0, onHold = 0 } = reservedMap[id] ?? {}
    return Math.max(0, stock - reserved + (releaseHolds ? onHold : 0) - getCartQuantity(id))
  }
  const getAvailableQuantity = (id: string) => remainingStock(id, false)
  const afterRelease = (id: string) => remainingStock(id, true)

  // 區間內每一天的 key；逐日可借量＝在庫 − 當天佔用 − 購物車內已加入（部分時段可借用）
  const rangeDays = useMemo(() => (startKey && endKey ? dayKeysBetween(fromDateKey(startKey), fromDateKey(endKey)) : []), [startKey, endKey])
  const dayAvail = (id: string, day: string): number =>
    shiftOff(id, day) ? 0 : Math.max(0, (equipmentData[id]?.originalQuantity ?? 0) - (dailyMap?.[id]?.[day] ?? 0) - getCartQuantity(id))
  // 區間內「最好的一天」可借量：有逐日資料時當數量上限（借得到部分時段）；沒有就同整段可借量
  const getMaxDayAvailable = (id: string): number =>
    dailyMap && rangeDays.length ? Math.max(...rangeDays.map(d => dayAvail(id, d))) : getAvailableQuantity(id)

  // 使用 state 來存儲 bookmarked IDs，避免每次渲染都創建新 Set
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set())

  // 初始化和監聽 bookmark 變化
  useEffect(() => {
    // 初始載入
    setBookmarkedIds(new Set(bookmarkStore.getAllBookmarks()))

    // 監聽變化
    const handleBookmarkUpdate = () => {
      setBookmarkedIds(new Set(bookmarkStore.getAllBookmarks()))
    }
    window.addEventListener('bookmarkUpdated', handleBookmarkUpdate)
    return () => window.removeEventListener('bookmarkUpdated', handleBookmarkUpdate)
  }, [])

  // 設備數據（來自 Supabase，模組層快取）
  const equipmentData = useEquipmentData()

  const equipment = useMemo(() => Object.values(equipmentData), [equipmentData])

  // ---- 分時段的設備（雷切機：只能在營業時間用，借午班、晚班或兩班都借；2026-11-14 學會）----
  // 後台建兩個設備「XX（午班）」「XX（晚班）」，庫存與佔用各算各的（同一天午班、晚班可以不同人借）；
  // 型錄把這兩個併成一張卡片，按加入清單開選時段的視窗（ShiftDialog，Bernard 2026-11-14 定）：一天一列選午班／晚班，可以跨天。
  // 清單與訂單裡還是兩個品項（名稱直接寫午班／晚班），各自帶 days＝借的那幾天，只佔那幾天（order_items.days）。
  // 兩班都有借＝一組，押金一份、算 1 件：這個組合是內建的，不用在後台建——
  // useCart 的 bundles（loadBundles）已經接上 bundleUtils.shiftPairBundles，server 的 equipment_bundle_calc 同規則。
  // ponytail: 靠名稱結尾認時段。之後有別的分法（三班、依小時）或第二種分時段設備再改成設備欄位
  // ponytail: 一次借 1 台（雷切機每班只有 1 台）；有第二台、要一次借兩台再開放數量
  const shiftGroups = useMemo(() => {
    const byBase: Record<string, { noon?: Equipment; evening?: Equipment }> = {}
    equipment.forEach(e => {
      const m = e.name.match(SHIFT_RE)
      if (m) (byBase[e.name.replace(SHIFT_RE, '')] ??= {})[m[1] === '午班' ? 'noon' : 'evening'] = e
    })
    // key＝午班那個設備的 id（卡片用它當代表）
    const groups: Record<string, { evening: Equipment; both: Bundle }> = {}
    Object.entries(byBase).forEach(([base, { noon, evening }]) => {
      if (!noon || !evening) return
      const pair = [noon.id, evening.id]
      groups[noon.id] = {
        evening,
        // 找不到＝組合還在載入：先用同樣內容的頂著
        both: bundles.find(b => b.items.length === 2 && b.items.every(c => c.quantity === 1 && pair.includes(c.equipmentId))) ?? {
          id: `shift:${noon.id}`, name: `${base}（午班＋晚班）`, deposit: Math.max(noon.deposit, evening.deposit),
          items: pair.map(equipmentId => ({ equipmentId, quantity: 1 }))
        }
      }
    })
    return groups
  }, [equipment, bundles])
  // ---- 組合自己一列（2026-11-15 Bernard 定：單個、組合分開借）----
  // 後台建的組合各自一列（排在單件前面），數量＝組數、押金以組計；單件那幾列沒有「整組」可選，
  // 只在單個加入組合內的設備時跳「要整組借嗎？」。列的 id＝組合 id，分類與（沒上傳圖片時的）圖片借第一個零件的。
  // 零件有下架的不列；分時段的那一對（雷切機午班＋晚班）已經併成一張卡片，也不列
  const bundleRows = useMemo<Equipment[]>(() => bundles
    .filter(b => b.items.length > 0 && b.items.every(c => equipmentData[c.equipmentId] && !SHIFT_RE.test(equipmentData[c.equipmentId].name)))
    .map(b => {
      const first = equipmentData[b.items[0].equipmentId]
      const sets = Math.min(...b.items.map(c => Math.floor(equipmentData[c.equipmentId].originalQuantity / c.quantity)))
      return { ...first, id: b.id, name: b.name, deposit: b.deposit, mainImage: b.image ?? first.mainImage, originalQuantity: sets }
    }), [bundles, equipmentData])
  // 這一列是組合的話＝那個組合（設備那幾列回 undefined）
  const rowBundle = (id: string) => bundles.find(b => b.id === id)

  // 分時段卡片的每一格（班 × 天）：休息＝那一班那天沒開；已過＝今天那一班已經結束（只能借之後的，Bernard 2026-11-14）；
  // 已借出＝那天沒有剩（看逐日佔用，沒有逐日資料退回整段）。不扣清單裡自己選的：再開一次視窗是改選，確認時整個換掉
  const slotState = (id: string, day: string): SlotState =>
    shiftOff(id, day) ? 'closed'
      : shiftPassed(day, SHIFT_RE.exec(equipmentData[id]?.name ?? '')?.[1] === '午班' ? 'noon' : 'evening') ? 'past'
      : (equipmentData[id]?.originalQuantity ?? 0) - (dailyMap ? dailyMap[id]?.[day] ?? 0 : reservedMap[id]?.reserved ?? 0) > 0 ? 'free' : 'taken'
  // 分時段卡片的狀態：還能借的格子（有開、還沒過）都借得到＝綠、只剩一部分＝橘、一格都借不到＝粉
  const shiftStatus = (noonId: string): 'available' | 'partial' | 'unavailable' => {
    const open = rangeDays.flatMap(d => [noonId, shiftGroups[noonId].evening.id].map(id => slotState(id, d))).filter(s => s === 'free' || s === 'taken')
    const free = open.filter(s => s === 'free').length
    return !rangeDays.length || (free > 0 && free === open.length) ? 'available' : free > 0 ? 'partial' : 'unavailable'
  }

  // 切換書籤
  const toggleBookmark = (id: string, itemName: string) => {
    // 使用 AuthContext 檢查登入狀態
    if (!isAuthenticated) {
      showToast(t('Please log in to use bookmarks.', '請先登入以使用收藏功能'), 'error')
      return
    }

    // 切換收藏狀態
    const wasBookmarked = bookmarkStore.isBookmarked(id)
    bookmarkStore.toggleBookmark(id)

    // 顯示通知
    if (!wasBookmarked) {
      showToast(t(`Bookmarked ${itemName}`, `${itemName} 已加入收藏`))
    } else {
      showToast(t(`Removed ${itemName} from bookmarks`, `${itemName} 已移除收藏`))
    }
  }

  // 增加數量
  const incrementQuantity = (item: Equipment) => {
    const { id } = item
    const availableQty = getMaxQuantity(id)
    if (exceedsLightLimit(item, (quantities[id] || 1) + 1)) { showToast(lightLimitText, 'error'); return }
    setQuantities(prev => ({
      ...prev,
      [id]: Math.min((prev[id] || 1) + 1, availableQty)
    }))
  }

  // 減少數量
  const decrementQuantity = (id: string) => {
    setQuantities(prev => ({
      ...prev,
      [id]: Math.max((prev[id] || 1) - 1, 1)
    }))
  }

  // 直接輸入數量
  const handleQuantityChange = (item: Equipment, value: string) => {
    const { id } = item
    const availableQty = getMaxQuantity(id)
    const numValue = parseInt(value, 10)
    if (!isNaN(numValue) && numValue >= 1 && numValue <= availableQty) {
      if (exceedsLightLimit(item, numValue)) { showToast(lightLimitText, 'error'); return }
      setQuantities(prev => ({
        ...prev,
        [id]: numValue
      }))
    } else if (value === '') {
      // 清空輸入：暫存空字串，讓使用者直接填入想要的數字
      setQuantities(prev => ({
        ...prev,
        [id]: ''
      }))
    }
  }

  // 失焦時若沒有有效數字，自動回到 1
  const handleQuantityBlur = (id: string) => {
    setQuantities(prev => {
      const current = prev[id]
      if (typeof current === 'number' && current >= 1) return prev
      return { ...prev, [id]: 1 }
    })
  }

  // 以目前選的日期與類型組成購物車項目
  const toCartItem = (eq: Equipment, quantity: number): CartItem => ({
    id: eq.id,
    name: eq.name,
    category: 'equipment',
    deposit: eq.deposit,
    image: eq.mainImage,
    quantity,
    startDate: toDateKey(equipmentDates.startDate!),
    endDate: toDateKey(equipmentDates.endDate!),
    bookingType: equipmentDates.bookingType
  })

  // ---- 設備組合 ----
  // 組合那一列（bundleRows，宣告在上面篩選邏輯之前）數量＝要再加幾組，系統自動配好零件
  // 單個加入組合內的設備、加入後還湊不成組時，彈窗問要不要整組借
  // stock＝還借得到幾組，maxSets＝再加上小量 9 件的上限；sets＝''：組數清空、正在打字；open＝組合卡片展開零件
  const [bundleOffer, setBundleOffer] = useState<{ item: Equipment; quantity: number; bundle: Bundle; sets: number | ''; maxSets: number; stock: number; open?: boolean } | null>(null)
  // 組合模式表格「內容」那一欄的 ⓘ：點了看一組有哪些零件（2026-12-04 Bernard：原本列在名稱下面）
  const [partsBundle, setPartsBundle] = useState<Bundle | null>(null)
  // 表格欄寬：組合模式在名稱後面多一欄「內容」，40px 同收藏欄（再寬名稱欄在 1280 的桌機會被擠到斷行）。
  // 容器 820～940（視窗大約 1090～1240）收緊：縮圖 64（同卡片）、數字欄照表頭字寬、數量鈕間距 8、欄距 12——
  // 原本 940 以下就切成卡片，1123 寬的視窗看不到表頭（2026-12-18 Bernard）；組合模式「內容」欄 48（英文 Contents 才不會貼著 Total Qty），820 時名稱欄還有 114
  const tableCols = bundleMode
    ? 'grid-cols-[6px_40px_80px_1fr_40px_80px_80px_90px_100px_120px_60px] @min-[820px]:@max-[940px]:grid-cols-[6px_40px_64px_1fr_48px_64px_64px_84px_84px_88px_44px]'
    : 'grid-cols-[6px_40px_80px_1fr_80px_80px_90px_100px_120px_60px] @min-[820px]:@max-[940px]:grid-cols-[6px_40px_64px_1fr_64px_64px_84px_84px_88px_44px]'

  // 本張設備單（同時段）的購物車品項
  const groupItems = (): CartItem[] => {
    if (!hasSelectedDates) return []
    const key = cartGroupKey({ category: 'equipment', startDate: toDateKey(equipmentDates.startDate!), endDate: toDateKey(equipmentDates.endDate!) })
    return cart.filter(i => cartGroupKey(i) === key)
  }
  const inGroup = (id: string): number => groupItems().filter(i => i.id === id).reduce((s, i) => s + i.quantity, 0)

  // 某組合：清單已湊成幾組（current）、還能再加幾組（extra）。
  // 可用零件＝單件（沒被湊進任何組合）＋本組合已用的＋還可借；被其他組合用掉的不算——
  // 卡在共用零件時回傳 blockedBy（例：腳架已用在木桌組 → 大桌組只能二選一）
  // avail 可換成「某一天」的可借量（部分時段：零件逐日夠不夠，哪天缺哪個零件那天就湊不成）
  const bundleRoom = (bundle: Bundle, avail: (id: string) => number = getAvailableQuantity) => {
    const calc = calcBundles(groupItems(), bundles)
    const current = calc.sets.find(s => s.bundle.id === bundle.id)?.count ?? 0
    const free = (id: string, q: number) => (calc.left[id] ?? 0) + current * q + avail(id)
    const fits = (c: Bundle['items'][number]) => (equipmentData[c.equipmentId] ? Math.floor(free(c.equipmentId, c.quantity) / c.quantity) : 0)
    const extra = Math.max(0, Math.min(...bundle.items.map(fits)) - current)
    const blockedBy = extra > 0 ? [] : bundle.items.flatMap(c => {
      const others = calc.sets.filter(s => s.bundle.id !== bundle.id && s.bundle.items.some(x => x.equipmentId === c.equipmentId))
      // 只看庫存其實夠（含其他組合用掉的），是被其他組合佔走才不夠
      const enoughIgnoringOthers = Math.floor((inGroup(c.equipmentId) + avail(c.equipmentId)) / c.quantity) > current
      return others.length > 0 && fits(c) <= current && enoughIgnoringOthers
        ? [{ part: itemName(c.equipmentId, equipmentData[c.equipmentId].name), others: others.map(s => itemName(s.bundle.id, s.bundle.name)) }]
        : []
    })
    return { current, extra, blockedBy }
  }

  // 補到 target 組：每個零件補到 target × 一組數量（本組合已用的＋單件可湊的不重複加）
  const topUpItems = (bundle: Bundle, target: number): CartItem[] => {
    const calc = calcBundles(groupItems(), bundles)
    const current = calc.sets.find(s => s.bundle.id === bundle.id)?.count ?? 0
    return bundle.items
      .map(c => toCartItem(equipmentData[c.equipmentId], target * c.quantity - current * c.quantity - (calc.left[c.equipmentId] ?? 0)))
      .filter(i => i.quantity > 0)
  }

  // 整組加不進去的原因（二選一或單純庫存不足）
  const bundleShortReason = (bundle: Bundle, room: ReturnType<typeof bundleRoom>) =>
    room.blockedBy.length > 0
      ? t(
          `"${room.blockedBy[0].part}" is already used by "${room.blockedBy[0].others.join('", "')}" in your list, and there isn’t enough stock for "${itemName(bundle.id, bundle.name)}" too. Please choose one of the two sets.`,
          `「${room.blockedBy[0].part}」已用在清單裡的「${room.blockedBy[0].others.join('、')}」，庫存不夠再借「${itemName(bundle.id, bundle.name)}」，只能二選一`
        )
      : t(
          `Not enough stock — you can add up to ${room.extra} more "${itemName(bundle.id, bundle.name)}" set(s).`,
          `庫存不足，「${itemName(bundle.id, bundle.name)}」目前最多還能加 ${room.extra} 組`
        )

  // 該設備可選的組合（零件都在架上才列）
  const bundlesOf = (id: string) =>
    bundles.filter(b => b.items.some(c => c.equipmentId === id) && b.items.every(c => equipmentData[c.equipmentId]))

  // 某組合在某一天還能加幾組（部分時段）
  const bundleRoomOn = (bundle: Bundle, day: string) => bundleRoom(bundle, id => dayAvail(id, day))
  // 這一列（單件或整組）在區間內哪幾天夠卡片上填的數量
  const okDaysFor = (itemId: string, q = quantities[itemId] || 1): string[] => {
    const b = rowBundle(itemId)
    return rangeDays.filter(d => (b ? bundleRoomOn(b, d).extra : dayAvail(itemId, d)) >= q)
  }

  // 數量上限：單個＝區間裡最好的一天可借幾件；整組＝最好的一天還能加幾組（沒有逐日資料就看整段）
  const getMaxQuantity = (id: string): number => {
    if (shiftGroups[id]) return getEquipmentStatus(id) === 'unavailable' ? 0 : 1 // 分時段的卡片一次 1 台
    const b = rowBundle(id)
    if (!b) return getMaxDayAvailable(id)
    return dailyMap && rangeDays.length ? Math.max(...rangeDays.map(d => bundleRoomOn(b, d).extra)) : bundleRoom(b).extra
  }

  const findBundleOffer = (item: Equipment, quantity: number) => {
    const group = [...groupItems(), toCartItem(item, quantity)]
    // 加入後這個設備已經全部湊進組合（例：補上最後幾個支架）就不用問
    const left = calcBundles(group, bundles).left[item.id] ?? 0
    if (left === 0) return null
    for (const bundle of bundlesOf(item.id)) {
      const part = bundle.items.find(c => c.equipmentId === item.id)!
      const room = bundleRoom(bundle)
      let maxSets = room.extra
      while (maxSets > 0 && !checkLittleBookingLimit(topUpItems(bundle, room.current + maxSets)).allowed) maxSets--
      if (maxSets <= 0) continue
      const sets = Math.min(maxSets, Math.max(1, Math.ceil(left / part.quantity)))
      return { item, quantity, bundle, sets, maxSets, stock: room.extra }
    }
    return null
  }

  useEffect(() => {
    if (stockFailed) {
      setBundleOffer(null)
      setShiftItem(null)
      setPartialItem(null)
    }
  }, [stockFailed])

  const findCartShortages = (items: CartItem[], catalog: typeof equipmentData, availability: NonNullable<typeof stock>) => {
    const totals = new Map<string, { item: CartItem; requested: number }>()
    for (const item of items) {
      if (item.category !== 'equipment') continue
      const total = totals.get(item.id)
      if (total) total.requested += item.quantity
      else totals.set(item.id, { item, requested: item.quantity })
    }
    return [...totals.values()].flatMap(({ item, requested }) => {
      const { reserved, daily } = availability
      const reservedQuantity = item.days || !daily
        ? reservedFor(item, reserved, daily)
        : Math.max(0, ...rangeDays
          .filter(day => day >= item.startDate && day <= item.endDate)
          .map(day => daily[item.id]?.[day] ?? 0))
      const available = Math.max(0, (catalog[item.id]?.originalQuantity ?? 0) - reservedQuantity)
      return requested > available
        ? [{ id: item.id, name: itemName(item.id, item.name), image: catalog[item.id]?.mainImage || item.image, requested, available }]
        : []
    })
  }

  const fitCartToStock = (base: CartItem[], shortages: { id: string; available: number }[]) => {
    const remaining = new Map(shortages.map(item => [item.id, item.available]))
    return base.flatMap(item => {
      const available = item.category === 'equipment' ? remaining.get(item.id) : undefined
      if (available === undefined) return [item]
      const quantity = Math.min(item.quantity, available)
      remaining.set(item.id, available - quantity)
      return quantity > 0 ? [{ ...item, quantity }] : []
    })
  }

  // 一般加入只重查這次加入的設備及其原有數量。改期會影響整張設備單，因此重新驗證全部品項。
  const verifyStock = async (items: CartItem[], base: CartItem[], adjustForDateChange = false) => {
    if (blocked || checkingRef.current || !items.length) return false
    checkingRef.current = true
    setChecking(true)
    const before = JSON.stringify(cart)
    try {
      const current = await refresh()
      if (!current) return false
      const catalog = await loadEquipmentData()
      if (before !== JSON.stringify(readCart())) {
        showToast(t('Your list changed. Please try again.', '清單已變更，請再試一次。'), 'error')
        return false
      }
      let verifiedBase = base
      if (adjustForDateChange && stock) {
        const approved = new Map(findCartShortages(base, equipmentData, stock).map(item => [item.id, item.available]))
        const latest = findCartShortages(base, catalog, current)
        if (latest.some(item => item.available < (approved.get(item.id) ?? item.requested))) {
          showToast(t('Availability changed. Review the updated quantities and confirm again.', '庫存已變更，請查看更新後的數量再確認。'), 'error')
          return false
        }
        verifiedBase = fitCartToStock(base, latest)
      }
      const addedIds = new Set(items.map(item => item.id))
      const itemsToCheck = adjustForDateChange ? verifiedBase : verifiedBase.filter(item => addedIds.has(item.id))
      const [shortage] = findCartShortages([...itemsToCheck, ...items], catalog, current)
      if (shortage) {
        const { name, requested, available } = shortage
        showToast(t(`${name} needs ${requested}, but only ${available} are available for these dates.`, `「${name}」需要 ${requested} 件，所選時段可借 ${available} 件。`), 'error')
        return false
      }
      return verifiedBase
    } catch {
      showToast(failureText, 'error')
      return false
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }

  // 實際加入（單件或整組），成功後重置該設備的數量為 1
  const commitAdd = async (items: CartItem[], label: string, resetId: string) => {
    // 訪客：導去登入頁，登入後回來還原數量（日期已存 localStorage）並自動加入這一件
    if (!isAuthenticated) { navigate(loginPath('equipment', { quantities, add:resetId })); return }
    if (!await verifyStock(items, cart)) return
    const result = addToCart(items)
    if (!result.ok) {
      // 加入失敗（停權／押金上限／類型衝突／9 件上限），顯示原因而非假的成功訊息
      showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      return
    }
    showToast(t(`Added ${label} to your list`, `已成功加入 ${label} 到清單`))
    setQuantities(prev => ({ ...prev, [resetId]: 1 }))
  }

  // 整組加入：在清單已湊成的組數之上再加 sets 組（單件可湊的零件先用，不重複加）
  const addSets = (bundle: Bundle, sets: number, resetId: string) => {
    const room = bundleRoom(bundle)
    if (sets > room.extra) {
      showToast(bundleShortReason(bundle, room), 'error')
      return
    }
    commitAdd(topUpItems(bundle, room.current + sets), `${itemName(bundle.id, bundle.name)} ×${sets}`, resetId)
  }

  const addBundle = () => {
    if (!bundleOffer) return
    const { bundle, sets, item } = bundleOffer
    setBundleOffer(null)
    addSets(bundle, sets || 1, item.id)
  }

  // 加入購物車
  const handleAddToCart = (item: Equipment) => {
    // 登入後自動加入也要先通過和按鈕相同的檢查，才能開選段視窗。
    if (!rowInfo(item).addable) return

    // 分時段的設備：開視窗選時段（哪幾天、午班或晚班），不走下面的整段流程
    if (shiftGroups[item.id]) {
      if (!isAuthenticated) { navigate(loginPath('equipment', { quantities, add:item.id })); return }
      setShiftItem(item)
      return
    }

    const quantity = quantities[item.id] || 1

    // 部分時段（單件或整組）：開 popup 選一段（設備日期會改成那段），不走整段庫存檢查
    if (getEquipmentStatus(item.id) === 'partial') {
      if (!isAuthenticated) { navigate(loginPath('equipment', { quantities, add:item.id })); return }
      setPartialItem(item)
      return
    }

    // 組合那一列：數量＝組數，直接配好零件
    const setMode = rowBundle(item.id)

    // 沒成對的分時段設備，選的日期那一班都沒開：說清楚是休息，不要顯示成庫存不足
    if (rangeDays.length > 0 && rangeDays.every(d => shiftOff(item.id, d))) {
      showToast(t(
        `${itemName(item.id, item.name)} isn’t open on the dates you selected (the SA is closed). Please pick another date.`,
        `你選的日期「${itemName(item.id, item.name)}」沒有開放（系學會休息），請改選其他日期`
      ), 'error')
      return
    }

    if (setMode) {
      addSets(setMode, quantity, item.id)
      return
    }

    const availableQty = getAvailableQuantity(item.id)

    // 檢查庫存
    if (quantity > availableQty) {
      showToast(t(`Not enough stock — only ${availableQty} ${itemName(item.id, item.name)} available.`, `庫存不足，${itemName(item.id, item.name)} 剩餘可借數量：${availableQty}`), 'error')
      return
    }

    // 單個加入組合內的設備 → 先問要不要整組借
    // 分時段的設備不問：時段是學生自己在下拉選的，選了午班就不用再問要不要連晚班一起
    const offer = isAuthenticated && !SHIFT_RE.test(item.name) ? findBundleOffer(item, quantity) : null
    if (offer) {
      setBundleOffer(offer)
      return
    }

    commitAdd([toCartItem(item, quantity)], `${itemName(item.id, item.name)} x${quantity}`, item.id)
  }

  // 訪客按加入清單被導去登入：登入回來，資料（設備、數量、該時段佔用）到齊後把那一件加進去，只做一次。
  // 走同一支 handleAddToCart，庫存、整組、部分時段的檢查都照常
  useEffect(() => {
    const id = autoAdd.current
    const row = id ? equipmentData[id] ?? bundleRows.find(r => r.id === id) : undefined
    if (!row || !isAuthenticated || blocked || !hasSelectedDates) return
    autoAdd.current = undefined
    handleAddToCart(row)
  })

  const partialItems = (item: Equipment, startDate: string, endDate: string, quantity = quantities[item.id] || 1) => {
    // 整組：在清單已湊成的組數之上再加 quantity 組（零件先用單件可湊的）；單件：就這一件。日期都換成選的那段
    const b = rowBundle(item.id)
    return (b ? topUpItems(b, bundleRoom(b).current + quantity) : [toCartItem(item, quantity)])
      .map(i => ({ ...i, startDate, endDate }))
  }

  const getPartialShortages = (startDate: string, endDate: string) => stock
    ? findCartShortages(rescheduleCategory(cart, 'equipment', startDate, endDate), equipmentData, stock)
    : []

  const partialLimitMessage = (item: Equipment, startDate: string, endDate: string, quantity?: number) => {
    if (!stock) return undefined
    const base = rescheduleCategory(cart, 'equipment', startDate, endDate)
    const adjusted = fitCartToStock(base, getPartialShortages(startDate, endDate))
    const items = partialItems(item, startDate, endDate, quantity)
    if (items.length && !checkLittleBookingLimit(items, adjusted).allowed) {
      return t('This period still exceeds the 9-item limit after adjusting your list.', '此時段調整清單後仍超過小量設備 9 件上限，請改選時段或減少數量。')
    }
  }

  // 改期與加入一次寫入。庫存重查後，addToCart 再驗證最終數量。
  const confirmPartial = async (startDate: string, endDate: string) => {
    if (!partialItem) return
    const item = partialItem
    const quantity = quantities[item.id] || 1
    const base = rescheduleCategory(cart, 'equipment', startDate, endDate)
    const hadOthers = base.some(i => i.category === 'equipment')
    const items = partialItems(item, startDate, endDate)
    const verifiedBase = await verifyStock(items, base, true)
    if (!verifiedBase) return
    const result = addToCart(items, verifiedBase)
    if (!result.ok) {
      showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      return
    }
    setEquipmentDates(fromDateKey(startDate), fromDateKey(endDate), equipmentDates.bookingType)
    setPartialItem(null)
    const label = `${itemName(item.id, item.name)} ×${quantity}`
    const adjusted = verifiedBase.length !== base.length || verifiedBase.some((entry, index) => entry.quantity !== base[index].quantity)
    showToast(adjusted
      ? t(`Added ${label}, changed dates to ${startDate} – ${endDate}, and updated unavailable items in your list.`,
          `已加入 ${label}，設備日期改為 ${startDate} – ${endDate}，並依庫存調整清單`)
      : hadOthers
      ? t(`Added ${label}. Equipment dates changed to ${startDate} – ${endDate}; the other equipment in your list was rechecked.`,
          `已加入 ${label}，設備日期改為 ${startDate} – ${endDate}，清單裡其他設備已重新檢查`)
      : t(`Added ${label}. Equipment dates changed to ${startDate} – ${endDate}.`,
          `已加入 ${label}，設備日期改為 ${startDate} – ${endDate}`))
    setQuantities(prev => ({ ...prev, [item.id]: 1 }))
  }

  // 選時段 popup 確認：午班、晚班各一個品項，days＝選的那幾天；清單裡這台原本選的整個換掉（兩班都有＝一組，押金一份）
  const confirmShift = async (picked: Record<Shift, string[]>) => {
    if (!shiftItem) return
    const { evening } = shiftGroups[shiftItem.id]
    const items = ([[shiftItem, picked.noon], [evening, picked.evening]] as const)
      .filter(([, days]) => days.length > 0)
      .map(([eq, days]) => ({ ...toCartItem(eq, 1), days }))
    setShiftItem(null)
    const base = cart.filter(i => i.id !== shiftItem.id && i.id !== evening.id)
    if (!await verifyStock(items, base)) return
    const result = addToCart(items, base)
    if (!result.ok) {
      showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      return
    }
    const name = shiftBaseName(itemName(shiftItem.id, shiftItem.name))
    showToast(t(`Added ${name} to your list`, `已成功加入 ${name} 到清單`))
  }

  // 處理圖片點擊 - 全螢幕顯示
  const handleImageClick = (e: React.MouseEvent, imageSrc: string) => {
    e.stopPropagation()
    setFullscreenImage(imageSrc)
  }

  // 關閉全螢幕圖片
  const closeFullscreenImage = () => {
    setFullscreenImage(null)
  }

  // 設備狀態看卡片上填的數量（2026-11-02 部分時段）：每天都夠＝可借（綠）、沒有一天夠＝不可借（粉）、
  // 有些天夠＝部分時段（橘，點加入開 PartialDialog 選一段）。沒有逐日資料（RPC 未部署）退回整段判定
  const getEquipmentStatus = (itemId: string, quantity?: number): 'available' | 'partial' | 'unavailable' => {
    if (shiftGroups[itemId]) return shiftStatus(itemId) // 分時段的卡片看每一格（班 × 天）
    const b = rowBundle(itemId)
    if (!dailyMap || !rangeDays.length) return (b ? bundleRoom(b).extra : getAvailableQuantity(itemId)) > 0 ? 'available' : 'unavailable'
    const ok = okDaysFor(itemId, quantity).length
    return ok === rangeDays.length ? 'available' : ok === 0 ? 'unavailable' : 'partial'
  }

  const getStatusColor = (status: 'available' | 'partial' | 'unavailable'): string =>
    stockFailed ? 'var(--color-gray-mid)' : status === 'available' ? 'var(--color-green)' : status === 'partial' ? 'var(--color-orange)' : 'var(--color-pink)'

  // 借 quantity 個會不會超過小量 9 件（整組看補齊後的件數，整組算 1 件；部分時段看有沒有一段放得下）
  const exceedsLightLimit = (item: Equipment, quantity: number): boolean => {
    const group = shiftGroups[item.id]
    const setBundle = rowBundle(item.id)
    if (setBundle && !hasSelectedDates) return false
    const items = setBundle ? topUpItems(setBundle, bundleRoom(setBundle).current + quantity) : [{
      id: item.id,
      name: item.name,
      category: 'equipment' as const,
      deposit: item.deposit,
      image: item.mainImage,
      quantity,
      startDate: startKey ?? '',
      endDate: endKey ?? '',
      bookingType: equipmentDates.bookingType
    }]
    // 分時段的卡片是換掉清單裡原本選的，先拿掉再算（不然已經在清單裡的會被算兩次）
    const base = group ? cart.filter(i => i.id !== item.id && i.id !== group.evening.id) : cart
    if (!items.length || checkLittleBookingLimit(items, base).allowed) return false
    const canFitShorterPeriod = !group && hasSelectedDates && getEquipmentStatus(item.id, quantity) === 'partial' &&
      contiguousRuns(new Set(okDaysFor(item.id, quantity)), rangeDays).some(([start, end]) => !partialLimitMessage(item, start, end, quantity))
    return !canFitShorterPeriod
  }
  const lightLimitText = cart.some(i => i.category === 'equipment')
    ? t('Light bookings allow up to 9 items, including those in your list.', '小量設備最多 9 件（含清單裡的）')
    : t('Light bookings allow up to 9 items.', '小量設備最多 9 件')

  // 一列要顯示的數字與能不能加：清單的那一列和卡片模式的明細頁共用
  const rowInfo = (item: Equipment) => {
    // 分時段的設備（午班／晚班併成一張卡片，item＝午班那個）：數量固定 1，可借與狀態看每一格（班 × 天），
    // 按加入清單開選時段的視窗
    const group = shiftGroups[item.id]
    const title = group ? shiftBaseName(itemName(item.id, item.name)) : itemName(item.id, item.name)
    const quantity = group ? 1 : quantities[item.id] || 1
    const status = getEquipmentStatus(item.id)

    // 組合那一列：數量＝組數、可借＝還能加幾組、上限＝最好的一天還能加幾組
    const setBundle = rowBundle(item.id)
    const room = setBundle ? bundleRoom(setBundle) : null
    const maxQty = getMaxQuantity(item.id)
    const availableQty = group ? (status === 'unavailable' ? 0 : item.originalQuantity) : room ? room.extra : getAvailableQuantity(item.id)
    const maxDayQty = group ? availableQty : setBundle ? maxQty : getMaxDayAvailable(item.id) // 部分時段：最好的一天可借幾件＝數量上限
    const isAvailable = !stockFailed && maxDayQty > 0

    const wouldExceedLightLimit = exceedsLightLimit(item, quantity)

    return {
      group, title, quantity, status, setBundle, maxQty, isAvailable,
      shownAvail: stockFailed || loading ? '-' : availableQty,
      more: !loading && isAvailable && maxDayQty > availableQty && !group ? maxDayQty : null,
      // 整組要把釋出的零件與原本可用的零件一起湊組，再扣掉現在已可借的組數。
      onHold: setBundle && room
        ? bundleRoom(setBundle, afterRelease).extra - room.extra
        : group
          ? Math.max(reservedMap[item.id]?.onHold ?? 0, reservedMap[group.evening.id]?.onHold ?? 0)
          : afterRelease(item.id) - availableQty,
      deposit: (group?.both ?? setBundle ?? item).deposit,
      limitMessage: !blocked && isAvailable && quantity <= maxQty && hasSelectedDates && wouldExceedLightLimit && !isSuspended
        ? lightLimitText : null,
      addable: !blocked && isAvailable && quantity <= maxQty && hasSelectedDates && !wouldExceedLightLimit && !isSuspended
    }
  }

  // 超出小量上限時只說明原因，不開視窗、不關閉明細。缺貨或讀取失敗時完全停用。
  const addButtonProps = ({ addable, limitMessage }: ReturnType<typeof rowInfo>, action: () => void) => ({
    disabled: !addable && !limitMessage,
    'aria-disabled': !addable,
    onClick: () => {
      if (limitMessage) showToast(limitMessage, 'error')
      else if (addable) action()
    }
  })

  // 數量 − ＋（中間可輸入）：表格那一欄與明細頁共用。表格是純文字按鈕；big＝明細頁的兩個 40px 線框圓鈕（點擊範圍 44）
  const stepper = (item: Equipment, { isAvailable, quantity, maxQty }: ReturnType<typeof rowInfo>, big = false) => {
    const btn = `text-white ${STEP_BOX} ${BTN}`
    // 再加一個就超過小量 9 件：＋ 變淡，但還能點、點了說原因（2026-12-29 Bernard：不要加上去了才不能加入清單）
    // ponytail: 只看下一個數量。再加幾個剛好湊成一組、件數反而變少的情形，＋ 過不去；直接打數字或借組合那一列可以
    const atLimit = !blocked && isAvailable && quantity < maxQty && exceedsLightLimit(item, quantity + 1)
    const limitCls = `text-white ${STEP_BOX} opacity-20 cursor-not-allowed`
    return (
      <>
        <button type="button" onClick={() => decrementQuantity(item.id)} disabled={blocked || !isAvailable || quantity <= 1} aria-label={t('Fewer', '減少')} className={btn}>
          <StepIcon name="remove" />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min="1"
          max={maxQty}
          value={quantities[item.id] ?? 1}
          onChange={(e) => handleQuantityChange(item, e.target.value)}
          onBlur={() => handleQuantityBlur(item.id)}
          disabled={blocked || !isAvailable}
          aria-label={t('Quantity', '數量')}
          className={`font-english w-12 ${big ? 'h-11 text-md' : 'text-sm'} text-center bg-transparent border-none outline-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            !isAvailable ? 'text-white opacity-20 cursor-not-allowed' : 'text-white'
          }`}
          style={{
            MozAppearance: 'textfield',
            margin: 0
          }}
        />
        <button type="button" onClick={() => incrementQuantity(item)} disabled={blocked || !isAvailable || quantity >= maxQty} aria-disabled={atLimit || undefined} aria-label={t('More', '增加')} className={atLimit ? limitCls : btn}>
          <StepIcon name="add" />
        </button>
      </>
    )
  }

  // 篩選：render 時直接算。不要改回 useEffect＋setState——換分類時會先畫出上一個分類的清單、下一格才換（手機上看得到閃一下）
  // 晚班那個設備併進午班的卡片，不另外列；收藏＝所有已收藏的（不管是否借出）；
  // 搜尋：名稱有這段字就算（中文名與目前語言顯示的名稱都比對，不分大小寫）；組合、單個分開列（bundleMode）
  const merged = new Set(Object.values(shiftGroups).map(g => g.evening.id))
  const q = search.trim().toLowerCase()
  const filteredEquipment = (bundleMode ? bundleRows : equipment).filter(item =>
    !merged.has(item.id) &&
    (selectedCategory === '全部' || (selectedCategory === '收藏' ? bookmarkedIds.has(item.id) : item.category === selectedCategory)) &&
    (stockFailed || statusFilters.size === 0 || statusFilters.size >= 3 || statusFilters.has(getEquipmentStatus(item.id))) &&
    (!q || [item.name, itemName(item.id, item.name)].some(n => n.toLowerCase().includes(q)))
  )

  // 明細頁裡的那一列
  const sheetRow = detail.lastId ? [...bundleRows, ...equipment].find(r => r.id === detail.lastId) : undefined
  const detailOpen = !!detail.openId && !!sheetRow
  const availabilityHint = t(
    'The number in parentheses is the most you can borrow for a shorter period',
    '括號內是部分時段最多可借的數量'
  )
  const moreLabel = (n: number | null) => n !== null && (
    <span className="text-gray-light" title={availabilityHint}> ({n})</span>
  )

  return (
    // 表格 RWD：表頭與列都接 card: 變體，容器 < 820px 改卡片（index.css；820～940 收緊欄寬，見 tableCols），不再橫向捲動
    <div className="w-full h-full flex flex-col pt-[60px] max-lg:pt-0">
      {/* Toast 通知 */}
      {toastMessage && (
        <Toast message={toastMessage} type={toastType} onClose={() => setToastMessage(null)} />
      )}

      {/* 整組借的提示：確認＝整組加入（自動補齊零件）、單件加入＝只加這件、取消＝都不加 */}
      {/* 部分時段：選一段再加入（設備日期改成那段） */}
      {partialItem && (
        <PartialDialog
          isOpen
          title={`${itemName(partialItem.id, partialItem.name)} ×${quantities[partialItem.id] || 1}：只有部分天數可借`}
          titleEn={`${itemName(partialItem.id, partialItem.name)} ×${quantities[partialItem.id] || 1}: only some days available`}
          days={rangeDays}
          okDays={new Set(okDaysFor(partialItem.id))}
          what="equipment"
          quantity={quantities[partialItem.id] || 1}
          unitZh={rowBundle(partialItem.id) ? '組' : '件'}
          affectsOthers={cart.some(i => i.category === 'equipment')}
          getCartShortages={getPartialShortages}
          getPeriodError={(startDate, endDate) => partialLimitMessage(partialItem, startDate, endDate)}
          confirming={checking}
          onConfirm={confirmPartial}
          onCancel={() => { if (!checkingRef.current) setPartialItem(null) }}
        />
      )}
      {/* 分時段的設備：選哪幾天的午班／晚班；清單裡已經選的先點好 */}
      {shiftItem && shiftGroups[shiftItem.id] && (() => {
        const { evening } = shiftGroups[shiftItem.id]
        const name = shiftBaseName(itemName(shiftItem.id, shiftItem.name))
        const pickedDays = (id: string) => groupItems().find(i => i.id === id)?.days ?? []
        return (
          <ShiftDialog
            title={`${name}：選擇時段`}
            titleEn={`${name}: choose your slots`}
            days={rangeDays}
            stateOf={(s, d) => slotState(s === 'noon' ? shiftItem.id : evening.id, d)}
            initial={{ noon: pickedDays(shiftItem.id), evening: pickedDays(evening.id) }}
            onConfirm={confirmShift}
            onCancel={() => setShiftItem(null)}
          />
        )
      })()}
      {/* 一組有哪些零件：純資訊視窗（只有 X），一列＝圖片、名稱、一組幾個 */}
      <ConfirmDialog
        isOpen={!!partsBundle}
        closeOnly
        title={partsBundle ? itemName(partsBundle.id, partsBundle.name) : ''}
        onCancel={() => setPartsBundle(null)}
      >
        {partsBundle && (
          <ul className="space-y-3">
            {partsBundle.items.map(c => {
              const part = equipmentData[c.equipmentId]
              return (
                <li key={c.equipmentId} className="flex items-center gap-3 text-sm text-white">
                  {part && <img src={part.mainImage} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
                  <span className="flex-1 min-w-0">{itemName(c.equipmentId, part?.name ?? '')}</span>
                  <span className="font-english shrink-0">×{c.quantity}</span>
                </li>
              )
            })}
          </ul>
        )}
      </ConfirmDialog>
      {/* 2026-12-07 Bernard：說明文字＋零件清單換成一張組合卡片（押金／組、可借幾組露在外面，點了展開零件）；
          「只加入…×1」連結改成整組加入左邊的「單件加入」鈕；組數同清單、數字可以打 */}
      {bundleOffer && (() => {
        const { item, quantity, bundle, sets, maxSets, stock, open } = bundleOffer
        const n = sets || 1 // 數字清空打字中＝當 1
        const update = (patch: Partial<NonNullable<typeof bundleOffer>>) => setBundleOffer({ ...bundleOffer, ...patch })
        const stepBox = `font-english text-sm text-white ${STEP_BOX}`
        const atLimit = n >= maxSets && maxSets < stock // 還有庫存、但小量 9 件到了：＋ 變淡、點了說原因
        return (
          <ConfirmDialog
            isOpen
            title="要整組借嗎？"
            titleEn="Borrow as a set?"
            sheet
            confirmText="Add set"
            confirmTextZh="整組加入"
            secondaryText="Add single"
            secondaryTextZh="單件加入"
            onSecondary={() => {
              setBundleOffer(null)
              commitAdd([toCartItem(item, quantity)], `${itemName(item.id, item.name)} x${quantity}`, item.id)
            }}
            onConfirm={addBundle}
            onCancel={() => setBundleOffer(null)}
          >
            <div className="space-y-4 text-xs text-white">
              <div className="border-[1.5px] border-gray-mid rounded-2xl">
                <button type="button" onClick={() => update({ open: !open })} aria-expanded={!!open} className={`w-full flex items-center gap-3 p-4 text-left ${BTN}`}>
                  <img src={bundleRows.find(r => r.id === bundle.id)?.mainImage} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block">{itemName(bundle.id, bundle.name)}</span>
                    <span className="mt-1 flex flex-wrap gap-x-4 text-gray-light">
                      <span>{t('Deposit ', '押金 ')}<span className="font-english">NT$ {bundle.deposit.toLocaleString()}</span>{t(' / set', ' / 組')}</span>
                      <span>{t('Available ', '可借 ')}<span className="font-english">{stock}</span>{t(' sets', ' 組')}</span>
                    </span>
                  </span>
                  <span className={`material-symbols-outlined transition-transform duration-300 ${open ? 'rotate-180' : ''}`} style={{ fontSize: '20px' }} aria-hidden="true">expand_more</span>
                </button>
                <Collapse open={!!open}>
                  {/* 零件與數量（跟著組數），左緣對齊上面的名稱 */}
                  <ul className="pl-[76px] pr-4 pb-4 space-y-1 text-gray-light">
                    {bundle.items.map(c => (
                      <li key={c.equipmentId} className="flex justify-between gap-4">
                        <span>{itemName(c.equipmentId, equipmentData[c.equipmentId]?.name ?? '')}</span>
                        <span className="font-english">×{c.quantity * n}</span>
                      </li>
                    ))}
                  </ul>
                </Collapse>
              </div>
              <div className="flex items-center gap-2 max-md:gap-0">
                <span className="mr-auto">{t('Sets', '組數')}</span>
                <button type="button" className={`${stepBox} ${BTN}`} disabled={n <= 1} onClick={() => update({ sets: n - 1 })} aria-label={t('Fewer', '減少')}><StepIcon name="remove" /></button>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={maxSets}
                  value={sets}
                  onChange={e => {
                    const v = e.target.value, x = parseInt(v, 10)
                    if (v === '') update({ sets: '' })
                    else if (x >= 1 && x <= maxSets) update({ sets: x })
                  }}
                  onBlur={() => { if (sets === '') update({ sets: 1 }) }}
                  aria-label={t('Sets', '組數')}
                  className="font-english text-sm max-md:text-md text-white w-8 max-md:w-12 text-center bg-transparent border-none outline-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ MozAppearance: 'textfield', margin: 0 }}
                />
                <button type="button" className={`${stepBox} ${atLimit ? 'opacity-20 cursor-not-allowed' : BTN}`} disabled={n >= stock} aria-disabled={atLimit || undefined} onClick={() => atLimit ? showToast(lightLimitText, 'error') : update({ sets: n + 1 })} aria-label={t('More', '增加')}><StepIcon name="add" /></button>
              </div>
            </div>
          </ConfirmDialog>
        )
      })()}

      {/* 全螢幕圖片檢視 */}
      {fullscreenImage && <ImageLightbox src={fullscreenImage} alt={t('Equipment image', '設備圖片')} onClose={closeFullscreenImage} />}

      {/* 卡片模式的明細頁（components/common/DetailPage，教室共用） */}
      {(() => {
        const info = sheetRow && rowInfo(sheetRow)
        const isBookmarked = !!sheetRow && bookmarkedIds.has(sheetRow.id)
        const cat = EQUIPMENT_CATEGORIES.find(c => c.zh === sheetRow?.category)
        return (
          <DetailPage
            detail={detail}
            open={detailOpen}
            label={t('Equipment details', '設備明細')}
            terms={[
              [t('Available', '可借'), t('How many you can borrow for all of your dates. A number in parentheses is the most you can borrow if you only take some of those days.', '你選的整段日期都借得到的數量。後面有括號時，括號裡是只借其中幾天最多可借的數量。')],
              [t('On Hold', '待繳押金'), t('Booked by others who haven’t paid the deposit yet. If they don’t pay in time, you can borrow this many more.', '有人預約、但還沒繳押金的數量。對方沒有如期繳就會釋出，你可以多借這些。')]
            ]}
            action={sheetRow && info && (
              <button
                type="button"
                onClick={() => toggleBookmark(sheetRow.id, info.title)}
                aria-pressed={isBookmarked}
                aria-label={isBookmarked ? t('Remove bookmark', '取消收藏') : t('Bookmark', '加入收藏')}
                className={`flex ${TAP} ${isBookmarked ? 'cursor-pointer' : BTN}`}
              >
                <span className="material-symbols-outlined w-6 shrink-0 overflow-hidden" style={{ fontVariationSettings: `'FILL' ${isBookmarked ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24` }}>bookmark</span>
              </button>
            )}
            item={sheetRow && info && {
              image: sheetRow.mainImage,
              chip: cat ? t(cat.en, cat.zh) : sheetRow.category,
              title: info.title,
              // 分時段的設備：時段在按加入清單後的視窗裡選；組合：一組有哪些零件
              note: info.group
                ? t('Pick noon / evening when adding', '加入清單時選午班／晚班')
                : info.setBundle?.items.map(c => `${itemName(c.equipmentId, equipmentData[c.equipmentId].name)} ×${c.quantity}`).join(t(', ', '、')),
              rows: [
                [t('Total Qty', '總數量'), sheetRow.originalQuantity],
                [t('Available', '可借'), <>{info.shownAvail}{moreLabel(info.more)}</>, !info.isAvailable ? 'text-gray-light' : info.status === 'partial' ? 'text-orange' : ''],
                [t('On Hold', '待繳押金'), stockFailed || loading ? '-' : info.onHold]
              ],
              hint: <>
                {stockFailed && <p role="alert" className="px-[var(--gutter)] pt-2 text-xs text-orange">{failureText}</p>}
                {!hasSelectedDates && <p className="px-[var(--gutter)] pt-2 text-xs text-gray-light">{t('Go back and choose your dates to add this.', '返回設備頁選好日期，才能加入清單')}</p>}
              </>,
              quantity: stepper(sheetRow, info, true),
              price: [info.setBundle ? t('Deposit / set', '押金/組') : t('Deposit', '押金/個'), `NT$ ${info.deposit}`],
              add: addButtonProps(info, () => handleAddToCart(sheetRow)),
              addable: info.addable
            }}
          />
        )
      })()}

      {/* @container 不放在外層：container 會變成 fixed 的定位基準，全螢幕圖片要留在外面 */}
      <div className="@container flex-1 min-h-0 flex flex-col">
      {/* 表頭 - 固定不滾動；卡片模式每格自帶標籤，不顯示 */}
      <div className={`grid ${tableCols} items-center gap-4 @[1040px]:gap-6 @min-[820px]:@max-[940px]:gap-x-3 pb-3 border-b border-gray-mid flex-shrink-0 card:hidden`}>
        {/* 狀態指示器列 - 空白表頭 */}
        <div></div>

        {/* 欄寬 40px，英文 Favorites 比欄寬：flex 置中讓超出的部分左右平均 */}
        <div className="font-english text-xs text-gray-light flex justify-center whitespace-nowrap">
          <div>{t('Favorites', '收藏')}</div>
        </div>
        <div className="font-english text-xs text-gray-light"></div>
        <div className="font-english text-xs text-gray-light"></div>
        {/* 同收藏欄：英文 Contents 比 40px 欄寬，text-center 會往右溢出，flex 置中才左右平均 */}
        {bundleMode && (
          <div className="font-english text-xs text-gray-light flex justify-center whitespace-nowrap">
            <div>{t('Contents', '內容')}</div>
          </div>
        )}
        <div className="font-english text-xs text-gray-light text-center">
          <div>{t('Total Qty', '總數量')}</div>
        </div>
        <div className="font-english text-xs text-gray-light flex items-center justify-center gap-1 whitespace-nowrap">
          <div>{t('Available', '可借數量')}</div>
          <div className="flex">
            <button
              type="button"
              className="flex cursor-default"
              aria-label={availabilityHint}
              onPointerEnter={e => { if (e.pointerType !== 'touch') setAvailabilityAnchor(e.currentTarget.getBoundingClientRect()) }}
              onPointerLeave={e => { if (e.pointerType !== 'touch') setAvailabilityAnchor(null) }}
              onFocus={e => setAvailabilityAnchor(e.currentTarget.getBoundingClientRect())}
              onBlur={() => setAvailabilityAnchor(null)}
              onClick={e => setAvailabilityAnchor(e.currentTarget.getBoundingClientRect())}
              onKeyDown={e => { if (e.key === 'Escape') setAvailabilityAnchor(null) }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">info</span>
            </button>
            {availabilityAnchor && createPortal(
              <div
                role="tooltip"
                className="fixed z-[1100] w-max max-w-[min(16rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl bg-gray-dark px-3 py-2 text-xs text-white pointer-events-none"
                style={{
                  left: `clamp(min(144px, 50vw), ${availabilityAnchor.left + availabilityAnchor.width / 2}px, max(calc(100vw - 144px), 50vw))`,
                  ...(availabilityAnchor.top < 120
                    ? { top: availabilityAnchor.bottom + 12 }
                    : { bottom: window.innerHeight - availabilityAnchor.top + 12 })
                }}
              >
                {availabilityHint}
              </div>,
              document.body
            )}
          </div>
        </div>
        <div className="font-english text-xs text-gray-light text-center flex items-center justify-center gap-1">
          <div>
            <div>{t('On Hold', '待繳押金')}</div>
          </div>
          <div className="relative group flex">
            <span className="material-symbols-outlined text-gray-light cursor-default" style={{ fontSize: '20px' }}>
              info
            </span>
            {/* Tooltip */}
            <div className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-3 px-3 py-2 bg-gray-dark text-white text-xs whitespace-nowrap rounded-xl origin-bottom ${TIP} ${TIP_HIDDEN} pointer-events-none z-50`}>
              {t('Extra units if all unpaid holds expire', '待繳保留全數釋出後，整段可多借的數量')}
            </div>
          </div>
        </div>
        <div className="font-english text-xs text-gray-light text-center">
          {/* 組合模式列的都是組合：表頭寫「押金/組」，列裡就不用再標 /組（2026-12-04 Bernard） */}
          <div>{bundleMode ? t('Deposit / set', '押金/組') : t('Deposit', '押金/個')}</div>
        </div>
        <div className="font-english text-xs text-gray-light text-center">
          <div>{t('Quantity', '數量')}</div>
        </div>
        <div className="font-english text-xs text-gray-light text-center"></div>
      </div>

      {/* 選了日期、這段的佔用還沒到（手上也沒有）時先不畫清單：不然會先畫「沒人借」的綠，再閃成真的狀態（2026-12-18 Bernard） */}
      {stockFailed && (
        <div role="alert" className="py-3 text-xs text-orange">
          {failureText}
          <button type="button" className="ml-2 underline text-white min-h-11" onClick={() => startKey && endKey ? void refresh() : window.location.reload()}>{t('Retry', '重試')}</button>
        </div>
      )}
      {loading ? (
        <div className="flex-1" />
      ) : stockFailed && !filteredEquipment.length ? null : filteredEquipment.length > 0 ? (
        // 設備列表 - 可滾動
        <div className={`flex-1 overflow-y-auto ${staggerCls}`} {...staggerEvents}>
            {filteredEquipment.map(item => {
              const info = rowInfo(item)
              const { group, title, status, setBundle, isAvailable, shownAvail, onHold, deposit, addable } = info
              const isBookmarked = bookmarkedIds.has(item.id)
              // 超量時保留停用外觀，點擊只顯示提示。
              const addCls = `rounded-lg items-center justify-center bg-white text-black ${addable ? BTN : 'opacity-20 cursor-not-allowed'}`
              const addIcon = <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>add_shopping_cart</span>

              return (
                <div
                  key={item.id}
                  className={`relative grid ${tableCols} gap-4 @[1040px]:gap-6 @min-[820px]:@max-[940px]:gap-x-3 card:grid-cols-[6px_64px_1fr_44px] card:gap-x-3 card:gap-y-1.5 py-3 card:py-4 border-b border-gray-mid last:border-b-0 items-center`}
                >
                  {/* 卡片：點整列（加入鈕以外）看明細（2026-12-29 Bernard） */}
                  <button
                    type="button"
                    onClick={e => detail.open(item.id, e.currentTarget)}
                    aria-haspopup="dialog"
                    aria-label={t(`${title}: view details`, `${title}：查看明細`)}
                    className="hidden card:block absolute inset-0 cursor-pointer hover:bg-white/10 active:bg-white/10 -outline-offset-2"
                  />
                  {/* 狀態指示器 - 獨立的 grid 列 */}
                  <div className="h-full w-full card:row-span-2" style={{ backgroundColor: getStatusColor(status) }} />

                  {/* Bookmark（font-variation-settings 是整組覆寫：只寫 FILL 會把全域的 wght/opsz 洗掉、線條變粗，所以所有軸都要帶）；
                      卡片模式收藏在明細頁裡 */}
                  <button
                    onClick={() => toggleBookmark(item.id, title)}
                    className={`w-6 h-6 card:hidden justify-self-center flex items-center justify-center ${TAP} ${isBookmarked ? 'cursor-pointer' : BTN}`}
                    aria-label={isBookmarked ? '取消收藏' : '加入收藏'}
                  >
                    <span
                      className="material-symbols-outlined text-white"
                      style={{ fontSize: '24px', fontVariationSettings: `'FILL' ${isBookmarked ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24` }}
                    >
                      bookmark
                    </span>
                  </button>

                  {/* 設備圖片：表格點了全螢幕；卡片模式不能點（明細頁就有大圖，2026-12-29 Bernard） */}
                  <div
                    className="w-[80px] h-[80px] @min-[820px]:@max-[940px]:w-16 @min-[820px]:@max-[940px]:h-16 card:w-16 card:h-16 card:col-start-2 card:row-start-1 card:row-span-2 card:pointer-events-none flex-shrink-0 cursor-pointer overflow-hidden rounded-lg"
                    onClick={(e) => handleImageClick(e, item.mainImage)}
                  >
                    <img
                      src={item.mainImage}
                      alt={item.name}
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-110"
                    />
                  </div>

                  {/* 設備名稱（組合的零件在後面「內容」那一欄的 ⓘ 裡）。
                      卡片：名稱貼第一列底、數字貼第二列頂，兩行字比圖片矮時（沒有分類 chip）整塊對齊圖片的中間——
                      圖片跨兩列多出來的高度兩列平分，上下留白就一樣（2026-11-29）；卡片的名稱、chip、押金那一行之間各 6px（後者是外層的 gap-y），卡片之間上下各 16px（Bernard 2026-11-29） */}
                  <div className={`text-sm flex flex-col items-start gap-1 card:gap-1.5 card:col-start-3 card:row-start-1 card:self-end ${
                    !isAvailable ? 'text-gray-mid' : 'text-white'
                  }`}>
                    {/* 名稱後面不標「組合」：組合與單個分開列（設備頁左欄的開關），列出來的就都是組合（2026-12-03 Bernard） */}
                    {title}
                    {/* 全部／收藏底下混了各種分類，在名稱下方標出分類（卡片原本在上方，2026-11-29 Bernard 改）；進到單一分類就不用。
                        純文字、沒有底色，同現況的存放地點（2026-12-01 Bernard，原本是灰底 chip） */}
                    {(selectedCategory === '全部' || selectedCategory === '收藏') && (() => {
                      const cat = EQUIPMENT_CATEGORIES.find(c => c.zh === item.category)
                      return (
                        <span className={`text-xs ${isAvailable ? 'text-gray-light' : ''}`}>
                          {cat ? t(cat.en, cat.zh) : item.category}
                        </span>
                      )
                    })()}
                    {/* 分時段的設備：時段在按加入清單後的視窗裡選，這裡只提示有分午班／晚班。
                        組合的零件不列在這裡：表格在「內容」那一欄點 ⓘ 看，卡片模式在明細頁裡 */}
                    {group && (
                      <span className={`text-2xs ${isAvailable ? 'text-gray-light' : ''}`}>
                        {t('Pick noon / evening when adding', '加入清單時選午班／晚班')}
                      </span>
                    )}
                  </div>

                  {/* 內容（只有組合模式的表格有這一欄）：ⓘ 點了開零件清單 */}
                  {bundleMode && (
                    <div className="flex justify-center card:hidden">
                      {setBundle && (
                        <button
                          type="button"
                          onClick={() => setPartsBundle(setBundle)}
                          aria-label={t('What’s in this set', '這組有哪些設備')}
                          title={t('What’s in this set', '這組有哪些設備')}
                          className={`flex items-center justify-center text-white ${TAP} ${BTN}`}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '24px' }}>info</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 數字欄：表格時 contents＝各佔一格；卡片時併一列，只留押金、總數量（可借、待繳在明細頁） */}
                  <div className="contents card:flex card:flex-wrap card:items-baseline card:gap-x-3 card:gap-y-1 card:col-start-3 card:row-start-2 card:self-start">
                  {/* 總數量 */}
                  <div className={`text-sm card:text-xs text-center card:items-baseline card:gap-1 ${hasSelectedDates ? 'card:hidden' : 'card:flex'} ${
                    !isAvailable ? 'text-gray-mid' : 'text-white'
                  }`}>
                    <div className="hidden card:block text-2xs text-gray-light">{t('Total', '總數量')}</div>
                    <span className="font-english">{item.originalQuantity}</span>
                  </div>

                  {/* 整段可借量固定，短時段上限放在同一行的括號內 */}
                  <div className={`text-sm text-center whitespace-nowrap ${hasSelectedDates ? 'card:flex card:items-baseline card:gap-1 card:text-xs' : 'card:hidden'} ${
                    !isAvailable ? 'text-gray-mid' : status === 'partial' ? 'text-orange' : 'text-white'
                  }`}>
                    <span className="hidden card:inline text-2xs text-gray-light">{t('Available', '可借')}</span>
                    <span className="font-english">{shownAvail}{moreLabel(info.more)}</span>
                  </div>

                  {/* 待繳押金數量：有的話白字，借完變灰也看得出來（2026-12-18 Bernard；橘色是部分時段） */}
                  <div className={`font-english text-sm text-center card:hidden ${
                    isAvailable || onHold > 0 ? 'text-white' : 'text-gray-mid'
                  }`}>
                    {stockFailed || loading ? '-' : onHold}
                  </div>

                  {/* 押金/個（卡片排在總數量前面） */}
                  <div className={`text-sm card:text-xs text-center card:order-first card:flex card:items-baseline card:gap-1 ${
                    !isAvailable ? 'text-gray-mid' : 'text-white'
                  }`}>
                    <div className="hidden card:block text-2xs text-gray-light">{t('Deposit', '押金')}</div>
                    <span className="font-english">NT$ {deposit}</span>
                    {/* /組：表格的表頭已經寫了（押金/組），只有沒表頭的卡片標 */}
                    {setBundle && <span className="hidden card:inline text-2xs text-gray-light">/{t('set', '組')}</span>}
                  </div>
                  </div>

                  {/* 數量調整 - +；卡片模式在明細頁裡 */}
                  <div className="flex items-center justify-center card:hidden">{stepper(item, info)}</div>

                  {/* 直接加入（卡片一次加 1 件；要選數量進明細頁）。卡片上蓋著整列的明細鈕，這顆要疊在它上面 */}
                  <div className="flex justify-center card:relative card:col-start-4 card:row-start-1 card:row-span-2 card:justify-end">
                    <button
                      type="button"
                      {...addButtonProps(info, () => handleAddToCart(item))}
                      aria-label={t('Add', '加入清單')}
                      className={`w-9 h-9 card:w-11 card:h-11 flex ${addCls}`}
                    >
                      {addIcon}
                    </button>
                  </div>
                </div>
              )
            })}
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <p className="text-gray-light text-sm">{t('No Equipment Found', '找不到符合條件的設備')}</p>
        </div>
      )}
      </div>
    </div>
  )
}

export default EquipmentGrid
