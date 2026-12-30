/**
 * Cart List 組件
 * 按照租借日期分組顯示購物車項目
 */

import { BTN, BTN_OUTLINE, CHIP, STEP_BOX, TAP } from '@/components/common/btn'
import StepIcon from '@/components/common/StepIcon'
import { slidePage } from '@/utils/pageSlide'
import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ImageLightbox from '../common/ImageLightbox'
import type { CartItem, BookingType } from '../../types/equipment'
import { useCart } from '../../hooks/useCart'
import { useAuth } from '../../contexts/AuthContext'
import { useItemImages, useItemName } from '../../services/equipmentService'
import BookingDetailsDialog, { type BookingDetailsData } from '../common/BookingDetailsDialog'
import DateEditDialog from './DateEditDialog'
import { useDateGroups, type DateGroup } from './useDateGroups'
import { AREA_INLINE, formatDate, getBlockArea, getBlockImage, sortBlockIds, readCart, writeCart } from './cartHelpers'
import { useSpaceBlocks } from '../../services/spaceService'
import { useAreaName } from '../../services/contentService'
import { useT } from '../../stores/langStore'
import Collapse from '../common/Collapse'
import { calcBundles, type Bundle } from '../../utils/bundleUtils'
import { isSophomoreOrAbove } from '../../utils/gradeUtils'
import { daysLabel } from '../../utils/timeUtils'
import { useIsMobile } from '../../hooks/useIsMobile'

interface CartListProps {
  cart: CartItem[]
  onQuantityChange: (itemId: string, newQuantity: number) => void
  /** noUndo＝刪掉的是已無庫存的設備：加回來也送不出去，不給復原（2026-12-18 Bernard） */
  onRemoveItem: (itemId: string, startDate?: string, endDate?: string, noUndo?: boolean) => void
  bookingDetails: Record<string, BookingDetailsData>
  onBookingDetailsChange: (groupKey: string, data: BookingDetailsData) => void
  expiredDateKeys?: string[]
  selectedGroups?: Set<string>
  onSelectedGroupsChange?: (selectedGroups: Set<string>) => void
  /** 該品項時段已被他人訂單佔用的量（含 On Hold，useCartReserved） */
  equipmentLocked?: boolean
  spaceLocked?: boolean
  getReserved?: (item: CartItem) => number
  /** 系統自動改過數量的設備（別人先借走一部分）：品項 key（id_起租日_歸還日）→ 那一列的說明。只在清單頁，離開就不見（RentalListPage） */
  adjustNotes?: Record<string, string>
  /** 系統自動從清單拿掉的空間（被別人先借走）：照樣畫在原本那張單裡、停用＋說明，離開清單就不見 */
  removedSpaces?: CartItem[]
}


/**
 * 品項列的外框。桌機：✕ 在列的最右邊。手機（swipe）：列上不放 ✕，往左滑露出刪除鈕（2026-11-20 Bernard 定）——
 * 原生橫向捲動＋scroll-snap，不寫手勢：滑到一半放手會自己彈回或彈開；鍵盤 Tab 到刪除鈕時瀏覽器會自己捲過去。
 * 淡出（fading）放外層、缺貨變淡放內層（className），兩個 opacity 才不會互相蓋掉
 */
const ItemRow: React.FC<{
  className: string // 這一列的 grid 欄位
  swipe: boolean
  fading: boolean   // 刪除中
  onRemove: () => void
  removeLabel: string
  locked?: boolean  // 過期的空間單：✕ 停用（整張單的鎖見下面清單外層的 inert）
  open?: [label: string, onOpen: () => void] // 手機：點整列（− ＋ 以外）看明細（2026-12-30 Bernard，取代點圖放大）
  children: React.ReactNode
}> = ({ className, swipe, fading, onRemove, removeLabel, locked = false, open, children }) => (
  // 最後一列不畫底線（2026-12-07 Bernard）：一張單的品項列都是同一層的兄弟，last: 就是這張單的最後一列
  <div className={`border-b border-gray-mid last:border-b-0 transition-opacity duration-300 ${fading ? 'opacity-0' : 'opacity-100'} ${swipe ? 'flex overflow-x-auto overflow-y-hidden overscroll-x-contain snap-x snap-mandatory' : ''}`}>
    <div className={`relative grid gap-6 max-md:gap-x-3 max-md:gap-y-1 py-3 items-center ${swipe ? 'w-full shrink-0 snap-start' : ''} ${className}`}>
      {children}
      <button onClick={onRemove} disabled={locked} title={removeLabel} aria-label={removeLabel} className={`font-english text-sm text-white max-md:hidden ${TAP} ${BTN}`}>
        ✕
      </button>
      {/* 蓋在整列上，− ＋ 那塊 z-[1] 在它上面 */}
      {open && <button type="button" onClick={open[1]} aria-label={open[0]} className="absolute inset-0 cursor-pointer active:bg-white/10 -outline-offset-2" />}
    </div>
    {swipe && (
      <button
        onClick={onRemove}
        aria-label={removeLabel}
        className="shrink-0 snap-end self-center ml-3 w-16 h-16 rounded-lg bg-error text-black flex items-center justify-center cursor-pointer"
      >
        <span className="material-symbols-outlined">delete</span>
      </button>
    )}
  </div>
)

// 品項列下面的說明：被借走、數量被系統改過、借光了（2026-12-18 Bernard：寫在那一列上，不用 toast）。
// 橘字＋三角形 warning（2026-12-15 Bernard，同右欄送出條件那一條）；icon 大小寫 inline：Material 字型的 class 自帶 24px、蓋過 text-xs
const RowNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center gap-1">
    <span className="material-symbols-outlined text-orange shrink-0" style={{ fontSize: '16px' }} aria-hidden="true">warning</span>
    <span className="text-xs text-orange">{children}</span>
  </div>
)

const CartList: React.FC<CartListProps> = ({ cart, onQuantityChange, onRemoveItem, bookingDetails, onBookingDetailsChange, expiredDateKeys = [], selectedGroups: externalSelectedGroups, onSelectedGroupsChange, getReserved = () => 0, equipmentLocked = false, spaceLocked = false, adjustNotes = {}, removedSpaces = [] }) => {
  const t = useT()
  const spaceBlocks = useSpaceBlocks()
  const itemName = useItemName()
  const areaLabel = useAreaName()
  const navigate = useNavigate()
  const { isAuthenticated, currentUser } = useAuth()
  const { getOriginalQuantity, getCartQuantity, bundles } = useCart()
  // 加入購物車時存的是當下的圖片網址；顯示一律用後台最新的（含已下架／關閉的）
  const images = useItemImages()
  // 手機（md 以下）每張單的排法不同（2026-11-20 Bernard 定）：日期那一行＝日期（點了照這個日期去加東西）＋借用資訊鈕，
  // 下一行＝標籤；品項是圖片、名稱／押金上下排、押金右邊 − 數量 ＋（icon、沒有框）
  const mobile = useIsMobile()

  // 桌機展開的組：預設收著、初次載入自動展開第一組；手機一律攤開，不看這裡
  const [expandedEquipment, setExpandedEquipment] = useState<Set<string>>(new Set())
  const [expandedSpace, setExpandedSpace] = useState<Set<string>>(new Set())
  const [initialized, setInitialized] = useState(false)
  // 編號區一區借很多格時，名稱旁的 chevron 點開的那幾區（key＝起_訖_區域），預設收著
  const [openAreas, setOpenAreas] = useState<Set<string>>(new Set())
  const toggleArea = (key: string) => setOpenAreas(s => {
    const next = new Set(s)
    if (!next.delete(key)) next.add(key)
    return next
  })
  // 追蹤正在刪除的項目
  const [removingItems, setRemovingItems] = useState<Set<string>>(new Set())
  // 追蹤選中的訂單組 - 如果外部傳入則使用外部狀態，否則使用內部狀態
  const [internalSelectedGroups, setInternalSelectedGroups] = useState<Set<string>>(new Set())
  const selectedGroups = externalSelectedGroups !== undefined ? externalSelectedGroups : internalSelectedGroups
  const setSelectedGroups = (newSelectedGroups: Set<string>) => {
    if (externalSelectedGroups !== undefined && onSelectedGroupsChange) {
      onSelectedGroupsChange(newSelectedGroups)
    } else {
      setInternalSelectedGroups(newSelectedGroups)
    }
  }
  // BookingDetails Dialog 狀態
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false)
  const [currentEditingGroup, setCurrentEditingGroup] = useState<string | null>(null)
  const [currentBookingType, setCurrentBookingType] = useState<'little' | 'mass-personal' | 'mass-group'>('little')

  // DateEdit Dialog 狀態
  const [isDateEditDialogOpen, setIsDateEditDialogOpen] = useState(false)
  const [editingDateGroup, setEditingDateGroup] = useState<{
    startDate: string
    endDate: string
    dateKey: string
    category: 'equipment' | 'space'
    bookingType: 'little' | 'mass-personal' | 'mass-group'
  } | null>(null)

  // 圖片預覽狀態
  const [previewImage, setPreviewImage] = useState<string | null>(null)

  // 按日期和類別分組（空間優先、日期較早優先）
  const dateGroups = useDateGroups(cart)

  // 初次載入時自動展開第一組（手機一律攤開）
  useEffect(() => {
    if (mobile || initialized || dateGroups.length === 0) return
    const first = dateGroups[0]
    const firstKey = `${first.category}_${first.startDate}_${first.endDate}`
    if (first.category === 'equipment') {
      setExpandedEquipment(new Set([firstKey]))
    } else {
      setExpandedSpace(new Set([firstKey]))
    }
    setInitialized(true)
  }, [dateGroups, initialized, mobile])

  // 切換 Equipment 展開狀態
  const toggleEquipment = (key: string) => {
    setExpandedEquipment(prev => {
      const newSet = new Set(prev)
      if (newSet.has(key)) {
        newSet.delete(key)
      } else {
        newSet.add(key)
      }
      return newSet
    })
  }

  // 切換 Space 展開狀態
  const toggleSpace = (key: string) => {
    setExpandedSpace(prev => {
      const newSet = new Set(prev)
      if (newSet.has(key)) {
        newSet.delete(key)
      } else {
        newSet.add(key)
      }
      return newSet
    })
  }

  // 刪除帶淡出動畫：先標記 key（那一列淡出），300ms 後才真的動購物車
  const fadeThen = (key: string, run: () => void) => {
    setRemovingItems(prev => new Set(prev).add(key))
    setTimeout(() => {
      run()
      setRemovingItems(prev => {
        const newSet = new Set(prev)
        newSet.delete(key)
        return newSet
      })
    }, 300)
  }
  const handleRemoveItem = (itemId: string, startDate: string, endDate: string, noUndo = false) =>
    fadeThen(`${itemId}_${startDate}_${endDate}`, () => onRemoveItem(itemId, startDate, endDate, noUndo))

  // 手機：點品項去設備／教室頁、直接打開它的明細（庫存、件數限制、加入都是那一頁的；日期帶這張單的），返回＝回清單（2026-12-30 Bernard）。
  // 過期的單不給點。分時段的設備（雷切機）明細記在午班那個 id 上
  const openDetail = (group: { category: 'space' | 'equipment'; startDate: string; endDate: string }, bookingType: BookingType, id: string, name: string): [string, () => void] | undefined => {
    if (!mobile) return undefined
    const item = bundles.find(b => b.id.startsWith('shift:') && (b.id === id || b.items.some(i => i.equipmentId === id)))?.items[0].equipmentId ?? id
    return [t(`${name}: view details`, `${name}：查看明細`), () => slidePage('push', () => goAdd(group.category, group.startDate, group.endDate, bookingType, { item, cover: true }), true)]
  }

  // 桌機：點圖片顯示大圖（手機是看明細，見 openDetail）
  const handleImageClick = (e: React.MouseEvent, imageSrc: string) => {
    if (mobile) return
    e.stopPropagation()
    setPreviewImage(imageSrc)
  }

  // 處理編輯日期
  const handleEditDate = (startDate: string, endDate: string, dateKey: string, category: 'equipment' | 'space', bookingType: 'little' | 'mass-personal' | 'mass-group') => {
    setEditingDateGroup({ startDate, endDate, dateKey, category, bookingType })
    setIsDateEditDialogOpen(true)
  }

  // 確認編輯日期
  const handleConfirmDateEdit = (newStartDate: string, newEndDate: string) => {
    if (!editingDateGroup) return

    const { dateKey, category } = editingDateGroup

    // 更新購物車中該時段和類別的所有項目
    const currentCart = readCart()
    const updatedCart = currentCart.map((item: CartItem) => {
      const itemDateKey = `${item.startDate}_${item.endDate}`
      const itemCategory = item.category === 'equipment' ? 'equipment' : 'space'

      if (itemDateKey === dateKey && itemCategory === category) {
        return {
          ...item,
          startDate: newStartDate,
          endDate: newEndDate
        }
      }
      return item
    })

    // 保存到 localStorage
    writeCart(updatedCart)
    // 勾著的單改了日期照樣勾著
    if (selectedGroups.has(`${category}_${dateKey}`)) setSelectedGroups(new Set([...selectedGroups, `${category}_${newStartDate}_${newEndDate}`]))

    // 關閉對話框
    setIsDateEditDialogOpen(false)
    setEditingDateGroup(null)
  }

  // 處理 Add More - 導航到對應頁面
  const goAdd = (category: 'space' | 'equipment', startDate: string, endDate: string, bookingType: BookingType, state?: object) => {
    // 使用 URL 參數傳遞鎖定信息
    const params = new URLSearchParams({
      startDate,
      endDate,
      bookingType: bookingType || 'little'
    })

    if (category === 'space') {
      navigate(`/space?${params.toString()}`, { state })
    } else {
      navigate(`/equipment?${params.toString()}`, { state })
    }
  }

  // 檢查是否達到小量限制（9件）：僅小量設備組，只計本組（設備／空間分單，空間由押金 cap 限量）
  // 該品項此時段最多可借（同型錄「可借數量」）：庫存 − 他人訂單佔用 − 購物車其他時段的同設備
  const maxQtyOf = (item: CartItem) =>
    getOriginalQuantity(item.id) - getReserved(item) - (getCartQuantity(item.id) - item.quantity)

  // 清單裡組合自己一列（2026-12-03 Bernard）：購物車存的還是零件，這一列的 − ＋ ✕ 是一次動這個組合的所有零件。
  // delta＝加幾組（負的＝減；✕＝減掉全部組數）。零件不夠時清單頁自己減（RentalListPage），原本的「拆開」鈕拿掉了
  const changeSet = (group: DateGroup, bundle: Bundle, delta: number) => {
    const next = readCart()
      .map((i: CartItem) => {
        if (i.category !== 'equipment' || i.startDate !== group.startDate || i.endDate !== group.endDate) return i
        const part = bundle.items.find(c => c.equipmentId === i.id)
        return part ? { ...i, quantity: i.quantity + delta * part.quantity } : i
      })
      .filter((i: CartItem) => i.quantity > 0)
    writeCart(next)
  }

  // 件數套用組合（湊滿一組算 1 件）；可傳 +1 後的品項判斷「再加一個會不會超過」
  const isLittleBookingLimitReached = (group: DateGroup, items: CartItem[] = group.items, limit = 9): boolean =>
    group.category === 'equipment' &&
    (group.items[0]?.bookingType || 'little') === 'little' &&
    calcBundles(items, bundles).units >= limit

  // 系統拿掉的空間（被別人先借走，RentalListPage 的 removedSpaces）：照樣畫一列，停用＋說明，離開清單就不見（2026-12-18 Bernard：寫在那一列上，不用 toast）
  const takenMsg = t('Booked by someone else — removed from your list', '已被別人借走，已從清單移除')
  const ghostRow = (key: string, image: string, name: React.ReactNode) => (
    <div key={key} className="border-b border-gray-mid last:border-b-0">
      <div className="grid gap-6 max-md:gap-x-3 max-md:gap-y-1 py-3 items-center grid-cols-[80px_1fr_120px_40px] max-md:grid-cols-[64px_1fr_auto]">
        <div className="w-[80px] h-[80px] max-md:w-16 max-md:h-16 overflow-hidden rounded-lg opacity-50">
          <img src={image} alt="" className="w-full h-full object-cover" />
        </div>
        <div className="flex flex-col gap-1">
          <div className="text-sm text-white opacity-50">{name}</div>
          <RowNote>{takenMsg}</RowNote>
        </div>
      </div>
    </div>
  )
  // keptAreas＝清單裡這張單還有格子的區：那些區被拿掉的格子寫在那一區的那一列上，這裡不另外畫
  const ghostRows = (gone: CartItem[], keptAreas: ReadonlySet<string>) => {
    const byArea: Record<string, CartItem[]> = {}
    gone.filter(r => r.category === 'space-block' && !keptAreas.has(getBlockArea(r.id))).forEach(r => { (byArea[getBlockArea(r.id)] ??= []).push(r) })
    return [
      ...Object.entries(byArea).map(([area, bs]) => ghostRow(`gone-${area}`, images[bs[0].id] || getBlockImage(bs[0].id),
        <>{areaLabel(area)}{t(' (', '（')}<span className="font-english">{sortBlockIds(bs.map(b => b.id)).join(t(', ', '、'))}</span>{t(')', '）')}</>)),
      ...gone.filter(r => r.category === 'classroom').map(r => ghostRow(`gone-${r.id}`, images[r.id] || r.image, itemName(r.id, r.name)))
    ]
  }
  // 整張空間單都被拿掉了（清單裡已經沒有這個時段）：單獨列在最後，只有日期、標籤和那幾列
  const spacePeriods = new Set(dateGroups.filter(g => g.category === 'space').map(g => `${g.startDate}_${g.endDate}`))
  const goneGroups: Record<string, CartItem[]> = {}
  removedSpaces.forEach(r => { const k = `${r.startDate}_${r.endDate}`; if (!spacePeriods.has(k)) (goneGroups[k] ??= []).push(r) })

  return (
    // 空的時候撐滿外層捲動區，提示放在剩下那塊的正中間
    <div className={`w-full ${cart.length === 0 && removedSpaces.length === 0 ? 'h-full' : ''}`}>
      {cart.length === 0 && removedSpaces.length === 0 && (
        <div className="h-full flex flex-col items-center justify-center pointer-events-none">
          <p className="text-sm text-white">
            {t('This list is empty.', '此清單是空的。')}
            {/* 訪客導去登入頁（登入後預設落在型錄）；已登入直接去型錄。容器 pointer-events: none，連結要自己開回來 */}
            <Link to={isAuthenticated ? '/catalog' : '/'} className="ml-1 font-bold hover:opacity-50 pointer-events-auto">
              {isAuthenticated ? t('Start renting', '開始租借') : t('Log in to start renting', '登入以開始租借')}
            </Link>
          </p>
        </div>
      )}

      {dateGroups.map((group) => {
        const groupKey = `${group.category}_${group.startDate}_${group.endDate}`
        const dateKey = `${group.startDate}_${group.endDate}`
        // 手機一律攤開、沒有展開鈕（2026-12-30 Bernard：都是往下捲）
        const isExpanded = mobile || (group.category === 'equipment' ? expandedEquipment : expandedSpace).has(groupKey)

        // 檢查該時段是否過期
        const isExpired = expiredDateKeys.includes(dateKey)

        // 該組的押金（設備套用組合：湊滿一組只收一組），給下面「新增」鈕判斷滿了沒
        const bundleCalc = group.category === 'equipment' ? calcBundles(group.items, bundles) : null
        const rawDeposit = bundleCalc ? bundleCalc.deposit : group.items.reduce((sum: number, item: CartItem) => sum + item.deposit, 0)

        // 取得該組的租借類型
        const bookingType = group.items.length > 0 ? (group.items[0].bookingType || 'little') : 'little'

        // 新增鈕停用：小量 9 件滿、過期，或押金即時擋已滿（同 useCart.checkDepositLimit：空間個人／小量設備；
        // 團體與大量設備結算才 cap，不擋）。停用時不跳 toast
        // ponytail: 押金滿 5000 後押金 0 元的設備理論上還能加，但一律停用，少見到不值得特判
        const isAddDisabled = (group.category === 'equipment' ? equipmentLocked : spaceLocked) || isLittleBookingLimitReached(group) || isExpired ||
          (bookingType !== 'mass-group' && (group.category === 'space' || bookingType === 'little') && rawDeposit >= 5000)

        // 根據 booking type 和 category 顯示標籤
        const getCategoryLabel = () => {
          if (group.category === 'space') {
            return { en: 'Space', zh: '空間' }
          } else {
            return { en: 'Equipment', zh: '設備' }
          }
        }
        const categoryLabel = getCategoryLabel()

        const getBookingTypeLabel = () => {
          if (group.category === 'space') {
            // 空間：個人/團體
            if (bookingType === 'little') {
              return { en: 'Personal', zh: '個人' }
            } else {
              return { en: 'Group', zh: '團體' }
            }
          } else {
            // 設備：小量/大量
            if (bookingType === 'little') {
              return { en: 'Light', zh: '小量' }
            } else {
              return { en: 'Mass', zh: '大量' }
            }
          }
        }
        const bookingTypeLabel = getBookingTypeLabel()

        // 件數：設備的組合一組算 1（同清單裡組合自己一列）；空間每格、每間算 1
        const getTotalItemCount = () => bundleCalc ? bundleCalc.units : group.items.reduce((sum, item) => sum + item.quantity, 0)

        const isSelected = selectedGroups.has(groupKey)
        const toggleSelect = () => {
          const newSelected = new Set(selectedGroups)
          if (isSelected) {
            newSelected.delete(groupKey)
          } else {
            newSelected.add(groupKey)
          }
          setSelectedGroups(newSelected)
        }
        // 日期後面括號＝這張單的件數（桌機手機同，2026-12-30 Bernard）
        const dateText = <>{formatDate(group.startDate)} - {formatDate(group.endDate)}{` (${getTotalItemCount()})`}</>
        const addMore = () => goAdd(group.category, group.startDate, group.endDate, bookingType)
        const swipe = mobile && !isExpired // 品項列左滑刪除（ItemRow）；過期的單整個鎖住

        // 借用資訊鈕（每張訂單各填，設備／空間分單）：桌機在第二行（icon＋字），手機在日期那一行（只有 icon，點擊範圍撐到 44px）
        const filled = !!bookingDetails[groupKey]
        const detailsBtn = (
          <button
            onClick={() => {
              setCurrentEditingGroup(groupKey)
              setCurrentBookingType(bookingType)
              setIsDetailsDialogOpen(true)
            }}
            disabled={isExpired}
            aria-label={mobile ? (filled ? t('Booking details (filled)', '借用資訊（已填）') : t('Fill in booking details', '填寫借用資訊')) : undefined}
            className={`flex items-center justify-center gap-1 rounded-lg ${mobile ? 'relative shrink-0 w-9 h-9 after:absolute after:-inset-1' : 'h-7 pl-2 pr-3 leading-none'} ${filled ? 'bg-green' : 'bg-yellow'} ${BTN}`}
          >
            {filled ? (
              // 有底色的勾＝方頭方角、粗線（2026-12-01 Bernard；自架的 Material 字型沒有 wght 軸，check 調不粗，所以自己畫）
              <svg viewBox="0 0 24 24" className={`w-5 h-5 shrink-0 ${isExpired ? 'text-gray-light' : 'text-black'}`} fill="none" stroke="currentColor" strokeWidth="2.75" aria-hidden="true">
                <path d="M4.75 12.5l4.5 4.5 10-10" />
              </svg>
            ) : (
              <span className={`material-symbols-outlined ${isExpired ? 'text-gray-light' : 'text-black'}`} style={{ fontSize: '20px' }}>description</span>
            )}
            {!mobile && (
              <span className={`text-xs leading-none whitespace-nowrap ${isExpired ? 'text-gray-light' : 'text-black'}`}>
                {filled ? t('Filled', '資訊已填') : t('Details', '借用資訊')}
              </span>
            )}
          </button>
        )

        return (
          // 左邊 36px 留給選取的圈（絕對定位），一直都在（2026-12-30 Bernard，原本要先按「選取」）
          <div key={groupKey} className="mb-8 pl-9">
            {/* 這張單的表頭（日期、標籤、按鈕、過期提示）捲動時黏在清單頂端，只有下面的品項在捲；捲到這張單結束就被下一張推上去（2026-12-03 Bernard） */}
            <div className="sticky top-0 z-[2] bg-black">
            {/* 第一行：選取的圈 + 時間 + 借用資訊鈕（手機）／展開鈕（桌機） */}
            <div className="relative flex items-center gap-3 max-md:gap-2">
              {/* 過期訂單也可以被選中用於刪除 */}
              <button
                onClick={toggleSelect}
                className="absolute -left-9 top-1/2 -translate-y-1/2 flex items-center justify-center cursor-pointer after:absolute after:-inset-2.5"
                aria-label={isSelected ? t('Deselect order', '取消選取') : t('Select order', '選取')}
              >
                <span
                  className="material-symbols-outlined hover:opacity-50"
                  style={{ fontSize: '24px', color: isSelected ? 'var(--color-green)' : 'var(--color-gray-light)' }}
                >
                  {isSelected ? 'check_circle' : 'radio_button_unchecked'}
                </span>
              </button>

              {/* 時間。手機 text-md（18px，2026-12-30 Bernard，原本 14；後面加了件數，窄於 375 的放不下：16，窄於 360：14）；點日期＝照這個日期去加東西（桌機是第二行的「新增」鈕），不能加的時候就只是字 */}
              {/* 過期的日期黃字（同日期列的已過期，2026-12-07 Bernard：比灰字明顯）；押金、標籤照常不變灰 */}
              <h3 className={`font-english ${mobile ? 'flex-1 min-w-0 text-md max-[374px]:text-[1rem] max-[359px]:text-sm' : 'text-xl'} ${isExpired ? 'text-yellow' : 'text-white'}`}>
                {mobile && !isAddDisabled ? (
                  <button onClick={addMore} className="flex items-center text-left whitespace-nowrap cursor-pointer">
                    <span>{dateText}</span>
                    <span className="material-symbols-outlined shrink-0" style={{ fontSize: '20px' }} aria-hidden="true">chevron_right</span>
                  </button>
                ) : dateText}
              </h3>

              {/* 每張單的押金拿掉了，看總押金（2026-12-30 Bernard）；手機這裡放借用資訊鈕 */}
              {mobile && detailsBtn}

              {/* 展開鈕：只有桌機 */}
              {!mobile && (
                <button
                  onClick={() => {
                    if (group.category === 'equipment') {
                      toggleEquipment(groupKey)
                    } else {
                      toggleSpace(groupKey)
                    }
                  }}
                  aria-expanded={isExpanded}
                  aria-label={isExpanded ? t('Collapse', '收起') : t('Expand', '展開')}
                  className={`ml-auto flex items-center justify-center ${BTN}`}
                >
                  {/* 過期的單這顆不變灰：展開收起照常能用 */}
                  <span
                    className={`material-symbols-outlined transition-transform duration-300 text-white ${isExpanded ? 'rotate-180' : ''}`}
                    style={{ fontSize: '30px' }}
                  >
                    expand_more
                  </span>
                </button>
              )}
            </div>

            {/* 第二行：Tags + 填寫資訊按鈕 + Add 按鈕；手機只有 Tags */}
            <div className="flex flex-wrap items-center gap-3 py-4 max-md:gap-2 max-md:py-2">
              {/* 類別＋租借類型併成一個標籤：設備・小量／空間・團體（2026-12-01 Bernard，原本兩個；分隔號同送出確認視窗） */}
              <span className={`${CHIP} bg-gray-dark text-white`}>
                {t(`${categoryLabel.en} · ${bookingTypeLabel.en}`, `${categoryLabel.zh}・${bookingTypeLabel.zh}`)}
              </span>
              {/* 過期：標籤右邊一個黃色 chip，點了改日期（2026-12-07 Bernard：原本是標籤下面整條黃色的第三行，太搶） */}
              {isExpired && (
                <button
                  onClick={() => handleEditDate(group.startDate, group.endDate, dateKey, group.category, bookingType)}
                  className={`${CHIP} !pr-2 gap-1 bg-yellow text-black ${BTN}`}
                >
                  {t('Dates expired', '已過期，重選日期')}
                  <span className="material-symbols-outlined" style={{ fontSize: '16px' }} aria-hidden="true">edit</span>
                </button>
              )}

              {/* 靠右：桌機的操作按鈕（借用資訊、新增） */}
              <div className="ml-auto flex items-center gap-3">
                {!mobile && (
                  <>
                    {detailsBtn}
                    <button
                      onClick={addMore}
                      disabled={isAddDisabled}
                      className={`h-7 pl-2 pr-3 leading-none flex items-center justify-center gap-1 rounded-lg ${BTN_OUTLINE}`}
                    >
                      <span className="material-symbols-outlined text-md" style={{ fontSize: '20px' }}>add</span>
                      <span className="text-xs leading-none whitespace-nowrap">{t('Add', '新增')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            </div>

            {/* 項目列表 - 展開時往下滑開。日期已過期：整個清單鎖住、變淡（2026-11-20 Bernard：過期的單只能改日期或整張刪掉，
                不能再動裡面的東西）——inert 擋點擊與鍵盤，pointer-events-none 給不認得 inert 的舊瀏覽器。
                空間的單例外（2026-12-18 Bernard）：編號區「中庭（48 格）」的 chevron 過期了也要能點開看借了哪幾格，
                所以不整塊 inert，改成每一列自己鎖（ItemRow 的 locked＝✕ 停用、點圖不放大；左滑本來就關掉） */}
            <Collapse open={isExpanded}>
              <div
                ref={el => { if (el) el.inert = isExpired && group.category !== 'space' }}
                className={isExpired ? `opacity-20 ${group.category !== 'space' ? 'pointer-events-none' : ''}` : ''}
              >
                {group.category === 'space' ? (
                  // Space 項目渲染
                  (() => {
                    // 分組處理：將 space-block 按區域分組，教室保持獨立
                    const classrooms: CartItem[] = []
                    const blocksByArea: Record<string, CartItem[]> = {}

                    group.items.forEach(item => {
                      if (item.category === 'classroom') {
                        classrooms.push(item)
                      } else if (item.category === 'space-block') {
                        const area = getBlockArea(item.id)
                        if (!blocksByArea[area]) {
                          blocksByArea[area] = []
                        }
                        blocksByArea[area].push(item)
                      }
                    })

                    // 渲染分組後的項目
                    const renderedItems: JSX.Element[] = []
                    // 這張單被系統拿掉的（被別人先借走）
                    const gone = removedSpaces.filter(r => r.startDate === group.startDate && r.endDate === group.endDate)

                    // 先渲染分組的 space-block
                    Object.entries(blocksByArea).forEach(([area, blocks]) => {
                      if (blocks.length === 0) return

                      const areaName = areaLabel(area)
                      const displayImage = images[blocks[0].id] || getBlockImage(blocks[0].id)
                      const blockIds = sortBlockIds(blocks.map(b => b.id))
                      const totalDeposit = blocks.reduce((sum, b) => sum + b.deposit, 0)
                      const areaGroupKey = `${area}_${blockIds.join('_')}`
                      // 整區都借（這區開放的格子全在清單裡）＝寫「全部」，不一格一格列（2026-12-06 Bernard，同訂單明細 OrderDetail）
                      const areaIds = Object.keys(spaceBlocks).filter(id => getBlockArea(id) === area)
                      const whole = areaIds.length > 0 && areaIds.every(id => blockIds.includes(id))
                      // 格子多（超過 AREA_INLINE 格）時名稱寫「中庭（48 格）」＋chevron，點了在名稱下面展開是哪幾格（2026-12-18 Bernard：
                      // 一整串太長，但要讓人確認借了哪些，不能只寫 …；同修改訂單的組合列）。格子少照舊直接列在括號裡
                      const fold = !whole && blockIds.length > AREA_INLINE
                      const foldKey = `${group.startDate}_${group.endDate}_${area}`
                      const foldOpen = openAreas.has(foldKey)

                      // 檢查是否有任何區塊正在被刪除
                      const isRemoving = blocks.some(b => removingItems.has(`${b.id}_${group.startDate}_${group.endDate}`))
                      const goneHere = sortBlockIds(gone.filter(r => r.category === 'space-block' && getBlockArea(r.id) === area).map(r => r.id))

                      renderedItems.push(
                        <ItemRow
                          key={areaGroupKey}
                          className="grid-cols-[80px_1fr_120px_40px] max-md:grid-cols-[64px_1fr_auto]"
                          swipe={swipe}
                          fading={isRemoving}
                          // 一次刪除該區域所有區塊
                          onRemove={() => blocks.forEach(block => handleRemoveItem(block.id, group.startDate, group.endDate))}
                          removeLabel={t(`Remove all ${areaName} blocks`, `移除 ${areaName} 所有區塊`)}
                          locked={isExpired}
                        >
                          {/* 縮圖（過期的單不放大，見清單外層的鎖） */}
                          <div
                            className={`w-[80px] h-[80px] max-md:w-16 max-md:h-16 max-md:row-span-2 flex-shrink-0 overflow-hidden rounded-lg ${isExpired ? '' : 'cursor-pointer'}`}
                            onClick={(e) => { if (!isExpired) handleImageClick(e, displayImage) }}
                          >
                            <img
                              src={displayImage}
                              alt={areaName}
                              className={`w-full h-full object-cover transition-transform duration-300 ${isExpired ? '' : 'hover:scale-110'}`}
                            />
                          </div>

                          {/* 名稱（區域 + 所有編號） */}
                          {/* 這一區被別人先借走的格子：系統已經拿掉，在這一列寫是哪幾格（RentalListPage，2026-12-18 Bernard） */}
                          <div className="flex flex-col gap-1">
                            {fold ? (
                              <div className="text-sm text-white">
                                <button
                                  type="button"
                                  onClick={() => toggleArea(foldKey)}
                                  aria-expanded={foldOpen}
                                  className={`flex items-center gap-1 text-left ${BTN}`}
                                >
                                  {areaName}{t(' (', '（')}<span className="font-english">{blockIds.length}</span>{t(' blocks)', ' 格）')}
                                  <span className={`material-symbols-outlined transition-transform duration-300 ${foldOpen ? 'rotate-180' : ''}`} style={{ fontSize: '20px' }} aria-hidden="true">expand_more</span>
                                </button>
                                <Collapse open={foldOpen}>
                                  <p className="pt-1 text-xs text-gray-light font-english">{blockIds.join(t(', ', '、'))}</p>
                                </Collapse>
                              </div>
                            ) : (
                              <div className="text-sm text-white">
                                {areaName}{t(' (', '（')}{whole ? t('All', '全部') : <span className="font-english">{blockIds.join(t(', ', '、'))}</span>}{t(')', '）')}
                              </div>
                            )}
                            {goneHere.length > 0 && (
                              <RowNote>
                                <span className="font-english">{goneHere.join(t(', ', '、'))}</span> {t('booked by someone else — removed from your list', '已被別人借走，已從清單移除')}
                              </RowNote>
                            )}
                          </div>

                          {/* 押金（總和） */}
                          <div className="font-english text-sm text-white text-center max-md:col-start-2 max-md:col-span-2 max-md:row-start-2 max-md:text-left">
                            NT$ {totalDeposit.toLocaleString()}
                          </div>
                        </ItemRow>
                      )
                    })

                    // 再渲染教室
                    classrooms.forEach(item => {
                      const isRemoving = removingItems.has(`${item.id}_${group.startDate}_${group.endDate}`)

                      renderedItems.push(
                        <ItemRow
                          key={item.id}
                          className="grid-cols-[80px_1fr_120px_40px] max-md:grid-cols-[64px_1fr_auto]"
                          swipe={swipe}
                          fading={isRemoving}
                          onRemove={() => handleRemoveItem(item.id, group.startDate, group.endDate)}
                          removeLabel={t('Remove', '移除')}
                          locked={isExpired}
                          open={isExpired ? undefined : openDetail(group, bookingType, item.id, itemName(item.id, item.name))}
                        >
                          {/* 縮圖（過期的單不放大） */}
                          <div
                            className={`w-[80px] h-[80px] max-md:w-16 max-md:h-16 max-md:row-span-2 flex-shrink-0 overflow-hidden rounded-lg ${isExpired ? '' : 'cursor-pointer'}`}
                            onClick={(e) => { if (!isExpired) handleImageClick(e, images[item.id] || item.image) }}
                          >
                            <img
                              src={images[item.id] || item.image}
                              alt={item.name}
                              className={`w-full h-full object-cover transition-transform duration-300 ${isExpired ? '' : 'hover:scale-110'}`}
                            />
                          </div>

                          {/* 名稱 */}
                          <div className="text-sm text-white">
                            {itemName(item.id, item.name)}
                          </div>

                          {/* 押金 */}
                          <div className="font-english text-sm text-white text-center max-md:col-start-2 max-md:col-span-2 max-md:row-start-2 max-md:text-left">
                            NT$ {item.deposit.toLocaleString()}
                          </div>
                        </ItemRow>
                      )
                    })

                    renderedItems.push(...ghostRows(gone, new Set(Object.keys(blocksByArea))))
                    return renderedItems
                  })()
                ) : (
                  // Equipment 項目渲染：先列湊成的組合（一組一列，2026-12-03 Bernard：原本是表頭的一個標籤、零件各列一列），再列湊不成組的單件
                  <>
                  {bundleCalc?.sets.map(s => {
                    const b = s.bundle
                    const key = `bundle:${b.id}_${group.startDate}_${group.endDate}`
                    const parts = b.items.flatMap(c => {
                      const item = group.items.find(i => i.id === c.equipmentId)
                      return item ? [{ per: c.quantity, item }] : []
                    })
                    // 零件被借光（別人先送出、一個都不剩）：這一列停用，學生自己 ✕ 整組（還剩一些的，清單頁已經自己減了）
                    const short = isExpired || equipmentLocked ? [] : parts.filter(p => p.item.quantity > maxQtyOf(p.item)).map(p => p.item)
                    const dim = short.length > 0 ? 'opacity-50' : ''
                    const partNotes = parts.map(p => adjustNotes[`${p.item.id}_${group.startDate}_${group.endDate}`]).filter(Boolean)
                    // 多一組：每個零件都還借得到，且小量 9 件沒超過（一組算 1 件）
                    const plusSet = group.items.map(i => {
                      const c = b.items.find(c => c.equipmentId === i.id)
                      return c ? { ...i, quantity: i.quantity + c.quantity } : i
                    })
                    const canIncrement = isExpired || (!dim && parts.every(p => p.item.quantity + p.per <= maxQtyOf(p.item)) && !isLittleBookingLimitReached(group, plusSet, 10))
                    const canDecrement = isExpired || (!dim && s.count > 1)
                    const image = b.image || images[parts[0]?.item.id] || parts[0]?.item.image
                    return (
                      <ItemRow
                        key={key}
                        className="grid-cols-[80px_1fr_140px_120px_40px] max-md:grid-cols-[64px_1fr_auto]"
                        swipe={swipe}
                        fading={removingItems.has(key)}
                        onRemove={() => fadeThen(key, () => changeSet(group, b, -s.count))}
                        removeLabel={t('Remove set', '移除整組')}
                        open={openDetail(group, bookingType, b.id, itemName(b.id, b.name))}
                      >
                        <div
                          className={`w-[80px] h-[80px] max-md:w-16 max-md:h-16 max-md:row-span-2 flex-shrink-0 overflow-hidden cursor-pointer rounded-lg ${dim}`}
                          onClick={(e) => handleImageClick(e, image)}
                        >
                          <img src={image} alt={b.name} className="w-full h-full object-cover transition-transform duration-300 hover:scale-110" />
                        </div>

                        {/* 名稱＋組合標籤（同設備頁的組合那一列）；下面一行是一組裡有什麼（分時段的雷切機帶借的日子） */}
                        <div className="flex flex-col gap-1 max-md:col-span-2">
                          <div className={`flex items-center gap-2 text-sm text-white ${dim}`}>
                            {itemName(b.id, b.name)}
                            <span className={`${CHIP} bg-white text-black`}>{t('Set', '組合')}</span>
                          </div>
                          <div className={`text-xs text-gray-light ${dim}`}>
                            {parts.map(p => `${itemName(p.item.id, p.item.name)} ×${p.per}${p.item.days ? ` ${daysLabel(p.item.days, t(', ', '、'))}` : ''}`).join(t(', ', '、'))}
                          </div>
                          {partNotes.map(n => <RowNote key={n}>{n}</RowNote>)}
                          {short.length > 0 && (
                            <RowNote>
                              {short.map(i => itemName(i.id, i.name)).join(t(', ', '、'))} {t('out of stock — please remove', '已無庫存，請移除')}
                            </RowNote>
                          )}
                        </div>

                        {/* 組數 */}
                        <div className={`flex items-center justify-center gap-2 relative z-[1] max-md:col-start-3 max-md:row-start-2 ${dim}`}>
                          <button onClick={() => changeSet(group, b, -1)} disabled={equipmentLocked || !canDecrement} aria-label={t('Fewer', '減少')} className={`font-english text-sm text-white ${STEP_BOX} ${BTN}`}><StepIcon name="remove" /></button>
                          <span className="font-english text-sm text-white w-8 text-center">{s.count}</span>
                          <button onClick={() => changeSet(group, b, 1)} disabled={equipmentLocked || !canIncrement} aria-label={t('More', '增加')} className={`font-english text-sm text-white ${STEP_BOX} ${BTN}`}><StepIcon name="add" /></button>
                        </div>

                        {/* 押金（以組計）；手機在名稱下面 */}
                        <div className={`font-english text-sm text-white text-center max-md:col-start-2 max-md:row-start-2 max-md:text-left ${dim}`}>
                          NT$ {(b.deposit * s.count).toLocaleString()}
                        </div>
                      </ItemRow>
                    )
                  })}
                  {group.items.map(item => {
                    // 這個設備扣掉組合用掉的，剩下的才是單件這一列（全被組合用掉就不列）
                    const qty = bundleCalc ? bundleCalc.left[item.id] ?? 0 : item.quantity
                    if (qty <= 0) return null
                    const inSets = item.quantity - qty
                    const isRemoving = removingItems.has(`${item.id}_${group.startDate}_${group.endDate}`)
                    // 計算這個設備的最大可用數量（同型錄「可借數量」）
                    // 庫存 - 該時段他人訂單佔用（含 On Hold）- (購物車中所有相同設備的數量 - 當前這個項目的數量)
                    const totalStock = getOriginalQuantity(item.id) - getReserved(item)
                    const otherItemsQty = getCartQuantity(item.id) - item.quantity
                    const maxQtyForThisItem = totalStock - otherItemsQty

                    // 日期已過期：新時段的庫存未知，先改日期才能調數量（也不判缺貨）——整個清單已經鎖住變淡（見上面 inert），
                    // 這裡的 − ＋ 不另外停用，免得淡上加淡
                    // 檢查小量設備 9 件限制（本組已達 9 件即禁止增加）
                    // （補齊組合的最後一個零件會讓件數變少，所以看 +1 之後是否超過 9）
                    const plusOne = group.items.map(i => (i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i))
                    // 借光了（別人先送出、一個都不剩；還剩一些的清單頁已經把數量改成剩下的）：這一列停用、− ＋ 不能按，學生自己 ✕ 移除（2026-12-18 Bernard）
                    const isOutOfStock = !equipmentLocked && !isExpired && item.quantity > maxQtyForThisItem
                    const dim = isOutOfStock ? 'opacity-50' : ''
                    const note = adjustNotes[`${item.id}_${group.startDate}_${group.endDate}`]
                    const canIncrement = isExpired || (!isOutOfStock && item.quantity < maxQtyForThisItem && !isLittleBookingLimitReached(group, plusOne, 10))
                    const canDecrement = isExpired || (!isOutOfStock && qty > 1)

                    return (
                      <ItemRow
                        key={item.id}
                        className="grid-cols-[80px_1fr_140px_120px_40px] max-md:grid-cols-[64px_1fr_auto]"
                        swipe={swipe}
                        fading={isRemoving}
                        // 有一部分在組合裡：✕ 只拿掉單件這幾個，組合那一列不動
                        onRemove={() => inSets > 0
                          ? fadeThen(`${item.id}_${group.startDate}_${group.endDate}`, () => onQuantityChange(item.id, inSets))
                          : handleRemoveItem(item.id, group.startDate, group.endDate, isOutOfStock)}
                        removeLabel={t('Remove', '移除')}
                        open={openDetail(group, bookingType, item.id, itemName(item.id, item.name))}
                      >
                        {/* 縮圖 */}
                        <div
                          className={`w-[80px] h-[80px] max-md:w-16 max-md:h-16 max-md:row-span-2 flex-shrink-0 overflow-hidden cursor-pointer rounded-lg ${dim}`}
                          onClick={(e) => handleImageClick(e, images[item.id] || item.image)}
                        >
                          <img
                            src={images[item.id] || item.image}
                            alt={item.name}
                            className="w-full h-full object-cover transition-transform duration-300 hover:scale-110"
                          />
                        </div>

                        {/* 名稱和庫存狀態（停用時只有名稱變淡，下面的說明照常橘字） */}
                        <div className="flex flex-col gap-1 max-md:col-span-2">
                          <div className={`text-sm text-white ${dim}`}>
                            {itemName(item.id, item.name)}
                          </div>
                          {/* 分時段的設備（雷切機）：借的是哪幾天 */}
                          {item.days && (
                            <div className={`font-english text-xs text-gray-light ${dim}`}>{daysLabel(item.days, t(', ', '、'))}</div>
                          )}
                          {note && <RowNote>{note}</RowNote>}
                          {isOutOfStock && (
                            <RowNote>
                              {item.days
                                ? t('Slot has passed, is taken or is outside your dates — remove it and pick again', '時段已過、已被借走或不在租借日期內，請移除後重選')
                                : t('Out of stock — please remove', '已無庫存，請移除')}
                            </RowNote>
                          )}
                        </div>

                        {/* 數量調整。手機：在押金那一行的右邊（2026-12-30 Bernard，原本跟名稱同一行；名稱因此可以用到整列寬），− ＋ 是 icon、沒有框（同設備明細頁），點擊範圍撐到 44px */}
                        <div className={`flex items-center justify-center gap-2 relative z-[1] max-md:col-start-3 max-md:row-start-2 ${dim}`}>
                          <button
                            onClick={() => onQuantityChange(item.id, item.quantity - 1)}
                            disabled={equipmentLocked || !canDecrement}
                            aria-label={t('Fewer', '減少')}
                            className={`font-english text-sm text-white ${STEP_BOX} ${BTN}`}
                          >
                            <StepIcon name="remove" />
                          </button>
                          <span className="font-english text-sm text-white w-8 text-center">
                            {qty}
                          </span>
                          <button
                            onClick={() => onQuantityChange(item.id, item.quantity + 1)}
                            disabled={equipmentLocked || !canIncrement}
                            aria-label={t('More', '增加')}
                            className={`font-english text-sm text-white ${STEP_BOX} ${BTN}`}
                          >
                            <StepIcon name="add" />
                          </button>
                        </div>

                        {/* 押金；手機在名稱下面 */}
                        <div className={`font-english text-sm text-white text-center max-md:col-start-2 max-md:row-start-2 max-md:text-left ${dim}`}>
                          NT$ {(item.deposit * qty).toLocaleString()}
                        </div>
                      </ItemRow>
                    )
                  })}
                  </>
                )}
              </div>
            </Collapse>
          </div>
        )
      })}

      {Object.entries(goneGroups).map(([k, items]) => (
        <div key={`gone-${k}`} className="mb-8 pl-9">
          <h3 className={`font-english ${mobile ? 'text-sm' : 'text-xl'} text-white opacity-50`}>
            {formatDate(items[0].startDate)} - {formatDate(items[0].endDate)}
          </h3>
          <div className="py-4 max-md:py-2">
            <span className={`${CHIP} bg-gray-dark text-white`}>
              {(items[0].bookingType || 'little') === 'little' ? t('Space · Personal', '空間・個人') : t('Space · Group', '空間・團體')}
            </span>
          </div>
          {ghostRows(items, new Set())}
        </div>
      ))}

      {/* 圖片預覽 */}
      {previewImage && <ImageLightbox src={previewImage} alt={t('Equipment image', '設備圖片')} onClose={() => setPreviewImage(null)} />}

      {/* 借用資訊對話框 */}
      <BookingDetailsDialog
        isOpen={isDetailsDialogOpen}
        bookingType={currentBookingType}
        pickupDate={(() => {
          // 大量設備單：起租日＝取件日，對話框據此列繳押金／取件時段
          const g = dateGroups.find(g => `${g.category}_${g.startDate}_${g.endDate}` === currentEditingGroup)
          return g?.category === 'equipment' && currentBookingType === 'mass-personal' ? g.startDate : undefined
        })()}
        needsProof={(() => {
          // 雷切機一年級要授課教師核可（年級空白從嚴，同 A508；server 端 submit_orders 同檢查）
          const g = dateGroups.find(g => `${g.category}_${g.startDate}_${g.endDate}` === currentEditingGroup)
          return !!g?.items.some(i => i.name.includes('雷切')) &&
            (currentUser?.role ?? 'student') === 'student' && !isSophomoreOrAbove(currentUser?.year)
        })()}
        initialData={currentEditingGroup ? bookingDetails[currentEditingGroup] : undefined}
        onConfirm={(data) => {
          if (currentEditingGroup) {
            onBookingDetailsChange(currentEditingGroup, data)
          }
          setIsDetailsDialogOpen(false)
          setCurrentEditingGroup(null)
        }}
        onCancel={() => {
          setIsDetailsDialogOpen(false)
          setCurrentEditingGroup(null)
        }}
      />

      {/* 日期編輯對話框 */}
      {editingDateGroup && (
        <DateEditDialog
          isOpen={isDateEditDialogOpen}
          currentStartDate={editingDateGroup.startDate}
          currentEndDate={editingDateGroup.endDate}
          bookingType={editingDateGroup.bookingType}
          category={editingDateGroup.category}
          onConfirm={handleConfirmDateEdit}
          onCancel={() => {
            setIsDateEditDialogOpen(false)
            setEditingDateGroup(null)
          }}
        />
      )}
    </div>
  )
}

export default CartList
