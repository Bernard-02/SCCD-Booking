/**
 * 租借清單頁面（購物車）
 * 從 rental-list.html 遷移
 */

import { BTN, BTN_INVERT, BTN_TOOL, CHIP, TAP } from '@/components/common/btn'
import { useState, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Collapse from '../components/common/Collapse'
import { cartGroupKey, type CartItem } from '../types/equipment'
import { calcBundles } from '../utils/bundleUtils'
import Header from '../components/layouts/Header'
import BackButton from '../components/common/BackButton'
import Footer from '../components/layouts/Footer'
import CartList from '../components/cart/CartList'
import type { BookingDetailsData } from '../components/common/BookingDetailsDialog'
import { useCart } from '../hooks/useCart'
import { useConfirmDialog } from '../hooks/useConfirmDialog'
import { useCartValidation } from '../hooks/useCartValidation'
import { useOrderSubmission } from '../hooks/useOrderSubmission'
import { useSuspension } from '../hooks/useSuspension'
import { useToast } from '../hooks/useToast'
import { trimPunct } from '../components/common/Toast'
import { useAutoRefresh } from '../hooks/useAutoRefresh'
import { useAuth } from '../contexts/AuthContext'
import { useCartReserved } from '../services/equipmentService'
import { useCartTakenSpaces } from '../services/spaceService'
import { updateMyPhone } from '../services/authService'
import Dialog from '../components/common/ConfirmDialog'
import EditProfileDialog from '../components/profile/EditProfileDialog'
import { readCart, writeCart, formatYmd, detailsKey, readDetails, writeDetails, cartItemCount } from '../components/cart/cartHelpers'
import OrderDetail, { type Receipt } from '../components/profile/OrderDetail'
import { useT } from '../stores/langStore'
import { useMedia } from '../hooks/useIsMobile'
import { useGuideDocUrl } from '../services/contentService'
import { fetchClosedDates, fetchDutySlots } from '../services/ordersService'
import { dateTimeLabel, lastPayTime, pendingDeadline, periodExpired } from '../utils/timeUtils'

// 解析 groupKey（格式："equipment_<start>_<end>" 或 "space_<start>_<end>"）
// 日期僅含連字號不含底線，故第一個底線後即為 start，最後一個底線後即為 end
const parseGroupKey = (key: string): { category: string; startDate: string; endDate: string } | null => {
  const match = key.match(/^(equipment|space)_(.+)_(.+)$/)
  if (!match) return null
  return { category: match[1], startDate: match[2], endDate: match[3] }
}

// 一張單的標籤（設備・小量／空間・團體…，同清單、確認視窗）
const orderLabel = (item: CartItem) => {
  const little = (item.bookingType || 'little') === 'little'
  const [cat, kind] = item.category === 'equipment'
    ? [['Equipment', '設備'], little ? ['Light', '小量'] : ['Mass', '大量']]
    : [['Space', '空間'], little ? ['Personal', '個人'] : ['Group', '團體']]
  return { en: `${cat[0]} · ${kind[0]}`, zh: `${cat[1]}・${kind[1]}` }
}

// 送出條件的圈：同清單左邊選取訂單的圈（全站勾選框都長這樣，2026-12-01 Bernard）——完成＝綠色線框勾、沒完成＝灰色空圈
const StatusCircle = ({ done }: { done: boolean }) => (
  <span className={`material-symbols-outlined shrink-0 ${done ? 'text-green' : 'text-gray-light'}`} style={{ fontSize: '20px' }} aria-hidden="true">
    {done ? 'check_circle' : 'radio_button_unchecked'}
  </span>
)

// 送不出去的原因（黃字＋info）：過期、缺貨這類，有才顯示；被借走／缺貨的那條橘字＝要處理、比較急，同清單裡那一列的提示（2026-12-15 Bernard）；icon＝三角形 warning（同日 Bernard，原本 info）。icon 大小、到字的距離同下面的送出條件（Check），
// 字會換行，所以 icon 放在一行高（1lh）的框裡置中＝對齊第一行（2026-12-07 Bernard：原本 24px、間距 8px，跟下面的圈沒對齊）
const Warn = ({ children, urgent }: { children: ReactNode; urgent?: boolean }) => (
  <div className={`flex items-start gap-1.25 text-xs ${urgent ? 'text-orange' : 'text-yellow'}`}>
    <span className="flex items-center h-[1lh] shrink-0">
      <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">warning</span>
    </span>
    <span className="flex-1">{children}</span>
  </div>
)

// 送出條件（圈＋字）：完成變綠；圈到字 5px（2026-12-01 Bernard 從 10px 減半，icon 自帶約 2px 留白）
const Check = ({ done, children }: { done: boolean; children: ReactNode }) => (
  <div className="flex items-center gap-1.25">
    <StatusCircle done={done} />
    <span className={`text-xs ${done ? 'text-green' : 'text-gray-light'}`}>{children}</span>
  </div>
)

const RentalListPage = () => {
  const t = useT()
  const guideDocUrl = useGuideDocUrl() // 使用教學第一個「連結」積木的網址
  const {
    cart,
    updateEquipmentQuantity,
    clearCart,
    getOriginalQuantity,
    getCartQuantity,
    bundles
  } = useCart()
  // 先送先贏、購物車不佔位：別人先送出後，清單裡被借走的設備標出來、送出鈕鎖住（空間見下面，直接拿掉）。
  // 每分鐘＋切回分頁重查一次，送單被 server 擋下時也馬上重查（availTick）
  const [availTick, setAvailTick] = useState(0)
  useAutoRefresh(() => setAvailTick(n => n + 1))
  const getReserved = useCartReserved(cart, availTick)
  const isTaken = useCartTakenSpaces(cart, availTick)
  const { currentUser, updateUser } = useAuth()
  const { confirm, confirmDialog } = useConfirmDialog()
  const { showToast: showErrorToast, toastElement } = useToast()

  // 別人先送出、清單裡的東西不夠了：系統直接處理，在那一列寫一行說明（2026-12-18 Bernard）——
  // 空間（格子、教室）被借走＝從清單拿掉（空間沒得替代，不像購物換一個就好）；設備還剩一些＝數量改成剩下的（沒了就是沒了，不用學生自己減）；
  // 設備一個都不剩＝留著、那一列停用，學生自己移除（CartList）。
  // 說明只在這頁、離開清單就不見（不是 toast）：拿掉的空間留在 removedSpaces 畫成停用的一列、改過數量的設備在 adjustNotes。
  // 讀本機那份購物車判斷，免得拿到還沒更新的 cart 重複處理；過期的單不判（要先改日期，改完照新日期再判）
  const [adjustNotes, setAdjustNotes] = useState<Record<string, string>>({})
  const [removedSpaces, setRemovedSpaces] = useState<CartItem[]>([])
  useEffect(() => {
    const current = readCart()
    const key = (i: CartItem) => `${i.id}_${i.startDate}_${i.endDate}`
    const taken = current.filter(i => i.category !== 'equipment' && !periodExpired(i.startDate) && isTaken(i))
    const notes: Record<string, string> = {}
    const next = current.filter(i => !taken.includes(i)).map(i => {
      if (i.category !== 'equipment' || periodExpired(i.startDate)) return i
      const others = current.filter(o => o !== i && o.category === 'equipment' && o.id === i.id).reduce((n, o) => n + o.quantity, 0)
      const avail = getOriginalQuantity(i.id) - getReserved(i) - others
      if (avail <= 0 || avail >= i.quantity) return i
      notes[key(i)] = t(`Not enough left — changed from ${i.quantity} to ${avail}`, `可借數量不足，已從 ${i.quantity} 個改成 ${avail} 個`)
      return { ...i, quantity: avail }
    })
    if (taken.length === 0 && Object.keys(notes).length === 0) return
    writeCart(next)
    if (taken.length) setRemovedSpaces(prev => [...prev.filter(r => !taken.some(x => key(x) === key(r))), ...taken])
    if (Object.keys(notes).length) setAdjustNotes(prev => ({ ...prev, ...notes }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, isTaken, getReserved])

  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [depositBreakdownExpanded, setDepositBreakdownExpanded] = useState(false)
  // lg 以下摘要換成固定在畫面底部的兩條（2026-11-20 Bernard 定）：上「完成額外資訊」（預設收著，點了往上展開送出條件），
  // 下 選取／總押金／送出；同意條款與 24 小時說明移到送出後的確認視窗。桌機照舊是右欄一次全部呈現
  const compact = useMedia('(width < 64rem)')
  const [infoOpen, setInfoOpen] = useState(false)
  // Toast 狀態
  const [showToast, setShowToast] = useState(false)
  const [toastVisible, setToastVisible] = useState(false)
  const [deletedItems, setDeletedItems] = useState<CartItem[]>([])
  const [undoTimeout, setUndoTimeout] = useState<ReturnType<typeof setTimeout> | null>(null)
  const [toastMessage, setToastMessage] = useState('')
  // Booking Details 狀態
  const [bookingDetails, setBookingDetails] = useState<Record<string, BookingDetailsData>>(readDetails)
  // 選取模式＋選中的訂單組：清除，或只送出選中的那幾張
  const [selectMode, setSelectMode] = useState(false)
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set())
  // 要送出的東西：選取模式＝選中的訂單（2026-12-01 Bernard：設備、空間本來就是不同的單，填好一張就能先送，不用等另一張），平常＝整車。
  // 送出條件、總押金、確認視窗都看它；清單上的過期標記照舊看整車
  const submitCart = selectMode ? cart.filter(item => selectedGroups.has(cartGroupKey(item))) : cart
  // 取消＝取消這次選取的操作（2026-12-18 Bernard）：右欄回到按「選取」之前的樣子，同意條款的勾也還原（之前勾著就還勾著，選取時才勾的就拿掉）。
  // 選取時改的數量、填的借用資訊是改清單本身，不還原。清除完退出也一樣還原
  const [termsBeforeSelect, setTermsBeforeSelect] = useState(false)
  const enterSelectMode = () => {
    setTermsBeforeSelect(agreedToTerms)
    setSelectMode(true)
  }
  const exitSelectMode = () => {
    setSelectMode(false)
    setSelectedGroups(new Set())
    setAgreedToTerms(termsBeforeSelect)
  }

  // 借用資訊：從帳號拉回較新的一份時（cartService 寫進本機並廣播）跟著更新
  useEffect(() => {
    const reload = (e: StorageEvent) => { if (e.key === detailsKey()) setBookingDetails(readDetails()) }
    window.addEventListener('storage', reload)
    return () => window.removeEventListener('storage', reload)
  }, [])

  // 處理 Booking Details 變更
  const handleBookingDetailsChange = (groupKey: string, data: BookingDetailsData) => {
    const updated = {
      ...bookingDetails,
      [groupKey]: data
    }
    setBookingDetails(updated)
    writeDetails(updated)
  }

  // 彙整購物車驗證規則：送出條件只看要送的（submitCart）；清單上標哪幾張過期看整車
  const validationArgs = { bookingDetails, getOriginalQuantity, getCartQuantity, getReserved, isTaken, bundles }
  const {
    cartValidation,
    expiredOrdersValidation,
    stockAvailabilityValidation,
    bookingDetailsValidation,
    singleOrderValidation,
    littleLimitValidation
  } = useCartValidation({ cart: submitCart, ...validationArgs })
  const allExpiredKeys = useCartValidation({ cart, ...validationArgs }).expiredOrdersValidation.expiredKeys

  // 件數（同 Header 徽章）：設備累加數量、組合一組算 1，編號區每格、教室每間算 1
  const totalUniqueItems = cartItemCount(cart, bundles)

  // 各訂單押金（設備／空間分單，各自 5000 上限；設備套用組合），排除過期時段。
  // 只算要送出的（選取模式＝選中的訂單）
  const depositGroups = (() => {
    const groups: Record<string, CartItem[]> = {}
    submitCart.forEach(item => {
      if (expiredOrdersValidation.expiredKeys.includes(`${item.startDate}_${item.endDate}`)) return
      if (!['equipment', 'space-block', 'classroom'].includes(item.category)) return
      ;(groups[cartGroupKey(item)] ??= []).push(item)
    })
    return Object.values(groups)
      .map(items => ({
        key: cartGroupKey(items[0]),
        items,
        startDate: items[0].startDate,
        endDate: items[0].endDate,
        deposit: bookingDetails[cartGroupKey(items[0])]?.asTeacher ? 0 : Math.min( // 老師名義免押金
          items[0].category === 'equipment'
            ? calcBundles(items, bundles).deposit
            : items.reduce((s, i) => s + i.deposit, 0),
          5000
        )
      }))
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
  })()
  const totalDeposit = depositGroups.reduce((sum, g) => sum + g.deposit, 0)
  // 總押金那一列能不能點：兩張單以上才有明細可看（一張的時候明細就是總押金本身，同確認視窗，2026-12-03 Bernard）
  const canExpand = depositGroups.length > 1

  // 顯示可 undo 的 toast（清除訂單組與單項刪除共用）
  // ponytail: toast 開啟期間的多次刪除會累加進 deletedItems，Undo 一次全復原（涵蓋多區塊區域一次刪除）
  const showUndoToast = (removed: CartItem[], message: string) => {
    if (removed.length === 0) return
    if (undoTimeout) clearTimeout(undoTimeout)
    setDeletedItems(prev => [...prev, ...removed])
    setToastMessage(message)
    setShowToast(true)
    setTimeout(() => setToastVisible(true), 10)
    const timeout = setTimeout(() => {
      setToastVisible(false)
      setTimeout(() => {
        setShowToast(false)
        setDeletedItems([])
      }, 400)
    }, 5000)
    setUndoTimeout(timeout)
  }

  // 刪除單一項目（點 ✕）→ 直接改 localStorage 並跳可 undo 的 toast；已無庫存的設備（noUndo）只說刪掉了、不給復原——加回來也送不出去（2026-12-18 Bernard）
  const handleRemoveSingleItem = (itemId: string, startDate?: string, endDate?: string, noUndo = false) => {
    const current = readCart()
    const isMatch = (item: CartItem) =>
      startDate && endDate
        ? item.id === itemId && item.startDate === startDate && item.endDate === endDate
        : item.id === itemId
    const removed = current.filter(isMatch)
    if (removed.length === 0) return
    writeCart(current.filter(item => !isMatch(item)))
    const message = t(`Removed "${removed[0].name}"`, `已刪除「${removed[0].name}」`)
    if (noUndo) showErrorToast(message, 'success')
    else showUndoToast(removed, message)
  }

  // 處理清除選中的訂單組
  const handleClearAll = async () => {
    if (selectedGroups.size === 0) return

    // 找出選中的訂單組對應的所有項目
    const itemsToDelete: CartItem[] = []

    selectedGroups.forEach(groupKey => {
      // groupKey 格式: "equipment_2026-01-20_2026-01-25" 或 "space_2026-01-20_2026-01-25"
      const parsed = parseGroupKey(groupKey)
      if (parsed) {
        const { category, startDate, endDate } = parsed

        // 找出該時段和類別的所有項目
        cart.forEach(item => {
          if (item.startDate === startDate && item.endDate === endDate) {
            // 檢查類別是否匹配
            if ((category === 'equipment' && item.category === 'equipment') ||
                (category === 'space' && (item.category === 'space-block' || item.category === 'classroom'))) {
              itemsToDelete.push(item)
            }
          }
        })
      }
    })

    // 計算要刪除的數量
    const equipmentCount = itemsToDelete
      .filter(item => item.category === 'equipment')
      .reduce((sum, item) => sum + item.quantity, 0)
    const spaceCount = itemsToDelete.filter(item => item.category === 'space-block' || item.category === 'classroom').length
    const totalCount = equipmentCount + spaceCount

    const confirmed = await confirm({
      title: '確認清除選中訂單',
      titleEn: 'Confirm Clear Selected Orders',
      message: `確定要清除選中的租借項目嗎？共 ${totalCount} 件將被移除。`,
      messageEn: `Clear the selected orders? ${totalCount} item(s) will be removed.`,
      confirmText: 'Clear',
      confirmTextZh: '清除',
      variant: 'danger'
    })

    if (confirmed) {
      // 立即清空選中狀態並退出選取模式（在刪除之前）
      exitSelectMode()

      // 過濾掉要刪除的項目後寫回 localStorage
      const itemsToDeleteSet = new Set(
        itemsToDelete.map(item => `${item.id}_${item.startDate}_${item.endDate}`)
      )
      writeCart(cart.filter(item => !itemsToDeleteSet.has(`${item.id}_${item.startDate}_${item.endDate}`)))

      // 顯示可 undo 的 toast
      showUndoToast(itemsToDelete, t('Removed the selected orders', '已刪除選中的訂單'))
    }
  }

  // 處理 Undo
  const handleUndo = () => {
    if (undoTimeout) {
      clearTimeout(undoTimeout)
      setUndoTimeout(null)
    }

    // 恢復被刪除的項目（以 id+日期 為鍵，避免同設備不同時段被誤判為已存在）
    const currentCart = readCart()
    const currentKeys = new Set(currentCart.map((item: CartItem) => `${item.id}_${item.startDate}_${item.endDate}`))
    const itemsToRestore = deletedItems.filter(item => !currentKeys.has(`${item.id}_${item.startDate}_${item.endDate}`))

    if (itemsToRestore.length > 0) {
      const restoredCart = [...currentCart, ...itemsToRestore]
      writeCart(restoredCart)
    }

    // 確保選中狀態被清空（恢復的訂單不應該是選中狀態）
    setSelectedGroups(new Set())

    // 關閉 toast
    setToastVisible(false)
    setTimeout(() => {
      setShowToast(false)
      setDeletedItems([])
    }, 400)
  }

  // 送單流程（建收據、寫通知、清掉送出的東西、導向 /profile）；只送選中的時，沒選的留在購物車
  const submitOrder = useOrderSubmission({
    cart: submitCart,
    clearCart: selectMode ? () => writeCart(readCart().filter(item => !selectedGroups.has(cartGroupKey(item)))) : clearCart,
    bookingDetails
  })

  // 停權帳號直接鎖住送單按鈕（即時查詢；真正的防線在 submit_orders RPC，此處為 UX）
  const isSuspended = useSuspension()

  // 送出條件都過了（同意條款另計：桌機在右欄勾、lg 以下在確認視窗勾）；lg 以下「完成額外資訊」那一條據此變綠
  const infoDone = cartValidation.valid && bookingDetailsValidation.valid && expiredOrdersValidation.valid &&
    stockAvailabilityValidation.valid && singleOrderValidation.valid && littleLimitValidation.valid
  const hasMassBooking = submitCart.some(item => item.bookingType === 'mass-personal' || item.bookingType === 'mass-group')
  const warn = (v: { valid: boolean; detail: string; message: string }, urgent = false) => !v.valid && <Warn urgent={urgent}>{t(v.detail, v.message)}</Warn>
  // 沒東西要送（選取模式還沒選、清單是空的）＝還沒完成：不然空的會算成全部填好、亮綠勾。
  // 兩張單只填了一張＝黃字點名沒填的那張（2026-12-18 Bernard：灰圈看不出是哪張沒填）；一張都沒填、或只有一張單＝灰圈（待辦）
  const missingDetails = bookingDetailsValidation.missing
  const partialDetails = missingDetails.length > 0 && missingDetails.length < new Set(submitCart.map(cartGroupKey)).size
  const missingLabels = missingDetails.map(k => orderLabel(submitCart.find(i => cartGroupKey(i) === k)!))
  const detailsCheck = partialDetails
    ? <Warn>{t(`Booking details missing: ${missingLabels.map(l => l.en).join(', ')}`, `${missingLabels.map(l => l.zh).join('、')} 還沒填借用資訊`)}</Warn>
    : <Check done={submitCart.length > 0 && bookingDetailsValidation.valid}>{t('Fill in booking details', '填寫借用資訊')}</Check>
  // 大量訂單需滿 10 件 - 僅大量訂單顯示
  const massCheck = hasMassBooking && <Check done={cartValidation.valid}>{t('Min. 10 items', '大量租借需滿 10 件')}</Check>

  // 送出＝三步：沒留手機先填（學會要聯絡得到人，server 端 submit_orders 也擋）→ 再確認一次要借的東西 → 送單
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewCards, setReviewCards] = useState<ReadonlySet<string>>(new Set()) // 確認視窗裡展開的單（可以同時開好幾張）
  const [submitting, setSubmitting] = useState(false)
  // 確認視窗寫實際能繳押金的最後時間點（期限前最後一班值班結束，2026-12-07 Bernard）：半夜、週五凌晨送的單，24 工作時的期限落在沒人值班的時候
  const [payBy, setPayBy] = useState<Date | null>(null) // null＝沒排班，退回「24 小時內」
  // 打開確認視窗時預設展開第一張單（2026-12-01 Bernard）
  const openReview = async () => {
    setReviewCards(new Set(depositGroups.slice(0, 1).map(g => g.key)))
    const [closed, duties] = await Promise.all([fetchClosedDates(), fetchDutySlots()])
    const now = new Date().toISOString()
    setPayBy(lastPayTime(now, pendingDeadline(now, closed), duties, closed))
    setReviewOpen(true)
  }

  const handleCheckout = () => {
    if (!compact && !agreedToTerms) {
      alert(t('Please agree to the terms and conditions first.', '請先同意使用規則與條款'))
      return
    }
    if (submitCart.length === 0) {
      alert(selectMode ? t('Select the orders to book first.', '請先選要送出的訂單') : t('Your cart is empty.', '購物車是空的'))
      return
    }
    if (!currentUser?.phone) setPhoneOpen(true)
    else void openReview()
  }

  const handleSavePhone = async (phone: string) => {
    const res = await updateMyPhone(phone)
    if (!res.ok) return { ok: false }
    updateUser({ phone })
    setPhoneOpen(false)
    void openReview()
    return { ok: true }
  }

  const handleSubmit = async () => {
    if (submitting) return
    setReviewOpen(false)
    setSubmitting(true)
    // 失敗時購物車保留原樣；最常見是剛好被別人先借走，重查佔用把那幾項標出來（送出鈕跟著鎖住）
    const result = await submitOrder()
    setSubmitting(false)
    if (!result.ok) {
      showErrorToast(result.reason || t('Submission failed. Please try again.', '送出失敗，請再試一次'))
      setAvailTick(n => n + 1)
    }
  }

  const title = <h1 className="font-english text-white text-xl max-lg:text-md">{t('Cart', '清單')} ({totalUniqueItems})</h1>
  // 選取 → 進入選取模式（各組左側出現圓圈），按鈕變清除；取消退出。
  // 桌機兩顆並排在標題右邊；lg 以下在底部那一條：平常「選取」在左下角，選取模式變成左「取消」、右「清除」
  // 底部那一條跟右邊的送出鈕同高 44（2026-12-06 Bernard：同一排大小要一致；桌機標題旁照舊 36）
  const cancelBtn = selectMode && (
    <button
      onClick={exitSelectMode}
      className={`${BTN_TOOL} max-lg:h-11 ${BTN_INVERT}`}
    >
      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>undo</span>
      {t('Cancel', '取消')}
    </button>
  )
  const selectBtn = (
    <button
      onClick={selectMode ? handleClearAll : enterSelectMode}
      disabled={selectMode ? submitCart.length === 0 : cart.length === 0}
      className={`${BTN_TOOL} max-lg:h-11 ${selectMode ? '' : '!pl-3'} ${BTN_INVERT}`}
    >
      {selectMode && <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>delete</span>}
      {selectMode ? t('Clear', '清除') : t('Select', '選取')}
    </button>
  )

  // 同意條款的勾選：桌機在右欄送出鈕上面，lg 以下在送出後的確認視窗裡（兩處只會畫一處）。
  // 只有圈圈能點、文字不行（2026-12-18 Bernard）：文字不是 <label>，圈圈的名字用 aria-labelledby 接過去；
  // 圈圈外面包一層 label 撐大點擊範圍到 44px（p-3＋負邊距抵掉，版面不變）
  const terms = (
    <div className="flex items-start gap-3">
      <label className="flex -m-3 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={agreedToTerms}
          onChange={(e) => setAgreedToTerms(e.target.checked)}
          aria-labelledby="terms-text"
          className="custom-checkbox"
        />
      </label>
      <p id="terms-text" className="text-xs text-white leading-tight">
        <span>{t("I have read and agree to the department's equipment & space rental ", '我已閱讀並同意系上租借設備與空間的')}</span>
        <a
          href={guideDocUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline cursor-pointer hover:opacity-50"
        >
          <span>{t('Terms & Conditions', '使用規則與條款')}</span>
        </a>
      </p>
    </div>
  )
  // 停權帳號鎖定送出
  const suspendedNote = isSuspended && (
    <div className="flex items-start gap-2 mb-3 text-error">
      <span className="material-symbols-outlined flex-shrink-0" style={{ fontSize: '18px', marginTop: '1px' }}>warning</span>
      <div className="text-xs">
        <p>{t('Account suspended — bookings are disabled.', '帳號已停權，無法送出預約，請聯絡系學會')}</p>
      </div>
    </div>
  )
  const submitDisabled = submitting || isSuspended || submitCart.length === 0 || !infoDone || (!compact && !agreedToTerms)

  return (
    <div className="bg-black text-white h-dvh overflow-hidden flex flex-col">
      <Header />

      {/* 主要內容區塊 */}
      <main className="flex-1 pt-[calc(var(--gutter)+4rem)] max-md:pt-[calc(var(--gutter)+3rem)] overflow-hidden flex flex-col">
        {/* 返回上一頁；lg 以下標題（置中）也放這列，固定不捲（選取鈕在底部那一條）。手機（md 以下）標題在 Header、清單是底部分頁不用返回，沒有這列 */}
        <div className="container max-lg:grid max-lg:grid-cols-[1fr_auto_1fr] max-lg:items-center max-lg:mb-4 max-md:hidden">
          <div><BackButton /></div>
          <div className="lg:hidden">{title}</div>
        </div>

        {/* flex-1 而非 h-full：扣掉返回鈕高度，底部送出鈕才不會被裁掉 */}
        <div className="container flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* 左右分欄佈局；lg 以下上下排：清單自己捲，摘要＋送出固定在底部（overflow-visible：底部那塊的上框線要伸到螢幕兩邊） */}
          <div className="flex gap-16 flex-1 min-h-0 overflow-hidden max-lg:flex-col max-lg:gap-0 max-lg:overflow-visible">
            {/* 左邊：租借清單（剩餘寬度） */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              {/* 頁面標題（lg 以下在返回那列） */}
              <div className="mb-6 flex justify-between items-center flex-shrink-0 max-lg:hidden">
                {title}
                <div className="flex items-center gap-2">{cancelBtn}{selectBtn}</div>
              </div>

              {/* 設備列表。overflow-x-hidden：只上下捲——overflow-y 設了 auto，x 也會跟著變 auto，裡面只要有東西凸出去幾 px
                  （例：展開鈕撐大的點擊範圍），手機左右滑整個清單就會跟著晃；左右滑只給品項列（CartList 的 ItemRow） */}
              {/* 空的時候不留下距：空狀態的提示要在剩下那塊的正中間 */}
              <div className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden ${cart.length > 0 ? 'pb-8 max-lg:pb-4' : ''}`}>
                <CartList
                  cart={cart}
                  onQuantityChange={updateEquipmentQuantity}
                  onRemoveItem={handleRemoveSingleItem}
                  bookingDetails={bookingDetails}
                  onBookingDetailsChange={handleBookingDetailsChange}
                  expiredDateKeys={allExpiredKeys}
                  selectedGroups={selectedGroups}
                  onSelectedGroupsChange={setSelectedGroups}
                  selectMode={selectMode}
                  getReserved={getReserved}
                  adjustNotes={adjustNotes}
                  removedSpaces={removedSpaces}
                />
              </div>
            </div>

            {compact ? (
              /* lg 以下：固定在畫面底部的兩條（見上面 compact）。押金明細不另外列，清單裡每張單自己有金額。
                 自己上下各留 6px（pb 之下再接分頁列自己的上留白；Bernard 2026-11-29）。上框線伸到螢幕兩邊（負邊距抵掉 .container 的左右邊距），內容照舊對齊；
                 清單是空的時候沒有上框線（上面沒東西要分開） */
              <div className={`flex-shrink-0 -mx-[var(--gutter)] px-[var(--gutter)] pb-1.5 ${cart.length > 0 ? 'pt-1 border-t border-gray-mid' : 'pt-1.5'}`}>
                {suspendedNote && <div className="pt-2">{suspendedNote}</div>}
                {/* 選取模式還沒選訂單時沒東西要送，不顯示（不然空的會全綠） */}
                {submitCart.length > 0 && (
                  <>
                    {/* 完成額外資訊：沒有外框，前面一個 icon；icon 與字還有沒完成的＝黃、都完成＝綠（同清單裡的借用資訊鈕），箭頭維持白色。
                        預設收著，點了往上展開 */}
                    <button
                      onClick={() => setInfoOpen(!infoOpen)}
                      aria-expanded={infoOpen}
                      className={`w-full h-11 flex items-center gap-2 text-xs text-left cursor-pointer ${infoDone ? 'text-green' : 'text-yellow'}`}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">{infoDone ? 'check_circle' : 'info'}</span>
                      <span className="flex-1">{infoDone ? t('Additional info complete', '額外資訊已完成') : t('Complete additional info', '完成額外資訊')}</span>
                      <span className={`material-symbols-outlined text-white transition-transform duration-300 ${infoOpen ? 'rotate-180' : ''}`} aria-hidden="true">expand_less</span>
                    </button>
                    {/* 順序（Bernard 定）：過期 → 借用資訊 → 其他 */}
                    <Collapse open={infoOpen}>
                      <div className="pb-3 space-y-2 max-h-[40dvh] overflow-y-auto">
                        {warn(expiredOrdersValidation)}
                        {detailsCheck}
                        {warn(stockAvailabilityValidation, true)}
                        {warn(littleLimitValidation)}
                        {warn(singleOrderValidation)}
                        {massCheck}
                      </div>
                    </Collapse>
                  </>
                )}
                {/* 選取／總押金／送出。選取模式：左「取消」「清除」、右「送出」（只送選中的）；總押金收掉（360px 的手機放不下，確認視窗裡有） */}
                <div className="h-11 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">{cancelBtn}{selectBtn}</div>
                  <div className="flex items-center gap-3">
                    {!selectMode && (
                      <div className="text-right">
                        <div className="text-2xs text-gray-light">{t('Total Deposit', '總押金')}</div>
                        <div className="font-english text-sm text-white whitespace-nowrap">NT$ {totalDeposit.toLocaleString()}</div>
                      </div>
                    )}
                    <button
                      onClick={handleCheckout}
                      disabled={submitDisabled}
                      className={`h-11 pl-5 pr-3 flex items-center gap-1 rounded-lg text-sm font-normal whitespace-nowrap bg-white text-black ${BTN}`}
                    >
                      {t('Book', '送出')}
                      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>chevron_right</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
            /* 右邊：租借摘要 (20%)：押金／提醒／檢查清單可捲動，同意條款＋送出固定在底部 */
            <div className="w-1/5 flex-shrink-0 pr-4 pb-8 flex flex-col">
              {/* 租借摘要內容 */}
              <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
                {/* 總押金（整列可點展開明細）：標籤在上、金額在下 */}
                <button
                  onClick={() => setDepositBreakdownExpanded(!depositBreakdownExpanded)}
                  disabled={!canExpand}
                  aria-expanded={canExpand ? depositBreakdownExpanded : undefined}
                  className={`group w-full grid grid-cols-[1fr_auto] items-center gap-y-2 mb-4 text-left ${canExpand ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <span className="text-xs text-gray-light col-span-2">{t('Total Deposit', '總押金')}</span>
                  <span className="text-2xl max-xl:text-xl font-english font-normal text-white whitespace-nowrap">
                    NT$ {totalDeposit.toLocaleString()}
                  </span>
                  {/* 沒有明細時隱形但佔位，金額位置不跳 */}
                  <svg
                    className={`w-4 h-4 text-white transition-transform duration-300 group-hover:opacity-50 ${canExpand ? '' : 'invisible'} ${depositBreakdownExpanded ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {/* 各訂單押金明細 - 展開時顯示（Collapse：往下展開、收合有動畫，同訂單卡，2026-12-18 Bernard：原本直接跳出來） */}
                <Collapse open={depositBreakdownExpanded && canExpand}>
                  <div className="mb-6">
                    {depositGroups.map((group, index) => (
                      <div key={index} className="flex items-start gap-3 text-xs text-white mb-3">
                        {/* 數字符號：自製圓圈＋數字（像 Guide，無數量上限；固定寬度讓後面日期對齊）；外面一層一行高（1lh），換行時圓圈對齊第一行 */}
                        <span className="flex-shrink-0 h-[1lh] flex items-center">
                          <span className="w-4 h-4 rounded-full border border-white flex items-center justify-center text-white text-2xs font-english leading-none">
                            {index + 1}
                          </span>
                        </span>
                        {/* 欄寬夠＝日期、金額一行；不夠＝金額換到日期下面（flex-wrap），再窄日期才在「-」後面斷
                            （2026-12-18 Bernard：原本擠在一行，日期和「NT$ 1,500」被從中間切開） */}
                        <div className="min-w-0 flex flex-wrap gap-x-3 gap-y-1 font-english">
                          <span>
                            <span className="whitespace-nowrap">{formatYmd(new Date(group.startDate))} -</span>{' '}
                            <span className="whitespace-nowrap">{formatYmd(new Date(group.endDate))}</span>
                          </span>
                          <span className="whitespace-nowrap">NT$ {group.deposit.toLocaleString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </Collapse>

                <div className="mb-6">
                  <div className="pr-4">
                    <p className="text-xs text-white">{t('Please visit the SA to pay the deposit and complete your reservation within 24 hrs of checkout.', '結帳後會保留24小時的繳押金時間，請在時間內至系學會完成預約程序')}</p>
                  </div>
                </div>

                {/* 預約條件檢查清單：黃字的只有違規時顯示，圈的常駐；只看要送出的。
                    一直顯示（2026-12-18 Bernard：原本選取模式還沒選就整塊不見），只有「大量需滿 10 件」看有沒有大量的單；沒選的時候借用資訊是灰圈 */}
                <div className="mb-6 space-y-2">
                  {warn(expiredOrdersValidation)}
                  {warn(stockAvailabilityValidation, true)}
                  {warn(littleLimitValidation) /* 小量設備超過 9 件（減少數量拆散組合時） */}
                  {warn(singleOrderValidation) /* 同類別多張訂單（規則上線前的舊購物車） */}
                  {detailsCheck}
                  {massCheck}
                  <Check done={agreedToTerms}>{t('Agree to terms', '同意借用條款')}</Check>
                </div>
              </div>

              {/* 底部：同意條款＋送出（停權帳號鎖定） */}
              <div className="flex-shrink-0 pt-6">
                <div className="mb-4">{terms}</div>
                {suspendedNote}
                <button
                  onClick={handleCheckout}
                  disabled={submitDisabled}
                  className={`w-full h-12 flex items-center justify-center gap-1 pl-4 pr-3 rounded-lg text-sm font-normal whitespace-nowrap bg-white text-black ${BTN}`}
                >
                  {t('Book', '送出')}
                  <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>chevron_right</span>
                </button>
              </div>
            </div>
            )}
          </div>
        </div>
      </main>

      <Footer />

      {/* Toast 通知 - 使用 Portal 渲染到 body 層級 */}
      {showToast && createPortal(
        <div
          className={`toast ${toastVisible ? 'show' : ''}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '1rem'
          }}
        >
          <span className="text-xs">
            {trimPunct(toastMessage) /* 頭尾的全形標點收半格，字才不會偏一邊（同 Toast） */}
          </span>
          <button
            onClick={handleUndo}
            aria-label={t('Undo', '復原')}
            title={t('Undo', '復原')}
            className={`flex items-center text-black ${TAP} ${BTN}`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>undo</span>
          </button>
        </div>,
        document.body
      )}

      {/* 確認對話框 */}
      {confirmDialog}
      {toastElement}

      {/* 沒留手機：送出前先填 */}
      <EditProfileDialog
        isOpen={phoneOpen}
        mode="phone"
        hint={{
          en: 'Please leave a phone number before booking so the SA can reach you about your rental.',
          zh: '送出預約前請先留手機號碼，租借有狀況時系學會才聯絡得到你。'
        }}
        onConfirm={handleSavePhone}
        onCancel={() => setPhoneOpen(false)}
      />

      {/* 送出前再確認一次（2026-11-30 Bernard 改成收據的樣子）：一張訂單一張白卡，同 Profile 訂單卡——
          標題列＝類型、時段、這張單的押金、展開箭頭，點了展開品項（OrderDetail 的品項那塊，標題列不動、品項多在卡片裡捲；2026-12-01 Bernard）；
          打開時預設展開第一張，其他收著（openReview）；卡片一起在外層捲，可以同時展開好幾張。
          兩張單以上：說明多一句會分成兩張單，卡片下面另列總押金（不跟著捲）。確認鈕實心。
          lg 以下同意條款也在這裡勾，勾了才能送出 */}
      <Dialog
        isOpen={reviewOpen}
        confirmDisabled={compact && !agreedToTerms}
        title="確認送出"
        titleEn="Confirm booking"
        message={`請再確認一次要借的東西。${depositGroups.length > 1 ? '設備、空間會分成兩張訂單。' : ''}送出後請在 ${payBy ? `${dateTimeLabel(payBy)} 前` : '24 小時內'}到系學會繳押金。`}
        messageEn={`Please check what you’re borrowing once more.${depositGroups.length > 1 ? ' Equipment and space will be two separate orders.' : ''} After submitting, pay the deposit at the SA ${payBy ? `by ${dateTimeLabel(payBy)}` : 'within 24 hrs'}.`}
        confirmText="Confirm"
        confirmTextZh="確認租借"
        wide
        onConfirm={() => void handleSubmit()}
        onCancel={() => setReviewOpen(false)}
      >
        {/* 卡片右緣對齊右下角的確認鈕（2026-12-18 Bernard）：照樣能捲、但不畫捲軸（不加 custom-scrollbar＝全站預設藏起來），
            捲軸就不佔位置（原本 pr-2 給捲軸留位，卡片比按鈕短 8px） */}
        <div className="mt-4 max-h-[50dvh] overflow-y-auto space-y-3">
          {depositGroups.map(g => {
            const receipt: Receipt = {
              borrowerName: '', rentalNumber: '', createdAt: '', rentalDates: [g.startDate, g.endDate], totalDeposit: g.deposit,
              items: g.items.map(i => ({ ...i, category: i.category as Receipt['items'][number]['category'] }))
            }
            const label = orderLabel(g.items[0])
            const open = reviewCards.has(g.key)
            return (
              <div key={g.key} className="rounded-2xl bg-white text-black">
                {/* 標題列＝類型、時段（件數）、這張單的押金、展開箭頭；點了展開品項（同 Profile 訂單卡）。
                    手機一行放不下：類型＋押金＋箭頭一行，時段在下一行（不然時段會從中間斷開） */}
                <button
                  type="button"
                  onClick={() => setReviewCards(prev => {
                    const next = new Set(prev)
                    if (open) next.delete(g.key)
                    else next.add(g.key)
                    return next
                  })}
                  aria-expanded={open}
                  className="group w-full grid grid-cols-[auto_1fr_auto_auto] max-md:grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2 p-4 text-left cursor-pointer"
                >
                  <span className={`${CHIP} justify-self-start bg-gray-dark text-white`}>{t(label.en, label.zh)}</span>
                  <span className="font-english text-sm whitespace-nowrap max-md:order-last max-md:col-span-3">
                    {formatYmd(new Date(g.startDate))} - {formatYmd(new Date(g.endDate))} ({g.items.reduce((s, i) => s + i.quantity, 0)})
                  </span>
                  <span className="font-english text-sm whitespace-nowrap">NT$ {g.deposit.toLocaleString()}</span>
                  <span className={`material-symbols-outlined group-hover:opacity-50 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} style={{ fontSize: '20px' }}>expand_more</span>
                </button>
                {/* 品項：標題列不動、品項多的時候在這塊裡面捲。四周留白同標題列（16px） */}
                <Collapse open={open}>
                  <div className="mx-4 py-4 border-t border-gray-light max-h-[40dvh] overflow-y-auto">
                    <OrderDetail receipt={receipt} itemsOnly />
                  </div>
                </Collapse>
              </div>
            )
          })}
        </div>
        {/* 兩張單以上才另外列總押金（一張的時候卡片上的就是）；放在捲動區外面，展開幾張都看得到 */}
        {depositGroups.length > 1 && (
          <div className="flex items-baseline justify-between gap-4 mt-4 text-white">
            <span className="text-sm">{t('Total Deposit', '總押金')}</span>
            <span className="font-english text-md">NT$ {totalDeposit.toLocaleString()}</span>
          </div>
        )}
        {compact && <div className="mt-4">{terms}</div>}
      </Dialog>
    </div>
  )
}

export default RentalListPage
