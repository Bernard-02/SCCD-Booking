/**
 * 後台共用 UI 語彙：狀態／種類標籤、按鈕與輸入框樣式、頁標題。
 * 用字與顏色跟前台 Profile（getStatusInfo／getBookingTypeLabel）完全一致，
 * 改狀態語彙時兩邊要一起動。
 */

import { BADGE, BTN, BTN_INVERT, BTN_OUTLINE, BTN_TOOL, CHIP, DIALOG_CTA, TAP } from '@/components/common/btn'
import { NAV_HOVER } from '@/components/common/navItem'
import CloseButton from '../common/CloseButton'
import BottomSheet from '../common/BottomSheet'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useT } from '../../stores/langStore'
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useDialogExit, usePopExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import { createPortal } from 'react-dom'
import Calendar from '../Calendar'
import { daysLabel, toDateKey } from '../../utils/timeUtils'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'
import type { OrderStatus, OrderRow } from '../../services/ordersService'

/** 品項摘要（一項一行）：設備一律標數量（含 ×1）；編號區／教室不標；分時段的設備（雷切機）加上借的那幾天 */
export const itemsSummary = (o: Pick<OrderRow, 'order_items'>) =>
  o.order_items.map(i => `${i.name}${i.item_type === 'equipment' ? ` ×${i.quantity}` : ''}${i.days ? `（${daysLabel(i.days)}）` : ''}`).join('\n')

export const STATUS_META: Record<OrderStatus, { zh: string; color: string }> = {
  pending: { zh: '待繳費', color: 'var(--color-yellow)' },
  'in-progress': { zh: '使用中', color: 'var(--color-cyan)' },
  overdue: { zh: '未完成歸還', color: 'var(--color-error)' },
  returned: { zh: '已歸還', color: 'var(--color-green)' },
  canceled: { zh: '已取消', color: 'var(--color-gray-light)' }
}

const BOOKING_TYPE_META: Record<string, { zh: string }> = {
  little: { zh: '小量' },
  'mass-personal': { zh: '大量 - 個人' },
  'mass-group': { zh: '大量 - 團體' }
}

/**
 * 訂單種類＝四格，送單前在購物車就決定：設備（小量／大量）、空間（個人／團體），標籤同購物車與前台日期列。
 * 分單（2026-10-02）後一張單只有設備或只有空間（submit_orders 擋混合），單內品項即可判斷類別。
 * 設備大量＝mass-personal、空間團體＝mass-group（rental-rules §1）；key 依此排序時同類相鄰。
 */
export const ORDER_KIND_META: Record<string, { zh: string }> = {
  'equipment-little': { zh: '小量設備' },
  'equipment-mass-personal': { zh: '大量設備' },
  'space-little': { zh: '個人空間' },
  'space-mass-group': { zh: '團體空間' }
}
// ponytail: 分單前的舊混合單有設備即歸「設備」（品項欄仍完整列出）；上線前清掉測試單即無此情況
export const orderKind = (o: Pick<OrderRow, 'booking_type' | 'order_items'>) =>
  `${o.order_items.some(i => i.item_type === 'equipment') ? 'equipment' : 'space'}-${o.booking_type}`
/** 四格以外的組合（舊資料）退回三種 bookingType 的標籤 */
export const orderKindMeta = (o: Pick<OrderRow, 'booking_type' | 'order_items'>) =>
  ORDER_KIND_META[orderKind(o)] ?? BOOKING_TYPE_META[o.booking_type] ?? { zh: o.booking_type }

/**
 * 大量設備已預繳押金、尚未取件：status 仍是 pending（佔用規則不變），以 deposit_paid_at 區分（mass-pickup.sql）。
 * 顯示成獨立的「待取件」標籤；前台 Profile 同一份用字與顏色（en 給前台英文版用）。
 */
export const AWAITING_PICKUP_META = { en: 'Paid', zh: '待取件', color: 'var(--color-orange)' }
export const isAwaitingPickup = (o: Pick<OrderRow, 'status' | 'deposit_paid_at'>) =>
  o.status === 'pending' && !!o.deposit_paid_at

/** 狀態標籤（與 Profile 訂單列表的標籤同一份 markup）；awaitingPickup＝已繳押金待取件 */
export const StatusChip: React.FC<{ status: OrderStatus; awaitingPickup?: boolean }> = ({ status, awaitingPickup }) => {
  const meta = awaitingPickup ? AWAITING_PICKUP_META : STATUS_META[status]
  return (
    <span className={`${CHIP} text-black`} style={{ backgroundColor: meta.color }}>
      {meta.zh}
    </span>
  )
}

/** 線框動作鈕（訂單頁收押金／歸還、重試）：停用靠 disabled 屬性（BTN 20%） */
export const actionBtn = `px-3 py-1.75 max-md:py-1.5 inline-flex items-center justify-center rounded-lg text-xs leading-none whitespace-nowrap ${BTN_OUTLINE}` // leading-none：高 30（加之前 29.6）

/** 表單輸入框樣式（深色透明底＋聚焦白框） */
export const inputCls =
  'bg-transparent border border-gray-mid rounded-lg px-3 py-1.5 text-xs text-white focus:border-white outline-none'

// ---- 工具列（訂單／設備管理等清單頁共用，2026-10-24 定）：預設 gray-dark 底白字（同前台 BTN_TOOL）、active（展開中／有生效篩選／選中分頁）與 hover＝白底黑字 ----
export const toolBtn = (active: boolean) =>
  `h-9 rounded-lg text-xs leading-none whitespace-nowrap ${active ? 'bg-white text-black cursor-pointer' : `bg-gray-dark text-white ${BTN_INVERT}`}`
// icon＋文字：icon 側 padding 少 4px
export const textBtn = (active: boolean) => `${toolBtn(active)} inline-flex items-center pl-2 pr-3 gap-1.5 font-chinese`
// 列內的 icon 動作鈕（修改等）：白底黑 icon 方形（同前台的白色按鈕，hover 變淡）
export const iconFillBtn = `w-9 h-9 inline-flex items-center justify-center rounded-lg bg-white text-black ${BTN}`

/** iOS 式開關：on 綠底、off 灰底，白色圓鈕滑動（非 hover 動畫，可以有 transition）；busy 時半透明不可點 */
export const Switch: React.FC<{ checked: boolean; onChange: () => void; busy?: boolean; label: string }> = ({
  checked, onChange, busy, label
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    title={label}
    disabled={busy}
    onClick={onChange}
    className="relative inline-flex w-11 h-6 shrink-0 rounded-full cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed"
    style={{ backgroundColor: checked ? 'color-mix(in srgb, var(--color-green) 50%, transparent)' : 'var(--color-gray-dark)' }} // on＝iOS 系統綠（--color-success 太亮）
  >
    <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform duration-200 ${checked ? 'translate-x-5' : ''}`} />
  </button>
)

/** 唯讀時代替開關的文字：學會成員看設備／空間管理，看得到狀態、不能切（2026-11-14） */
export const OnOffText: React.FC<{ on: boolean; onZh: string; offZh: string }> = ({ on, onZh, offZh }) => (
  <span className={`font-chinese ${on ? 'text-white' : 'text-gray-light'}`}>{on ? onZh : offZh}</span>
)

/** 數字輸入框：原生 spinner 藏掉，右側換成自己的上下 chevron（點了 ±step，不低於 min；空字串＝min） */
export const NumberInput: React.FC<{
  value: number
  onChange: (n: number) => void
  min?: number
  step?: number
  className?: string
}> = ({ value, onChange, min = 0, step = 1, className = '' }) => {
  const clamp = (n: number) => Math.max(min, Number.isFinite(n) ? n : min)
  const stepBtn = (icon: string, delta: number, label: string) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      onClick={() => onChange(clamp(value + delta))}
      className={`flex-1 flex items-center justify-center text-gray-light ${BTN}`}
    >
      <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>{icon}</span>
    </button>
  )
  return (
    <span className={`relative inline-flex ${className}`}>
      <input
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={e => onChange(clamp(parseInt(e.target.value, 10)))}
        className={`${inputCls} w-full pr-8 font-english appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
      />
      {/* 上下各留 3px，兩顆 14px chevron 剛好填滿 34px 高的輸入框、與邊緣等距 */}
      <span className="absolute right-1 inset-y-[3px] w-6 flex flex-col">
        {stepBtn('expand_less', step, '增加')}
        {stepBtn('expand_more', -step, '減少')}
      </span>
    </span>
  )
}

/** 搜尋框（灰底、左 search icon、Esc 清空）；清除鈕樣式在 index.css。
 *  hover／focus＝白底黑字（2026-12-03 Bernard，同灰底鈕的 BTN_INVERT：hover 就是它打字時的樣子）；白底上 icon 黑、佔位字 gray-mid、清除鈕 hover 黑、
 *  反白改黑底白字（全站的反白是白底黑字，白底上選了看不出來） */
export const SearchBox: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string; className?: string }> = ({
  value, onChange, placeholder = '搜尋', className = ''
}) => (
  <label className={`group relative max-md:w-full ${className}`}>
    <span className={SEARCH_ICON} style={{ fontSize: '20px' }} aria-hidden="true">search</span>
    <input
      type="search"
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Escape') onChange('') }}
      placeholder={placeholder}
      className={`${SEARCH_INPUT} rounded-lg`}
    />
  </label>
)
/** 搜尋框的樣子（SearchBox 與 Select 的 searchable 共用，2026-12-04 統一）：灰底，hover／focus＝白底黑字、icon 黑、佔位字 gray-mid、反白黑底白字。
 *  label 要加 group（icon 跟著輸入框變色）；圓角各自給（下拉清單裡的是圓框裡的圓框 rounded-lg） */
const SEARCH_ICON = 'material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none text-gray-light group-hover:text-black group-focus-within:text-black'
const SEARCH_INPUT = 'h-9 w-full pl-9 pr-3 bg-gray-dark text-xs text-white placeholder:text-gray-light hover:bg-white hover:text-black hover:placeholder:text-gray-mid focus:bg-white focus:text-black focus:placeholder:text-gray-mid selection:bg-black selection:text-white [&::-webkit-search-cancel-button:hover]:bg-black outline-none font-chinese'

/** 計數分頁（搜尋列上方）：選中＝白底黑字粗體、徽章黑字淡底；其餘灰底白字、徽章淡白底 */
export function CountTabs<K extends string>({ tabs, value, counts, onChange }: {
  tabs: readonly { key: K; zh: string }[]
  value: K
  counts: Partial<Record<K, number>>
  onChange: (k: K) => void
}) {
  return (
    <div role="tablist" className="flex flex-wrap gap-2 mb-4">
      {tabs.map(t => {
        const active = value === t.key
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={`group ${toolBtn(active)} pl-3 pr-2 flex items-center gap-2 font-chinese ${active ? 'font-bold' : ''}`}
          >
            {t.zh}
            <span className={`${BADGE} ${active ? 'bg-gray-light' : 'bg-gray-mid group-hover:bg-gray-light'}`}>
              {counts[t.key] ?? 0}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ---- 清單表格（訂單／設備管理共用）：表頭固定在捲動區頂端，無底色、有底線；bg-black 只是讓捲上來的列不透出來。
// 表格用 border-collapse: separate、分隔線畫在每個儲存格上（separate 模式 <tr> 的 border 不會畫），表頭底線也跟著 sticky 走 ----
export const tableRowLine = 'border-b border-gray-mid'
const rowLine = tableRowLine
export const tableTh = `px-3 py-3 font-normal whitespace-nowrap sticky top-0 z-10 bg-black ${rowLine}`
export const tableTd = `px-3 py-3 whitespace-nowrap ${rowLine}`

/** 清單縮圖：沒圖或載入失敗＝灰底＋類型 icon（破圖難看） */
export const Thumb: React.FC<{ src: string | null; alt: string; icon: string }> = ({ src, alt, icon }) => {
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(false) }, [src])
  return src && !broken ? (
    <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} className="w-10 h-10 object-cover rounded-lg shrink-0" />
  ) : (
    <span className="w-10 h-10 rounded-lg bg-gray-darker shrink-0 flex items-center justify-center text-gray-light" aria-hidden="true">
      <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{icon}</span>
    </span>
  )
}

// ---- 單欄排序（設備／空間管理；訂單頁有自己的多欄排序）----
export type Sort<F extends string> = { field: F; dir: 'asc' | 'desc' } | null
/** 點同一欄翻方向、點別欄改升冪 */
export const toggleSort = <F extends string>(prev: Sort<F>, field: F): Sort<F> =>
  prev?.field === field ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' }
export const sortRows = <T,>(rows: T[], dir: 'asc' | 'desc', get: (r: T) => string | number | boolean): T[] =>
  [...rows].sort((a, b) => {
    const x = get(a), y = get(b)
    const c = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y, 'zh-Hant') : Number(x) - Number(y)
    return dir === 'asc' ? c : -c
  })

/** 可排序表頭：標籤＋上下 chevron 疊成一顆（未排序兩半皆暗、排序中方向那半亮，同訂單頁） */
export function SortTh<F extends string>({ zh, field, sort, onSort, className = '' }: {
  zh: string
  field: F
  sort: Sort<F>
  onSort: (field: F) => void
  className?: string
}) {
  const active = sort?.field === field
  const asc = active && sort?.dir === 'asc'
  const desc = active && sort?.dir === 'desc'
  return (
    <th
      className={`${tableTh} ${className} cursor-pointer select-none hover:text-white`}
      onClick={() => onSort(field)}
      aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'}
    >
      {zh}
      <span className="relative inline-block w-4 h-4 ml-0.5 align-middle">
        <span className={`material-symbols-outlined absolute left-0 -top-[3px] ${asc ? '' : 'opacity-30'}`} style={{ fontSize: '16px' }}>expand_less</span>
        <span className={`material-symbols-outlined absolute left-0 top-[3px] ${desc ? '' : 'opacity-30'}`} style={{ fontSize: '16px' }}>expand_more</span>
      </span>
    </th>
  )
}

/** 選取模式控制（同購物車的「選取」）：未進入＝「選取」鈕；進入後＝已選數＋批次動作＋取消 */
export const SelectControls: React.FC<{
  mode: boolean
  count: number
  onEnter: () => void
  onExit: () => void
  actions: { zh: string; onClick: () => void }[]
}> = ({ mode, count, onEnter, onExit, actions }) => mode ? (
  <div className="flex max-md:flex-wrap items-center gap-2">
    <span className="text-xs text-gray-light font-chinese mr-1">
      已選 <span className="font-english text-white">{count}</span>
    </span>
    {actions.map(a => (
      <button
        key={a.zh}
        onClick={a.onClick}
        disabled={count === 0}
        className={`${toolBtn(false)} px-3 font-chinese`}
      >
        {a.zh}
      </button>
    ))}
    <button onClick={onExit} className={textBtn(false)}>
      <span className="material-symbols-outlined opacity-70" style={{ fontSize: '16px' }} aria-hidden="true">undo</span>
      取消
    </button>
  </div>
) : (
  <button onClick={onEnter} className={textBtn(false)}>
    <span className="material-symbols-outlined opacity-70" style={{ fontSize: '16px' }} aria-hidden="true">check_box</span>
    選取
  </button>
)

/**
 * 表單對話框殼（新增／修改設備、組合等）：樣式同 OrderActionDialog／OrderInfoDialog——
 * 黑底白字 16px 圓角、標題＋內容＋右下「取消／確定」（確定＝實心鈕 DIALOG_CTA，上面不畫線）。Esc／點外面＝取消、Enter＝確定。
 */
export const FormDialog: React.FC<{
  title: string
  confirmZh?: string
  busy?: boolean
  canConfirm?: boolean
  onConfirm: () => void
  onCancel: () => void
  /** 左圖右表單這類較寬的內容 */
  wide?: boolean
  children: React.ReactNode
}> = ({ title, confirmZh = '確定', busy, canConfirm = true, onConfirm, onCancel, wide, children }) => {
  useEscClose(true, onCancel)
  const ok = canConfirm && !busy
  useEnterConfirm(true, onConfirm, ok)
  const exitRef = useDialogExit() // 關掉時播反向動畫

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onCancel}
    >
      <div
        className={`dialog-box relative bg-gray-darker border-[1.5px] border-gray-mid ${wide ? 'max-w-2xl' : 'max-w-lg'} w-full mx-4 rounded-2xl max-md:max-h-[calc(100dvh-2rem)] max-md:overflow-y-auto`}
        onClick={e => e.stopPropagation()}
      >
        {/* 手機內距 16px（同 ConfirmDialog，2026-12-25 Bernard） */}
        <CloseButton onClick={onCancel} className="absolute top-6 right-6 max-md:top-3.5 max-md:right-4" />
        <div className="px-6 pt-6 pr-14 max-md:pl-4 max-md:pt-4 max-md:pr-12">
          <h2 className="text-sm text-white font-normal">{title}</h2>
        </div>
        <div className="px-6 pt-5 pb-6 max-md:px-4 max-md:pb-4 flex flex-col gap-4">{children}</div>
        <div className="px-6 pb-6 max-md:px-4 max-md:pb-4 flex justify-end items-center gap-6 text-xs">
          <button onClick={onCancel} className={`text-gray-light ${BTN}`}>取消</button>
          <button
            onClick={() => ok && onConfirm()}
            disabled={!ok}
            className={`${DIALOG_CTA} bg-white ${BTN}`}
          >
            {busy ? '處理中…' : confirmZh}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/** 對話框內的欄位：灰字標籤（必填加紅星）＋下方輸入元件 */
export const Field: React.FC<{ zh: string; required?: boolean; children: React.ReactNode }> = ({ zh, required, children }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-xs text-gray-light font-chinese">
      {zh}
      {required && <span className="ml-1" style={{ color: 'var(--color-error)' }}>*</span>}
    </span>
    {children}
  </label>
)

/**
 * 下拉選單（自訂，取代原生 <select>：原生展開的清單無法改樣式）。
 * 觸發鈕同輸入框外觀（高 36px、expand_more 箭頭）；清單圓角 8px（同按鈕，後台 2026-10-24 定）、hover／鍵盤選到出灰底、
 * 已選的打勾。清單用 portal＋fixed 定位，不會被表格等捲動容器裁掉；下方空間不夠就往上開、右邊放不下就對齊按鈕右緣；捲動或縮放視窗時收起。
 * 鍵盤：↑↓ 移動、Enter／空白 選取、Esc 收起（不會連帶關掉外層對話框）、Tab 收起。
 * group＝分組標題（取代 optgroup）；value 不在選項內時觸發鈕顯示 placeholder（「＋ 加人」這類動作選單即如此）。
 * searchable＝清單第一列是搜尋框（選項多的時候，如組合的「加入設備」）：展開即聚焦、打字過濾 label／group、
 * 第一個符合的自動選到（Enter 即選）；↑↓／Enter／Esc 在搜尋框裡照常，空白鍵留給輸入。
 */
/** 從灰底鈕打開的選單（Select filled、FilterMenu、日期篩選）：跟著鈕用灰底（2026-12-29 Bernard）；
 *  其他鈕打開的才用統一的彈出框（gray-darker＋1.5px 框）。直接疊上去，不加任何邊線（同日 Bernard：4px 黑邊、1.5px 深色線都試過，不要） */
const GRAY_POPUP = 'bg-gray-dark rounded-2xl'
/** 彈出清單（Select、FilterMenu）：點外面、捲動（清單本身除外）、縮放視窗 → 收起 */
function useDismiss(open: boolean, btnRef: React.RefObject<HTMLElement>, menuRef: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) close()
    }
    const onScroll = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [open])
}

/** meta＝選項右邊的灰字欄（例：可借數量），配 Select 的 columns 在清單頂端寫欄位名稱（2026-12-04 Bernard：比寫在名稱後面的括號好讀）。
 *  icon＝選項前面的 Material icon、danger＝紅字（動作選單用，例：前台訂單卡的 ⋯ 裡的取消訂單） */
export interface SelectOption<V> { value: V; label: React.ReactNode; disabled?: boolean; group?: string; meta?: React.ReactNode; icon?: string; danger?: boolean }

export function Select<V extends string | number>({
  value, options, onChange, placeholder = '請選擇', disabled, icon, filled, more, searchable, columns,
  searchPlaceholder = '搜尋', emptyText = '找不到符合的項目', className = '', size = 'sm', 'aria-label': ariaLabel
}: {
  value: V
  /** 清單頂端的欄位名稱 [左＝選項, 右＝meta 那一欄]，跟搜尋框一起釘在上面 */
  columns?: [React.ReactNode, React.ReactNode]
  /** xs＝卡片列裡的小下拉（後台訂單頁）：高 28、12px 字；預設 sm＝高 36、14px 字（同輸入框） */
  size?: 'xs' | 'sm'
  /** 顯示在選中文字左邊的 Material icon（工具列篩選用，如 category） */
  icon?: string
  /** 工具列樣式：灰底無框，展開＝白底黑字（同狀態分頁的選中膠囊），清單對齊按鈕右緣；預設是表單用的透明底灰框（跟著容器底色：對話框 gray-darker、頁面黑） */
  filled?: boolean
  /** 動作選單：觸發鈕只有 ⋯ icon。加 filled＝灰底 36×36（後台訂單頁）；不加＝純 icon、跟著外層字色（前台訂單卡，2026-12-13 Bernard） */
  more?: boolean
  /** 清單頂端放搜尋框過濾選項 */
  searchable?: boolean
  /** 搜尋框提示／沒有符合時的文字（前台用 t() 傳英文；後台用預設中文） */
  searchPlaceholder?: string
  emptyText?: string
  options: SelectOption<V>[]
  onChange: (value: V) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState<React.CSSProperties>({})
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLUListElement | null>(null)
  const exitRef = usePopExit() // 收起時縮回去
  const setMenu = useCallback((el: HTMLUListElement | null) => { menuRef.current = el; exitRef(el) }, [exitRef])
  const listId = useId()
  const selected = options.find(o => o.value === value)
  // 搜尋中只列符合的（label 是字串才比得了，JSX label 的選項搜尋時一律不顯示）
  const q = query.trim().toLowerCase()
  const shown = q ? options.filter(o => `${typeof o.label === 'string' ? o.label : ''} ${o.group ?? ''}`.toLowerCase().includes(q)) : options

  const openMenu = () => {
    const r = btnRef.current!.getBoundingClientRect()
    const groups = new Set(options.map(o => o.group).filter(Boolean)).size
    const menuH = Math.min(options.length * 36 + groups * 28 + 10 + (searchable ? 40 : 0) + (columns ? 28 : 0), 320) // 320＝max-h-80
    const below = window.innerHeight - r.bottom
    // 工具列的下拉在頁面右側，清單對齊按鈕右緣，選項比按鈕寬也不會超出內容區；表單的對齊左緣
    // 表單的清單跟按鈕一樣寬，名稱太長就換行（2026-12-04 Bernard）；工具列、表格裡的小下拉（xs）按鈕窄，清單可以比按鈕寬
    const w = filled || more || size === 'xs' ? { minWidth: r.width } : { width: r.width, fontSize: getComputedStyle(btnRef.current!).fontSize } // 表單的清單字級跟著按鈕
    const x = filled || more ? { right: document.documentElement.clientWidth - r.right } : { left: r.left }
    setPos(below < menuH + 12 && r.top > below
      ? { ...x, bottom: window.innerHeight - r.top + 8, ...w }
      : { ...x, top: r.bottom + 8, ...w })
    setQuery('')
    setActive(options.findIndex(o => o.value === value && !o.disabled))
    setOpen(true)
  }

  const choose = (o: SelectOption<V>) => {
    if (o.disabled) return
    setOpen(false)
    btnRef.current?.focus()
    if (o.value !== value) onChange(o.value)
  }

  // 清單寬度要畫出來才知道：顯示前量一次，超出視窗右邊就改對齊按鈕右緣
  useLayoutEffect(() => {
    if (!open || !menuRef.current || !btnRef.current) return
    const vw = document.documentElement.clientWidth
    if (menuRef.current.getBoundingClientRect().right <= vw) return
    const right = vw - btnRef.current.getBoundingClientRect().right
    setPos(p => ({ ...p, left: undefined, right }))
  }, [open])

  useDismiss(open, btnRef, menuRef, () => setOpen(false))

  // 鍵盤移動時讓選到的項目留在清單可視範圍
  useEffect(() => {
    if (open && active >= 0) menuRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const move = (dir: 1 | -1) => {
    const n = shown.length
    const from = active < 0 ? (dir === 1 ? -1 : n) : active
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n
      if (!shown[i].disabled) { setActive(i); return }
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btnRef.current?.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (shown[active]) choose(shown[active]) }
    else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        title={more ? ariaLabel : undefined}
        // 純 icon 的 ⋯：同卡片上其他 icon 鈕（TAP 撐到 44、hover 50%，開著＝active 不加 hover），字色跟外層
        className={more && !filled ? `relative inline-flex items-center outline-none ${TAP} ${open ? 'cursor-pointer' : BTN} ${className}` : `relative inline-flex items-center ${more ? 'w-9 h-9 justify-center' : `${size === 'xs' ? 'h-7 text-2xs pr-7' : 'h-9 text-xs pr-9'} ${
          icon ? 'pl-2 gap-1.5' : size === 'xs' ? 'pl-2' : 'pl-3'
        }`} rounded-lg text-left outline-none whitespace-nowrap ${
          filled
            ? open ? 'bg-white text-black cursor-pointer' : `bg-gray-dark text-white focus-visible:bg-gray-mid ${BTN_INVERT}`
            : `bg-transparent border text-white ${open ? 'border-white cursor-pointer' : 'border-gray-mid focus-visible:border-white cursor-pointer enabled:hover:border-white disabled:cursor-not-allowed disabled:opacity-20'}`
        } ${className}`}
      >
        {more ? (
          <span className="material-symbols-outlined" style={filled ? { fontSize: '20px' } : undefined} aria-hidden="true">more_horiz</span>
        ) : (
          <>
            {icon && <span className="material-symbols-outlined opacity-70" style={{ fontSize: '16px' }} aria-hidden="true">{icon}</span>}
            {/* placeholder 灰字；filled 的 hover／展開中是白底，字跟著按鈕變色（如營業時間的「新增」） */}
            <span className={`min-w-0 truncate ${selected || filled ? '' : 'text-gray-light'}`}>{selected?.label ?? placeholder}</span>
            <span
              className={`material-symbols-outlined absolute ${size === 'xs' ? 'right-1.5' : 'right-2.5'} top-1/2 -translate-y-1/2 pointer-events-none opacity-70`}
              style={{ fontSize: '16px' }}
              aria-hidden="true"
            >expand_more</span>
          </>
        )}
      </button>
      {open && createPortal(
        <ul
          ref={setMenu}
          id={listId}
          role="listbox"
          // 放大的起點＝靠按鈕的那一角（往上開＝下緣、對齊右緣＝右邊）
          style={{ ...pos, transformOrigin: `${pos.bottom !== undefined ? 'bottom' : 'top'} ${pos.right !== undefined ? 'right' : 'left'}` }}
          // 外框 16px（下拉選單＝彈窗那級，2026-12-01）、框 1.5px＝彈窗（2026-12-06 Bernard）；內距 8px（同日從 4px 加大），
          // 裡面的選項與搜尋框 8px＝外框 16px − 內距 8px（圓框裡的圓框，CLAUDE.md 圓角規則）
          className={`pop-in fixed z-[10000] max-h-80 overflow-y-auto p-2 ${searchable || columns ? 'pt-0' : ''} ${filled ? GRAY_POPUP : 'bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl'} text-xs`}
        >
          {/* 欄位名稱：同搜尋框釘在上面（有搜尋框就接在它下面）；右邊那欄與選項的 meta 同寬 64、置中（2026-12-04 Bernard：數字對中間，不靠右；右緣扣掉打勾 16＋間距 8） */}
          {columns && !searchable && (
            <li role="presentation" className="sticky top-0 z-10 bg-gray-darker flex justify-between gap-6 pl-3 pr-8 py-2 text-2xs text-gray-mid">
              <span>{columns[0]}</span><span className="w-16 text-center">{columns[1]}</span>
            </li>
          )}
          {searchable && (
            // sticky：清單捲動時搜尋框留在頂端。清單的上內距改由這列的 pt-2 補（清單 pt-0），列才從 0 開始、
            // 底色蓋得住捲過去的選項（sticky 用負邊距會留縫）；pb-1 與下方選項隔開（有欄位名稱時名稱列再補 pb-1：名稱上下都離 8px，2026-12-04 Bernard）。外觀同 SearchBox；空白鍵不交給 onKeyDown（那會當成選取）
            <li role="presentation" className="sticky top-0 z-10 bg-gray-darker pt-2 pb-1">
              <label className="group relative block">
                <span className={SEARCH_ICON} style={{ fontSize: '20px' }} aria-hidden="true">search</span>
                <input
                  type="search"
                  value={query}
                  autoFocus
                  onChange={e => { setQuery(e.target.value); setActive(0) }}
                  onKeyDown={e => { if (e.key !== ' ') onKeyDown(e) }}
                  placeholder={searchPlaceholder}
                  aria-controls={listId}
                  aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                  className={`${SEARCH_INPUT} rounded-lg`}
                />
              </label>
              {columns && (
                <div className="flex justify-between gap-6 pl-3 pr-8 pt-2 pb-1 text-2xs text-gray-mid">
                  <span>{columns[0]}</span><span className="w-16 text-center">{columns[1]}</span>
                </div>
              )}
            </li>
          )}
          {searchable && shown.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-gray-light">{emptyText}</li>
          )}
          {shown.map((o, i) => (
            <React.Fragment key={`${o.group ?? ''}-${o.value}`}>
              {o.group && o.group !== shown[i - 1]?.group && (
                <li role="presentation" className={`px-3 pt-2 pb-1 text-2xs ${filled ? 'text-gray-light' : 'text-gray-mid'}`}>{o.group}</li>
              )}
              <li
                id={`${listId}-${i}`}
                data-i={i}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onMouseDown={e => e.preventDefault()} // 不搶走觸發鈕的焦點
                onClick={() => choose(o)}
                className={`flex items-center justify-between gap-6 ${o.icon ? 'pl-2' : 'pl-3'} pr-2 py-2 rounded-lg whitespace-nowrap ${
                  o.danger ? 'text-error' : 'text-white'
                } ${o.disabled ? 'opacity-20 cursor-not-allowed' : 'cursor-pointer'} ${i === active ? 'bg-white/10' : ''}`}
              >
                {/* 有 icon 的選項左邊少 4px（Material icon 自帶留白，CLAUDE.md） */}
                <span className="flex items-center gap-2 whitespace-normal">
                  {o.icon && <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">{o.icon}</span>}
                  {o.label}
                </span>
                <span className="shrink-0 flex items-center gap-2">
                  {o.meta != null && <span className="w-16 text-center text-gray-light font-english">{o.meta}</span>}
                  <span
                    className={`material-symbols-outlined ${o.value === value ? '' : 'invisible'}`}
                    style={{ fontSize: '16px' }}
                    aria-hidden="true"
                  >check</span>
                </span>
              </li>
            </React.Fragment>
          ))}
        </ul>,
        document.body
      )}
    </>
  )
}

/** FilterMenu 的一組條件（都是多選）。selected 空的＝不篩（全部） */
interface FilterGroup {
  key: string
  label: React.ReactNode
  icon?: string
  /** swatch＝選項前面的圖例色塊（例：bg-green），狀態篩選兼圖例時用；
   *  disabled＝勾了也篩不出東西（清單裡沒有這個值），不給點——已經勾著的照樣能取消 */
  options: { value: string; label: React.ReactNode; swatch?: string; disabled?: boolean }[]
  selected: ReadonlySet<string>
  onToggle: (value: string) => void
}

/**
 * 篩選鈕＋彈出選單（前台訂單頁、設備／空間頁手機版的狀態篩選；2026-12-07 Bernard：跟後台的下拉一樣，點了往下彈出）。
 * 觸發鈕＝灰底 filter_alt 方鈕（展開白底黑字，有篩選時右上粉點）；清單外觀同 Select（portal＋fixed、對齊按鈕右緣、點外面／捲動收起）。
 * 可多選，勾選框用全站的圓圈（.custom-checkbox，Bernard：用我們多選的設計）。
 * 只有一組＝直接列選項；好幾組＝左右兩欄（Bernard 給的參考圖）：左欄組名（icon、選了幾個），點了右欄換成那組的選項，不用點進點出。
 * 有篩選時左欄最下面（只有一組時在選項下面）多一列「重置」。
 * 手機（md 以下）改成底部面板（2026-12-30 Bernard）：內容同一份、每列 44px，底部左「重置」右「完成」；勾了就套用，「完成」只是收起。
 */
export function FilterMenu({ groups, onReset, resetText = '重置', className = '', 'aria-label': ariaLabel }: {
  groups: FilterGroup[]
  onReset: () => void
  resetText?: React.ReactNode
  className?: string
  'aria-label'?: string
}) {
  const t = useT()
  const mobile = useIsMobile()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(groups[0].key) // 右欄現在列的那一組
  const [pos, setPos] = useState({ top: 0, right: 0, shift: 0, listMax: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const exitRef = usePopExit() // 收起時縮回去
  const setMenu = useCallback((el: HTMLDivElement | null) => { menuRef.current = el; exitRef(el) }, [exitRef])
  const filtering = groups.some(g => g.selected.size > 0)
  const group = groups.find(g => g.key === active) ?? groups[0]
  const close = () => setOpen(false)
  useDismiss(open && !mobile, btnRef, menuRef, close)

  // 鈕不在最右邊時（訂單頁右邊還有「使用說明」）對齊右緣會往左超出螢幕：往右移到離左邊 16px（2026-12-27 Bernard）；縮放起點留在鈕那裡
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!open || !el) return
    const over = 16 - (document.documentElement.clientWidth - pos.right - el.offsetWidth)
    if (over > 0) setPos(p => ({ ...p, right: p.right - over, shift: over }))
  }, [open])

  const toggle = () => {
    if (open) return close()
    if (mobile) return setOpen(true)
    const r = btnRef.current!.getBoundingClientRect()
    // 篩選鈕都在頁面上方，一律往下開；太矮的畫面選項那欄自己捲（高度上限直接給那欄：只給外框 max-height，flex 裡的欄不會縮、會凸出框外）。
    // 離視窗底 16px，扣掉外框內距 16
    setPos({ top: r.bottom + 8, right: document.documentElement.clientWidth - r.right, shift: 0, listMax: window.innerHeight - r.bottom - 8 - 16 - 16 })
    setOpen(true)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); btnRef.current?.focus() }
  }
  // 一列 36px（同 Select 的選項；shrink-0：畫面矮時那欄捲動，列不要被擠扁）；間距、字色、hover 各列自己給
  const ROW = 'w-full h-9 max-md:h-11 shrink-0 flex items-center rounded-lg text-left leading-none whitespace-nowrap cursor-pointer'
  const icon = (name: string, cls = '') => (
    <span className={`material-symbols-outlined shrink-0 ${cls}`} style={{ fontSize: '20px' }} aria-hidden="true">{name}</span>
  )
  const reset = filtering && (
    <button type="button" onClick={onReset} className={`${ROW} gap-2 pl-2 pr-3 text-gray-light hover:bg-white/10 hover:text-white`}>
      {icon('refresh')}{resetText}
    </button>
  )
  // 選項：圓圈勾選框＋（圖例色塊）＋名稱，整列可點（label 包 input，鍵盤空白鍵勾選照常）
  // 不能勾的整列 20%、not-allowed、不加 hover（同全站停用）；框本身的 20%（css/common.css 的 :disabled，沒分層、class 蓋不過）
  // 用 inline 拿掉，交給整列，不要疊兩次
  const options = group.options.map(o => {
    const on = group.selected.has(o.value), off = o.disabled && !on
    return (
    <label key={o.value} className={`${ROW} gap-3 px-2 text-white ${off ? 'opacity-20 !cursor-not-allowed' : 'hover:bg-white/10'}`}>
      <input type="checkbox" className="custom-checkbox" style={off ? { opacity: 1 } : undefined} checked={on} disabled={off} onChange={() => group.onToggle(o.value)} />
      <span className="flex items-center gap-2 min-w-0">
        {o.swatch && <span className={`w-3 h-3 shrink-0 ${o.swatch}`} />}
        <span className="min-w-0 truncate leading-normal">{o.label}</span>
      </span>
    </label>
    )
  })

  // 左欄組名：選中的那組 gray-mid 底（選單本身是 gray-dark；手機面板是 gray-darker，用 gray-dark）；沒選中的 hover＝選中的樣子
  const groupTabs = groups.map(g => (
    <button
      key={g.key}
      type="button"
      aria-pressed={g.key === group.key}
      onClick={() => setActive(g.key)}
      className={`${ROW} gap-2 pl-2 pr-1.5 text-white ${g.key === group.key ? 'bg-gray-mid max-md:bg-gray-dark' : 'hover:bg-gray-mid max-md:hover:bg-gray-dark'}`}
    >
      {g.icon && icon(g.icon, 'text-gray-light')}
      <span className="flex-1">{g.label}</span>
      {g.selected.size > 0 && <span className={`${BADGE} bg-gray-light text-black`}>{g.selected.size}</span>}
    </button>
  ))

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        onKeyDown={mobile ? undefined : onKeyDown}
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`relative ${BTN_TOOL} !px-2 ${open ? '!bg-white !text-black cursor-pointer' : BTN_INVERT} ${className}`}
      >
        {icon('filter_alt')}
        {!open && filtering && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-pink" />}
      </button>
      {mobile && (
        <BottomSheet open={open} onClose={() => { close(); btnRef.current?.focus() }} label={ariaLabel ?? t('Filter', '篩選')}>
          {/* 標題同其他底部面板（ConfirmDialog 的 sheet） */}
          <h2 className="shrink-0 px-4 pt-1 pb-3 text-sm text-white font-normal">{ariaLabel ?? t('Filter', '篩選')}</h2>
          {/* 兩欄時高度固定 5 列半（2026-12-30 Bernard：原本 8 列半，種類只有 4 個、下面空太多）：換組時面板不跳，選項更多的（狀態、月份）切在半列、看得出下面還有。只有一組時勾選框對齊左緣 16px（8＋列自己的 8） */}
          {groups.length > 1 ? (
            <div className="min-h-0 h-60.5 flex px-4 text-sm">
              <div className="w-32 max-[359px]:w-28 shrink-0 flex flex-col gap-1 pr-2 mr-2 max-[359px]:mr-0 border-r border-gray-mid">{groupTabs}</div>
              <div key={group.key} className="flex-1 min-w-0 flex flex-col overflow-y-auto">{options}</div>
            </div>
          ) : (
            <div className="min-h-0 flex flex-col overflow-y-auto px-2 text-sm">{options}</div>
          )}
          <div className="shrink-0 flex items-center justify-between gap-4 p-4">
            <button type="button" onClick={onReset} disabled={!filtering} className={`h-11 pr-3 flex items-center gap-1 text-sm leading-none whitespace-nowrap text-gray-light ${BTN}`}>
              {icon('refresh')}{resetText}
            </button>
            <button type="button" onClick={() => { close(); btnRef.current?.focus() }} className={`h-11 px-6 rounded-full text-sm leading-none whitespace-nowrap bg-white text-black ${BTN}`}>
              {t('Done', '完成')}
            </button>
          </div>
        </BottomSheet>
      )}
      {open && !mobile && createPortal(
        // 外框同 Select filled 的清單：灰底無框（GRAY_POPUP）、16px 圓角、內距 8px、裡面 8px 圓角。
        // 兩欄時 112＋176：375 寬的手機扣掉兩邊 16px 剛好放得下（英文的組名、選項也量過）
        <div
          ref={setMenu}
          style={{ top: pos.top, right: pos.right, transformOrigin: `calc(100% - ${pos.shift}px) 0` }}
          onKeyDown={onKeyDown}
          className={`pop-in fixed z-[10000] flex p-2 ${GRAY_POPUP} text-xs ${groups.length > 1 ? '' : 'w-60'}`}
        >
          {groups.length > 1 && (
            // 列之間 4px（同設備頁的分類膠囊）：選中＋滑過的兩列都是灰底，貼著會黏成一塊（2026-12-18 Bernard）
            <div className="w-28 shrink-0 flex flex-col gap-1 pr-2 mr-2 border-r border-gray-mid">
              {groupTabs}
              <div className="mt-auto">{reset}</div>
            </div>
          )}
          <div style={{ maxHeight: pos.listMax }} className={`flex flex-col min-w-0 overflow-y-auto ${groups.length > 1 ? 'w-44' : 'flex-1'}`}>
            {options}
            {groups.length === 1 && reset}
          </div>
        </div>,
        document.body
      )}
    </>
  )
}

/**
 * 日期選擇（後台篩選用）：觸發框同 Select 觸發鈕外觀＋下拉前台同款月曆（compact 單月，往前不限、往後到本月＋2）。
 * DatePicker＝單日，選到即套用並收起；DateRangePicker＝起／迄兩個框共用一個月曆（先點起日再點迄日，同前台），
 * 選到即套用，「清除」清空、「完成」收起。值用 'YYYY-MM-DD'（區間的空字串＝不限）。
 */
const parseKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const fmtKey = (k: string) => k.replace(/-/g, '/')
const FAR_PAST = new Date(2020, 0, 1) // 篩過去的訂單，不受前台「今天以後」的限制
const popoverCls = `pop-in origin-top absolute left-0 right-0 top-full mt-2 z-20 p-4 ${GRAY_POPUP}`

// 點外面／Esc 收起（Esc 不往外傳，開在對話框裡不會連對話框一起關）
const useCloseOnOutside = (open: boolean, setOpen: (v: boolean) => void, ref: React.RefObject<HTMLElement>) => {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen, ref])
}

const DateTrigger: React.FC<{ value: string; placeholder: string; open: boolean; onClick: () => void; className?: string }> = ({
  value, placeholder, open, onClick, className = ''
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-haspopup="dialog"
    aria-expanded={open}
    className={`group relative inline-flex items-center h-9 pl-3 pr-9 rounded-lg text-xs text-left outline-none cursor-pointer ${
      open ? 'bg-white text-black' : `bg-gray-dark text-white focus-visible:bg-gray-mid ${BTN_INVERT}`
    } ${className}`}
  >
    <span className={value ? 'font-english' : `font-chinese ${open ? '' : 'text-gray-light group-hover:text-black'}`}>{value ? fmtKey(value) : placeholder}</span>
    <span
      className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-70"
      style={{ fontSize: '16px' }}
      aria-hidden="true"
    >date_range</span>
  </button>
)

export const DatePicker: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const exitRef = usePopExit() // 收起時縮回去
  useCloseOnOutside(open, setOpen, ref)
  const d = value ? parseKey(value) : null
  // 兩顆按鈕（同後台工具列：灰底無框；hover 與展開中＝白底黑字）：左＝月曆 icon、右＝日期；點哪顆都開同一個月曆
  const btnCls = `h-9 inline-flex items-center rounded-lg text-xs outline-none cursor-pointer ${
    open ? 'bg-white text-black' : `bg-gray-dark text-white ${BTN_INVERT}`
  }`
  const toggle = () => setOpen(v => !v)
  return (
    <div ref={ref} className="relative flex items-center gap-2">
      <button type="button" onClick={toggle} aria-label="選擇日期" aria-haspopup="dialog" aria-expanded={open} className={`${btnCls} w-9 justify-center`}>
        <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">date_range</span>
      </button>
      <button type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} className={`${btnCls} flex-1 px-3 text-left ${value ? 'font-english' : 'font-chinese'}`}>
        {value ? fmtKey(value) : '選擇日期'}
      </button>
      {open && (
        <div ref={exitRef} role="dialog" className={popoverCls}>
          {/* 起迄傳同一天＝單日選取；月曆在「已有完整區間」時點任一天會回傳新起日，拿它當選到的日期 */}
          <Calendar
            isMobile
            variant="compact"
            startDate={d}
            endDate={d}
            onDateSelect={s => { if (s) { onChange(toDateKey(s)); setOpen(false) } }}
            minSelectableDate={FAR_PAST}
            maxDays={36500}
          />
        </div>
      )}
    </div>
  )
}

export const DateRangePicker: React.FC<{
  from: string
  to: string
  onChange: (r: { from: string; to: string }) => void
}> = ({ from, to, onChange }) => {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const exitRef = usePopExit() // 收起時縮回去
  useCloseOnOutside(open, setOpen, ref)
  const toggle = () => setOpen(v => !v)
  return (
    <div ref={ref} className="relative inline-flex items-center gap-2">
      <DateTrigger value={from} placeholder="開始" open={open} onClick={toggle} className="w-36" />
      <span className="text-gray-mid">–</span>
      <DateTrigger value={to} placeholder="結束" open={open} onClick={toggle} className="w-36" />
      {open && (
        <div ref={exitRef} role="dialog" className={popoverCls}>
          <Calendar
            isMobile
            variant="compact"
            startDate={from ? parseKey(from) : null}
            endDate={to ? parseKey(to) : null}
            onDateSelect={(s, e) => onChange({ from: s ? toDateKey(s) : '', to: e ? toDateKey(e) : '' })}
            minSelectableDate={FAR_PAST}
            maxDays={36500}
          />
          <div className="mt-3 flex justify-end items-center gap-6 text-xs font-chinese">
            <button
              onClick={() => onChange({ from: '', to: '' })}
              className={`text-gray-light ${BTN}`}
            >清除</button>
            <button onClick={() => setOpen(false)} className={`${DIALOG_CTA} bg-white ${BTN}`}>完成</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** 後台圖片只收 JPG／PNG（uploadImage 也擋） */
const IMAGE_ACCEPT = 'image/jpeg,image/png'

/**
 * 可換圖的縮圖：點擊開檔案選擇（原生 label＋file input，鍵盤可聚焦），hover 整張蓋相機 icon。
 * src＝null 表示還沒有圖（新增設備）：畫虛線框 placeholder（上傳 icon＋支援格式）。
 * size＝邊長 px（預設 40，清單用）；caption＝圖下方與圖等寬的灰底按鈕（左相機 icon＋文字，對話框用），點鈕同樣開檔案選擇。
 */
export const ImagePicker: React.FC<{
  src: string | null; alt: string; onPick: (file: File) => void; size?: number; caption?: string
}> = ({ src, alt, onPick, size = 40, caption }) => {
  const big = size > 40
  const radius = big ? 'rounded-xl' : 'rounded-lg'
  return (
    <label
      title={src ? '更換圖片' : '選擇圖片'}
      className="group flex flex-col gap-3 cursor-pointer"
      style={{ width: size }}
    >
      <span className={`relative block ${radius} focus-within:ring-1 focus-within:ring-white`} style={{ height: size }}>
        {src ? (
          <>
            <img src={src} alt={alt} loading="lazy" className={`w-full h-full object-cover ${radius}`} />
            <span className={`absolute inset-0 flex items-center justify-center ${radius} bg-black/80 opacity-0 group-hover:opacity-100`}>
              <span className="material-symbols-outlined text-white" style={{ fontSize: big ? '28px' : '20px' }}>photo_camera</span>
            </span>
          </>
        ) : (
          <span className={`w-full h-full flex flex-col items-center justify-center gap-2 ${radius} border border-dashed border-gray-mid bg-gray-dark text-gray-light group-hover:text-white group-hover:border-white`}>
            <span className="material-symbols-outlined" style={{ fontSize: big ? '28px' : '20px' }}>upload</span>
            {big && <span className="text-2xs font-english">JPG / PNG, 5MB</span>}
          </span>
        )}
      </span>
      {caption && (
        <span className={`${textBtn(false)} w-full justify-center group-hover:bg-white group-hover:text-black`}>
          <span className="material-symbols-outlined opacity-70" style={{ fontSize: '16px' }} aria-hidden="true">photo_camera</span>
          {caption}
        </span>
      )}
      <input
      type="file"
      accept={IMAGE_ACCEPT}
      className="sr-only"
      onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = '' // 清空：同一檔案再選一次也會觸發
        if (file) onPick(file)
      }}
    />
    </label>
  )
}

/**
 * 分頁狀態：resetKey（搜尋／篩選／排序）或每頁筆數變動回第一頁；
 * 資料重新載入不回（操作完留在原頁），筆數變少時夾回最後一頁
 */
export function usePager<T>(rows: T[], resetKey: unknown[]) {
  const [pageSize, setPageSize] = useState(25)
  const [page, setPage] = useState(0)
  useEffect(() => setPage(0), [...resetKey, pageSize])
  const cur = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1))
  return {
    pageRows: rows.slice(cur * pageSize, (cur + 1) * pageSize),
    pager: { total: rows.length, page: cur, pageSize, onPage: setPage, onPageSize: setPageSize }
  }
}

const pagerBtn = `w-9 h-9 flex items-center justify-center rounded-lg text-gray-light ${BTN}`
// 頁碼：hover 直接顯示選中的樣子（灰底白字），不變淡；選中的不加 hover
const pageNum = 'w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer font-english'

/** 分頁列：左＝目前區間與總數、中＝上下頁＋頁碼（最多 5 個，目前頁盡量置中）、右＝每頁筆數；0 筆不顯示 */
export const Pager: React.FC<ReturnType<typeof usePager>['pager']> = ({ total, page, pageSize, onPage, onPageSize }) => {
  if (total === 0) return null
  const pages = Math.ceil(total / pageSize)
  const first = Math.max(0, Math.min(page - 2, pages - 5))
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => first + i)
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] max-md:grid-cols-1 max-md:justify-items-center items-center gap-4 mt-4 text-xs text-gray-light font-chinese">
      <span>
        顯示 <span className="font-english">{page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)}</span>，共{' '}
        <span className="font-english">{total}</span> 筆
      </span>
      <div className="flex items-center gap-1">
        <button onClick={() => onPage(page - 1)} disabled={page === 0} className={pagerBtn} aria-label="上一頁">
          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>chevron_left</span>
        </button>
        {nums.map(n => (
          <button
            key={n}
            onClick={() => onPage(n)}
            aria-current={n === page ? 'page' : undefined}
            className={`${pageNum} ${n === page ? 'text-white bg-gray-dark' : `text-gray-light ${NAV_HOVER}`}`}
          >
            {n + 1}
          </button>
        ))}
        <button onClick={() => onPage(page + 1)} disabled={page + 1 >= pages} className={pagerBtn} aria-label="下一頁">
          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>chevron_right</span>
        </button>
      </div>
      <label className="flex items-center gap-2 justify-self-end max-md:justify-self-center">
        每頁顯示
        <Select value={pageSize} onChange={onPageSize} options={[10, 25, 50, 100].map(n => ({ value: n, label: n }))} className="font-english" />
        筆
      </label>
    </div>
  )
}

/**
 * 載入失敗：顯示原因＋重試。不能讓失敗看起來像「沒有資料」——
 * 值班的人可能以為資料不見而重複新增。
 */
export const LoadError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div className="py-16 flex flex-col items-center gap-4 text-xs font-chinese">
    <p style={{ color: 'var(--color-error)' }}>讀取失敗：{message}</p>
    <button onClick={onRetry} className={actionBtn}>重試</button>
  </div>
)

/** 頁標題（＋選填說明列；children 靠右對齊，如訂單頁的更新時間）。標題列固定 h-9＝工具鈕高度：有鈕沒鈕的頁標題同高（2026-11-02） */
// sticky：內容區（AdminLayout main，自己捲動）捲動時標題固定，位置不跳。
// -mt-10/pt-10 吃掉 main 的上邊距，黑底蓋到視窗頂；mb-8 改 pb-8 讓黑底蓋住下方間距，內容從標題底下捲過去。
// top 必須是 -2.5rem 不是 0：sticky 在有 padding 的捲動容器裡是從 padding 內緣算，top-0 會被往下推 2.5rem、蓋到下方內容
export const PageTitle: React.FC<{ zh: string; desc?: string; children?: React.ReactNode }> = ({ zh, desc, children }) => (
  <div className="sticky -top-10 z-10 -mt-10 pt-10 pb-8 bg-black">
    <div className="h-9 max-md:h-auto max-md:min-h-9 flex max-md:flex-wrap items-center gap-3">
      <h1 className="text-lg text-white mr-auto">{zh}</h1>
      {children}
    </div>
    {desc && <p className="mt-1 text-xs text-gray-light font-chinese">{desc}</p>}
  </div>
)
