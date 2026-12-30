/**
 * 空間現況（空間頁「清單／現況」切換的另一面；2026-12-01 Bernard 改版，參考學會原本的試算表）：
 * 一列一個空間、一欄一天，從今天排到放假前一天（下一個寒暑假封鎖 rental_blackouts，後台營業時間頁設定；沒設定就排 31 天），左右捲，不翻頁。
 * 一天一個 chip（2026-12-01 Bernard）：有人借＝借出中 cyan／已預約 yellow／逾期 error（逾期沒還一直佔到還回來，docs/rental-rules.md），
 * 沒人借＝可租借 green/50（後台關閉的空間不畫）。
 * 有人借的寫借用人的名字（只有登入才有：王O明，supabase/status-bookings.sql 在資料庫就遮好），一行、寫不下截斷；桌機滑過、手機點一下浮出卡片＝學號＋名字、狀態與起訖、使用原因（要協調可以找到人，2026-12-03 Bernard）；
 * 訪客只看得到狀態。資料留一份在記憶體、空間頁打開就先抓（loadSpaceStatus），切過來不用等。現況模式不顯示日期列（SpacePage／EquipmentPage）。
 * 教室、編號區分開（照左邊分類），編號區沒選區時依區域分段。
 * 設備的現況是另一種（components/equipment/EquipmentStatus，2026-12-01 起不用這張表）；切換鈕 ViewToggle、狀態顏色兩頁共用。
 */

import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { BTN_INVERT, BTN_TOOL, CHIP, CHIP_SM } from '@/components/common/btn'
import { useAutoRefresh } from '../../hooks/useAutoRefresh'
import { fetchNextBreak, fetchSpaceBookings, type SpaceBooking } from '../../services/spaceService'
import { dayKeysBetween, fromDateKey, toDateKey } from '../../utils/timeUtils'
import { useT } from '../../stores/langStore'
import { crossfade } from '../../utils/pageSlide'

export type View = 'list' | 'status'
const VIEWS = [['list', 'view_list', 'List', '清單'], ['status', 'calendar_view_week', 'Availability', '現況']] as const

/** 清單／現況切換：一顆 icon 鈕、不寫字，顯示的是「點了會換過去」的那個（桌機手機同，2026-12-01 Bernard：原本桌機兩顆並排有字）；
 *  換過去時整頁淡入淡出（utils/pageSlide 的 crossfade，2026-12-18 Bernard） */
export const ViewToggle: React.FC<{ view: View; onChange: (v: View) => void }> = ({ view, onChange }) => {
  const t = useT()
  const [key, icon, en, zh] = VIEWS[view === 'list' ? 1 : 0]
  return (
    <button
      type="button"
      onClick={() => crossfade(() => onChange(key))}
      aria-label={t(`Switch to ${en}`, `切換到${zh}`)}
      title={t(`Switch to ${en}`, `切換到${zh}`)}
      className={`${BTN_TOOL} !px-2 ${BTN_INVERT}`}
    >
      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{icon}</span>
    </button>
  )
}

/** 現況裡一筆借用的狀態顏色（設備、空間共用）：照 token 的意思，cyan＝使用中、yellow＝待繳費（預約還沒拿走，2026-12-01 Bernard 從灰改）、error＝逾期 */
export const BOOKING_STATUS = {
  'in-progress': { bar: 'bg-cyan', text: 'text-cyan', en: 'Out', zh: '借出中' },
  pending: { bar: 'bg-yellow', text: 'text-yellow', en: 'Reserved', zh: '已預約' },
  overdue: { bar: 'bg-error', text: 'text-error', en: 'Overdue', zh: '逾期' },
} as const

/** 空間現況裡沒人借的日子＝可租借（2026-12-01 Bernard）：同地圖的可借用 green/50，比借用的塊淡，有人借的才跳出來 */
const AVAILABLE = { bar: 'bg-green/50', en: 'Available', zh: '可租借' }
/** 後台關閉的空間（A508、後陽台）沒人借的日子：灰底灰字的 chip（2026-12-03 Bernard：原本空著，看不出是不能借） */
const CLOSED = { bar: 'bg-gray-dark', en: 'Not open', zh: '不開放' }

/** 空間現況的圖例：桌機在左欄左下角（同清單模式圖例的位置，2026-12-01 Bernard；SpacePage 放），lg 以下在上方說明那行。排法由 className 給。
 *  設備現況沒有圖例（展開裡的狀態 chip 自己寫字，2026-12-15 Bernard 拿掉） */
export const StatusLegend: React.FC<{ className?: string }> = ({ className = '' }) => {
  const t = useT()
  return (
    <div className={`text-xs ${className}`}>
      {[AVAILABLE, ...Object.values(BOOKING_STATUS), CLOSED].map(s => (
        <span key={s.zh} className="inline-flex items-center gap-2"><span className={`w-3 h-3 ${s.bar}`} />{t(s.en, s.zh)}</span>
      ))}
    </div>
  )
}

/** 這一筆佔不佔這一天：分時段的設備只有選的那幾天（days）；逾期沒還的一直佔到還回來（同 SQL，docs/rental-rules.md） */
export const bookingOccupies = (b: { start: string; end: string; status: keyof typeof BOOKING_STATUS; days?: string[] | null }, d: string) =>
  d >= b.start && (d <= b.end || b.status === 'overdue') && (!b.days || b.days.includes(d))

/** 一列：group＝編號區的區域名（左邊區域欄）；closed＝後台關閉（A508、後陽台），列出來但不能借 */
interface StatusRow { id: string; name: string; group?: string; closed?: boolean }

const DEFAULT_DAYS = 31
const WD_ZH = '日一二三四五六'
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const shiftDays = (key: string, n: number) => {
  const d = fromDateKey(key)
  d.setDate(d.getDate() + n)
  return toDateKey(d)
}
const md = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`

// 現況的資料留一份在記憶體（2026-12-01 Bernard：每次切到現況都要先等一下）：空間頁一打開就先抓（SpacePage 呼叫），
// 切過來直接畫手上那份、背景再抓一次新的換上；同時只會有一個請求在跑
type StatusData = { today: string; range: { end: string }; bookings: Record<string, SpaceBooking[]> }
let cache: StatusData | null = null
let inflight: Promise<StatusData> | null = null
export const loadSpaceStatus = (today: string) =>
  (inflight ??= fetchNextBreak(today)
    .catch(() => null) // 查不到寒暑假就當沒設定
    .then(async brk => {
      // 排到哪一天：放假前一天，沒設定寒暑假就 31 天
      const range = { end: brk ? shiftDays(brk, -1) : shiftDays(today, DEFAULT_DAYS - 1) }
      return (cache = { today, range, bookings: await fetchSpaceBookings(today, range.end) })
    })
    .finally(() => { inflight = null }))

const DailyStatus: React.FC<{ rows: StatusRow[] }> = ({ rows }) => {
  const t = useT()
  const today = toDateKey(new Date())
  // null＝還在讀（手上沒有今天的那份）
  const [data, setData] = useState<StatusData | null>(() => (cache?.today === today ? cache : null))
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  useAutoRefresh(() => setTick(n => n + 1))
  const range = data?.range ?? null
  const bookings = data?.bookings ?? null // 空間 id → 每一筆借用

  useEffect(() => {
    let alive = true
    loadSpaceStatus(today)
      .then(d => { if (alive) { setData(d); setFailed(false) } })
      .catch(err => { console.error('讀取現況失敗:', err); if (alive) { cache = null; setData(null); setFailed(true) } })
    return () => { alive = false }
  }, [today, tick])

  const days = useMemo(() => (range ? dayKeysBetween(fromDateKey(today), fromDateKey(range.end)) : []), [today, range])
  // 編號區左邊多一欄區域（同一區併成一格，2026-12-01 Bernard），名稱欄只放編號所以窄；教室沒有區域欄、名稱長所以寬。
  // 兩欄左右捲時都釘在左邊（Tailwind 要寫完整的 class）
  const hasArea = rows.some(r => r.group)
  const areaW = 'w-20 max-md:w-16'
  const nameW = hasArea ? 'w-12' : 'w-40 max-md:w-28'
  const nameLeft = hasArea ? 'left-20 max-md:left-16' : 'left-0'
  // 列高：編號區 36px；教室名稱下面可能多一行「不開放」，一律 64px（2026-12-01 Bernard）。字都上下置中
  const rowH = hasArea ? 'h-9' : 'h-16'
  const notOpen = t(CLOSED.en, CLOSED.zh)

  // 有人借的那一格浮出的卡片＝學號＋名字、狀態與起訖、使用原因（2026-12-03 Bernard）：桌機滑過就出現、移開收回；手機點一下出現，點別的地方收回。
  // fixed＋portal：表格上下左右都會捲，卡片放在格子裡會被切掉；卡片不跟著格子走，所以一捲動就收起來
  const [card, setCard] = useState<{ key: string; b: SpaceBooking; r: DOMRect } | null>(null)
  useEffect(() => {
    if (!card) return
    const close = (e: PointerEvent) => { if (!(e.target as Element).closest(`[data-cell="${card.key}"]`)) setCard(null) }
    const hide = () => setCard(null)
    document.addEventListener('pointerdown', close)
    window.addEventListener('scroll', hide, true)
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('scroll', hide, true) }
  }, [card])

  // 一天一個 chip（2026-12-01 Bernard：原本連續幾天併成一長條、塞滿整列，太壓迫）：可租借＝寫「可租借」，有人借＝寫借用人的名字（一行，寫不下截斷），訪客寫狀態。
  // 滑過／點了浮出卡片（見上面 card）。同一天同時只會有一筆（真的撞到就前面那筆贏）；
  // 關閉的空間沒人借的日子＝灰色「不開放」；還在讀的時候不畫（免得先整片綠再跳出借用）
  const cells = (id: string, closed?: boolean) => {
    const list = bookings?.[id] ?? []
    return days.map(d => {
      const b = list.find(x => bookingOccupies(x, d))
      const key = `${id}:${d}`
      const open = card?.key === key
      const cls = `${CHIP} w-full justify-center text-black ${b ? BOOKING_STATUS[b.status].bar : AVAILABLE.bar}`
      let chip: React.ReactNode = null
      if (!b) {
        if (bookings) chip = closed
          ? <div className={`${CHIP} w-full justify-center text-gray-light ${CLOSED.bar}`}><span className="min-w-0 truncate">{notOpen}</span></div>
          : <div className={cls}><span className="min-w-0 truncate">{t(AVAILABLE.en, AVAILABLE.zh)}</span></div>
      } else {
        const s = BOOKING_STATUS[b.status]
        const span = `${t(s.en, s.zh)} · ${md(b.start)}–${md(b.end)}`
        // 借用人＝「學號 名字」；訪客沒有，寫狀態
        const gap = b.borrower?.indexOf(' ') ?? -1
        const show = (e: React.SyntheticEvent<HTMLElement>) => setCard({ key, b, r: e.currentTarget.getBoundingClientRect() })
        chip = b.borrower ? (
          <button
            type="button"
            data-cell={key}
            aria-expanded={open}
            onPointerEnter={e => { if (e.pointerType === 'mouse') show(e) }}
            onPointerLeave={e => { if (e.pointerType === 'mouse') setCard(null) }}
            onClick={show}
            onBlur={() => setCard(null)}
            className={`${cls} cursor-default`}
          >
            <span className="min-w-0 truncate">{b.borrower.slice(gap + 1)}</span>
          </button>
        ) : <div title={span} className={cls}><span className="min-w-0 truncate">{t(s.en, s.zh)}</span></div>
      }
      return <td key={d} className="relative px-1 py-0.5 border-b border-gray-mid">{chip}</td>
    })
  }

  // 表頭釘在上面。欄寬用裡面的 div 撐（表格的 td 不吃 min-width）
  const head = 'sticky top-0 z-10 bg-black py-3 font-normal text-gray-light border-b border-gray-mid'

  return (
    <div className="w-full h-full flex flex-col">
      {/* 不寫說明（2026-12-03 Bernard，同設備現況）。桌機留白同清單表頭上方（60px，右上角是「清單／現況」切換鈕）、圖例在左欄左下角；lg 以下這裡放圖例 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 lg:h-[60px] max-lg:mb-3 flex-shrink-0 text-xs text-gray-light">
        <StatusLegend className="contents lg:hidden" />
      </div>

      {failed ? (
        <p className="py-16 text-center text-sm text-gray-light">{t('Couldn’t load the availability. Please try again later.', '現況讀取失敗，請稍後再試')}</p>
      ) : rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-gray-light">{t('No spaces found', '找不到符合條件的空間')}</p>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                {hasArea && <th className={`${head} left-0 !z-20 text-left`}><div className={`${areaW} pr-3`}>{t('Area', '區域')}</div></th>}
                <th className={`${head} ${nameLeft} !z-20 text-left`}><div className={`${nameW} pr-3`}>{hasArea ? t('No.', '編號') : t('Classroom', '教室')}</div></th>
                {days.map(d => {
                  const date = fromDateKey(d)
                  const off = [0, 6].includes(date.getDay())
                  return (
                    <th key={d} className={`${head} ${d === today ? '!text-white' : off ? '!text-gray-mid' : ''}`}>
                      {/* h-10：表頭高度固定（12＋40＋12＋1 框＝65px），區域名黏住的位置才算得準 */}
                      <div className="w-20 h-10 flex flex-col justify-center text-center">
                        <div className="font-english">{md(d)}</div>
                        <div>{d === today ? t('Today', '今天') : t(WD_EN[date.getDay()], WD_ZH[date.getDay()])}</div>
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                // 區域欄：這一區的第一列開一格，往下併到這一區最後一列（rowSpan）；整區都關閉就在區域名下面標「不開放」
                const area = r.group && r.group !== rows[i - 1]?.group ? rows.filter(x => x.group === r.group) : null
                return (
                  <tr key={r.id}>
                    {area && (
                      <td rowSpan={area.length} className="sticky left-0 z-[2] bg-black align-top py-3 text-white border-b border-gray-mid">
                        {/* 往下捲到這一區的後半段時，區域名黏在表頭下面，離表頭 12px＝沒捲時離上面那條線的距離（表頭 65＋12）；
                            捲到這一區的最後，被推上去時離下面那條線也留 12px（td 的 pb-3：黏住的字不會超出 td 的內容框） */}
                        <div className={`${areaW} pr-3 sticky top-[77px]`}>
                          {r.group}
                          {area.every(x => x.closed) && <span className="block mt-1 text-2xs text-gray-light">{notOpen}</span>}
                        </div>
                      </td>
                    )}
                    {/* 列高由這一格撐（rowH），沒人借的列也一樣高。關閉的（A508、後陽台）灰字，教室在名稱下面標「不開放」 */}
                    <td className={`sticky ${nameLeft} z-[1] bg-black py-0.5 border-b border-gray-mid ${r.closed ? 'text-gray-light' : 'text-white'}`}>
                      <div className={`${nameW} pr-3 ${rowH} flex flex-col justify-center`}>
                        {r.name}
                        {r.closed && !hasArea && <span className="mt-1 text-2xs">{notOpen}</span>}
                      </div>
                    </td>
                    {cells(r.id, r.closed)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 借用的卡片：貼著格子，上半部的格子往下開、下半部的往上開；左右不超出畫面（寬 240） */}
      {card && card.b.borrower && createPortal(
        <div
          role="tooltip"
          // 四邊看起來一樣 12px（2026-12-15 Bernard，量墨跡到邊緣：上 12.3／下 12／左 12／右 12）：寬度跟著內容（最寬 240），右邊才不會空一大塊；
          // 上面是 chip（沒有行高），下面最後一行字有行高的留白、右邊字本身有側邊留白，所以底下、右邊少寫
          className="fixed z-50 w-max max-w-60 pointer-events-none rounded-xl bg-gray-dark pt-3 pl-3 pr-[11px] pb-[9px] max-md:pb-2 flex flex-col gap-1 text-xs text-white"
          style={{
            left: Math.max(16, Math.min(card.r.left, window.innerWidth - 16 - 240)),
            ...(card.r.top < window.innerHeight / 2 ? { top: card.r.bottom + 8 } : { bottom: window.innerHeight - card.r.top + 8 })
          }}
        >
          {/* 由上到下＝狀態、借用人、起訖、使用原因（2026-12-15 Bernard；原因不寫標題，看得出來）。
              狀態是同格子顏色的小 chip（高 20，同修改訂單的「組合」標籤；全站的 CHIP 28px 在這裡太大） */}
          <span className={`${CHIP_SM} self-start mb-1 text-black ${BOOKING_STATUS[card.b.status].bar}`}>
            {t(BOOKING_STATUS[card.b.status].en, BOOKING_STATUS[card.b.status].zh)}
          </span>
          <p className="text-sm">
            <span className="font-english">{card.b.borrower.split(' ')[0]}</span> <span className="font-chinese">{card.b.borrower.split(' ').slice(1).join(' ')}</span>
          </p>
          {/* 起訖與原因一組、中間 2px（比名字到這組的 4px 近，2026-12-15 Bernard） */}
          <div className="text-gray-light">
            <p className="font-english">{md(card.b.start)}–{md(card.b.end)}</p>
            {card.b.reason && <p className="mt-0.5 font-chinese whitespace-pre-wrap break-words">{card.b.reason}</p>}
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

export default DailyStatus
