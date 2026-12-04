/**
 * 設備現況（前台；設備頁「清單／現況」切換的另一面）。2026-12-01 Bernard 改版，參考學會原本的試算表：
 * 不再一天一格（逐日夠不夠由清單選日期後的綠／橘／粉負責），改成一列一個設備＝圖片、名稱、存放地點、總量／在庫／借用中（今天），
 * 借用中只算今天佔著的（起租日還沒到的不算，2026-12-01 Bernard），在庫＝總量－借用中。
 * 有人借的（含還沒到起租日的）可以展開：這學期內的每一筆＝數量、借用人、借出中／已預約／逾期、起租日／歸還日，旁邊（手機在下面）一條時間軸，
 * 同一個設備的幾筆對齊同一條刻度，重疊、空檔一眼看得出來；逾期的排最前面。回答的是「不夠的話誰拿著、什麼時候還、找誰協調」。
 * 時間軸＝這學期（2026-12-02 Bernard）：今天起到下一個寒暑假的最後一天，假期也排進來、時間軸上那一段變暗。
 * 寒暑假只看後台營業時間頁設定的（rental_blackouts），不自己猜；還沒設定就先排 31 天（同空間現況）。
 * 借用人只有登入才有（學號＋王O明，supabase/status-bookings.sql 在資料庫就遮好），訪客只看得到數量與日期。
 * 列哪些設備同清單：分類（全部／各分類／收藏）＋搜尋名稱；分時段的雷切機午班＋晚班同清單併成一列（每一筆標哪一班）。
 */

import React, { useEffect, useMemo, useState } from 'react'
import { useEquipmentData, useItemName, fetchEquipmentBookings, type EquipmentBooking } from '../../services/equipmentService'
import { fetchBlackouts } from '../../services/ordersService'
import { useBookmarkStore } from '../../stores/bookmarkStore'
import { useT } from '../../stores/langStore'
import { contiguousRuns, daysLabel, dayKeysBetween, fromDateKey, toDateKey } from '../../utils/timeUtils'
import { BOOKING_STATUS as BOOKING, bookingOccupies as occupies, StatusLegend } from '../common/DailyStatus'
import { SHIFT_RE, shiftBaseName } from '../../utils/bundleUtils'
import ImageLightbox from '../common/ImageLightbox'

const md = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`
const DEFAULT_DAYS = 31 // 後台還沒設定寒暑假時排幾天

const EquipmentStatus: React.FC<{ selectedCategory: string; search?: string }> = ({ selectedCategory, search = '' }) => {
  const t = useT()
  const itemName = useItemName()
  const equipmentData = useEquipmentData()
  const bookmarkStore = useBookmarkStore()
  const today = useMemo(() => toDateKey(new Date()), [])
  // 時間軸上的每一天（今天到學期的假期結束）與這學期的假期；讀完才有
  const [axis, setAxis] = useState<string[]>([])
  const [brk, setBrk] = useState<{ start: string } | null>(null)
  // 設備 id → 每一筆借用；null＝還在讀
  const [bookings, setBookings] = useState<Record<string, EquipmentBooking[]> | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [zoom, setZoom] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetchBlackouts()
      .then(async list => {
        // 這學期的假期＝今天之後最早開始的那個寒暑假（放假中的話就是下一個，也就是下學期的）
        const next = list.filter(b => b.start > today).sort((a, b) => a.start.localeCompare(b.start))[0]
        const end = fromDateKey(next?.end ?? today)
        if (!next) end.setDate(end.getDate() + DEFAULT_DAYS - 1)
        const days = dayKeysBetween(fromDateKey(today), end)
        const map = await fetchEquipmentBookings(today, days[days.length - 1])
        if (alive) { setAxis(days); setBrk(next ?? null); setBookings(map) }
      })
      .catch(err => { console.error('讀取現況失敗:', err); if (alive) setFailed(true) })
    return () => { alive = false }
  }, [today])

  const pct = (n: number) => `${(n / axis.length) * 100}%`
  const breakAt = brk ? axis.indexOf(brk.start) : -1
  // 刻度：今天、每個月 1 號、放假那天（後台存的都叫「寒暑假」，照月份寫寒假／暑假）；
  // 月刻度離前一個或放假那天太近（< 全長 8%）就不標，放假中的也不標，字才不會疊在一起
  const ticks = useMemo(() => {
    const near = axis.length * 0.08
    const list = [{ i: 0, label: t('Today', '今天') }]
    axis.forEach((d, i) => {
      if (i > 0 && d.endsWith('-01') && i - list[list.length - 1].i >= near && (breakAt < 0 || breakAt - i >= near)) list.push({ i, label: md(d) })
    })
    if (breakAt > 0) {
      const m = Number(axis[breakAt].slice(5, 7))
      list.push({ i: breakAt, label: `${m >= 5 && m <= 9 ? t('Summer break', '暑假') : t('Winter break', '寒假')} ${md(axis[breakAt])}` })
    }
    return list
  }, [axis, breakAt, t])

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

  const toggle = (id: string) => setOpen(s => {
    const next = new Set(s)
    if (!next.delete(id)) next.add(id)
    return next
  })

  // 一筆的時間軸：底是整段，假期那段變暗，借的那幾天上色；超出時間軸的那頭不圓（看得出來還沒結束）。逾期沒還的一路畫到底
  const track = (b: EquipmentBooking) => {
    const on = new Set(axis.filter(d => occupies(b, d)))
    return (
      <div className="relative w-full md:flex-1 h-2 rounded-full bg-gray-dark">
        {breakAt > 0 && <div className="absolute inset-y-0 right-0 rounded-r-full bg-gray-darker" style={{ left: pct(breakAt) }} />}
        {contiguousRuns(on, axis).map(([s, e]) => {
          const from = axis.indexOf(s), to = axis.indexOf(e)
          const openLeft = from === 0 && b.start < today, openRight = to === axis.length - 1 && (b.end > e || b.status === 'overdue')
          return (
            <div
              key={s}
              className={`absolute inset-y-0 ${BOOKING[b.status].bar} ${openLeft ? '' : 'rounded-l-full'} ${openRight ? '' : 'rounded-r-full'}`}
              style={{ left: pct(from), width: pct(to - from + 1) }}
            />
          )
        })}
      </div>
    )
  }

  // 數字三欄與右邊的展開箭頭：表頭、每一列同寬才對齊
  const NUM = 'w-20 max-md:w-12 shrink-0 text-center'

  return (
    // 表頭不動，只有清單捲（同清單檢視）：往下捲時表頭固定，清單也不會捲到右上角的切換鈕底下
    <div className="w-full h-full flex flex-col">
      {/* 不寫說明（2026-12-02 Bernard）。桌機留白同清單表頭上方（60px，右上角是「清單／現況」切換鈕）、圖例在左欄左下角；lg 以下這裡放圖例 */}
      <div className="lg:h-[60px] flex-shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 max-lg:mb-3 text-xs text-gray-light">
        <StatusLegend available={false} className="contents lg:hidden" />
      </div>

      {failed ? (
        <p className="py-16 text-center text-sm text-gray-light">{t('Couldn’t load the availability. Please try again later.', '現況讀取失敗，請稍後再試')}</p>
      ) : rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-light">{t('No Equipment Found', '找不到符合條件的設備')}</p>
      ) : (
        <>
        <div className="flex-shrink-0 flex items-center gap-4 max-md:gap-2 px-2 max-md:px-0 pb-3 border-b border-gray-mid text-xs text-gray-light">
          <span className="flex-1" />
          <span className={NUM}>{t('Total', '總量')}</span>
          <span className={NUM}>{t('In Stock', '在庫')}</span>
          <span className={NUM}>{t('On Loan', '借用中')}</span>
          <span className="w-5 shrink-0" />
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto">
          {rows.map(({ e, evening }) => {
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
            const isOpen = list.length > 0 && open.has(e.id)
            const head = (
              <>
                {/* 點圖放大（同清單）；不讓整列跟著展開 */}
                <span
                  className="size-14 max-md:size-10 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-gray-darker"
                  onClick={ev => { ev.stopPropagation(); setZoom(e.mainImage) }}
                >
                  <img src={e.mainImage} alt="" className="w-full h-full object-cover transition-transform duration-300 hover:scale-110" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-white">{evening ? shiftBaseName(itemName(e.id, e.name)) : itemName(e.id, e.name)}</span>
                  {e.location && <span className="block mt-1 text-xs text-gray-light font-chinese">{e.location}</span>}
                </span>
                <span className={`${NUM} text-sm text-white font-english`}>{total}</span>
                {/* 在庫同清單的顏色（部分借出橘、借完粉）；還在讀先放一個點 */}
                <span className={`${NUM} text-sm font-english ${!bookings ? 'text-gray-mid' : stock === 0 && !partial ? 'text-pink' : out > 0 ? 'text-orange' : 'text-white'}`}>{bookings ? stock : '·'}</span>
                <span className={`${NUM} text-sm font-english ${!bookings ? 'text-gray-mid' : out > 0 ? 'text-white' : 'text-gray-light'}`}>{bookings ? out : '·'}</span>
                {/* 每一列都有箭頭：有單＝可以點開；沒單＝停用的樣子（20%），看得出來這一列打不開 */}
                <span className={`material-symbols-outlined w-5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''} ${list.length ? '' : 'opacity-20 cursor-not-allowed'}`} style={{ fontSize: '20px' }}>expand_more</span>
              </>
            )
            const rowCls = 'w-full flex items-center gap-4 max-md:gap-2 px-2 max-md:px-0 py-3 text-left'
            return (
              <li key={e.id} className="border-b border-gray-mid">
                {list.length > 0
                  ? <button type="button" onClick={() => toggle(e.id)} aria-expanded={isOpen} className={`${rowCls} cursor-pointer hover:bg-white/10`}>{head}</button>
                  : <div className={rowCls}>{head}</div>}

                {isOpen && (
                  // 桌機：左邊文字、右邊時間軸；手機：時間軸在文字下面、整寬。刻度列跟每一條時間軸對齊
                  <div className="pl-[80px] pr-2 max-md:px-0 pb-3">
                    <div className="flex max-md:flex-col gap-x-6">
                      <div className="w-64 shrink-0 max-md:hidden" />
                      <div className="relative w-full md:flex-1 h-5 text-2xs text-gray-light font-english">
                        {ticks.map(({ i, label }) => (
                          <span key={i} className="absolute top-0 whitespace-nowrap" style={{ left: pct(i) }}>{label}</span>
                        ))}
                      </div>
                    </div>
                    {list.map((b, i) => {
                      const s = BOOKING[b.status]
                      const gap = b.borrower?.indexOf(' ') ?? -1
                      const shift = b.shift && (b.shift === 'noon' ? t('Noon', '午班') : t('Evening', '晚班'))
                      return (
                        <div key={i} className="flex max-md:flex-col md:items-center gap-x-6 gap-y-2 py-2">
                          <div className="w-64 shrink-0 text-xs">
                            <div className="text-white">
                              <span className="font-english">{b.quantity}</span> {t('pcs', '個')}
                              {/* 借用人只有登入才拿得到；學號＋名字不拆開換行 */}
                              {b.borrower && <span className="text-gray-light"> · <span className="whitespace-nowrap"><span className="font-english">{b.borrower.slice(0, gap)}</span> {b.borrower.slice(gap + 1)}</span></span>}
                            </div>
                            {/* 狀態＋起租日／歸還日（分時段的雷切機寫哪一班＋借的那幾天），日期白字 */}
                            <div className="mt-1 text-2xs text-gray-light">
                              <span className={s.text}>{t(s.en, s.zh)}</span>
                              {b.days
                                ? <> · <span className="whitespace-nowrap">{shift ?? t('Days', '使用日')} <span className="font-english text-white">{daysLabel(b.days)}</span></span></>
                                : <>
                                    {shift && <> · {shift}</>}
                                    {' · '}<span className="whitespace-nowrap">{t('Start', '起租日')} <span className="font-english text-white">{md(b.start)}</span></span>
                                    {' · '}<span className="whitespace-nowrap">{t('Return', '歸還日')} <span className="font-english text-white">{md(b.end)}</span></span>
                                  </>}
                            </div>
                          </div>
                          {track(b)}
                        </div>
                      )
                    })}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        </>
      )}
      {zoom && <ImageLightbox src={zoom} alt={t('Equipment image', '設備圖片')} onClose={() => setZoom(null)} />}
    </div>
  )
}

export default EquipmentStatus
