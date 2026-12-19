/**
 * 設備列表組件
 * 以列表形式顯示設備：容器夠寬是表格（一列直接選數量、加入清單）；
 * 容器窄（card: 變體，手機）是卡片——只列狀態、圖片、名稱、分類、押金、總數量，
 * 點卡片（或右邊的加入鈕）從下往上滑出明細面板，在那裡看其餘欄位、選數量、加入清單（2026-11-19）。
 */

import { BTN, BTN_OUTLINE, CHIP, STEP_BOX, TAP, TIP, TIP_HIDDEN } from '@/components/common/btn'
import Collapse from '../common/Collapse'
import ImageLightbox from '../common/ImageLightbox'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { cartGroupKey, EQUIPMENT_CATEGORIES, type CartItem, type Equipment } from '../../types/equipment'
import { calcBundles, SHIFT_RE, shiftBaseName, type Bundle } from '../../utils/bundleUtils'
import ConfirmDialog from '../common/ConfirmDialog'
import { useBookmarkStore } from '../../stores/bookmarkStore'
import { useCart, loginPath, takePendingSelection } from '../../hooks/useCart'
import { useDateSelection } from '../../contexts/DateSelectionContext'
import { useAuth } from '../../contexts/AuthContext'
import { useEquipmentData, useItemName, cachedEquipmentAvailability, loadEquipmentAvailability } from '../../services/equipmentService'
import type { ReservedInfo } from '../../services/equipmentService'
import { fetchClosedDates } from '../../services/ordersService'
import { toDateKey, rescheduleCategory } from '../cart/cartHelpers'
import { dayKeysBetween, fromDateKey, shiftClosed, shiftPassed } from '../../utils/timeUtils'
import PartialDialog from '../common/PartialDialog'
import BottomSheet from '../common/BottomSheet'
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
  const [equipment, setEquipment] = useState<Equipment[]>([])
  // 數量允許暫存空字串：使用者可先清空再輸入，失焦時若無有效值會回到 1
  // 訪客被導去登入前的選取（數量），回來後還原；add＝當時按加入清單的那一列（設備或組合），登入回來自動加進去
  const [pending] = useState(() => takePendingSelection<{ quantities: Record<string, number | ''>; add?: string }>('equipment'))
  const autoAdd = useRef(pending?.add)
  const [quantities, setQuantities] = useState<Record<string, number | ''>>({})
  // 卡片模式的明細面板：sheetId＝面板裡的那一列（設備或組合），關掉後留著，滑下去的過程內容才不會先消失
  const [sheetId, setSheetId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastType, setToastType] = useState<'success' | 'error'>('success')

  // 統一 toast 入口：錯誤紅底、成功白底
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(message)
    setToastType(type)
  }
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null)

  // 使用認證 hook
  const { isAuthenticated } = useAuth()
  const navigate = useNavigate()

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
  // 這段日期手上已經有的佔用（equipmentService 留在記憶體的那份）：有就第一個畫面直接畫真的狀態，背景再抓新的
  const cachedAvail = startKey && endKey ? cachedEquipmentAvailability(startKey, endKey) : undefined

  // 該時段各設備的真實佔用量（來自生效訂單）
  const [reservedMap, setReservedMap] = useState<Record<string, ReservedInfo>>(() => cachedAvail?.reserved ?? {})
  // 逐日佔用（部分時段可借用，supabase/partial-availability.sql）；RPC 不在時為 null → 退回整段判定
  const [dailyMap, setDailyMap] = useState<Record<string, Record<string, number>> | null>(() => cachedAvail?.daily ?? null)
  // 正在開選段 popup 的設備
  const [partialItem, setPartialItem] = useState<Equipment | null>(null)
  // 正在開選時段 popup 的分時段設備（午班那個，卡片的代表）
  const [shiftItem, setShiftItem] = useState<Equipment | null>(null)
  // 目前區間的佔用查完了沒（登入回來自動加入要等它，不然會用「沒人借」去判斷；清單也等它才畫，見 ready）
  const [availLoaded, setAvailLoaded] = useState(!!cachedAvail)

  useEffect(() => {
    if (!startKey || !endKey) {
      setAvailLoaded(false)
      setReservedMap({})
      setDailyMap(null)
      return
    }
    const hit = cachedEquipmentAvailability(startKey, endKey)
    if (hit) { setReservedMap(hit.reserved); setDailyMap(hit.daily) }
    setAvailLoaded(!!hit)
    let mounted = true
    loadEquipmentAvailability(startKey, endKey)
      .then(v => { if (mounted) { setReservedMap(v.reserved); setDailyMap(v.daily) } })
      .catch(err => console.error('讀取設備佔用失敗:', err))
      .finally(() => { if (mounted) setAvailLoaded(true) })
    return () => { mounted = false }
  }, [startKey, endKey])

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
  const getAvailableQuantity = (id: string): number => {
    if (rangeDays.some(d => shiftOff(id, d))) return 0
    const stock = equipmentData[id]?.originalQuantity ?? 0
    const reserved = reservedMap[id]?.reserved ?? 0
    return Math.max(0, stock - reserved - getCartQuantity(id))
  }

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

  // 載入設備數據
  useEffect(() => {
    const equipmentArray = Object.values(equipmentData)
    setEquipment(equipmentArray)

    // 初始化數量為 1
    const initialQuantities: Record<string, number> = {}
    equipmentArray.forEach(item => {
      initialQuantities[item.id] = 1
    })
    setQuantities({ ...initialQuantities, ...pending?.quantities })
  }, [equipmentData])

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
  const incrementQuantity = (id: string) => {
    const availableQty = getMaxQuantity(id)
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
  const handleQuantityChange = (id: string, value: string) => {
    const availableQty = getMaxQuantity(id)
    const numValue = parseInt(value, 10)
    if (!isNaN(numValue) && numValue >= 1 && numValue <= availableQty) {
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
  // sets＝''：組數清空、正在打字；open＝組合卡片展開零件
  const [bundleOffer, setBundleOffer] = useState<{ item: Equipment; quantity: number; bundle: Bundle; sets: number | ''; maxSets: number; open?: boolean } | null>(null)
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
  const okDaysFor = (itemId: string): string[] => {
    const q = quantities[itemId] || 1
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
      if (room.extra <= 0) continue
      const sets = Math.min(room.extra, Math.max(1, Math.ceil(left / part.quantity)))
      return { item, quantity, bundle, sets, maxSets: room.extra }
    }
    return null
  }

  // 實際加入（單件或整組），成功後重置該設備的數量為 1
  const commitAdd = (items: CartItem[], label: string, resetId: string) => {
    // 訪客：導去登入頁，登入後回來還原數量（日期已存 localStorage）並自動加入這一件
    if (!isAuthenticated) { navigate(loginPath('equipment', { quantities, add:resetId })); return }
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
    // 檢查是否已選擇日期
    if (!hasSelectedDates) {
      showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
      return
    }

    // 分時段的設備：開視窗選時段（哪幾天、午班或晚班），不走下面的整段流程
    if (shiftGroups[item.id]) {
      if (!isAuthenticated) { navigate(loginPath('equipment', { quantities, add:item.id })); return }
      if (getEquipmentStatus(item.id) === 'unavailable') {
        const name = shiftBaseName(itemName(item.id, item.name))
        showToast(t(
          `${name} has no open slots on the dates you selected (closed, already passed or booked). Please pick other dates.`,
          `你選的日期「${name}」沒有可以借的時段（休息、已過或已被借走），請改選其他日期`
        ), 'error')
        return
      }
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
    // quantities 還是空的＝設備剛載入、登入前填的數量還沒還原
    if (!row || !isAuthenticated || !availLoaded || !hasSelectedDates || !Object.keys(quantities).length) return
    autoAdd.current = undefined
    handleAddToCart(row)
  })

  // 部分時段 popup 確認：設備日期改成選的那段，清單裡的設備一起改日期（同一次 save），再加入這件
  const confirmPartial = (startDate: string, endDate: string) => {
    if (!partialItem) return
    const item = partialItem
    setPartialItem(null)
    const quantity = quantities[item.id] || 1
    const base = rescheduleCategory(cart, 'equipment', startDate, endDate)
    const hadOthers = base.some(i => i.category === 'equipment')
    setEquipmentDates(fromDateKey(startDate), fromDateKey(endDate), equipmentDates.bookingType)
    // 整組：在清單已湊成的組數之上再加 quantity 組（零件先用單件可湊的）；單件：就這一件。日期都換成選的那段
    const b = rowBundle(item.id)
    const items = (b ? topUpItems(b, bundleRoom(b).current + quantity) : [toCartItem(item, quantity)])
      .map(i => ({ ...i, startDate, endDate }))
    const result = addToCart(items, base)
    if (!result.ok) {
      showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      return
    }
    const label = `${itemName(item.id, item.name)} ×${quantity}`
    showToast(hadOthers
      ? t(`Added ${label}. Equipment dates changed to ${startDate} – ${endDate}; the other equipment in your list was rechecked.`,
          `已加入 ${label}，設備日期改為 ${startDate} – ${endDate}，清單裡其他設備已重新檢查`)
      : t(`Added ${label}. Equipment dates changed to ${startDate} – ${endDate}.`,
          `已加入 ${label}，設備日期改為 ${startDate} – ${endDate}`))
    setQuantities(prev => ({ ...prev, [item.id]: 1 }))
  }

  // 選時段 popup 確認：午班、晚班各一個品項，days＝選的那幾天；清單裡這台原本選的整個換掉（兩班都有＝一組，押金一份）
  const confirmShift = (picked: Record<Shift, string[]>) => {
    if (!shiftItem) return
    const { evening } = shiftGroups[shiftItem.id]
    const items = ([[shiftItem, picked.noon], [evening, picked.evening]] as const)
      .filter(([, days]) => days.length > 0)
      .map(([eq, days]) => ({ ...toCartItem(eq, 1), days }))
    setShiftItem(null)
    const result = addToCart(items, cart.filter(i => i.id !== shiftItem.id && i.id !== evening.id))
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
  const getEquipmentStatus = (itemId: string): 'available' | 'partial' | 'unavailable' => {
    if (shiftGroups[itemId]) return shiftStatus(itemId) // 分時段的卡片看每一格（班 × 天）
    const b = rowBundle(itemId)
    if (!dailyMap || !rangeDays.length) return (b ? bundleRoom(b).extra : getAvailableQuantity(itemId)) > 0 ? 'available' : 'unavailable'
    const ok = okDaysFor(itemId).length
    return ok === rangeDays.length ? 'available' : ok === 0 ? 'unavailable' : 'partial'
  }

  const getStatusColor = (status: 'available' | 'partial' | 'unavailable'): string =>
    status === 'available' ? 'var(--color-green)' : status === 'partial' ? 'var(--color-orange)' : 'var(--color-pink)'

  // 一列要顯示的數字與能不能加：清單的那一列和卡片模式的明細面板共用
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
    const isAvailable = maxDayQty > 0
    const setItems = setBundle && room && hasSelectedDates ? topUpItems(setBundle, room.current + quantity) : []

    // 檢查是否達到 Light 9件限制（整組看補齊後的件數，整組算 1 件）。
    // 分時段的卡片是換掉清單裡原本選的，先拿掉再算（不然已經在清單裡的會被算兩次）
    const wouldExceedLightLimit = setBundle
      ? setItems.length > 0 && checkLittleBookingLimit(setItems).allowed === false
      : checkLittleBookingLimit({
          id: item.id,
          name: item.name,
          category: 'equipment',
          deposit: item.deposit,
          image: item.mainImage,
          quantity: quantity,
          startDate: equipmentDates.startDate ? toDateKey(equipmentDates.startDate) : '',
          endDate: equipmentDates.endDate ? toDateKey(equipmentDates.endDate) : '',
          bookingType: equipmentDates.bookingType
        }, group ? cart.filter(i => i.id !== item.id && i.id !== group.evening.id) : cart).allowed === false

    return {
      group, title, quantity, status, setBundle, maxQty, isAvailable,
      // 可借數量：部分時段顯示最好的一天可借幾件（橘字）
      shownAvail: status === 'partial' ? maxDayQty : availableQty,
      // 待繳押金數量（該時段押金未繳的佔用，見 equipment_reserved）。
      // 分時段的卡片：午班、晚班裡較多的那個（同一張單兩班都借只算一台）；組合：待繳押金的零件夠湊幾組
      onHold: setBundle
        ? Math.min(...setBundle.items.map(c => Math.floor((reservedMap[c.equipmentId]?.onHold ?? 0) / c.quantity)))
        : Math.max(reservedMap[item.id]?.onHold ?? 0, group ? reservedMap[group.evening.id]?.onHold ?? 0 : 0),
      deposit: (group?.both ?? setBundle ?? item).deposit,
      // 加入鈕亮不亮；不亮（20% 透明）仍可點，toast 說明原因
      addable: isAvailable && hasSelectedDates && !wouldExceedLightLimit && !isSuspended
    }
  }

  // 數量 − ＋（中間可輸入）：表格那一欄與明細面板共用。表格是純文字按鈕；big＝面板裡 44px 的觸控版，外面有框（線框鈕）
  const stepper = (item: Equipment, { isAvailable, quantity, maxQty }: ReturnType<typeof rowInfo>, big = false) => {
    const btn = `font-english text-sm ${big ? `w-11 h-11 rounded-lg ${BTN_OUTLINE}` : `text-white ${BTN}`}`
    return (
      <>
        <button type="button" onClick={() => decrementQuantity(item.id)} disabled={!isAvailable || quantity <= 1} aria-label={t('Fewer', '減少')} className={btn}>
          -
        </button>
        <input
          type="number"
          inputMode="numeric"
          min="1"
          max={maxQty}
          value={quantities[item.id] ?? 1}
          onChange={(e) => handleQuantityChange(item.id, e.target.value)}
          onBlur={() => handleQuantityBlur(item.id)}
          disabled={!isAvailable}
          aria-label={t('Quantity', '數量')}
          className={`font-english text-sm w-12 text-center bg-transparent border-none outline-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            !isAvailable ? 'text-white opacity-20 cursor-not-allowed' : 'text-white'
          }`}
          style={{
            MozAppearance: 'textfield',
            margin: 0
          }}
        />
        <button type="button" onClick={() => incrementQuantity(item.id)} disabled={!isAvailable || quantity >= maxQty} aria-label={t('More', '增加')} className={btn}>
          +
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
    (statusFilters.size === 0 || statusFilters.size >= 3 || statusFilters.has(getEquipmentStatus(item.id))) &&
    (!q || [item.name, itemName(item.id, item.name)].some(n => n.toLowerCase().includes(q)))
  )

  // 明細面板裡的那一列
  const sheetRow =sheetId ? [...bundleRows, ...equipment].find(r => r.id === sheetId) : undefined
  const closeSheet = () => setSheetOpen(false)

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
          onConfirm={confirmPartial}
          onCancel={() => setPartialItem(null)}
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
          「只加入…×1」連結改成整組加入左邊的「單件加入」鈕；組數同清單：桌機 − ＋ 只有字、數字可以打 */}
      {bundleOffer && (() => {
        const { item, quantity, bundle, sets, maxSets, open } = bundleOffer
        const n = sets || 1 // 數字清空打字中＝當 1
        const update = (patch: Partial<NonNullable<typeof bundleOffer>>) => setBundleOffer({ ...bundleOffer, ...patch })
        const stepCls = `font-english text-sm text-white ${STEP_BOX} ${BTN}`
        return (
          <ConfirmDialog
            isOpen
            title="要整組借嗎？"
            titleEn="Borrow as a set?"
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
                      <span>{t('Available ', '可借 ')}<span className="font-english">{maxSets}</span>{t(' sets', ' 組')}</span>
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
              <div className="flex items-center gap-4 max-md:gap-0">
                <span className="mr-auto">{t('Sets', '組數')}</span>
                <button type="button" className={stepCls} disabled={n <= 1} onClick={() => update({ sets: n - 1 })} aria-label={t('Fewer', '減少')}>-</button>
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
                  className="font-english text-sm text-white w-8 text-center bg-transparent border-none outline-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={{ MozAppearance: 'textfield', margin: 0 }}
                />
                <button type="button" className={stepCls} disabled={n >= maxSets} onClick={() => update({ sets: n + 1 })} aria-label={t('More', '增加')}>+</button>
              </div>
            </div>
          </ConfirmDialog>
        )
      })()}

      {/* 全螢幕圖片檢視 */}
      {fullscreenImage && <ImageLightbox src={fullscreenImage} alt={t('Equipment image', '設備圖片')} onClose={closeFullscreenImage} />}

      {/* 卡片模式的明細面板（2026-11-19）：從下往上滑出，由上到下＝把手、圖片、名稱（右邊收藏）、分類、押金、總數量、可借、待繳，
          最下面選數量＋加入清單。裡面不畫分隔線（2026-11-20）。開關、把手、層級見 common/BottomSheet */}
      <BottomSheet open={sheetOpen} onClose={closeSheet} label={t('Equipment details', '設備明細')}>
            {sheetRow && (() => {
              const info = rowInfo(sheetRow)
              const { group, title, status, setBundle, isAvailable, shownAvail, onHold, deposit, addable } = info
              const cat = EQUIPMENT_CATEGORIES.find(c => c.zh === sheetRow.category)
              const isBookmarked = bookmarkedIds.has(sheetRow.id)
              const line = 'flex items-center justify-between gap-4 py-2 text-xs'
              return (
                <>
                  <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-2">
                    <img src={sheetRow.mainImage} alt="" className="w-full aspect-video object-cover rounded-xl bg-black" />
                    {/* 名稱，右邊收藏 */}
                    <div className="mt-4 flex items-start gap-3">
                      <h2 className="flex-1 min-w-0 text-md text-white font-normal flex flex-wrap items-center gap-x-2 gap-y-1">
                        {title}
                      </h2>
                      <button
                        type="button"
                        onClick={() => toggleBookmark(sheetRow.id, title)}
                        aria-pressed={isBookmarked}
                        aria-label={isBookmarked ? t('Remove bookmark', '取消收藏') : t('Bookmark', '加入收藏')}
                        className={`flex text-white ${TAP} ${isBookmarked ? 'cursor-pointer' : BTN}`}
                      >
                        <span className="material-symbols-outlined" style={{ fontVariationSettings: `'FILL' ${isBookmarked ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24` }}>bookmark</span>
                      </button>
                    </div>
                    {/* 分時段的設備：時段在按加入清單後的視窗裡選；組合：一組有哪些零件 */}
                    {(group || setBundle) && (
                      <p className="mt-1 text-2xs text-gray-light">
                        {group
                          ? t('Pick noon / evening when adding', '加入清單時選午班／晚班')
                          : setBundle!.items.map(c => `${itemName(c.equipmentId, equipmentData[c.equipmentId].name)} ×${c.quantity}`).join(t(', ', '、'))}
                      </p>
                    )}
                    <span className={`${CHIP} mt-2 bg-gray-dark text-gray-light`}>{cat ? t(cat.en, cat.zh) : sheetRow.category}</span>

                    <dl className="mt-4 text-white">
                      <div className={line}>
                        <dt className="text-gray-light">{setBundle ? t('Deposit / set', '押金/組') : t('Deposit', '押金/個')}</dt>
                        <dd className="font-english">NT$ {deposit}</dd>
                      </div>
                      <div className={line}>
                        <dt className="text-gray-light">{t('Total Qty', '總數量')}</dt>
                        <dd className="font-english">{sheetRow.originalQuantity}</dd>
                      </div>
                      <div className={line}>
                        <dt className="text-gray-light">{t('Available', '可借數量')}</dt>
                        <dd className={`font-english ${!isAvailable ? 'text-gray-mid' : status === 'partial' ? 'text-orange' : ''}`}>{shownAvail}</dd>
                      </div>
                      <div className={line}>
                        <dt className="text-gray-light">
                          {t('On Hold', '待繳押金')}
                          <span className="block text-2xs">{t('Submitted, deposit not paid yet', '已送出但未繳押金的設備')}</span>
                        </dt>
                        <dd className="font-english">{onHold}</dd>
                      </div>
                    </dl>
                  </div>

                  {/* 數量＋加入清單：先收面板再加入（要選段、選時段、問整組的視窗會接著開，結果由 toast 說） */}
                  <div className="flex-shrink-0 flex items-center gap-4 px-6 py-4">
                    <div className="flex items-center">{stepper(sheetRow, info, true)}</div>
                    <button
                      type="button"
                      onClick={() => { closeSheet(); handleAddToCart(sheetRow) }}
                      aria-disabled={!addable}
                      className={`flex-1 h-11 rounded-lg bg-white text-black text-sm flex items-center justify-center gap-2 ${addable ? BTN : 'opacity-20 cursor-not-allowed'}`}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>add_shopping_cart</span>
                      {t('Add', '加入清單')}
                    </button>
                  </div>
                </>
              )
            })()}
      </BottomSheet>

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
        <div className="font-english text-xs text-gray-light text-center">
          <div>{t('Available', '可借數量')}</div>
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
              {t('Booked, deposit not paid yet', '已送出但未繳押金的設備')}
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
      {hasSelectedDates && !availLoaded ? (
        <div className="flex-1" />
      ) : filteredEquipment.length > 0 ? (
        // 設備列表 - 可滾動
        <div className={`flex-1 overflow-y-auto ${staggerCls}`} {...staggerEvents}>
            {filteredEquipment.map(item => {
              const info = rowInfo(item)
              const { group, title, status, setBundle, isAvailable, shownAvail, onHold, deposit, addable } = info
              const isBookmarked = bookmarkedIds.has(item.id)
              // 加入鈕（表格、卡片各一顆，CSS 切換）：白底圓角購物車 icon；不可加時 20% 透明但仍可點
              const addCls = `rounded-lg items-center justify-center bg-white text-black ${addable ? BTN : 'opacity-20 cursor-not-allowed'}`
              const addIcon = <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>add_shopping_cart</span>

              return (
                <div
                  key={item.id}
                  className={`relative grid ${tableCols} gap-4 @[1040px]:gap-6 @min-[820px]:@max-[940px]:gap-x-3 card:grid-cols-[6px_64px_1fr_44px] card:gap-x-3 card:gap-y-1.5 py-3 card:py-4 border-b border-gray-mid items-center`}
                >
                  {/* 狀態指示器 - 獨立的 grid 列 */}
                  <div className="h-full w-full card:row-span-2" style={{ backgroundColor: getStatusColor(status) }} />

                  {/* Bookmark（font-variation-settings 是整組覆寫：只寫 FILL 會把全域的 wght/opsz 洗掉、線條變粗，所以所有軸都要帶）；
                      卡片模式收藏在明細面板裡 */}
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

                  {/* 設備圖片（點了全螢幕）；卡片模式整張卡片是開明細的鈕（最下面 after:inset-0），圖片疊在它上面才點得到 */}
                  <div
                    className="w-[80px] h-[80px] @min-[820px]:@max-[940px]:w-16 @min-[820px]:@max-[940px]:h-16 card:w-16 card:h-16 card:col-start-2 card:row-start-1 card:row-span-2 card:relative card:z-[1] flex-shrink-0 cursor-pointer overflow-hidden rounded-lg"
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
                        組合的零件不列在這裡：表格在「內容」那一欄點 ⓘ 看，卡片模式在明細面板裡 */}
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

                  {/* 數字欄：表格時 contents＝各佔一格；卡片時併一列，只留押金、總數量（可借、待繳在明細面板） */}
                  <div className="contents card:flex card:flex-wrap card:items-baseline card:gap-x-3 card:gap-y-1 card:col-start-3 card:row-start-2 card:self-start">
                  {/* 總數量 */}
                  <div className={`text-sm card:text-xs text-center card:flex card:items-baseline card:gap-1 ${
                    !isAvailable ? 'text-gray-mid' : 'text-white'
                  }`}>
                    <div className="hidden card:block text-2xs text-gray-light">{t('Total', '總數量')}</div>
                    <span className="font-english">{item.originalQuantity}</span>
                  </div>

                  {/* 可借數量：部分時段顯示最好的一天可借幾件（橘字） */}
                  <div className={`font-english text-sm text-center card:hidden ${
                    !isAvailable ? 'text-gray-mid' : status === 'partial' ? 'text-orange' : 'text-white'
                  }`}>
                    {shownAvail}
                  </div>

                  {/* 待繳押金數量：有的話白字，借完變灰也看得出來（2026-12-18 Bernard；橘色是部分時段） */}
                  <div className={`font-english text-sm text-center card:hidden ${
                    isAvailable || onHold > 0 ? 'text-white' : 'text-gray-mid'
                  }`}>
                    {onHold}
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

                  {/* 數量調整 - +；卡片模式在明細面板裡 */}
                  <div className="flex items-center justify-center gap-4 @min-[820px]:@max-[940px]:gap-2 card:hidden">{stepper(item, info)}</div>

                  {/* 加入清單。表格：直接加入（toast 說明加不進去的原因）；
                      卡片：開明細面板，在那裡選數量再加入——after:inset-0 把點擊範圍撐到整張卡片 */}
                  <div className="flex justify-center card:col-start-4 card:row-start-1 card:row-span-2 card:justify-end">
                    <button
                      type="button"
                      onClick={() => handleAddToCart(item)}
                      aria-disabled={!addable}
                      aria-label={t('Add', '加入清單')}
                      className={`w-9 h-9 flex card:hidden ${addCls}`}
                    >
                      {addIcon}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSheetId(item.id); setSheetOpen(true) }}
                      aria-haspopup="dialog"
                      aria-label={t(`${title}: details and add to list`, `${title}：明細與加入清單`)}
                      className={`w-11 h-11 hidden card:flex after:absolute after:inset-0 ${addCls}`}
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
