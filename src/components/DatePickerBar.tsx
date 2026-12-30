/**
 * 時間選擇欄組件
 * Fixed 在 main 內部底部的日期選擇器
 * 支援設備和空間各自獨立的日期選擇
 * 桌機（lg 以上）：一列（類型、起訖日、重置〔icon＋字〕），點起租日往上展開雙月日曆，選完歸還日自動收。
 * lg 以下（2026-11-19 改版，2026-12-28 Bernard 再改）：頁面上只有類型 chip 一排、日期＋編輯鈕一排；按下去從下往上滑出面板選類型（膠囊開關）、起訖日，確定收起；
 * 再點起訖日，日曆面板疊在上面（月份往下捲、底部重置），日曆裡選的是暫存，按確定才寫入。類型是點了就套用，OK 只是收起。
 * 「已選日期」清單 2026-12-28 拿掉（Bernard）：一類一次只有一張單，日期列本來就跟著購物車那張，沒有別的可選。
 * 購物車裡已有這一類的單（還沒送出）時，日期就是那張單的（2026-11-20）：顯示它的日期與類型、不能另選，過期的也照樣顯示（黃字＋已過期）；
 * 點日期＝改這張單的日期（DateEditDialog，購物車裡的東西一起改），或到購物車清掉。
 */

import { BTN, BTN_INVERT, CHIP } from '@/components/common/btn'
import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import Calendar from './Calendar'
import BottomSheet from './common/BottomSheet'
import DateEditDialog from './cart/DateEditDialog'
import { cartKey, readCart, writeCart, formatYmd, formatDate as formatDateFull, toDateKey } from './cart/cartHelpers'
import { maxStartDate, minEndDate, minStartDate, periodExpired } from '../utils/timeUtils'
import { useToast } from '../hooks/useToast'
import { lateReturnMsg } from '../hooks/useCart'
import { useDateSelection } from '../contexts/DateSelectionContext'
import { useAuth } from '../contexts/AuthContext'
import { useConfirmDialog } from '../hooks/useConfirmDialog'
import { fetchMyOrders } from '../services/ordersService'
import { maxRentalDays } from '../utils/gradeUtils'
import type { BookingType, CartItem } from '../types/equipment'
import { useT } from '../stores/langStore'
import CloseButton from './common/CloseButton'
import PillSwitch from './common/PillSwitch'
import { useMedia } from '../hooks/useIsMobile'
import { useEnterConfirm } from '../hooks/useEnterConfirm'

// 未歸還的訂單（見元件裡的 openOrders）；上次查到的留在模組層，依學號分開，換帳號不會拿到上一個人的
type OpenOrder = { rentalNumber: string; startDate: string; endDate: string; isEquip: boolean; isMass: boolean; modifiable: boolean }
let openOrdersCache: { studentId: string; rows: OpenOrder[] } | null = null

interface DatePickerBarProps {
  type: 'equipment' | 'space'
}

const DatePickerBar: React.FC<DatePickerBarProps> = ({ type }) => {
  const t = useT()
  const { currentUser } = useAuth()
  const navigate = useNavigate()
  const { confirm, confirmDialog } = useConfirmDialog()
  const { showToast, toastElement } = useToast()
  const [isExpanded, setIsExpanded] = useState(false)
  const [originalDates, setOriginalDates] = useState<{
    startDate: Date | null
    endDate: Date | null
  }>({ startDate: null, endDate: null })
  // 正在改日期的那張購物車的單（DateEditDialog）
  const [editingExpired, setEditingExpired] = useState<{
    startDate: string
    endDate: string
    bookingType: BookingType
  } | null>(null)
  // 購物車變了就 bump（加入、移除、改日期、另一台同步進來：cartHelpers 寫入時會發 storage 事件），重新讀取購物車
  const [cartVersion, setCartVersion] = useState(0)
  useEffect(() => {
    const bump = (e: StorageEvent) => { if (e.key === cartKey()) setCartVersion(v => v + 1) }
    window.addEventListener('storage', bump)
    return () => window.removeEventListener('storage', bump)
  }, [])

  const {
    equipmentDates,
    setEquipmentDates,
    clearEquipmentDates,
    getCurrentEquipmentDates,
    switchEquipmentBookingType,
    spaceDates,
    setSpaceDates,
    clearSpaceDates,
    getCurrentSpaceDates,
    switchSpaceBookingType
  } = useDateSelection()

  // 根據 type 選擇對應的日期
  const currentDates = type === 'equipment' ? getCurrentEquipmentDates() : getCurrentSpaceDates()
  const startDate = currentDates.startDate
  const endDate = currentDates.endDate
  const bookingType = currentDates.bookingType
  const isMass = bookingType === 'mass-personal' || bookingType === 'mass-group'

  // lg 以下的版面（同設備／空間頁左欄收到上方的分界）
  const compact = useMedia('(width < 64rem)')
  const [editing, setEditing] = useState(false) // 選類型與日期的面板
  // 日曆面板：開著時的暫存選擇，按確定才寫入。關掉時 draft 留著，面板滑下去的過程日期才不會先消失
  const [calOpen, setCalOpen] = useState(false)
  const [draft, setDraft] = useState<{ start: Date | null; end: Date | null }>({ start: null, end: null })
  const [draftLate, setDraftLate] = useState(false) // 歸還日選了今天但已過營業時間（toast 會被面板蓋住，改顯示在確定鈕旁邊）
  // 只選了起租日不能確定；兩個都清空可以（＝清掉日期）
  const canConfirmDraft = !!draft.start === !!draft.end
  const confirmDraft = () => {
    if (type === 'equipment') setEquipmentDates(draft.start, draft.end, bookingType)
    else setSpaceDates(draft.start, draft.end, bookingType)
    setCalOpen(false)
  }
  useEnterConfirm(compact && editing, () => setEditing(false))
  useEnterConfirm(compact && calOpen, confirmDraft, canConfirmDraft)

  const minSelectableDate = minStartDate(type, bookingType)

  // 格式化日期顯示
  const formatDate = (date: Date | null): string => {
    if (!date) return '----/--/--'
    return formatYmd(date)
  }

  // 處理日期選擇
  const handleDateSelect = (start: Date | null, end: Date | null) => {
    // 過了今天最後營業時間，歸還日不能是今天：留著起租日，請使用者再選歸還日
    if (end && end < minEndDate()) {
      showToast(lateReturnMsg())
      end = null
    }
    if (type === 'equipment') {
      setEquipmentDates(start, end, bookingType)
    } else {
      setSpaceDates(start, end, bookingType)
    }

    // 如果選擇了歸還日（完整日期範圍），自動關閉日曆
    if (start && end) {
      setIsExpanded(false)
    }
  }

  // ---- 一類別一張（rental-rules §5、新規則 7）：選日期／切類型的當下就擋，不用等到購物車或送單 ----
  const isMassType = (bt: BookingType) => bt !== 'little'
  const typeLabel = (bt: BookingType) =>
    !isMassType(bt) ? (type === 'space' ? '個人' : '小量') : (type === 'space' ? '團體' : '大量')
  const what = type === 'space' ? '空間' : '設備'
  // 英文版（confirm 的 messageEn 用）
  const typeLabelEn = (bt: BookingType) =>
    !isMassType(bt) ? (type === 'space' ? 'personal' : 'light') : (type === 'space' ? 'group' : 'mass')
  const whatEn = type === 'space' ? 'space' : 'equipment'
  const periodText = (s: string, e: string) => `${formatDateFull(s)} – ${formatDateFull(e)}`

  // 未歸還的訂單（待繳押金／租借中／逾期）：設備、空間各要等上一張歸還才能再借，小量與大量、個人與團體不能並存（系秘也受限）；
  // 進頁面查一次，查不到就不擋——送單時 submit_orders 仍會擋。
  // 上次查到的先拿來用、背景再查（openOrdersCache）：不然每次進頁面，查到之前日期列會先照購物車畫一次再清掉＝閃一下（2026-12-14 Bernard）
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>(() =>
    openOrdersCache && openOrdersCache.studentId === currentUser?.studentId ? openOrdersCache.rows : [])
  useEffect(() => {
    if (!currentUser) { setOpenOrders([]); return }
    const sid = currentUser.studentId
    let alive = true
    fetchMyOrders()
      .then(rows => {
        const open: OpenOrder[] = rows
          .filter(o => o.status === 'pending' || o.status === 'in-progress' || o.status === 'overdue')
          .map(o => ({
            rentalNumber: o.rental_number,
            startDate: o.start_date,
            endDate: o.end_date,
            isEquip: o.order_items.some(i => i.item_type === 'equipment'),
            isMass: o.booking_type !== 'little',
            // 設備單（小量／大量）待繳押金／已繳待取件／租借中 → 可直接改原單加設備（情境 3）
            modifiable: o.order_items.some(i => i.item_type === 'equipment') && o.status !== 'overdue'
          }))
        openOrdersCache = { studentId: sid, rows: open }
        if (alive) setOpenOrders(open)
      })
      .catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.studentId])
  const openOrder = openOrders.find(o => o.isEquip === (type === 'equipment'))
  // 同類別有未歸還單時，之前存下的日期也不能用（例：選完日期後學會才幫忙建單、或換了帳號）：直接清掉，
  // 不然日期列看起來能用、東西也加得進清單，到送單才被 submit_orders 擋
  useEffect(() => {
    if (!openOrder || (!startDate && !endDate)) return
    if (type === 'equipment') setEquipmentDates(null, null, bookingType)
    else setSpaceDates(null, null, bookingType)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openOrders, bookingType, startDate, endDate])

  const promptOpenOrder = async (o: (typeof openOrders)[number]) => {
    const bt: BookingType = o.isMass ? 'mass-personal' : 'little' // 那張單的類型（typeLabel 只看小量／大量）
    // 設備單常是忘了還有一張：不用另開新單，直接帶去修改那張
    if (o.modifiable) {
      const edit = await confirm({
        title: '已有一張訂單', titleEn: 'Existing Order',
        message: `您已有一張${typeLabel(bt)}${what}訂單（${o.rentalNumber}，${periodText(o.startDate, o.endDate)}），` +
          `學會規定設備、空間各只能有一張未歸還的訂單。要加設備請直接修改這張訂單。`,
        messageEn: `You already have a ${typeLabelEn(bt)} ${whatEn} order (${o.rentalNumber}, ${periodText(o.startDate, o.endDate)}). ` +
          `The SA allows one unreturned equipment order and one unreturned space order at a time — to add equipment, edit that order instead.`,
        confirmText: 'Edit Order', confirmTextZh: '修改訂單'
      })
      if (edit) navigate('/profile', { state: { editOrder: o.rentalNumber } })
      return
    }
    const ok = await confirm({
      title: '尚有未歸還的訂單', titleEn: 'Unreturned Order',
      message: `您有一張未歸還的${typeLabel(bt)}${what}訂單（${o.rentalNumber}，${periodText(o.startDate, o.endDate)}），` +
        `學會規定上一張歸還後才能再借${what}，目前無法選擇日期。`,
      messageEn: `You have an unreturned ${typeLabelEn(bt)} ${whatEn} order (${o.rentalNumber}, ${periodText(o.startDate, o.endDate)}). ` +
        `The SA requires it to be returned before you book ${whatEn} again, so you can’t pick dates yet.`,
      confirmText: 'View Orders', confirmTextZh: '查看訂單'
    })
    if (ok) navigate('/profile')
  }

  // 購物車裡同類別的訂單（一次只能一張；舊購物車可能多張，過期的優先——要先 Renew）。
  // match 可再篩租借類型（切類型時只找「另一種」類型）
  const findCartOrder = (match: (bt: BookingType) => boolean = () => true) => {
    const items = readCart().filter(item =>
      (item.category === 'equipment' ? 'equipment' : 'space') === type && match(item.bookingType || 'little')
    )
    if (items.length === 0) return null
    const isExpired = (i: CartItem) => periodExpired(i.startDate)
    const pick = items.find(isExpired) ?? items[0]
    return {
      startDate: pick.startDate,
      endDate: pick.endDate,
      bookingType: (pick.bookingType || 'little') as BookingType,
      isExpired: isExpired(pick)
    }
  }

  // 購物車裡已有這一類的單（還沒送出）：日期列就是那張單的日期與類型（2026-11-20 Bernard 定：一類一次只有一張單，
  // 加入之後日期就不能另選），過期的也照樣顯示（黃字＋「已過期」，加入時 useCart 會擋）。
  // 要換＝改這張單的日期（DateEditDialog，購物車一起改）或到購物車清掉。購物車沒有這一類的單才是自己選。
  // DateSelectionContext 這時不自動往後推日期（不然跟這裡互相蓋）。有未歸還的訂單時不管（上面那個 effect 會清空，兩邊都動會互相打架）
  const studentId = currentUser?.studentId
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cartOrder = useMemo(() => findCartOrder(), [cartVersion, studentId, type])
  useEffect(() => {
    if (openOrder || !cartOrder) return
    const same = cartOrder.bookingType === bookingType && !!startDate && !!endDate &&
      toDateKey(startDate) === cartOrder.startDate && toDateKey(endDate) === cartOrder.endDate
    if (!same) handleSelectExistingDate(cartOrder.startDate, cartOrder.endDate, cartOrder.bookingType)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartOrder, openOrder, bookingType, startDate, endDate])
  // 日期列上的日期是購物車那張過期的單：黃字＋「已過期」
  const cartExpired = !!cartOrder?.isExpired && !openOrder

  // 購物車已有同類別訂單時的提示：過期 → Renew（開日期編輯）；切到另一種類型 → 已達上限（前往購物車）；
  // 點日期 → 日期就是這張訂單的，要換就改這張單的日期（開日期編輯）或到購物車清掉
  const promptCartOrder = async (c: NonNullable<ReturnType<typeof findCartOrder>>, newType?: BookingType) => {
    const period = periodText(c.startDate, c.endDate)
    if (c.isExpired) {
      const ok = await confirm({
        title: '訂單需要重新選擇日期', titleEn: 'Renew Required',
        message: `購物車內的${typeLabel(c.bookingType)}${what}訂單（${period}）已過期，需要重新選擇日期（Renew）才能送出。\n` +
          `${what}一次只能有一張訂單，請先處理這張訂單。`,
        messageEn: `The ${typeLabelEn(c.bookingType)} ${whatEn} order in your cart (${period}) has expired. Please pick new dates (Renew) before submitting.\n` +
          `You can only have one ${whatEn} order at a time, so please deal with this one first.`,
        confirmText: 'Renew', confirmTextZh: '重新選擇日期'
      })
      if (ok) setEditingExpired({ startDate: c.startDate, endDate: c.endDate, bookingType: c.bookingType })
    } else if (newType) {
      const ok = await confirm({
        title: '已達訂單上限', titleEn: 'Order Limit Reached',
        message: `購物車已有一張${typeLabel(c.bookingType)}${what}訂單（${period}），${what}一次只能有一張訂單，` +
          `無法再新增${typeLabel(newType)}${what}訂單。\n請先送出或清除購物車內的訂單。`,
        messageEn: `Your cart already has a ${typeLabelEn(c.bookingType)} ${whatEn} order (${period}). You can only have one ${whatEn} order at a time, ` +
          `so you can’t add a ${typeLabelEn(newType)} ${whatEn} order.\nPlease submit or clear the order in your cart first.`,
        confirmText: 'Go to Cart', confirmTextZh: '前往購物車'
      })
      if (ok) navigate('/cart')
    } else {
      const ok = await confirm({
        title: '購物車已有訂單', titleEn: 'Order in Cart',
        message: `購物車已有一張${typeLabel(c.bookingType)}${what}訂單（${period}），${what}一次只能有一張訂單，所以這裡的日期就是這張訂單的日期。\n` +
          `要換日期，可以修改這張訂單的日期（購物車裡的${what}會一起改），或到購物車清除這張訂單。`,
        messageEn: `Your cart already has a ${typeLabelEn(c.bookingType)} ${whatEn} order (${period}). You can only have one ${whatEn} order at a time, so the dates here are that order’s dates.\n` +
          `To use other dates, change this order’s dates (everything in it moves together) or clear the order in your cart.`,
        confirmText: 'Change Dates', confirmTextZh: '修改日期'
      })
      if (ok) setEditingExpired({ startDate: c.startDate, endDate: c.endDate, bookingType: c.bookingType })
    }
  }

  // 處理租借類型變更
  const handleBookingTypeChange = (newType: 'little' | 'mass-personal' | 'mass-group') => {
    if (newType !== bookingType) {
      if (openOrder) { void promptOpenOrder(openOrder); return }
      const conflict = findCartOrder(bt => isMassType(bt) !== isMassType(newType))
      if (conflict) { void promptCartOrder(conflict, newType); return }
    }

    const today = new Date()
    today.setHours(0, 0, 0, 0)

    // 檢查是從小量切換到大量
    const switchingFromLittleToMass = bookingType === 'little' && newType !== 'little'

    // 獲取完整的日期狀態
    const fullDates = type === 'equipment' ? equipmentDates : spaceDates
    const switchFunc = type === 'equipment' ? switchEquipmentBookingType : switchSpaceBookingType
    const setDatesFunc = type === 'equipment' ? setEquipmentDates : setSpaceDates

    if (switchingFromLittleToMass) {
      // 從小量/個人切換到大量/團體
      // 檢查大量模式是否已有保存的日期
      const massStartDate = fullDates.massDates.startDate

      if (!massStartDate && startDate) {
        // 大量模式還沒有日期，檢查小量的起租日是否是今天
        const isStartDateToday = startDate.getTime() === today.getTime()

        if (isStartDateToday && type === 'equipment') {
          // 起租日是今天且是設備：自動延期 +3 天
          // 空間不需要延期
          const newStartDate = new Date(startDate.getTime() + (3 * 24 * 60 * 60 * 1000))
          newStartDate.setHours(0, 0, 0, 0)

          let newEndDate = null
          if (endDate) {
            newEndDate = new Date(endDate.getTime() + (3 * 24 * 60 * 60 * 1000))
            newEndDate.setHours(0, 0, 0, 0)
          }

          // 設置大量的日期並切換類型
          setDatesFunc(newStartDate, newEndDate, newType)
        } else {
          // 起租日不是今天 或 是空間：直接切換，不改變日期
          switchFunc(newType)
        }
      } else {
        // 大量模式已有日期，直接切換
        switchFunc(newType)
      }
    } else {
      // 其他情況：直接切換類型，不改變日期
      switchFunc(newType)
    }
  }

  // 處理起租日點擊 - 開啟日曆（開之前先擋：同類別有未歸還單、或購物車已有同類別訂單）
  const handleStartDateClick = () => {
    if (isExpanded) return
    if (openOrder) { void promptOpenOrder(openOrder); return }
    // 購物車已有這一類的單：日期就是那張單的，不開日曆——問要不要改那張單的日期（過期的請你 Renew）
    const inCart = findCartOrder()
    if (inCart) { void promptCartOrder(inCart); return }

    // lg 以下：開日曆面板，從目前的日期開始選（暫存）
    if (compact) {
      setDraftLate(false)
      setDraft({ start: startDate, end: endDate })
      setCalOpen(true)
      return
    }

    // 展開日曆，並保存當前日期狀態
    const datesToSave = type === 'equipment' ? getCurrentEquipmentDates() : getCurrentSpaceDates()
    setOriginalDates({
      startDate: datesToSave.startDate,
      endDate: datesToSave.endDate
    })
    setIsExpanded(true)
  }

  // 處理 Reset 按鈕
  const handleReset = () => {
    if (type === 'equipment') {
      clearEquipmentDates()
    } else {
      clearSpaceDates()
    }
  }

  // 處理 Cancel 按鈕
  const handleCancel = () => {
    // 還原成打開前的日期
    if (type === 'equipment') {
      setEquipmentDates(originalDates.startDate, originalDates.endDate, bookingType)
    } else {
      setSpaceDates(originalDates.startDate, originalDates.endDate, bookingType)
    }
    setIsExpanded(false)
  }

  // 判斷按鈕狀態
  const hasAnyDate = startDate !== null
  const isResetEnabled = hasAnyDate && !cartOrder // 日期跟著購物車裡的單時，重置也清不掉

  // 計算樣式（簡化條件邏輯）。沒選的 hover＝圈和字變白（2026-12-14 Bernard，原本整顆 50%；按鈕上有 group/radio）
  const getButtonStyles = (isActive: boolean) => {
    return {
      radio: isActive ? 'border-white' : 'border-gray-light group-hover/radio:border-white',
      dot: 'bg-white',
      text: isActive ? 'text-white' : 'text-gray-light group-hover/radio:text-white'
    }
  }

  const littleStyles = getButtonStyles(bookingType === 'little')
  const massStyles = getButtonStyles(isMass)

  // 把日期列設成某張單的日期與類型
  const handleSelectExistingDate = (startDate: string, endDate: string, selectedBookingType: BookingType) => {
    const start = new Date(startDate)
    const end = new Date(endDate)
    start.setHours(0, 0, 0, 0)
    end.setHours(0, 0, 0, 0)

    if (type === 'equipment') {
      setEquipmentDates(start, end, selectedBookingType)
    } else {
      setSpaceDates(start, end, selectedBookingType)
    }
  }

  // 確認編輯過期時段的日期：更新購物車後直接帶入新日期
  const handleConfirmExpiredEdit = (newStartDate: string, newEndDate: string) => {
    if (!editingExpired) return

    const dateKey = `${editingExpired.startDate}_${editingExpired.endDate}`
    const updatedCart = readCart().map(item => {
      const itemCategory = item.category === 'equipment' ? 'equipment' : 'space'
      return `${item.startDate}_${item.endDate}` === dateKey && itemCategory === type
        ? { ...item, startDate: newStartDate, endDate: newEndDate }
        : item
    })
    writeCart(updatedCart)

    handleSelectExistingDate(newStartDate, newEndDate, editingExpired.bookingType)
    setEditingExpired(null)
    setCartVersion(v => v + 1)
  }

  // ---- 兩種版面共用的幾塊 ----
  const typeText = (bt: BookingType) =>
    type === 'space' ? (isMassType(bt) ? t('Group', '團體') : t('Personal', '個人')) : (isMassType(bt) ? t('Mass', '大量') : t('Light', '小量'))

  // 租借類型選擇（桌機）- 橫向排列；lg 以下是膠囊開關
  const typeRadios = (
    <div className="flex items-center gap-8 flex-shrink-0">
      <button
        onClick={() => handleBookingTypeChange('little')}
        className="group/radio flex items-center gap-2 cursor-pointer"
      >
        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${littleStyles.radio}`}>
          {bookingType === 'little' && (
            <div className={`w-2 h-2 rounded-full ${littleStyles.dot}`}></div>
          )}
        </div>
        <span className={`text-xs leading-tight ${littleStyles.text}`}>{typeText('little')}</span>
      </button>

      <button
        onClick={() => handleBookingTypeChange(type === 'space' ? 'mass-group' : 'mass-personal')}
        className="group/radio flex items-center gap-2 cursor-pointer"
      >
        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${massStyles.radio}`}>
          {(isMass) && (
            <div className={`w-2 h-2 rounded-full ${massStyles.dot}`}></div>
          )}
        </div>
        <span className={`text-xs leading-tight ${massStyles.text}`}>{typeText('mass-personal')}</span>
      </button>
    </div>
  )

  const dialogs = (
    <>
      {/* 過期時段的日期編輯對話框（與購物車共用同一個元件） */}
      {editingExpired && (
        <DateEditDialog
          isOpen
          currentStartDate={editingExpired.startDate}
          currentEndDate={editingExpired.endDate}
          bookingType={editingExpired.bookingType}
          category={type}
          onConfirm={handleConfirmExpiredEdit}
          onCancel={() => setEditingExpired(null)}
        />
      )}

      {/* 類型衝突提示（Renew／已達上限） */}
      {confirmDialog}
      {toastElement}
    </>
  )

  const calendarLimits = {
    minSelectableDate,
    maxStartDate: maxStartDate(currentUser?.role),
    maxDays: maxRentalDays(type, currentUser?.year)
  }

  // ---- lg 以下 ----
  if (compact) {
    const noDates = !startDate && !endDate
    const dateColor = cartExpired ? 'text-yellow' : noDates ? 'text-gray-light' : 'text-white' // 還沒選＝灰字「起租日」「歸還日」，選了換成日期、白字（2026-12-28 Bernard）
    const startText = startDate ? <span className="font-english">{formatDate(startDate)}</span> : t('Start Date', '起租日')
    const endText = endDate ? <span className="font-english">{formatDate(endDate)}</span> : t('End Date', '歸還日')
    const expiredNote = cartExpired && <span className="text-xs text-yellow">{t('Expired — pick new dates', '已過期，請重選日期')}</span>

    return (
      <div className="relative flex-shrink-0 z-20 bg-black">
        {/* 四邊都有 padding（左右＝container）：上面的清單捲到這一塊的上緣為止，不另外留邊（2026-11-29） */}
        <div className="container py-4">
          {/* 類型 chip 一排、日期＋編輯鈕一排（整塊都能點） */}
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-haspopup="dialog"
            aria-label={`${noDates ? t('No dates selected', '還沒選日期') : `${formatDate(startDate)} – ${formatDate(endDate)}`} ${typeText(bookingType)}, ${t('Edit', '編輯')}`}
            className="group w-full flex flex-col gap-2 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className={`${CHIP} bg-gray-dark text-white`}>{typeText(bookingType)}</span>
              {expiredNote}
            </span>
            <span className="w-full flex items-center justify-between gap-3">
              {/* 還沒選＝小一級（同面板裡的框）；中間的線也同面板 24px */}
              <span className={`flex items-center gap-3 whitespace-nowrap ${noDates ? 'text-sm' : 'text-lg'} ${dateColor}`}>
                <span>{startText}</span>
                <span aria-hidden="true" className="w-6 h-0.5 bg-current" />
                <span>{endText}</span>
              </span>
              <span className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-lg bg-gray-dark text-white group-hover:bg-white group-hover:text-black">
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>edit</span>
              </span>
            </span>
          </button>
        </div>

        {/* 選類型與日期的面板（2026-12-28 Bernard：同日曆，從下往上滑出、上面兩角圓、有把手；原本在原地展開）。
            日曆疊在它上面，Esc 只關最上面那個 */}
        <BottomSheet open={editing} onClose={() => { if (!calOpen) setEditing(false) }} label={t('Booking type and dates', '租借類型與日期')}>
          <div className="flex flex-col gap-4 px-6 max-md:px-4 pt-2 pb-4">
            <div className="flex items-center gap-3">
              <PillSwitch
                label={t('Booking type', '租借類型')}
                options={[typeText('little'), typeText('mass-personal')]}
                second={isMass}
                onChange={mass => handleBookingTypeChange(!mass ? 'little' : type === 'space' ? 'mass-group' : 'mass-personal')}
              />
              {expiredNote}
            </div>
            {/* 起租日、歸還日各佔一半、都靠左，正中間一條 24px 的線（自己畫、不用 – 字元：選了日期前後長度和位置都不變）；選了之後日期上面一行小字標題（2026-12-28 Bernard）。
                四邊內距 16px：字都 leading-none，看到的留白才是 16；內容固定高 36（12＋6＋18），還沒選（小一級）時框一樣高 */}
            <button
              type="button"
              onClick={handleStartDateClick}
              className={`relative w-full p-4 grid grid-cols-2 gap-18 rounded-lg border-[1.5px] border-gray-mid text-left whitespace-nowrap ${noDates ? 'text-sm !leading-none' : 'text-md !leading-none'} ${dateColor} ${BTN}`}
            >
              {([[t('Start Date', '起租日'), startText], [t('End Date', '歸還日'), endText]] as const).map(([label, text]) => (
                <span key={label} className="h-9 flex items-center">
                  <span className="flex flex-col gap-1.5">
                    {!noDates && <span className="text-xs !leading-none text-gray-light">{label}</span>}
                    <span>{text}</span>
                  </span>
                </span>
              ))}
              <span aria-hidden="true" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-0.5 bg-current" />
            </button>
            <button type="button" onClick={() => setEditing(false)} className={`w-full h-11 rounded-full text-sm leading-none bg-white text-black ${BTN}`}>
              {t('OK', '確定')}
            </button>
          </div>
        </BottomSheet>

        {/* 日曆面板（2026-11-30，同設備頁的明細面板，從下往上滑出、不蓋滿整頁）：把手／點外面／Esc＝關（不寫入），
            星期列固定、月份往下捲，底部左重置、右確定（按了才寫入）。選了哪幾天看日曆上的顏色，不另外列起訖日 */}
        <BottomSheet open={calOpen} onClose={() => setCalOpen(false)} label={t('Select Dates', '選擇日期')} className="h-[80dvh]">
          <div className="flex-1 min-h-0 flex flex-col px-6 max-md:px-4">
            <Calendar
              variant="scroll"
              open={calOpen}
              startDate={draft.start}
              endDate={draft.end}
              onDateSelect={(start, end) => {
                // 過了今天最後營業時間，歸還日不能是今天：留著起租日，請使用者再選歸還日
                const late = !!end && end < minEndDate()
                setDraftLate(late)
                setDraft({ start, end: late ? null : end })
              }}
              {...calendarLimits}
            />
          </div>
          {draftLate && <p className="flex-shrink-0 px-6 max-md:px-4 text-xs text-yellow">{lateReturnMsg()}</p>}
          {/* 兩顆都 44px（2026-12-28 Bernard）：重置＝icon＋灰字、沒有底，左緣約對齊日期第一欄的數字，確定＝膠囊、同上一個面板 */}
          <div className="flex-shrink-0 flex items-center justify-between gap-4 px-6 max-md:px-4 py-4">
            <button
              type="button"
              onClick={() => { setDraft({ start: null, end: null }); setDraftLate(false) }}
              disabled={!draft.start}
              className={`h-11 pl-2 pr-3 flex items-center gap-1 text-sm leading-none whitespace-nowrap text-gray-light ${BTN}`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">refresh</span>
              {t('Reset', '重置')}
            </button>
            <button
              type="button"
              onClick={confirmDraft}
              disabled={!canConfirmDraft}
              className={`h-11 px-6 rounded-full text-sm leading-none whitespace-nowrap bg-white text-black ${BTN}`}
            >
              {t('Confirm', '確定')}
            </button>
          </div>
        </BottomSheet>

        {dialogs}
      </div>
    )
  }

  // ---- 桌機（lg 以上）----
  return (
    <div className="relative flex-shrink-0 z-20">
      {/* 日曆區域 - 從 Bar 上緣往上展開 */}
      <div
        className="absolute bottom-full left-0 right-0 bg-black overflow-hidden transition-all duration-500 ease-in-out"
        style={{
          maxHeight: isExpanded ? 'calc(100dvh - 5rem - 3.5rem)' : '0',
          height: isExpanded ? 'calc(100dvh - 5rem - 3.5rem)' : '0'
        }}
      >
        {/* X 按鈕 - 固定在右上角（header 下方），只在展開時顯示 */}
        {isExpanded && (
          <div className="absolute top-0 left-0 right-0 container flex justify-end pt-28">
            <CloseButton onClick={handleCancel} label={t('Close', '關閉')} />
          </div>
        )}

        {/* 日曆 - 對齊底部 */}
        <div className="h-full flex flex-col justify-end">
          <div className="container flex gap-6">
            {/* 左側空白區域：20% */}
            <div className="w-[20%] flex-shrink-0"></div>

            {/* 右側內容區域：80% */}
            <div className="w-[80%]">
              <Calendar
                startDate={startDate}
                endDate={endDate}
                onDateSelect={handleDateSelect}
                {...calendarLimits}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bar 區域 - 固定在底部。上 24px＝下面 Footer 的 pt-6，上下一樣寬；上面的清單捲到這一塊的上緣為止（2026-11-30） */}
      <div className="bg-black container flex gap-6 pt-6 flex-shrink-0">
        {/* 左側空白區域：20% */}
        <div className="w-[20%] flex-shrink-0"></div>

        {/* 右側內容區域：80% */}
        {/* @container ＋ 欄寬不足時縮日期字級與間距。
            欄寬 < 1140 日期字縮一級（有「已過期」時一行要 1134）；再窄（欄寬 < 950，視窗大約 1270 以下）排成三欄（2026-12-18 Bernard：原本擠成兩行、按鈕掉到第二行）：
            左 類型上下排、中 日期置中、右 重置 */}
        <div className="w-[80%] @container overflow-visible">
          <div className="flex items-center gap-12 @max-[1140px]:gap-8 @max-[950px]:gap-6">
            {/* 租借類型；窄的時候上下排 */}
            <div className="flex-shrink-0 @max-[950px]:[&>div]:flex-col @max-[950px]:[&>div]:items-start @max-[950px]:[&>div]:gap-3">
              {typeRadios}
            </div>

            {/* 起租日 + 歸還日；窄的時候在中間那一欄置中 */}
            <div className="flex items-center gap-10 @max-[1140px]:gap-6 flex-shrink-0 @max-[950px]:flex-1 @max-[950px]:justify-center">
              {/* 起租日 - 可點擊開啟日曆 */}
              <div
                className="flex items-center gap-8 @max-[1140px]:gap-3 flex-shrink-0 cursor-pointer hover:opacity-50"
                onClick={handleStartDateClick}
              >
                <span className="text-xs text-gray-light leading-tight">{t('Start Date', '起租日')}</span>
                <span className={`text-2xl @max-[1140px]:text-xl font-english font-normal ${cartExpired ? 'text-yellow' : 'text-white'}`}>
                  {formatDate(startDate)}
                </span>
              </div>

              {/* 歸還日 */}
              <div className="flex items-center gap-8 @max-[1140px]:gap-3 flex-shrink-0">
                <span className="text-xs text-gray-light leading-tight">{t('End Date', '歸還日')}</span>
                <span className={`text-2xl @max-[1140px]:text-xl font-english font-normal ${cartExpired ? 'text-yellow' : 'text-white'}`}>
                  {formatDate(endDate)}
                </span>
                {cartExpired && <span className={`${CHIP} bg-yellow text-black`}>{t('Expired', '已過期')}</span>}
              </div>
            </div>

            {/* 右邊群組：重置 */}
            <div className="flex items-center flex-shrink-0 ml-auto @max-[950px]:ml-0">
              {/* 重置：icon＋文字，（2026-12-04 Bernard：原本只有 icon，看不出是清掉日期） */}
              <button
                disabled={!isResetEnabled}
                onClick={handleReset}
                className={`flex items-center gap-2 pl-3 pr-4 py-2 rounded-lg text-sm whitespace-nowrap bg-gray-dark text-white ${BTN_INVERT}`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>refresh</span>
                {t('Reset', '重置')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {dialogs}
    </div>
  )
}

export default DatePickerBar
