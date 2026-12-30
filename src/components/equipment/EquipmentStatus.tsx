/**
 * 設備現況（前台；設備頁「清單／現況」切換的另一面）。2026-12-01 Bernard 改版，參考學會原本的試算表：
 * 不再一天一格（逐日夠不夠由清單選日期後的綠／橘／粉負責），改成一列一個設備＝圖片、名稱、存放地點、總量／在庫／借用中（今天），
 * 借用中只算今天佔著的（起租日還沒到的不算，2026-12-01 Bernard），在庫＝總量－借用中。
 * 有人借的（含還沒到起租日的）可以展開：這學期內的每一筆一列＝狀態 chip、借用人、數量、起租日、歸還日、使用原因（2026-12-15 Bernard 參考學會的試算表，
 * 原本旁邊一條時間軸畫重疊）；逾期的排最前面。回答的是「不夠的話誰拿著、什麼時候還、找誰協調」。
 * 這學期＝今天起到下一個寒暑假的最後一天（2026-12-02 Bernard）：寒暑假只看後台營業時間頁設定的（rental_blackouts），不自己猜；還沒設定就先排 31 天（同空間現況）。
 * 借用人與原因只有登入才有（學號＋王O明，supabase/status-bookings.sql 在資料庫就遮好），訪客只看得到狀態、數量與日期。
 * 手機（md 以下）一個設備一張卡片（2026-12-30 Bernard，原本跟桌機一樣三欄數字，名稱被擠到換行）：上面圖片、名稱、地點、箭頭，下面一行 總量／在庫／借用中；點開的借用在同一張卡片裡。
 * 列哪些設備同清單：分類（全部／各分類／收藏）＋搜尋名稱；分時段的雷切機午班＋晚班同清單併成一列（每一筆標哪一班）。
 */

import React, { useEffect, useMemo, useState } from 'react'
import { useAutoRefresh } from '../../hooks/useAutoRefresh'
import { useCatalogFailed, loadEquipmentData, useEquipmentData, useItemName, fetchEquipmentBookings, type EquipmentBooking } from '../../services/equipmentService'
import { fetchBlackouts } from '../../services/ordersService'
import { useBookmarkStore } from '../../stores/bookmarkStore'
import { useT } from '../../stores/langStore'
import { daysLabel, fromDateKey, toDateKey } from '../../utils/timeUtils'
import { BOOKING_STATUS as BOOKING, bookingOccupies as occupies } from '../common/DailyStatus'
import { CHIP_SM } from '../common/btn'
import { SHIFT_RE, shiftBaseName } from '../../utils/bundleUtils'
import ImageLightbox from '../common/ImageLightbox'
import Collapse from '../common/Collapse'

/** 2026-12-11 → 2026/12/11（展開裡的借用期間，2026-12-15 Bernard） */
const ymd = (key: string) => key.replace(/-/g, '/')
const DEFAULT_DAYS = 31 // 後台還沒設定寒暑假時排幾天

// 數字三欄與右邊的展開箭頭：表頭、每一列同寬才對齊。手機是卡片下面那一行，標題寫在數字前面（NUM_LABEL）
const NUM = 'md:w-20 shrink-0 md:text-center'
const NUM_LABEL = 'md:hidden mr-1.5 text-gray-light'

type Item = ReturnType<typeof useEquipmentData>[string]

/**
 * 一個設備。自己記有沒有打開、memo：點開一張只重畫這一張（原本整張清單一百多列一起重畫，手機點了會頓，2026-12-30）。
 * li 的 content-visibility：畫面外的卡片不排版，展開動畫每一格才不會把整張清單重排一次；114＝手機一張卡片的高度（還沒畫過的先佔這麼高）
 */
const Row = React.memo(({ e, evening, bookings, today, onZoom }: {
  e: Item
  evening?: Item
  bookings: Record<string, EquipmentBooking[]> | null // null＝還在讀
  today: string
  onZoom: (src: string) => void
}) => {
  const t = useT()
  const itemName = useItemName()
  const [open, setOpen] = useState(false)
  // 分時段併成一列：一台機器，總量取兩班較多的那個（各 1）
  const total = evening ? Math.max(e.originalQuantity, evening.originalQuantity) : e.originalQuantity
  // 每一筆記是哪一班（分時段才有）；逾期的排最前面，其餘照起租日
  const list = [
    ...(bookings?.[e.id] ?? []).map(b => ({ ...b, shift: evening ? 'noon' as const : undefined })),
    ...(evening ? bookings?.[evening.id] ?? [] : []).map(b => ({ ...b, shift: 'evening' as const })),
  ].sort((a, b) => Number(b.status === 'overdue') - Number(a.status === 'overdue') || a.start.localeCompare(b.start))
  // 借用中＝今天佔著的（起租日還沒到的照樣列在展開裡，但不算）。分時段：兩班裡借出較多的那班（同清單的待繳押金），
  // 只有一班被借＝另一班還能借，在庫標橘不標粉
  const outOf = (shift?: 'noon' | 'evening') => list.filter(b => b.shift === shift && occupies(b, today)).reduce((n, b) => n + b.quantity, 0)
  const out = evening ? Math.max(outOf('noon'), outOf('evening')) : outOf()
  const partial = !!evening && outOf('noon') !== outOf('evening')
  const stock = Math.max(0, total - out)
  const isOpen = list.length > 0 && open
  // 展開的表格（2026-12-15 Bernard，參考學會的試算表；原本是時間軸）：狀態 chip、借用人、數量、借用期間（yyyy/mm/dd–yyyy/mm/dd）、使用原因，不寫欄名。
  // 桌機整個展開是一個 grid（每一筆 contents）：欄寬跟著最寬的內容，數量／期間／原因之間一樣 24px；借用人那欄撐開，後面三欄靠右邊、字靠左（數量靠右）。
  // 手機兩欄（2026-12-30 Bernard）：左邊狀態 chip 自己一欄，右邊疊三行＝借用人＋數量／期間／原因；字都 14px＝卡片上的數字，行高取整數（20）字才不會落在半個像素。訪客拿不到借用人與原因（who＝false），原因那欄不列
  const who = list.some(b => b.borrower)
  const grid = who
    ? 'md:grid md:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] md:gap-x-6 md:gap-y-4 md:items-center'
    : 'md:grid md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:gap-x-6 md:gap-y-4 md:items-center'
  const head = (
    <>
      {/* 點圖放大（同清單）；不讓整列跟著展開 */}
      <span
        className="size-14 max-md:size-12 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-gray-darker"
        onClick={ev => { ev.stopPropagation(); onZoom(e.mainImage) }}
      >
        <img src={e.mainImage} alt="" className="w-full h-full object-cover transition-transform duration-300 hover:scale-110" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm max-md:leading-5 text-white">{evening ? shiftBaseName(itemName(e.id, e.name)) : itemName(e.id, e.name)}</span>
        {e.location && <span className="block mt-1 text-xs max-md:text-sm max-md:leading-5 text-gray-light font-chinese">{e.location}</span>}
      </span>
      <span className="contents max-md:order-last max-md:basis-full max-md:grid max-md:grid-cols-3 max-[359px]:flex max-[359px]:justify-between max-md:mt-1 max-md:leading-5">
        <span className={`${NUM} text-sm text-white`}><span className={NUM_LABEL}>{t('Total', '總量')}</span><span className="font-english">{total}</span></span>
        {/* 在庫同清單的顏色（部分借出橘、借完粉）；還在讀先放一個點 */}
        <span className={`${NUM} text-sm ${!bookings ? 'text-gray-mid' : stock === 0 && !partial ? 'text-pink' : out > 0 ? 'text-orange' : 'text-white'}`}><span className={NUM_LABEL}>{t('In Stock', '在庫')}</span><span className="font-english">{bookings ? stock : '-'}</span></span>
        <span className={`${NUM} text-sm ${!bookings ? 'text-gray-mid' : out > 0 ? 'text-white' : 'text-gray-light'}`}><span className={NUM_LABEL}>{t('On Loan', '借用中')}</span><span className="font-english">{bookings ? out : '-'}</span></span>
      </span>
      {/* 每一列都有箭頭：有單＝可以點開；沒單＝停用的樣子（20%），看得出來這一列打不開 */}
      <span className={`material-symbols-outlined w-5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''} ${list.length ? '' : 'opacity-20 cursor-not-allowed'}`} style={{ fontSize: '20px' }}>expand_more</span>
    </>
  )
  const rowCls = 'w-full flex items-center gap-4 px-2 py-3 max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-2 max-md:p-4 text-left'
  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_114px] border-gray-mid md:border-b md:last:border-b-0 max-md:shrink-0 max-md:overflow-hidden max-md:rounded-2xl max-md:border-[1.5px]">
      {list.length > 0
        ? <button type="button" onClick={() => setOpen(!open)} aria-expanded={isOpen} className={`${rowCls} cursor-pointer hover:bg-white/10 active:bg-white/10 -outline-offset-2`}>{head}</button>
        : <div className={rowCls}>{head}</div>}

      {list.length > 0 && (
        // 展開收合同其他 accordion（Collapse，2026-12-15 Bernard：原本直接跳出來）。上下留白：滑過上面那列時反白的底不會貼著內容
        <Collapse open={isOpen}>
        {/* 左邊對齊名稱（圖 56＋間距 16＋列的 px-2 8＝80）；右邊到展開箭頭的左緣為止（箭頭 20＋列的 px-2 8＝28，2026-12-18 Bernard：不頂到最右邊） */}
        <div className={`md:pl-[80px] md:pr-[28px] md:py-4 max-md:mx-4 max-md:py-4 max-md:border-t max-md:border-gray-mid max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-3 max-md:gap-y-4 max-md:text-sm max-md:leading-5 text-xs text-white ${grid}`}>
          {list.map((b, i) => {
            const s = BOOKING[b.status]
            const gap = b.borrower?.indexOf(' ') ?? -1
            const shift = b.shift && (b.shift === 'noon' ? t('Noon', '午班') : t('Evening', '晚班'))
            // 每一筆的格子數要一樣（同一個 grid），所以借用人、原因沒有也留一格空的；手機空的不畫
            return (
              <div key={i} className="contents">
                <span className={`${CHIP_SM} justify-self-start text-black ${s.bar}`}>{t(s.en, s.zh)}</span>
                <span className="md:contents max-md:flex max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-1">
                {/* 學號＋名字不拆開換行；訪客是空的，桌機照樣佔那欄（把後面推到右邊） */}
                <span className="whitespace-nowrap max-md:empty:hidden">{b.borrower && <><span className="font-english">{b.borrower.slice(0, gap)}</span> {b.borrower.slice(gap + 1)}</>}</span>
                {/* 數量：已預約的黃字（還沒拿走、不算借用中，2026-12-15 Bernard） */}
                <span className="md:text-right"><span className={`font-english ${b.status === 'pending' ? 'text-yellow' : ''}`}>{b.quantity}</span><span className="md:hidden"> {t('pcs', '個')}</span></span>
                {/* 借用期間；分時段的雷切機寫哪一班＋借的那幾天 */}
                <span className="max-md:basis-full whitespace-nowrap">
                  {shift || b.days
                    ? <><span className="text-gray-light">{shift ?? t('Days', '使用日')}</span> <span className="font-english">{b.days ? daysLabel(b.days) : `${ymd(b.start)}–${ymd(b.end)}`}</span></>
                    : <span className="font-english">{ymd(b.start)}–{ymd(b.end)}</span>}
                </span>
                {who && <span className="max-md:basis-full max-md:empty:hidden md:max-w-60 font-chinese whitespace-pre-wrap break-words">{b.reason}</span>}
                </span>
              </div>
            )
          })}
        </div>
        </Collapse>
      )}
    </li>
  )
})

const EquipmentStatus: React.FC<{ selectedCategory: string; search?: string }> = ({ selectedCategory, search = '' }) => {
  const t = useT()
  const itemName = useItemName()
  const equipmentData = useEquipmentData()
  const bookmarkStore = useBookmarkStore()
  const today = toDateKey(new Date())
  const catalogFailed = useCatalogFailed()
  const [tick, setTick] = useState(0)
  useAutoRefresh(() => setTick(n => n + 1))
  // 設備 id → 每一筆借用；null＝還在讀
  const [bookings, setBookings] = useState<Record<string, EquipmentBooking[]> | null>(null)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([fetchBlackouts(), loadEquipmentData(true)])
      .then(async ([list]) => {
        // 列這學期的：今天到下一個寒暑假的最後一天（今天之後最早開始的那個；放假中的話就是下學期的）
        const next = list.filter(b => b.start > today).sort((a, b) => a.start.localeCompare(b.start))[0]
        const end = fromDateKey(next?.end ?? today)
        if (!next) end.setDate(end.getDate() + DEFAULT_DAYS - 1)
        const map = await fetchEquipmentBookings(today, toDateKey(end))
        if (alive) { setBookings(map); setFailed(false) }
      })
      .catch(err => { console.error('讀取現況失敗:', err); if (alive) { setBookings(null); setFailed(true) } })
    return () => { alive = false }
  }, [today, tick])

  const rows = useMemo(() => {
    const bookmarked = new Set(bookmarkStore.getAllBookmarks())
    const q = search.trim().toLowerCase()
    const list = Object.values(equipmentData).filter(e =>
      (selectedCategory === '全部' || (selectedCategory === '收藏' ? bookmarked.has(e.id) : e.category === selectedCategory)) &&
      (!q || [e.name, itemName(e.id, e.name)].some(n => n.toLowerCase().includes(q)))
    )
    // 分時段的那一對（雷切機午班＋晚班）同清單併成一列（2026-12-03 Bernard）：午班那個當代表，晚班的借用併進來
    const pairs: Record<string, { noon?: typeof list[number]; evening?: typeof list[number] }> = {}
    list.forEach(e => {
      const m = e.name.match(SHIFT_RE)
      if (m) (pairs[e.name.replace(SHIFT_RE, '')] ??= {})[m[1] === '午班' ? 'noon' : 'evening'] = e
    })
    return list.flatMap<{ e: typeof list[number]; evening?: typeof list[number] }>(e => {
      const m = e.name.match(SHIFT_RE)
      const p = m ? pairs[e.name.replace(SHIFT_RE, '')] : undefined
      if (!p?.noon || !p.evening) return [{ e }]
      return p.noon === e ? [{ e, evening: p.evening }] : []
    })
  }, [equipmentData, selectedCategory, bookmarkStore, search, itemName])

  return (
    // 表頭不動，只有清單捲（同清單檢視）：往下捲時表頭固定，清單也不會捲到右上角的切換鈕底下
    <div className="w-full h-full flex flex-col">
      {/* 不寫說明（2026-12-02 Bernard）、沒有圖例（狀態 chip 自己寫字，2026-12-15 Bernard）。桌機留白同清單表頭上方（60px，右上角是「清單／現況」切換鈕） */}
      <div className="max-lg:hidden h-[60px] flex-shrink-0" />

      {(failed || catalogFailed) && (
        <p className="py-16 text-center text-sm text-gray-light">{t('Couldn’t load the availability. Please try again later.', '現況讀取失敗，請重新整理頁面')}</p>
      )}
      {rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-light">{t('No Equipment Found', '找不到符合條件的設備')}</p>
      ) : (
        <>
        <div className="max-md:hidden flex-shrink-0 flex items-center gap-4 px-2 pb-3 border-b border-gray-mid text-xs text-gray-light">
          <span className="flex-1" />
          <span className={NUM}>{t('Total', '總量')}</span>
          <span className={NUM}>{t('In Stock', '在庫')}</span>
          <span className={NUM}>{t('On Loan', '借用中')}</span>
          <span className="w-5 shrink-0" />
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto max-md:flex max-md:flex-col max-md:gap-3 max-md:pb-4">
          {rows.map(({ e, evening }) => <Row key={e.id} e={e} evening={evening} bookings={bookings} today={today} onZoom={setZoom} />)}
        </ul>
        </>
      )}
      {zoom && <ImageLightbox src={zoom} alt={t('Equipment image', '設備圖片')} onClose={() => setZoom(null)} />}
    </div>
  )
}

export default EquipmentStatus
