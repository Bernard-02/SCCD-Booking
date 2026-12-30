/**
 * 臨時（2026-12-15，Bernard 看「部分時段可借用」的橘色與設備／空間現況表）：
 * 只在本機 dev 把一串假的借用併進六支 RPC 的結果（equipmentService／spaceService 裡 import.meta.env.DEV 那幾行），build 不會帶進去。
 * 看完刪掉這個檔，和兩個 service 裡呼叫它的那幾行。日期以今天起算。
 *
 * 想看的效果（選的日期碰到這些日子）：
 * - 畫板：前幾天被借光、後幾天還有 → 橘（部分時段）；現況展開有兩筆
 * - 黑色展桌支架 / 90：逾期沒還 → 一路佔到底，之後都粉（借完）
 * - 3 折牆、黑展台 45*45*121：某幾天被借光 → 橘
 * - DVI-D、HDMI：只借走一部分 → 綠，現況顯示借用中／已預約
 * - 教室 A503、A507、編號區 A1 A2 B1 B2 C5 C6 D7：部分日子有人借
 */

import { toDateKey } from '../utils/timeUtils'

type Status = 'pending' | 'in-progress' | 'overdue'
interface FakeBooking { id: string; quantity: number; start: string; end: string; status: Status; borrower: string; reason?: string }

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return toDateKey(d) }

const EQUIPMENT: FakeBooking[] = [
  { id: '#MASA001', quantity: 50, start: day(-4), end: day(3), status: 'in-progress', borrower: 'B11203011 王O明', reason: '四乙期末班展' },
  { id: '#MASA001', quantity: 54, start: day(2), end: day(6), status: 'pending', borrower: 'B11203025 陳O婷', reason: '三乙主軸' },
  { id: '#MASB003', quantity: 9, start: day(-10), end: day(-2), status: 'overdue', borrower: 'B11003008 林O宇', reason: '碩一期末展覽' },
  { id: '#MASD002', quantity: 4, start: day(4), end: day(8), status: 'pending', borrower: 'B11203042 張O涵', reason: '二乙期末班展' },
  { id: '#MASE001', quantity: 1, start: day(-1), end: day(2), status: 'in-progress', borrower: 'B11103017 李O翰' },
  { id: '#MBSB001', quantity: 5, start: day(-2), end: day(5), status: 'in-progress', borrower: 'B11203011 王O明', reason: '作品拍攝' },
  { id: '#MBSC001', quantity: 3, start: day(7), end: day(12), status: 'pending', borrower: 'B11303005 黃O庭' }
]

const SPACE: FakeBooking[] = [
  { id: 'A503', quantity: 1, start: day(-1), end: day(2), status: 'in-progress', borrower: 'B11203025 陳O婷', reason: '期末評圖' },
  { id: 'A503', quantity: 1, start: day(6), end: day(8), status: 'pending', borrower: 'B11103017 李O翰', reason: '畢業展佈展' },
  { id: 'A507', quantity: 1, start: day(3), end: day(4), status: 'pending', borrower: 'B11303005 黃O庭', reason: '社團排練' },
  ...['A1', 'A2', 'B1', 'B2'].map(id => ({ id, quantity: 1, start: day(-2), end: day(3), status: 'in-progress' as const, borrower: 'B11203042 張O涵', reason: '作品拍攝' })),
  { id: 'D7', quantity: 1, start: day(-6), end: day(-1), status: 'overdue', borrower: 'B11003008 林O宇', reason: '畢製器材暫放' },
  ...['C5', 'C6'].map(id => ({ id, quantity: 1, start: day(4), end: day(9), status: 'pending' as const, borrower: 'B11203011 王O明', reason: '佈展' }))
]

// 逾期的一直佔到還回來（同 rental-rules §7）
const occupies = (b: FakeBooking, d: string) => b.start <= d && (d <= b.end || b.status === 'overdue')
const overlaps = (b: FakeBooking, s: string, e: string) => b.start <= e && (b.end >= s || b.status === 'overdue')
const daysOf = (s: string, e: string) => {
  const out: string[] = []
  for (const d = new Date(`${s}T00:00`); toDateKey(d) <= e; d.setDate(d.getDate() + 1)) out.push(toDateKey(d))
  return out
}

/** equipment_reserved 的列：佔用量＝和這段重疊的單加總，待繳押金的另算 on_hold */
export const fakeEquipmentReserved = (s: string, e: string) =>
  EQUIPMENT.filter(b => overlaps(b, s, e)).map(b => ({ item_id: b.id, reserved: b.quantity, on_hold: b.status === 'pending' ? b.quantity : 0 }))

/** equipment_reserved_daily 的列 */
export const fakeEquipmentReservedDaily = (s: string, e: string) =>
  EQUIPMENT.flatMap(b => daysOf(s, e).filter(d => occupies(b, d)).map(d => ({ item_id: b.id, day: d, reserved: b.quantity, on_hold: b.status === 'pending' ? b.quantity : 0 })))

/** equipment_bookings 的列 */
export const fakeEquipmentBookings = (s: string, e: string) =>
  EQUIPMENT.filter(b => overlaps(b, s, e)).map(b => ({ item_id: b.id, quantity: b.quantity, start_date: b.start, end_date: b.end, days: null, status: b.status, borrower: b.borrower, reason: b.reason ?? null }))

/** space_occupied 的列 */
export const fakeSpaceOccupied = (s: string, e: string) => SPACE.filter(b => overlaps(b, s, e)).map(b => ({ item_id: b.id, on_hold: b.status === 'pending' }))

/** space_occupied_daily 的列 */
export const fakeSpaceOccupiedDaily = (s: string, e: string) =>
  SPACE.flatMap(b => daysOf(s, e).filter(d => occupies(b, d)).map(d => ({ item_id: b.id, day: d })))

/** space_bookings 的列 */
export const fakeSpaceBookings = (s: string, e: string) =>
  SPACE.filter(b => overlaps(b, s, e)).map(b => ({ item_id: b.id, start_date: b.start, end_date: b.end, status: b.status, borrower: b.borrower, reason: b.reason ?? null }))
