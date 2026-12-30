/**
 * 時間計算工具
 * 公休日 = 週六日 ＋ closed_dates 資料表的整天公休（由 fetchClosedDates 取得；只休一班見下方 closedKey）
 * 「24 工作時未繳押金 → 已取消」的權威判定在資料庫端
 * （supabase/auto-cancel.sql 的 business_hours_since ＋ pg_cron），
 * 這裡是同邏輯的顯示用版本，讓排程掃描間隔內的 UI 也即時正確。
 */

import type { OrderStatus } from '../services/ordersService'

/** 繳押金期限：24 工作時 */
export const PENDING_LIMIT_MS = 24 * 60 * 60 * 1000

// 本地日期 → 'YYYY-MM-DD'（與 closed_dates.day 對齊）
export const toDateKey = (d: Date): string => {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${dd}`
}

/** 最早可選起租日：大量設備今天＋3 天，其餘＝學會下一個還有班的日子（minEndDate）（rental-rules §2；server 端 submit_orders 同檢查） */
export const minStartDate = (category: 'equipment' | 'space', bookingType: string, now: Date = new Date()): Date => {
  if (category !== 'equipment' || bookingType !== 'mass-personal') return minEndDate(now)
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  d.setDate(d.getDate() + 3)
  return d
}

/** 最遠可選起租日：今天＋30 天，四種類型相同，只有系秘不受限（學會決議 2026-11-06；server 端 submit_orders 同檢查） */
export const maxStartDate = (role?: string): Date | undefined => {
  if (role === 'staff') return undefined
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 30)
  return d
}

/**
 * 日曆要列到哪一天（2026-12-29 Bernard：大四以上借設備不限天數，日曆卻固定只有三個月）：
 * 最晚起租日＋天數上限，但不超過學期最後一天（＝後台設定的下一個寒暑假前一天，租期不能跨過）；
 * 不限天數又還沒設定寒暑假時先列六個月（含本月）
 */
export const lastBookableDay = (
  maxStart: Date | undefined, maxDays: number, breaks: { start: Date; end: Date }[], now: Date = new Date()
): Date => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const next = breaks.filter(b => b.end >= (maxStart ?? today)).sort((a, b) => +a.start - +b.start)[0]
  const term = next
    ? new Date(next.start.getFullYear(), next.start.getMonth(), next.start.getDate() - 1)
    : new Date(today.getFullYear(), today.getMonth() + 6, 0)
  const byDays = maxStart ? new Date(maxStart.getFullYear(), maxStart.getMonth(), maxStart.getDate() + maxDays) : term
  return new Date(Math.max(+today, Math.min(+byDays, +term)))
}

// 公休時段（closed_dates.shift，supabase/rules-2026-11.sql）：公休集合裡，整天＝日期本身，只休一班＝'日期:noon'／'日期:evening'。
// 整天同週末；只休一班當天仍算營業日，只拿掉那班的值班時段，只休晚班另外讓當天的 19:00 歸還順延
export type ClosedShift = 'all' | 'noon' | 'evening'
export const closedKey = (day: string, shift: ClosedShift = 'all') => (shift === 'all' ? day : `${day}:${shift}`)
/** 值班時段（或開始時間）屬於哪一班：15:00 前算午班（server 端 slot_closed 同規則） */
export const shiftOfSlot = (slot: string): Exclude<ClosedShift, 'all'> => (slot.slice(0, 5) < '15:00' ? 'noon' : 'evening')
/** 這個時段有沒有碰到公休 */
export const slotClosed = (date: string, slot: string, closed: ReadonlySet<string>) =>
  closed.has(date) || closed.has(closedKey(date, shiftOfSlot(slot)))

/**
 * 休息日區間 → 一天一列：第一天從開始班、最後一天到結束班，中間整天；午班到晚班＝整天。
 * 週末本來就不營業，不列。開始晚班、結束午班的同一天是不合理的區間，由呼叫端先擋。
 */
export const closedRangeRows = (
  start: string,
  end: string,
  startShift: Exclude<ClosedShift, 'all'>,
  endShift: Exclude<ClosedShift, 'all'>
): { day: string; shift: ClosedShift }[] =>
  dayKeysBetween(fromDateKey(start), fromDateKey(end))
    .filter(day => ![0, 6].includes(fromDateKey(day).getDay()))
    .map(day => {
      const from = day === start ? startShift : 'noon'
      const to = day === end ? endShift : 'evening'
      return { day, shift: from === to ? from : 'all' }
    })

/**
 * day 所在的那段連續休息日，依日期排序：同種類同原因、午晚班接得上，中間只隔週末或法定假日（假日本身不算進去）。
 * ponytail: 資料一天一列、沒存「同一批」，用相鄰推回來；分開新增但同原因又相鄰的也算一段，要分清楚再加 batch 欄位。
 * 法定假日不成段，只回自己。
 */
export const closedRun = <T extends { day: string; reason: string | null; kind?: string; shift?: ClosedShift }>(rows: T[], day: string): T[] => {
  const byDay = new Map(rows.map(r => [r.day, r]))
  const self = byDay.get(day)
  if (!self) return []
  if (self.kind === 'holiday') return [self]
  // a 在前、b 在後：a 要休到晚班、b 要從午班開始才接得上
  const joins = (a: T, b: T) => a.kind === b.kind && a.reason === b.reason && a.shift !== 'noon' && b.shift !== 'evening'
  const run = [self]
  for (const step of [-1, 1]) {
    const d = fromDateKey(day)
    let cur = self
    for (;;) {
      d.setDate(d.getDate() + step)
      const next = byDay.get(toDateKey(d))
      if (next?.kind === 'holiday' || (!next && [0, 6].includes(d.getDay()))) continue
      if (!next || !(step > 0 ? joins(cur, next) : joins(next, cur))) break
      run.push(next)
      cur = next
    }
  }
  return run.sort((a, b) => a.day.localeCompare(b.day))
}

/** 是否為公休日（週六日或整天公休） */
const isOffDay = (date: Date, closedDates: ReadonlySet<string>): boolean => {
  const day = date.getDay()
  return day === 0 || day === 6 || closedDates.has(toDateKey(date))
}

/** 那一班這天有沒有開：週六日、公休整天、只休那一班都算沒開。分時段的設備（雷切機）只能在有開的班借（server 端同規則：submit_orders） */
export const shiftClosed = (day: string, shift: Exclude<ClosedShift, 'all'>, closedDates: ReadonlySet<string>): boolean =>
  isOffDay(fromDateKey(day), closedDates) || closedDates.has(closedKey(day, shift))

/**
 * 午班、晚班幾點結束：同後台營業時間頁寫死的 SHIFTS（AdminHoursPage），server 端 submit_orders 也寫同樣的時間——學會改時間三處一起改
 */
const SHIFT_END: Record<Exclude<ClosedShift, 'all'>, string> = { noon: '13:00', evening: '19:00' }

/** 那一班是不是已經過了：今天以前的日子，或今天而且過了結束時間。分時段的設備（雷切機）過了的班不能借，只能借之後的（server 端同規則：submit_orders） */
export const shiftPassed = (day: string, shift: Exclude<ClosedShift, 'all'>, now: Date = new Date()): boolean => {
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return day < toDateKey(now) || (day === toDateKey(now) && hhmm >= SHIFT_END[shift])
}

// 最後抓到的公休集合（ordersService.fetchClosedDates 抓到就記一份）：minEndDate 這類同步呼叫的地方用；還沒抓到＝只看週末
let knownClosed: ReadonlySet<string> = new Set()
export const rememberClosedDates = (closedDates: ReadonlySet<string>) => { knownClosed = closedDates }

/**
 * 最早可借的日子＝學會下一個還有班的日子，起租日、歸還日都看它（設備、空間都一樣；2026-12-08 Bernard）：
 * 今天還有沒結束的班（午班 13:00、晚班 19:00，休息的班不算）就是今天，否則往後找第一個有開班的日子——
 * 週一～四關門後＝明天、週五關門後與週六日＝週一、連假＝假期後第一天。起租日之前沒有班可以繳押金取件，選了也只會在清單裡過期。
 * （歸還日 2026-11-14、起租日 2026-12-07 起看這條。）server 端 submit_orders 同檢查
 */
export const minEndDate = (now: Date = new Date(), closedDates: ReadonlySet<string> = knownClosed): Date => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  // ponytail: 最多往後找 60 天，公休不會連續那麼久；找不到就回第 60 天
  for (let i = 0; i < 60; i++) {
    const day = toDateKey(d)
    if ((['noon', 'evening'] as const).some(s => !shiftClosed(day, s, closedDates) && !shiftPassed(day, s, now))) break
    d.setDate(d.getDate() + 1)
  }
  return d
}

/**
 * 清單裡這個時段要重選日期：起租日早於學會下一個還有班的日子（minEndDate）——過去了、關門後還是今天、週末選的週末。
 * 歸還日不會早於起租日，看起租日就夠。清單頁與日期列的「已過期」都看這個
 */
export const periodExpired = (startDate: string, now: Date = new Date()): boolean => {
  const d = new Date(startDate)
  d.setHours(0, 0, 0, 0)
  return d < minEndDate(now)
}

/** 兩個時間點之間的有效毫秒數：總時長扣掉公休日與區間重疊的部分 */
export const businessMsBetween = (
  start: Date,
  end: Date,
  closedDates: ReadonlySet<string>
): number => {
  if (start >= end) return 0

  let totalMs = end.getTime() - start.getTime()
  const day = new Date(start)
  day.setHours(0, 0, 0, 0)

  while (day < end) {
    if (isOffDay(day, closedDates)) {
      const dayEnd = new Date(day)
      dayEnd.setDate(dayEnd.getDate() + 1)
      const from = Math.max(day.getTime(), start.getTime())
      const to = Math.min(dayEnd.getTime(), end.getTime())
      if (to > from) totalMs -= to - from
    }
    day.setDate(day.getDate() + 1)
  }

  return totalMs
}

/** 從 from 起算經過 ms 個有效毫秒（跳過公休日）後的時間點：繳押金期限＝送單＋24 工作時 */
export const addBusinessMs = (from: Date, ms: number, closedDates: ReadonlySet<string>): Date => {
  const t = new Date(from)
  let left = ms
  while (left > 0) {
    const nextMidnight = new Date(t)
    nextMidnight.setHours(24, 0, 0, 0)
    if (!isOffDay(t, closedDates)) {
      const step = Math.min(left, nextMidnight.getTime() - t.getTime())
      left -= step
      if (left === 0) return new Date(t.getTime() + step)
    }
    t.setTime(nextMidnight.getTime())
  }
  return t
}

/**
 * 繳押金剩餘毫秒數（負值 = 已逾時）。depositEnd＝選的繳押金時段結束時間：時段結束前都不算逾時，
 * 公休順延後的時段可能超過 24 工作時（server 端 cancel_expired_pending 同規則）
 */
export const pendingMsRemaining = (
  createdAt: string,
  now: Date,
  closedDates: ReadonlySet<string>,
  depositEnd?: Date | null
): number => Math.max(
  PENDING_LIMIT_MS - businessMsBetween(new Date(createdAt), now, closedDates),
  depositEnd ? depositEnd.getTime() - now.getTime() : -Infinity
)

/**
 * 訂單顯示狀態：資料庫 status 為準；
 * 僅 pending 額外做逾時判定（cron 尚未掃到前先顯示已取消）。
 */
export const displayOrderStatus = (
  status: OrderStatus | undefined,
  createdAt: string,
  closedDates: ReadonlySet<string>,
  now: Date = new Date(),
  depositEnd?: Date | null
): OrderStatus => {
  if (status && status !== 'pending') return status
  return pendingMsRemaining(createdAt, now, closedDates, depositEnd) <= 0 ? 'canceled' : 'pending'
}

/**
 * 有效歸還期限：歸還日 19:00（系學會最後營業時間）；
 * 歸還日撞週末、整天公休或晚班公休（沒有 19:00 的收件）則順延到下一個營業日。超過即逾期（19:01 起算）。
 * 資料庫端同邏輯在 auto-overdue.sql 的 next_business_day。
 */
export const effectiveReturnDeadline = (
  endDate: string,
  closedDates: ReadonlySet<string>
): Date => {
  const d = new Date(endDate)
  d.setHours(0, 0, 0, 0)
  while (isOffDay(d, closedDates) || closedDates.has(closedKey(toDateKey(d), 'evening'))) d.setDate(d.getDate() + 1)
  d.setHours(19, 0, 0, 0)
  return d
}

/**
 * 新增公休 added（closedKey）後，一張訂單的歸還期限順延到哪天（沒變為 null，含週末連鎖順延）。
 * closedAfter 為「已含 added」的公休集合。後台通知受影響同學用。
 */
export const closedDayImpact = (
  order: { end_date: string },
  added: readonly string[],
  closedAfter: ReadonlySet<string>
): string | null => {
  const before = new Set([...closedAfter].filter(d => !added.includes(d)))
  const due = effectiveReturnDeadline(order.end_date, closedAfter)
  return due.getTime() !== effectiveReturnDeadline(order.end_date, before).getTime() ? toDateKey(due) : null
}

/**
 * 逾期營業日天數（0 = 未逾期）：從有效期限的隔日起算，假日不計——
 * 與官方規則一致（罰款翻倍與滿 6 日停權都用這個天數）。
 * 資料庫端同邏輯在 account-suspension.sql 的 overdue_business_days。
 */
export const overdueBusinessDays = (
  endDate: string,
  closedDates: ReadonlySet<string>,
  now: Date = new Date()
): number => {
  const deadline = effectiveReturnDeadline(endDate, closedDates)
  if (now <= deadline) return 0

  let days = 0
  const day = new Date(deadline)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() + 1)
  while (day <= now && days < 20) { // 滿 6 天已停權、罰款已達上限，不再往下數
    if (!isOffDay(day, closedDates)) days++
    day.setDate(day.getDate() + 1)
  }
  return days
}

/**
 * 延期須在原歸還日前三天（含）提出（rental-rules §11）：今天 ≤ 歸還日 − 3 天。
 * 過期限即不可延；伺服器端 extend_my_order_partial 亦有同一道防線，前端此判斷是 UX。
 */
export const isWithinExtendWindow = (endDate: string, now: Date = new Date()): boolean => {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const deadline = new Date(endDate)
  deadline.setHours(0, 0, 0, 0)
  deadline.setDate(deadline.getDate() - 3)
  return today <= deadline
}

/**
 * 幹部值班判定：now 落在任一時段內（weekday 同 JS getDay，時間為 'HH:MM[:SS]' 字串）。
 * 經手人選單用：值班中的幹部排最前，其餘照列（代班仍可選）。
 */
export interface DutySlot { weekday: number; start_time: string; end_time: string }
export const isOnDuty = (duties: readonly DutySlot[], now: Date = new Date()): boolean => {
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return duties.some(
    d => d.weekday === now.getDay() && hhmm >= d.start_time.slice(0, 5) && hhmm < d.end_time.slice(0, 5)
  )
}

/** 某一天的某個值班時段（大量設備選繳押金／取件時段）：slot＝'HH:MM-HH:MM' */
interface DatedSlot { date: string; slot: string }

/**
 * 列出 [from, until] 之間可選的值班時段（跳過公休日）：時段尚未結束（end > from）且開始不晚於 until。
 * 繳押金：from＝現在、until＝min(送單＋24 工作時, 取件時段開始)；取件：限起租日當天。
 */
export const dutySlotOptions = (
  duties: readonly DutySlot[],
  from: Date,
  until: Date,
  closedDates: ReadonlySet<string>
): DatedSlot[] => {
  const out: DatedSlot[] = []
  const day = new Date(from)
  day.setHours(0, 0, 0, 0)
  for (; day <= until; day.setDate(day.getDate() + 1)) {
    if (isOffDay(day, closedDates)) continue
    const date = toDateKey(day)
    duties
      .filter(d => d.weekday === day.getDay())
      .forEach(d => {
        const [s, e] = [d.start_time.slice(0, 5), d.end_time.slice(0, 5)]
        const start = new Date(`${date}T${s}`)
        const end = new Date(`${date}T${e}`)
        if (end > from && start <= until && !slotClosed(date, s, closedDates)) out.push({ date, slot: `${s}-${e}` })
      })
  }
  return out
}

/** 時段顯示：'10/5（一）12:00–13:00' */
const WD = ['日', '一', '二', '三', '四', '五', '六']
export const slotLabel = ({ date, slot }: DatedSlot) => {
  const d = new Date(`${date}T00:00`)
  return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）${slot.replace('-', '–')}`
}

/** 期限的時間點顯示：'11/16（一）20:00'；剛好落在午夜寫成前一天的 24:00（週末送的單期限是「週一 24:00」，寫「週二 00:00」容易看成週二） */
export const dateTimeLabel = (d: Date) => {
  const midnight = d.getHours() === 0 && d.getMinutes() === 0
  const day = midnight ? new Date(d.getTime() - 1) : d
  const time = midnight ? '24:00' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${day.getMonth() + 1}/${day.getDate()}（${WD[day.getDay()]}）${time}`
}

/**
 * 繳押金期限的時間點：送單＋24 工作時（跳過週末與整天公休），選了繳押金時段的取較晚的那個（同 pendingMsRemaining）。
 * 後台直接顯示這個時間：週五關門後送的單期限是下週一，寫「剩 24 小時」會被當成隔天到期
 */
export const pendingDeadline = (createdAt: string, closedDates: ReadonlySet<string>, depositEnd?: Date | null): Date => {
  const limit = addBusinessMs(new Date(createdAt), PENDING_LIMIT_MS, closedDates)
  return depositEnd && depositEnd > limit ? depositEnd : limit
}

/**
 * 學生實際能繳押金的最後時間點＝期限前最後一個值班時段的結束（期限落在時段中間＝期限本身）。
 * 期限常落在半夜或週末（週五凌晨送的單期限是下週一凌晨），那時沒人值班；寫期限本身學生會以為週一還來得及（2026-12-07 Bernard）。
 * 沒排班、或送單到期限之間沒有時段回 null（顯示端退回期限本身）。自動取消照舊看期限本身（cancel_expired_pending）
 */
export const lastPayTime = (createdAt: string, deadline: Date, duties: readonly DutySlot[], closedDates: ReadonlySet<string>): Date | null => {
  const ends = dutySlotOptions(duties, new Date(createdAt), deadline, closedDates).map(o => slotEnd(o.date, o.slot).getTime())
  return ends.length ? new Date(Math.min(Math.max(...ends), deadline.getTime())) : null
}

/**
 * 前台顯示的營業時間＝系學會值班時段（後台「營業時間」頁排班）：同一天重疊或相接的時段合併，
 * 時段完全相同的星期併成一組，週一到週五全同 →「平日」。沒有排班回 null（顯示端退回「請見 Facebook」）
 */
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const dutyHoursText = (slots: readonly DutySlot[]): { zh: string; en: string } | null => {
  const groups: { days: number[]; ranges: string[] }[] = []
  for (const w of [1, 2, 3, 4, 5, 6, 0]) {
    const merged: [string, string][] = []
    slots
      .filter(s => s.weekday === w)
      .map(s => [s.start_time.slice(0, 5), s.end_time.slice(0, 5)] as [string, string])
      .sort((a, b) => a[0].localeCompare(b[0]))
      .forEach(([start, end]) => {
        const last = merged[merged.length - 1]
        if (last && start <= last[1]) { if (end > last[1]) last[1] = end }
        else merged.push([start, end])
      })
    if (merged.length === 0) continue
    const ranges = merged.map(([a, b]) => `${a}–${b}`)
    const same = groups.find(g => g.ranges.join() === ranges.join())
    if (same) same.days.push(w)
    else groups.push({ days: [w], ranges })
  }
  if (groups.length === 0) return null
  const weekdays = (days: number[]) => days.join() === '1,2,3,4,5'
  return {
    zh: groups.map(g => `${weekdays(g.days) ? '平日' : g.days.map(d => `週${WD[d]}`).join('、')} ${g.ranges.join('、')}`).join('；'),
    en: groups.map(g => `${weekdays(g.days) ? 'Weekdays' : g.days.map(d => WD_EN[d]).join(', ')} ${g.ranges.join(', ')}`).join('; ')
  }
}

/** 時段開始／結束的 Date（date＝'YYYY-MM-DD'、slot＝'HH:MM-HH:MM'） */
export const slotStart = (date: string, slot: string) => new Date(`${date}T${slot.slice(0, 5)}`)
export const slotEnd = (date: string, slot: string) => new Date(`${date}T${slot.slice(6, 11)}`)

/** 滿 6 個逾期營業日 = 未完成清潔歸還 → 停權 */
export const SUSPENSION_OVERDUE_DAYS = 6

/**
 * 逾期累計罰款：第 1 日 100 元、每日翻倍累計（100+200+400…），上限為押金總額。
 * 此為顯示用試算，最終金額由學會於歸還時填寫（可超過押金，含損壞、遺失）寫入 orders.penalty_total。
 * 押金 0 的單（老師名義、系秘、大量單的子單）沒有押金當上限，試算以押金上限 5,000 為上限。
 */
export const overduePenalty = (
  endDate: string,
  depositTotal: number,
  closedDates: ReadonlySet<string>,
  now: Date = new Date()
): number => {
  const days = overdueBusinessDays(endDate, closedDates, now)
  if (days <= 0) return 0
  return Math.min(100 * (2 ** days - 1), depositTotal || 5000)
}

// ---- 部分時段可借用（2026-11-02；資料 supabase/partial-availability.sql，UI components/common/PartialDialog.tsx） ----

/** 'YYYY-MM-DD' → 本地日期（toDateKey 的反向；new Date('YYYY-MM-DD') 會當 UTC，在台灣以外可能差一天） */
export const fromDateKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** 起訖（含）之間每一天的 key，依日期順序 */
export const dayKeysBetween = (start: Date, end: Date): string[] => {
  const last = toDateKey(end)
  const out: string[] = []
  for (const d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); toDateKey(d) <= last; d.setDate(d.getDate() + 1)) {
    out.push(toDateKey(d))
  }
  return out
}

/**
 * 分時段設備（雷切機）借的那幾天，連續的日子收成一段：'11/17–11/19、11/24'。沒有 days＝整段，回空字串。
 * 前台英文版分隔用 ', '（sep）；後台與收據用預設
 */
export const daysLabel = (days?: readonly string[] | null, sep = '、'): string => {
  const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
  const runs: [string, string][] = []
  for (const d of [...(days ?? [])].sort()) {
    const last = runs[runs.length - 1]
    if (last && dayKeysBetween(fromDateKey(last[1]), fromDateKey(d)).length === 2) last[1] = d
    else runs.push([d, d])
  }
  return runs.map(([a, b]) => (a === b ? md(a) : `${md(a)}–${md(b)}`)).join(sep)
}

/** 把「夠的天」依 allDays 順序切成連續段 [起, 訖]，依日期順序（popup 預設選第一段） */
export const contiguousRuns = (okDays: ReadonlySet<string>, allDays: readonly string[]): [string, string][] => {
  const runs: [string, string][] = []
  let cur: [string, string] | null = null
  for (const d of allDays) {
    if (!okDays.has(d)) { cur = null; continue }
    if (cur) cur[1] = d
    else { cur = [d, d]; runs.push(cur) }
  }
  return runs
}

/** 借用期間碰到的月份（'1'～'12'、不分年；跨年照樣算，最多 12 個）：訂單頁的月份篩選用 */
export const monthsTouched = (start: string, end: string): string[] => {
  let [y, m] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  const out: string[] = []
  while ((y < ey || (y === ey && m <= em)) && out.length < 12) {
    out.push(String(m))
    if (++m > 12) { m = 1; y++ }
  }
  return out
}
