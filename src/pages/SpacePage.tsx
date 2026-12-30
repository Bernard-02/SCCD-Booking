/**
 * 空間租借頁面 - React 新版
 */

import { BTN, BTN_INVERT, BTN_TOOL, legendFilterCls } from '@/components/common/btn'
import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Header from '../components/layouts/Header'
import BackButton from '../components/common/BackButton'
import Footer from '../components/layouts/Footer'
import DatePickerBar from '../components/DatePickerBar'
import SpaceAreaMap from '../components/space/SpaceAreaMap'
import ClassroomList from '../components/space/ClassroomList'
import DailyStatus, { StatusLegend, ViewToggle, loadSpaceStatus, type View } from '../components/common/DailyStatus'
import { useAutoRefresh } from '../hooks/useAutoRefresh'
import { useSpaceCatalog, useClosedSpaceBlocks, cachedSpaceAvailability, loadSpaceAvailability } from '../services/spaceService'
import { toDateKey, rescheduleCategory, readCart } from '../components/cart/cartHelpers'
import { dayKeysBetween, fromDateKey } from '../utils/timeUtils'
import PartialDialog from '../components/common/PartialDialog'
import { useCart, loginPath, takePendingSelection } from '../hooks/useCart'
import { useDateSelection } from '../contexts/DateSelectionContext'
import { useToast } from '../hooks/useToast'
import { useAuth } from '../contexts/AuthContext'
import { isSophomoreOrAbove } from '../utils/gradeUtils'
import { sortBlockIds } from '../components/cart/cartHelpers'
import { useT } from '../stores/langStore'
import { useAreaName } from '../services/contentService'
import Collapse from '../components/common/Collapse'
import { FilterMenu, SearchBox, Select } from '../components/admin/adminUi'
import { NAV_HOVER, navItemCls } from '../components/common/navItem'

// 子分類項目（主分類用共用的 navItemCls）：icon 那側 padding 少 4px，一般字重、選中 semibold。
// lg 以下橫排時高度同設備頁的分類膠囊（navItemCls＝36px，Bernard 2026-11-29）；桌機直排的次層維持矮一點
const SUB_ITEM = 'flex items-center gap-2 pl-3 pr-4 py-2.25 max-lg:h-9 rounded-lg text-sm leading-none text-left cursor-pointer'

// 子分類 → SVG 區域代碼對應（專案許可區包含 corridor 與 pillar）
const AREA_MAPPING: Record<string, string[]> = {
  'Square': ['square'],
  'FrontTerrace': ['front-terrace'],
  'BackTerrace': ['back-terrace'],
  'GlassWall': ['glass-wall'],
  'CasePermitArea': ['corridor', 'pillar']
}

// 選到一半的格子：去通知頁再返回（同一筆瀏覽紀錄）時還原，從分頁列重新點進來不還原（2026-12-28 Bernard）
type Selection = { main: 'NumberedArea' | 'Classroom'; sub: string | null; blocks: string[]; permit: boolean; add?: string }
let kept: { key: string; bookingType: string | null; selection: Selection } | null = null

const SpacePage: React.FC = () => {
  const t = useT()
  const areaName = useAreaName()
  const { cart, addToCart, removeFromCart, rescheduleCart, isSuspended } = useCart()
  const { getCurrentSpaceDates, setSpaceDates } = useDateSelection()
  const { currentUser, isAuthenticated } = useAuth()
  const navigate = useNavigate()

  // 獲取當前模式的日期
  const spaceDates = getCurrentSpaceDates()

  // 檢查是否已選擇日期
  const hasSelectedDates = spaceDates.startDate !== null && spaceDates.endDate !== null

  // 空間區塊定義（id → 區域/押金，來自 Supabase space_blocks）
  const { data: spaceBlocks, failed: catalogFailed } = useSpaceCatalog()
  const closedSpaces = useClosedSpaceBlocks() // 後台關閉的（A508、後陽台）：只在現況表列出來

  const occupiedStartKey = spaceDates.startDate ? toDateKey(spaceDates.startDate) : null
  const occupiedEndKey = spaceDates.endDate ? toDateKey(spaceDates.endDate) : null
  // 這段日期手上已經有的佔用（spaceService 留在記憶體的那份）：有就第一個畫面直接畫真的狀態，背景再抓新的
  const cachedOcc = occupiedStartKey && occupiedEndKey ? cachedSpaceAvailability(occupiedStartKey, occupiedEndKey) : undefined
  // 該時段被生效訂單佔用的空間 id（區塊＋教室）
  const [occupiedIds, setOccupiedIds] = useState<string[]>(() => cachedOcc?.ids ?? [])
  // 逐日佔用（部分時段可借用，supabase/partial-availability.sql）；RPC 不在時為 null → 全部當整段已租
  const [occupiedDays, setOccupiedDays] = useState<Record<string, Set<string>> | null>(() => cachedOcc?.days ?? null)
  // 佔著的單押金還沒繳的（教室列表「待繳押金」）
  const [onHoldIds, setOnHoldIds] = useState<string[]>(() => cachedOcc?.onHold ?? [])
  // 正在開選段 popup 的格子
  const [partialBlock, setPartialBlock] = useState<string | null>(null)
  // 目前區間的佔用查完了沒（登入回來自動加入要等它；地圖、格子清單、教室也等它才顯示，見 occupiedReady）
  const [occupiedLoaded, setOccupiedLoaded] = useState(!!cachedOcc)
  const [requestFailed, setOccupiedFailed] = useState(false)
  const occupiedFailed = catalogFailed || requestFailed
  const [stockTick, setStockTick] = useState(0)
  useAutoRefresh(() => setStockTick(n => n + 1))

  useEffect(() => {
    if (!occupiedStartKey || !occupiedEndKey) {
      setOccupiedLoaded(false)
      setOccupiedFailed(false)
      setOccupiedIds([])
      setOccupiedDays(null)
      setOnHoldIds([])
      return
    }
    const hit = cachedSpaceAvailability(occupiedStartKey, occupiedEndKey)
    if (hit) { setOccupiedIds(hit.ids); setOccupiedDays(hit.days); setOnHoldIds(hit.onHold) }
    setOccupiedLoaded(!!hit)
    let mounted = true
    loadSpaceAvailability(occupiedStartKey, occupiedEndKey)
      .then(v => {
        if (!mounted) return
        setOccupiedIds(v.ids)
        setOccupiedDays(v.days)
        setOnHoldIds(v.onHold)
        setOccupiedFailed(false)
        setOccupiedLoaded(true)
      })
      .catch(() => {
        if (!mounted) return
        setOccupiedFailed(true)
        setOccupiedLoaded(false)
        setPartialBlock(null)
      })
    return () => { mounted = false }
  }, [occupiedStartKey, occupiedEndKey, stockTick])
  // 選了日期、這段的佔用還沒到（手上也沒有）時，地圖／格子清單／教室先藏著：不然會先畫「沒人借」的綠，再閃成真的狀態（2026-12-18 Bernard）
  const occupiedReady = !occupiedFailed && (!hasSelectedDates || occupiedLoaded)

  // 部分時段：區間每一天；有逐日資料時，只佔幾天的格子是「部分」（橘），整段都被佔的才是已租（粉）
  const spaceRangeDays = useMemo(
    () => (occupiedStartKey && occupiedEndKey ? dayKeysBetween(fromDateKey(occupiedStartKey), fromDateKey(occupiedEndKey)) : []),
    [occupiedStartKey, occupiedEndKey]
  )
  const partialIds = useMemo(
    () => (occupiedDays && spaceRangeDays.length
      ? occupiedIds.filter(id => (occupiedDays[id]?.size ?? spaceRangeDays.length) < spaceRangeDays.length)
      : []),
    [occupiedDays, occupiedIds, spaceRangeDays]
  )
  const rentedIds = useMemo(() => occupiedIds.filter(id => !partialIds.includes(id)), [occupiedIds, partialIds])

  // 個人租借（小量／大量-個人）：受每時段押金上限 5,000 約束，全選必定超標
  const isPersonalBooking = spaceDates.bookingType !== 'mass-group'

  // 訪客被導去登入前的選取（分類／區塊／專案許可），回來後還原；add＝當時按的加入清單（'blocks'＝選好的格子，其餘＝教室 id），登入回來自動加進去
  const { key: entryKey } = useLocation()
  const [pending] = useState(() => takePendingSelection<Selection>('space')
    ?? (kept?.key === entryKey && kept.bookingType === spaceDates.bookingType ? kept.selection : null))
  const autoAdd = useRef(pending?.add)
  // 主分類：NumberedArea 或 Classroom
  const [selectedMainCategory, setSelectedMainCategory] = useState<'NumberedArea' | 'Classroom'>(pending?.main ?? 'NumberedArea')
  // 編號區子分類 - 預設為 null（不選擇任何子分類，顯示全部地圖）
  const [selectedSubCategory, setSelectedSubCategory] = useState<string | null>(pending?.sub ?? null)
  // 當前選擇的區塊（尚未加入購物車）
  const [selectedBlocks, setSelectedBlocks] = useState<string[]>(pending?.blocks ?? [])
  // 個人／團體切換時清空還沒加入的格子（2026-12-01 Bernard）：兩種的押金規則不同，個人選的不該帶到團體
  const prevBookingType = useRef(spaceDates.bookingType)
  useEffect(() => {
    if (prevBookingType.current !== spaceDates.bookingType) setSelectedBlocks([])
    prevBookingType.current = spaceDates.bookingType
  }, [spaceDates.bookingType])
  const [hasProjectPermission, setHasProjectPermission] = useState<boolean>(pending?.permit ?? false)
  useEffect(() => {
    kept = { key: entryKey, bookingType: spaceDates.bookingType, selection: { main: selectedMainCategory, sub: selectedSubCategory, blocks: selectedBlocks, permit: hasProjectPermission } }
  }, [entryKey, spaceDates.bookingType, selectedMainCategory, selectedSubCategory, selectedBlocks, hasProjectPermission])
  // 訪客按加入清單：帶去登入頁、登入後還原的選取
  const goLogin = (add: string) => navigate(loginPath('space', { main: selectedMainCategory, sub: selectedSubCategory, blocks: selectedBlocks, permit: hasProjectPermission, add }))
  // A5F 地圖的圖例：顏色與 numbered-area.css 的 SVG 格子顏色一致（可借用 green/50、已租 pink＝is-rented、部分 orange、已選 green＝is-selected）
  const mapLegend = [
    ['bg-green/50', t('Available', '可借用')],
    ['bg-pink', t('Unavailable', '不可借用')],
    ['bg-orange', t('Partially Available', '部分時段可借用')],
    ['bg-green', t('Selected', '已選擇')],
  ].map(([swatch, label]) => (
    <div key={swatch} className="flex items-center gap-2">
      <div className={`w-3 h-3 ${swatch}`}></div>
      <span>{label}</span>
    </div>
  ))
  // 檢視切換（2026-11-29，同設備頁）：清單＝地圖／教室（選取、加入清單）；現況＝空間 × 日期，一眼看每天哪些被借走（DailyStatus）
  const [view, setView] = useState<View>('list')
  // 搜尋教室名稱（清單、現況都吃；編號區沒有搜尋，2026-12-03 Bernard）
  const [search, setSearch] = useState('')
  // 現況的資料一打開頁面就先抓，切過去不用等（失敗的話切過去時會再抓一次、顯示錯誤）
  useEffect(() => { loadSpaceStatus(toDateKey(new Date())).catch(() => {}) }, [])
  // 狀態篩選 - 添加 partial 狀態
  const [statusFilters, setStatusFilters] = useState<Set<'available' | 'unavailable' | 'partial'>>(
    new Set(['available', 'unavailable', 'partial'])
  )

  // 狀態篩選多選：全亮時點第一下只留那個，之後點其他的累加、點已選中的取消；全取消則恢復顯示全部
  const toggleStatusFilter = (status: 'available' | 'unavailable' | 'partial') => {
    setStatusFilters(prev => {
      const all: ('available' | 'unavailable' | 'partial')[] = ['available', 'unavailable', 'partial']
      if (prev.size === all.length) return new Set([status])
      const next = new Set(prev)
      if (next.has(status)) next.delete(status)
      else next.add(status)
      return next.size === 0 ? new Set(all) : next
    })
  }

  // Toast：共用的 useToast（2026-12-18 改，原本自己一份、不能帶復原鈕）；這頁預設 success
  const { showToast: show, toastElement } = useToast()
  const showToast = (message: string, type: 'success' | 'error' = 'success', undo?: { label: string; run: () => void }) =>
    show(message, type, undo)

  // 從購物車中取得已加入的區塊 ID
  const cartBlockIds = useMemo(() => {
    return cart
      .filter(item => item.category === 'space-block')
      .map(item => item.id)
  }, [cart])

  // 只列後台定義的教室。關閉的教室保留在現況，預約清單再過濾。
  const allBlocks = { ...spaceBlocks, ...closedSpaces }
  const classroomData = Object.entries(allBlocks)
    .filter(([, db]) => db.area === 'classroom')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, db]) => ({
      id, name: db.name || id, enName: db.en_name || db.name || id,
      price: db.deposit, image: db.image_url || '/Images/' + id + '.webp'
    }))
  const q = search.trim().toLowerCase()
  const searchedClassrooms = classroomData.filter(c => !q || [c.name, c.enName].some(n => n.toLowerCase().includes(q)))

  // 檢查教室是否在購物車中
  const isClassroomInCart = (id: string) => cart.some(item => item.id === id && item.category === 'classroom')

  // 教室開放狀態尊重 space 表 is_active（後台空間管理 toggle，2026-09-29 新規則 #1）：
  const isClassroomOpen = (id: string) => id in spaceBlocks

  // 篩選教室 - 先濾掉後台關閉的，再根據 statusFilters 狀態
  const filteredClassrooms = useMemo(() => {
    const openClassrooms = searchedClassrooms.filter(c => isClassroomOpen(c.id))
    if (statusFilters.size === 0 || statusFilters.size === 3) {
      // 顯示所有開放教室
      return openClassrooms
    }

    return openClassrooms.filter(classroom => {
      const inCart = isClassroomInCart(classroom.id)
      const rented = rentedIds.includes(classroom.id)
      const partial = partialIds.includes(classroom.id)
      if (statusFilters.has('available') && !inCart && !rented && !partial) return true
      if (statusFilters.has('unavailable') && (inCart || rented)) return true
      if (statusFilters.has('partial') && partial) return true
      return false
    })
  }, [statusFilters, cart, spaceBlocks, rentedIds, partialIds, q])

  // 處理區塊選擇（只能選擇當前子分類的區塊）
  // 部分時段 popup 確認：空間日期改成那段，清單裡的空間品項一起改日期；
  // 教室＝直接加入清單（同設備），編號區格子＝進入選取（之後照常按加入清單）
  const confirmPartialBlock = (startDate: string, endDate: string) => {
    if (!partialBlock || !occupiedReady || !spaceBlocks[partialBlock]) return
    const id = partialBlock
    setPartialBlock(null)
    setSpaceDates(fromDateKey(startDate), fromDateKey(endDate), spaceDates.bookingType)
    const classroom = classroomData.find(c => c.id === id)
    if (classroom) {
      const result = addToCart(
        { id: classroom.id, name: classroom.name, category: 'classroom', deposit: classroom.price, image: classroom.image,
          quantity: 1, startDate, endDate, bookingType: spaceDates.bookingType },
        rescheduleCategory(cart, 'space', startDate, endDate)
      )
      if (result.ok) showToast(t(`Added ${classroom.enName}. Space dates changed to ${startDate} – ${endDate}.`, `已加入 ${classroom.name}，空間日期改為 ${startDate} – ${endDate}`))
      else showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      return
    }
    rescheduleCart('space', startDate, endDate)
    setSelectedBlocks(prev => (prev.includes(id) ? prev : [...prev, id]))
    showToast(t(`Space dates changed to ${startDate} – ${endDate}; ${id} selected.`, `空間日期改為 ${startDate} – ${endDate}，已選取 ${id}`))
  }

  const handleBlockSelect = (blockId: string) => {
    // 如果該區塊已在購物車中，則移除；toast 可以復原（2026-12-18 Bernard：地圖上誤點不用再選一次、加一次）。
    // 復原前先重查那段日期的佔用：購物車不佔位，拿掉之後可能被別人借走了（那段裡有任何一天被佔就不能加回去）；
    // 沒被借走才把拿掉的那幾筆加回當下的購物車（readCart，中間又動過也不會蓋掉），照樣走加入的檢查
    if (cartBlockIds.includes(blockId)) {
      const removed = cart.filter(i => i.id === blockId)
      const { startDate, endDate } = removed[0]
      removeFromCart(blockId)
      showToast(t(`Removed ${blockId} from your list`, `已從清單移除 ${blockId}`), 'success', {
        label: t('Undo', '復原'),
        // 重查是非同步的，結果的 toast 會在這個 toast 收掉之後才跳（同步跳會被按完復原後的關閉蓋掉）
        run: () => {
          loadSpaceAvailability(startDate, endDate)
            .then(v => {
              // 地圖畫的正是這段日期的話，順便換上新的佔用：被借走的那格馬上變成已租
              if (startDate === occupiedStartKey && endDate === occupiedEndKey) { setOccupiedIds(v.ids); setOccupiedDays(v.days); setOnHoldIds(v.onHold) }
              if (v.ids.includes(blockId)) {
                showToast(t(`${blockId} was booked by someone else in the meantime, so it can’t be restored.`, `${blockId} 剛剛被別人借走了，無法復原`), 'error')
                return
              }
              const back = addToCart(removed, readCart())
              if (back.ok) showToast(t(`Restored ${blockId}`, `已復原 ${blockId}`))
              else showToast(back.reason || t('Couldn’t undo.', '無法復原'), 'error')
            })
            .catch(() => showToast(t('Couldn’t check whether it’s still available. Please add it again.', '無法確認是否還能借，請重新加入'), 'error'))
        }
      })
      return
    }

    // 尚未選日期前不開放選格子（格子的可借狀態取決於日期區間）
    if (!hasSelectedDates) {
      showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
      return
    }

    // 取消選取一律允許
    if (selectedBlocks.includes(blockId)) {
      setSelectedBlocks(prev => prev.filter(id => id !== blockId))
      return
    }

    // 個人租借：選取總押金不可超過每時段空間押金上限 5,000
    // （計入該時段購物車中既有的空間押金——區塊與教室共用同一個上限）
    if (isPersonalBooking) {
      const start = toDateKey(spaceDates.startDate!)
      const end = toDateKey(spaceDates.endDate!)
      const cartSpaceDeposit = cart
        .filter(item =>
          (item.category === 'space-block' || item.category === 'classroom') &&
          item.startDate === start && item.endDate === end
        )
        .reduce((sum, item) => sum + item.deposit * item.quantity, 0)
      const selectedDeposit = selectedBlocks.reduce((sum, id) => sum + getBlockDeposit(id), 0)

      if (cartSpaceDeposit + selectedDeposit + getBlockDeposit(blockId) > 5000) {
        showToast(t('Personal bookings have a NT$ 5,000 space deposit limit per period, so you can’t select more blocks.', '個人租借每時段空間押金上限 NT$ 5,000，無法再選取更多區塊'), 'error')
        return
      }
    }

    setSelectedBlocks(prev => [...prev, blockId])
  }

  // 處理子分類切換
  const handleSubCategoryChange = (newSubCategory: string | null) => {
    // 只切換子分類，保留當前選擇的區塊（即使是不同區域的）；專案許可的勾選跟著選取走，不因切換區域清掉
    setSelectedSubCategory(newSubCategory)
  }

  // 處理回到 A5F 外層（清空未送出的選擇）
  const handleBackToNumberedArea = () => {
    setSelectedSubCategory(null)
    setSelectedBlocks([]) // 清空未加入購物車的選擇
    setHasProjectPermission(false)
  }

  // 計算單個區塊的押金（直接用資料庫的 deposit：後陽台 2000、其餘 1000）
  const getBlockDeposit = (blockId: string): number => {
    return spaceBlocks[blockId]?.deposit ?? 0
  }

  // 計算總押金（帶上限）
  const calculateTotalDeposit = (blocks: string[]): number => {
    const total = blocks.reduce((sum, blockId) => sum + getBlockDeposit(blockId), 0)
    return Math.min(total, 5000) // 上限 NT$5,000
  }

  // 當前子分類的所有區塊
  const areaBlockIds = useMemo(() => {
    const targetAreas = selectedSubCategory ? AREA_MAPPING[selectedSubCategory] : undefined
    if (!targetAreas) return []
    return sortBlockIds(Object.keys(spaceBlocks).filter(id => targetAreas.includes(spaceBlocks[id].area)))
  }, [selectedSubCategory, spaceBlocks])

  // 當前子分類尚可選取的區塊（該時段未被佔用、不在購物車）
  const availableBlockIds = useMemo(
    () => areaBlockIds.filter(id => !occupiedIds.includes(id) && !cartBlockIds.includes(id)),
    [areaBlockIds, cartBlockIds, occupiedIds]
  )

  // 選中的區域整區都沒有開放中的格子（後台關閉，例：後陽台）→ 可檢視、不開放租借；資料載入前不判定
  const selectedAreaClosed = useMemo(() => {
    const targetAreas = selectedSubCategory ? AREA_MAPPING[selectedSubCategory] : undefined
    return !!targetAreas && Object.keys(spaceBlocks).length > 0 &&
      !Object.values(spaceBlocks).some(b => targetAreas.includes(b.area))
  }, [selectedSubCategory, spaceBlocks])

  // 可選區塊已全數選取（或根本無可選區塊）→ Select All 無事可做
  const allAvailableSelected = availableBlockIds.every(id => selectedBlocks.includes(id))

  // 全選當前區域的所有可用區塊（僅開放大量-團體；個人租借全選必超押金上限，
  // 且格子位置應由使用者自選，不代選「前 N 格」）
  const handleSelectAll = () => {
    if (!hasSelectedDates) {
      showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
      return
    }

    if (isPersonalBooking) {
      showToast(t('Personal bookings have a NT$ 5,000 space deposit limit per period, so you can’t select all. Pick blocks yourself or switch to a group booking.', '個人租借每時段空間押金上限 NT$ 5,000，無法全選，請手動選取或改用大量-團體'), 'error')
      return
    }

    // 保留之前的選擇，只補上尚未選取的
    setSelectedBlocks(prev => [...prev, ...availableBlockIds.filter(id => !prev.includes(id))])
  }

  // 加入選取的區塊到購物車
  const handleAddBlocks = () => {
    if (!occupiedReady) return
    if (selectedBlocks.some(id => !spaceBlocks[id] || occupiedIds.includes(id))) {
      setSelectedBlocks(prev => prev.filter(id => spaceBlocks[id] && !occupiedIds.includes(id)))
      showToast(t('Availability changed. Please check your selection.', '部分空間已被預約，請重新確認選取範圍。'), 'error')
      return
    }
    // 檢查是否已選擇日期
    if (!hasSelectedDates) {
      showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
      return
    }

    if (selectedBlocks.length === 0) {
      showToast(t('Please select blocks first.', '請先選擇區塊'), 'error')
      return
    }

    if (hasCasePermitBlocks && !hasProjectPermission) {
      showToast(t('Please tick the project permission confirmation first.', '請先勾選專案許可確認'), 'error')
      return
    }

    // 訪客／停權早退：在清空選取前擋下，保留使用者已選的區塊
    if (!isAuthenticated) {
      goLogin('blocks')
      return
    }
    if (isSuspended) {
      showToast(t('Your account is suspended (clean return not completed), so you can’t add items. Please contact the SA.', '帳號已停權（未完成清潔歸還），無法加入購物車，請聯絡系學會'), 'error')
      return
    }

    // 一次加完（2026-12-01：原本每格隔 100ms 依序加，清單數字一格一格跳、toast 要等全部加完）。
    // 每格各自檢查（押金上限等）：前一格加完的購物車當下一格的 base，不靠 React 狀態更新；超過上限的那幾格不加、其餘照加
    const blocksToAdd = [...selectedBlocks]
    const added: string[] = []
    let failReason: string | undefined
    let base: typeof cart | undefined
    for (const blockId of blocksToAdd) {
      const result = addToCart({
        id: blockId,
        name: `區塊 ${blockId}`,
        category: 'space-block',
        deposit: getBlockDeposit(blockId), // 根據區域計算押金
        image: '/Area/A5F Area Booking.svg', // 區塊使用地圖圖片
        quantity: 1,
        startDate: toDateKey(spaceDates.startDate!),
        endDate: toDateKey(spaceDates.endDate!),
        bookingType: spaceDates.bookingType
      }, base)
      if (result.ok) { added.push(blockId); base = result.cart }
      else failReason ??= result.reason
    }

    setSelectedBlocks([])
    const failedCount = blocksToAdd.length - added.length
    const displayIds = added.slice(0, 3).join('、')
    if (added.length > 0 && failedCount > 0) {
      // 部分成功：同時回報加入數量與未加入的原因，避免使用者以為全部都加進去了
      showToast(
        t(
          `Added ${displayIds}${added.length > 3 ? ' etc.' : ''} (${added.length}); ${failedCount} not added: ${failReason || 'could not be added'}`,
          `已加入 ${displayIds}${added.length > 3 ? ' 等' : ''} ${added.length} 件，其餘 ${failedCount} 件未加入：${failReason || '無法加入'}`
        ),
        'error'
      )
    } else if (added.length > 0) {
      showToast(added.length > 3
        ? t(`Added ${displayIds} and more to your list`, `已成功加入${displayIds}等編號到清單`)
        : t(`Added ${displayIds} to your list`, `已成功加入${displayIds}到清單`))
    } else if (failReason) {
      showToast(failReason, 'error')
    }
  }

  // A5F 編號區子分類
  const numberedAreaCategories = [
    { id: 'Square', icon: 'yard' },
    { id: 'FrontTerrace', icon: 'balcony' },
    { id: 'BackTerrace', icon: 'balcony' },
    { id: 'GlassWall', icon: 'window' },
    { id: 'CasePermitArea', icon: 'verified' }
  ]

  // 處理教室加入
  const handleClassroomAdd = (id: string) => {
    if (!occupiedReady || !isClassroomOpen(id)) return
    // 檢查是否已選擇日期
    if (!hasSelectedDates) {
      showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
      return
    }

    // 訪客：導去登入頁（放在 A508 年級檢查之前，訪客沒有年級）
    if (!isAuthenticated) {
      goLogin(id)
      return
    }

    // A508 限大二以上（submit_orders 亦擋，此處為 UX 提前提示）
    if (id === 'A508' && !isSophomoreOrAbove(currentUser?.year)) {
      showToast(t('Classroom A508 is only available to second-year students and above (including master’s students).', 'A508 教室僅限大二以上（含碩士）借用'), 'error')
      return
    }

    // 部分時段：開 popup 選一段（空間日期會改成那段），不走整段佔用檢查
    if (partialIds.includes(id)) {
      setPartialBlock(id)
      return
    }

    // 教室該時段已被其他訂單佔用
    if (occupiedIds.includes(id)) {
      showToast(t('This classroom is already booked for these dates.', '該教室於此時段已被預約'), 'error')
      return
    }

    const classroom = classroomData.find(c => c.id === id)
    if (classroom) {
      const result = addToCart({
        id: classroom.id,
        name: classroom.name,
        category: 'classroom',
        deposit: classroom.price,
        image: classroom.image,
        quantity: 1,
        startDate: toDateKey(spaceDates.startDate!),
        endDate: toDateKey(spaceDates.endDate!),
        bookingType: spaceDates.bookingType
      })
      if (result.ok) {
        showToast(t(`Added ${classroom.enName} to your list`, `已成功加入 ${classroom.name} 到清單`))
      } else {
        showToast(result.reason || t('Couldn’t add to your list.', '無法加入清單'), 'error')
      }
    }
  }

  // 訪客按加入清單被導去登入：登入回來，資料（空間定義、該時段佔用）到齊後把當時要加的加進去，只做一次。
  // 走原本的 handleAddBlocks／handleClassroomAdd，押金上限、專案許可、佔用的檢查都照常；格子被別人先借走的不加
  useEffect(() => {
    const add = autoAdd.current
    if (!add || !isAuthenticated || !occupiedReady || !occupiedLoaded || !hasSelectedDates || Object.keys(spaceBlocks).length === 0) return
    autoAdd.current = undefined
    if (add !== 'blocks') { handleClassroomAdd(add); return }
    const gone = selectedBlocks.filter(id => occupiedIds.includes(id))
    if (gone.length === 0) { handleAddBlocks(); return }
    setSelectedBlocks(prev => prev.filter(id => !gone.includes(id)))
    showToast(t(`${gone.join(', ')} was booked by someone else in the meantime. Please check your selection and add again.`, `${gone.join('、')} 剛剛被別人借走了，請確認選取後再加入清單`), 'error')
  })

  // 判斷編號區是否被選中（主分類是 NumberedArea）
  const isNumberedAreaSelected = selectedMainCategory === 'NumberedArea'

  // 橘格（部分時段）：開選段 popup（地圖與格子清單共用）
  const handlePartialClick = (id: string) => {
    if (hasSelectedDates) setPartialBlock(id)
    else showToast(t('Please select rental dates first.', '請先選擇租借日期'), 'error')
  }

  // 排序選取的區塊 ID (A-Z, 1-10)
  const sortedSelectedBlocks = useMemo(() => {
    return sortBlockIds(selectedBlocks)
  }, [selectedBlocks])

  // 檢查是否有選中專案許可區的區塊
  const hasCasePermitBlocks = useMemo(() => {
    return selectedBlocks.some(blockId => {
      const blockData = spaceBlocks[blockId]
      return blockData && (blockData.area === 'corridor' || blockData.area === 'pillar')
    })
  }, [selectedBlocks, spaceBlocks])
  // 專案許可區的格子都拿掉了（取消選取、清除、加入清單後）才清掉勾選（2026-12-07 Bernard：看選了什麼，不看現在在哪一區）。
  // 區塊資料載入前不判定：登入回來還原的勾選才不會被清掉
  useEffect(() => {
    if (!hasCasePermitBlocks && Object.keys(spaceBlocks).length > 0) setHasProjectPermission(false)
  }, [hasCasePermitBlocks, spaceBlocks])

  // 現況列哪些空間：跟著左邊的分類——教室；編號區選了子分類＝那一區的格子，沒選＝全部格子
  // 後台關閉的（A508、後陽台）也列，標「不開放」（2026-12-01 Bernard：看得到狀況、還是不給借）；格子照左邊區域的順序，group＝區域名（現況表左邊一欄）
  const statusRows = selectedMainCategory === 'Classroom'
    ? searchedClassrooms.map(c => ({ id: c.id, name: t(c.enName, c.name), closed: !isClassroomOpen(c.id) }))
    : Object.entries(AREA_MAPPING)
        .filter(([sub]) => !selectedSubCategory || sub === selectedSubCategory)
        .flatMap(([sub, areas]) => sortBlockIds(Object.keys(allBlocks).filter(id => areas.includes(allBlocks[id].area)))
          .map(id => ({ id, name: id, group: areaName(sub), closed: !(id in spaceBlocks) })))

  // Add 按鈕的阻擋條件（僅控制外觀；仍可點擊，點擊時 toast 提示缺什麼）
  const isAddBlocked = !selectedSubCategory || selectedBlocks.length === 0 || (hasCasePermitBlocks && !hasProjectPermission) || !hasSelectedDates || isSuspended
  // 手機底部那排（全選／清除／加入清單）一進編號區就在，還沒選區也留著、只是停用（2026-12-25 Bernard：原本選了區才冒出來）
  const showMobileBlockActions = view === 'list' && isNumberedAreaSelected && !occupiedFailed
  const selectedDeposit = `NT$ ${calculateTotalDeposit(selectedBlocks).toLocaleString()}`

  return (
    <div className="bg-black text-white h-dvh flex flex-col overflow-hidden">
      <Header />

      <main className="flex-1 pt-[calc(var(--gutter)+4rem)] max-lg:pt-[calc(var(--gutter)+3rem)] flex flex-col overflow-hidden relative">
        {/* 沒有下邊距：內容直接捲到日期列的上緣，間距由日期列自己的 padding 給（同設備頁） */}
        {/* 桌機右上角：清單／現況切換（教室的話左邊再一個搜尋框），跟左邊的返回箭頭中線對齊（同設備頁，2026-12-03 Bernard）。
            往上凸 6px，放在下面那層會被 overflow-hidden 切掉，所以放外面這個不佔高度的 container。
            z-10：要比日期列（z-20）往上展開的日曆低，日曆打開時才會被蓋住 */}
        <div className="container relative max-lg:hidden">
          <div className="absolute -top-1.5 right-[var(--gutter)] z-10 flex gap-2">
            {selectedMainCategory === 'Classroom' && (
              <SearchBox value={search} onChange={setSearch} placeholder={t('Search classrooms', '搜尋教室')} className="w-56" />
            )}
            <ViewToggle view={view} onChange={setView} />
          </div>
        </div>
        {/* lg 以下：上面的工具列＋分類不動，只有下面那塊自己捲（2026-12-25 Bernard，同設備頁；原本整頁一起捲、分類會被捲走） */}
        <div className="container flex flex-1 gap-6 overflow-hidden items-stretch max-lg:flex-col max-lg:-mt-1 max-lg:pt-1 max-lg:gap-4">
          {/* 左側欄位：20% */}
          {/* 桌機側欄比畫面高時（矮的螢幕、編號區展開＋現況圖例）整欄可以往下捲，不會互相蓋住；
              白色細捲軸看得出還有東西（2026-12-18，同設備頁：原本捲軸藏著，「教室」被切一半像是不見了） */}
          <div className="w-[20%] max-lg:w-full flex-shrink-0 flex flex-col lg:overflow-y-auto lg:overflow-x-hidden custom-scrollbar relative">
            {/* 返回上一頁＋標題在箭頭下方；手機（md 以下）這兩個在 Header，這列只剩右邊的鈕 */}
            <div className="flex-shrink-0 max-lg:flex max-lg:items-center max-lg:gap-2">
              <BackButton className="max-md:hidden" />
              <h1 className="text-white text-xl mb-6 max-lg:mb-0 max-lg:text-md max-md:hidden">{t('Space', '空間')}</h1>
              {/* lg 以下：教室才有搜尋框（同設備頁）；清單／現況切換一顆，顯示的是點了會換過去的那個 */}
              {selectedMainCategory === 'Classroom' && (
                <SearchBox value={search} onChange={setSearch} placeholder={t('Search classrooms', '搜尋教室')} className="lg:hidden flex-1 min-w-0" />
              )}
              {/* lg 以下：編號區的區域收成下拉（2026-12-30 Bernard，原本一排膠囊、後面的被切到畫面外）；全覽時也可以直接點地圖上的區 */}
              {isNumberedAreaSelected && (
                <Select
                  filled
                  value={selectedSubCategory ?? ''}
                  options={[{ value: '', label: t('All areas', '全部區域') }, ...numberedAreaCategories.map(c => ({ value: c.id, label: areaName(c.id) }))]}
                  onChange={v => handleSubCategoryChange(v || null)}
                  aria-label={t('Area', '區域')}
                  className="lg:hidden w-44"
                />
              )}
              <div className="lg:hidden ml-auto"><ViewToggle view={view} onChange={setView} /></div>
              {/* lg 以下：教室的狀態篩選＝點了往下彈出選單（FilterMenu，同設備頁）；全亮＝沒篩選，選單裡不打勾。狀態篩選只有清單有 */}
              {view === 'list' && selectedMainCategory === 'Classroom' && (
                <FilterMenu
                  className="lg:hidden"
                  aria-label={t('Filter by status', '狀態篩選')}
                  resetText={t('Reset', '重置')}
                  onReset={() => setStatusFilters(new Set(['available', 'unavailable', 'partial']))}
                  groups={[{
                    key: 'status', label: t('Status', '狀態'), onToggle: v => toggleStatusFilter(v as 'available' | 'unavailable' | 'partial'),
                    selected: statusFilters.size === 3 ? new Set() : statusFilters,
                    options: [
                      { value: 'available', label: t('Available', '全時段借用'), swatch: 'bg-green' },
                      { value: 'unavailable', label: t('Unavailable', '不可借用'), swatch: 'bg-pink' },
                      { value: 'partial', label: t('Partially Available', '部分時段借用'), swatch: 'bg-orange' }
                    ]
                  }]}
                />
              )}
            </div>

            {/* 側欄：主分類（icon＋膠囊，選中白底黑字，同 Profile 選單）；
                子分類在主分類 icon 正下方拉一條直線縮排，選中為淡色膠囊。
                inline-flex＝主分類與子分類區塊同寬（以最寬的為準） */}
            {/* 撐滿剩下的高度、但不縮到比選單矮（現況圖例在它下面，空間不夠時往下推、不蓋住選單） */}
            <div className="flex-[1_0_auto] overflow-hidden max-lg:flex-none">
              {/* 手機：主分類同一列（高 36、icon 16、沒選中一般字重，同設備頁的分類），子分類（區域）收在上面工具列的下拉 */}
              <nav className="mt-8 max-lg:mt-4 inline-flex flex-col max-lg:flex max-lg:flex-row max-lg:flex-wrap max-lg:gap-x-1">
                <button
                  onClick={() => {
                    setSelectedMainCategory('NumberedArea')
                    // 點擊 A5F 編號區時，回到外層並清空未送出的選擇
                    handleBackToNumberedArea()
                  }}
                  className={`${navItemCls(isNumberedAreaSelected)} max-lg:h-9 ${isNumberedAreaSelected ? '' : 'max-lg:font-normal'}`}
                >
                  <span className="material-symbols-outlined max-lg:!text-[16px]" style={{ fontSize: '20px' }}>grid_view</span>
                  <span>{t('A5F Numbered Area', 'A5F編號區')}</span>
                </button>

                {/* 編號區子分類：只在編號區被選中時展開；直線＝主分類 icon 中心（pl-3 12px＋icon 半寬 10px） */}
                <div className="max-lg:hidden"><Collapse open={isNumberedAreaSelected}>
                  <div className="mt-2 ml-[22px] pl-3 border-l border-gray-mid flex flex-col gap-1 py-1">
                    {numberedAreaCategories.map((category) => {
                      // 專案許可區用黃字（選中與 hover 都是），其餘子分類白字
                      const isCasePermit = category.id === 'CasePermitArea'
                      const isSelected = selectedSubCategory === category.id
                      return (
                        <button
                          key={category.id}
                          onClick={() => handleSubCategoryChange(isSelected ? null : category.id)}
                          className={`${SUB_ITEM} ${
                            isSelected
                              ? (isCasePermit ? 'bg-gray-dark font-semibold text-yellow' : 'bg-gray-dark font-semibold text-white')
                              : `text-gray-light ${isCasePermit ? 'hover:text-yellow hover:bg-gray-dark' : NAV_HOVER}`
                          }`}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>{category.icon}</span>
                          <span>{areaName(category.id)}</span>
                        </button>
                      )
                    })}
                  </div>
                </Collapse></div>

                <button
                  onClick={() => {
                    setSelectedMainCategory('Classroom')
                    setSelectedBlocks([])
                  }}
                  className={`mt-2 max-lg:mt-0 ${navItemCls(selectedMainCategory === 'Classroom')} max-lg:h-9 ${selectedMainCategory === 'Classroom' ? '' : 'max-lg:font-normal'}`}
                >
                  <span className="material-symbols-outlined max-lg:!text-[16px]" style={{ fontSize: '20px' }}>meeting_room</span>
                  <span>{t('Classroom', '教室')}</span>
                </button>
              </nav>
            </div>

            {/* 狀態篩選 Legend - 絕對定位在底部，只在 Classroom 選中時顯示（現況有自己的圖例）；lg 以下收進篩選鈕 */}
            {selectedMainCategory === 'Classroom' && view === 'list' && (
              <div className="absolute bottom-0 left-0 right-0 flex-shrink-0 max-lg:hidden">
                <div className="flex flex-col items-start gap-3">
                  <button
                    onClick={() => toggleStatusFilter('available')}
                    className={legendFilterCls(statusFilters.has('available'))}
                  >
                    <div className="w-3 h-3 bg-green"></div>
                    <span>
                      {t('Available', '全時段借用')}
                    </span>
                  </button>

                  <button
                    onClick={() => toggleStatusFilter('unavailable')}
                    className={legendFilterCls(statusFilters.has('unavailable'))}
                  >
                    <div className="w-3 h-3 bg-pink"></div>
                    <span>
                      {t('Unavailable', '不可借用')}
                    </span>
                  </button>

                  <button
                    onClick={() => toggleStatusFilter('partial')}
                    className={legendFilterCls(statusFilters.has('partial'))}
                  >
                    <div className="w-3 h-3 bg-orange"></div>
                    <span>
                      {t('Partially Available', '部分時段借用')}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* 現況的圖例：桌機放左下角、離底 24px（現況沒有日期列，貼底太低，2026-12-02 Bernard）；lg 以下在表格上方那行，DailyStatus 自己畫。
                排在選單後面、不用 absolute，矮的螢幕才不會蓋住選單 */}
            {view === 'status' && <StatusLegend className="max-lg:hidden flex-shrink-0 pt-6 pb-6 flex flex-col items-start gap-3 text-white" />}
          </div>

          {/* 右側欄位：80%；右上角放清單／現況切換（桌機，同設備頁），教室的話左邊再一個搜尋框。
              lg 以下 min-h-0＋自己捲：現況表格、教室清單、手機的地圖各自在裡面捲，放不下的（平板編號區）才捲這一層 */}
          {/* view-fade：清單／現況切換時只有這塊淡入淡出（utils/pageSlide 的 crossfade） */}
          <div className="view-fade relative w-[80%] max-lg:w-full min-w-0 flex-1 flex gap-12 max-lg:flex-col max-lg:gap-4 max-md:gap-0 max-lg:min-h-0 max-lg:overflow-y-auto max-lg:overflow-x-hidden">
            {view === 'list' && occupiedFailed && selectedMainCategory !== 'Classroom' && (
              <div role="alert" className="text-orange text-xs pt-16">
                {t('Could not load space availability. Refresh the page.', '無法讀取空間預約狀態，請重新整理頁面。')}
                <button className="ml-2 min-h-11 underline text-white" onClick={() => catalogFailed ? window.location.reload() : setStockTick(n => n + 1)}>{t('Retry', '重試')}</button>
              </div>
            )}
            {view === 'status' && <DailyStatus rows={statusRows} />}
            {/* 編號區內容：常駐不卸載，只切 display（contents＝不影響原本 flex 版面）。
                卸載會讓每次切回都重抓／重注入 SVG、重綁所有格子事件，卡住側欄展開動畫 */}
            <div className={isNumberedAreaSelected && view === 'list' && !occupiedFailed ? 'contents' : 'hidden'}>
                {/* 左側：70% - 地圖區域（佔用或格子定義還沒到時 invisible：照樣掛著、佔位，SVG 不用重注入；沒有格子定義地圖上不了色） */}
                {/* 手機：這個框佔滿分類到底部那排之間，放大的地圖在框裡面捲（SpaceAreaMap），框外的東西不動 */}
                <div className={`relative w-[70%] h-full flex items-center justify-center overflow-hidden max-lg:w-full max-lg:h-auto md:max-lg:aspect-[4/3] md:max-lg:flex-shrink-0 max-md:flex-1 max-md:min-h-0 ${occupiedReady && Object.keys(spaceBlocks).length > 0 ? '' : 'invisible'}`}>
                  {/* 未開放區域提示：覆蓋在地圖上方置中；pointer-events-none 不擋地圖檢視 */}
                  {selectedAreaClosed && (
                    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 pointer-events-none flex items-center gap-2 rounded-xl bg-black/80 pl-3 pr-4 py-3 text-sm text-white whitespace-nowrap">
                      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>block</span>
                      <span>{t('This area is currently not open for booking', '此區域目前不開放租借')}</span>
                    </div>
                  )}
                  <SpaceAreaMap
                    selectedSubCategory={selectedSubCategory}
                    onAreaClick={(subCategoryId) => handleSubCategoryChange(subCategoryId)}
                    selectedBlocks={selectedBlocks}
                    onBlockSelect={handleBlockSelect}
                    cartBlocks={cartBlockIds}
                    rentedBlocks={rentedIds}
                    partialBlocks={partialIds}
                    onPartialClick={handlePartialClick}
                  />
                  {/* 部分時段：選一段再選取（空間日期改成那段） */}
                  {partialBlock && (
                    <PartialDialog
                      isOpen
                      title={`${classroomData.find(c => c.id === partialBlock)?.name ?? partialBlock}：只有部分天數可借`}
                      titleEn={`${classroomData.find(c => c.id === partialBlock)?.enName ?? partialBlock}: only some days available`}
                      days={spaceRangeDays}
                      okDays={new Set(spaceRangeDays.filter(d => !occupiedDays?.[partialBlock]?.has(d)))}
                      what="space"
                      confirmLabel={classroomData.some(c => c.id === partialBlock) ? 'add' : 'select'}
                      affectsOthers={cart.some(i => i.category !== 'equipment')}
                      onConfirm={confirmPartialBlock}
                      onCancel={() => setPartialBlock(null)}
                    />
                  )}
                </div>

                {/* 右側：30% - 借用資訊面板；桌機上面留 60px 給右上角的清單／現況切換。 */}
                <div className="w-[30%] h-full flex flex-col lg:pt-[60px] max-lg:w-full max-lg:h-auto">
                  {/* 圖例：只看、不能點（2026-12-18 Bernard：地圖一眼就看得出來，不用篩選；原本是篩選鈕，但篩選只作用在教室清單，在這裡點了地圖沒反應）。
                      lg 以下常駐在地圖下面、排成一行（2026-12-30 Bernard，原本在分類下面）；手機左右撐滿、間距平均，排不下一行的（窄於 360、英文）排成 2×2 */}
                  <div className={`mb-6 flex flex-col items-start gap-3 relative z-20 text-xs text-white max-lg:flex-row max-lg:gap-x-4 max-lg:gap-y-2 max-md:mt-4 max-md:mb-0 max-md:gap-x-3 max-md:justify-between ${t('max-md:grid max-md:grid-cols-2', 'max-[359px]:grid max-[359px]:grid-cols-2')}`}>
                    {mapLegend}
                  </div>

                  {/* 平板保留編號清單；手機直接縮放地圖選取。 */}
                  {areaBlockIds.length > 0 && (
                    <div className={`lg:hidden max-md:hidden mb-6 flex flex-wrap gap-2 ${occupiedReady ? '' : 'invisible'}`}>
                      {areaBlockIds.map(id => {
                        const inCart = cartBlockIds.includes(id)
                        const rented = rentedIds.includes(id)
                        const partial = partialIds.includes(id) && !inCart
                        const selected = inCart || selectedBlocks.includes(id)
                        return (
                          <button
                            key={id}
                            type="button"
                            disabled={rented}
                            aria-pressed={selected}
                            onClick={() => (partial ? handlePartialClick(id) : handleBlockSelect(id))}
                            className={`min-w-11 h-11 px-2 rounded-lg text-xs font-english text-black cursor-pointer disabled:cursor-not-allowed ${
                              rented ? 'bg-pink' : partial ? 'bg-orange' : selected ? 'bg-green' : 'bg-green/50'
                            }`}
                          >
                            {id}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {/* 頂部區塊：選擇區塊 + 按鈕 */}
                  <div className="mb-6 max-md:hidden">
                    {/* 選擇區塊 */}
                    <div className="mb-4">
                      <div className="flex flex-col gap-1 mb-2">
                        <span className="text-xs text-gray-light">{t('Selected Area', '選擇區塊')}</span>
                      </div>
                      {/* 全選時只列頭三格＋最後一格，中間 …（2026-12-04 Bernard：整串列出來沒意義）；
                          自己選的照樣全列，最多三行、多的在裡面捲 */}
                      <p className="mb-4 max-h-[3lh] overflow-y-auto pr-2 custom-scrollbar text-md font-english font-normal break-words">
                        {sortedSelectedBlocks.length === 0
                          ? '--'
                          : allAvailableSelected && sortedSelectedBlocks.length > 5
                            ? [...sortedSelectedBlocks.slice(0, 3), '…', sortedSelectedBlocks[sortedSelectedBlocks.length - 1]].join(', ')
                            : sortedSelectedBlocks.join(', ')}
                      </p>

                      {/* 全選和清除按鈕（icon＋文字）- 靠左對齊 */}
                      <div className="flex gap-2">
                        {/* 可選區塊全數選完時 disable；未選日期／個人租借時保持可點，點擊 toast 說明原因 */}
                        <button
                          onClick={handleSelectAll}
                          disabled={!selectedSubCategory || allAvailableSelected}
                          aria-disabled={!hasSelectedDates || isPersonalBooking || undefined}
                          className={`${BTN_TOOL} font-english ${
                            !hasSelectedDates || isPersonalBooking ? 'opacity-20 cursor-not-allowed' : BTN_INVERT
                          }`}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>select_all</span>
                          {t('Select All', '全選')}
                        </button>
                        <button
                          onClick={() => setSelectedBlocks([])}
                          disabled={!selectedSubCategory || selectedBlocks.length === 0}
                          className={`${BTN_TOOL} font-english ${BTN_INVERT}`}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>delete</span>
                          {t('Clear', '清除')}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 底部區塊：專案許可區 + Add 按鈕（含押金）- 靠底部對齊 */}
                  <div className="mt-auto max-md:hidden">
                    {/* 專案許可區確認 Checkbox */}
                    {hasCasePermitBlocks && (
                      <div className="mb-6">
                        <label className="flex items-start gap-3 cursor-pointer group">
                          <input
                            type="checkbox"
                            checked={hasProjectPermission}
                            onChange={(e) => setHasProjectPermission(e.target.checked)}
                            className="custom-checkbox"
                          />
                          <span className="text-xs text-white leading-tight">
                            {t('I’ve discussed this with the teacher, who knows about and allows this booking for the project', '已與老師討論，確認老師知情並允許於此專案借用')}
                          </span>
                        </label>
                      </div>
                    )}

                    {/* 加入清單：整條寬、押金收在按鈕右側（省掉上方押金區）；被阻擋時 50% 透明但仍可點（toast 提示缺什麼） */}
                    <button
                      disabled={!occupiedReady} onClick={handleAddBlocks}
                      aria-disabled={isAddBlocked}
                      className={`w-full h-11 pl-3 pr-4 rounded-lg flex items-center gap-2 ${
                        isAddBlocked ? 'bg-white text-black opacity-20 cursor-not-allowed' : `bg-white text-black ${BTN}`
                      }`}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>add_shopping_cart</span>
                      <span className="text-sm">{t('Add', '加入清單')}</span>
                      <span className="ml-auto text-sm font-english">
                        {selectedDeposit}
                      </span>
                    </button>
                  </div>
                </div>
            </div>

            {/* 教室內容：同樣常駐，只切 display */}
            <div className={`w-full h-full flex-col ${selectedMainCategory === 'Classroom' && view === 'list' ? 'flex' : 'hidden'} ${occupiedReady || occupiedFailed ? '' : 'invisible'}`}>
              {occupiedFailed && <p role="alert" className="text-xs text-orange">{t('Could not load room availability. Refresh the page.', '無法讀取教室預約狀態，請重新整理頁面。')}</p>}
              <ClassroomList
                failed={occupiedFailed}
                classrooms={filteredClassrooms}
                onAdd={handleClassroomAdd}
                occupiedIds={rentedIds}
                partialIds={partialIds}
                onHoldIds={onHoldIds}
                ready={occupiedReady}
              />
            </div>
          </div>
        </div>

        {/* 時間選擇欄：現況是從今天排起、跟選的日期無關，不顯示（2026-12-01 Bernard）；只藏起來、照樣掛著，購物車同步這些不中斷 */}
        <div className={view === 'list' ? 'contents max-md:sticky max-md:bottom-0 max-md:z-20 max-md:block max-md:shrink-0 max-md:bg-black' : 'hidden'}>
          {showMobileBlockActions && (
            <div className="hidden max-md:block">
              <div className="container pt-4">
                {hasCasePermitBlocks && (
                  <label className="mb-2 flex min-h-11 items-center gap-3 text-xs text-white">
                    <input type="checkbox" checked={hasProjectPermission} onChange={e => setHasProjectPermission(e.target.checked)} className="custom-checkbox shrink-0" />
                    {t('I’ve discussed this with the teacher, who knows about and allows this booking for the project', '已與老師討論，確認老師知情並允許於此專案借用')}
                  </label>
                )}
                {selectedBlocks.length > 0 && (
                  <div className="mb-2 flex items-baseline gap-2 text-xs">
                    <span className="shrink-0">{t(`${selectedBlocks.length} selected`, `已選 ${selectedBlocks.length} 格`)}</span>
                    <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-english text-gray-light">{sortedSelectedBlocks.join(', ')}</span>
                  </div>
                )}
                {/* 三顆都是 44px 高的膠囊：全選／清除灰底，加入清單白底、佔滿剩下的寬、押金在右邊（2026-12-30 Bernard，同明細頁的加入清單） */}
                <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-2">
                  <button type="button" onClick={handleSelectAll} disabled={!selectedSubCategory || allAvailableSelected}
                    aria-disabled={!hasSelectedDates || isPersonalBooking || undefined}
                    className={`h-11 rounded-full bg-gray-dark px-4 max-[359px]:px-3 text-sm max-[359px]:text-xs leading-none whitespace-nowrap ${!hasSelectedDates || isPersonalBooking ? 'opacity-20 cursor-not-allowed' : BTN_INVERT}`}>
                    {t('Select All', '全選')}
                  </button>
                  <button type="button" onClick={() => setSelectedBlocks([])} disabled={selectedBlocks.length === 0}
                    className={`h-11 rounded-full bg-gray-dark px-4 max-[359px]:px-3 text-sm max-[359px]:text-xs leading-none whitespace-nowrap ${BTN_INVERT}`}>
                    {t('Clear', '清除')}
                  </button>
                  <button type="button" onClick={handleAddBlocks} disabled={!occupiedReady || selectedBlocks.length === 0}
                    aria-disabled={isAddBlocked}
                    className={`flex h-11 min-w-0 items-center justify-between gap-2 rounded-full bg-white px-5 max-[374px]:px-4 text-sm leading-none whitespace-nowrap text-black ${isAddBlocked ? 'opacity-20 cursor-not-allowed' : BTN}`}>
                    <span>{t('Add', '加入清單')}</span>
                    <span className="font-english">{selectedDeposit}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
          <DatePickerBar type="space" />
        </div>
      </main>

      <Footer />

      {/* Toast 通知 */}
      {toastElement}
    </div>
  )
}

export default SpacePage
