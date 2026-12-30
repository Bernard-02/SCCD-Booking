/**
 * 修改訂單品項（學生，order-lifecycle 情境 3）：小量／大量設備單改原單、不另開新單。
 * 取件前可增減、改數量；取件後只能加（已點交的不能減，新增的待學會點交）。
 * 可借數量＝庫存 − 該時段佔用＋本單原有數量；規則最終由 server 端 modify_my_order 把關。
 */

import { BTN, DIALOG_CTA, SHEET_BOX, SHEET_CANCEL, SHEET_CTA } from '@/components/common/btn'
import React, { useEffect, useRef, useState } from 'react'
import Collapse from '../common/Collapse'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import CloseButton from '../common/CloseButton'
import { useSheetHandle } from '../common/BottomSheet'
import { Select } from '../admin/adminUi'
import { createPortal } from 'react-dom'
import { useEquipmentStock } from '../../hooks/useEquipmentStock'
import { useEquipmentData, useBundles, useItemName } from '../../services/equipmentService'
import { fetchClosedDates } from '../../services/ordersService'
import { calcBundles, SHIFT_RE, shiftBaseName, type Bundle } from '../../utils/bundleUtils'
import { dayKeysBetween, daysLabel, fromDateKey, shiftClosed, shiftPassed } from '../../utils/timeUtils'
import ShiftDialog, { type Shift, type SlotState } from '../equipment/ShiftDialog'
import { EQUIPMENT_CATEGORIES } from '../../types/equipment'
import { useT } from '../../stores/langStore'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'

/** 目前品項（同設備合併）；held＝已點交數量（取件後的下限，取件前為 0） */
export interface ModifyLine {
  id: string
  name: string
  deposit: number
  quantity: number
  held: number
  days?: string[] | null // 分時段的設備（雷切機）借的日子；其餘 null＝整段
}

interface Props {
  rentalNumber: string
  startDate: string // YYYY-MM-DD
  endDate: string
  isMass: boolean
  picked: boolean      // 已取件（租借中）：只能加
  depositPaid: boolean // 已繳押金：差額由學會現場計算
  lines: ModifyLine[]
  onConfirm: (items: { item_id: string; quantity: number; days?: string[] }[]) => Promise<string | null> // 失敗回傳原因
  onCancel: () => void
}

const LITTLE_MAX = 9
const MASS_MIN = 10

const ModifyOrderDialog: React.FC<Props> = ({
  rentalNumber, startDate, endDate, isMass, picked, depositPaid, lines, onConfirm, onCancel
}) => {
  const t = useT()
  const itemName = useItemName()
  const equipmentData = useEquipmentData()
  const bundles = useBundles()
  const { data: stock, failed: stockFailed, refresh } = useEquipmentStock(startDate, endDate)
  const reserved = stock?.reserved ?? {}
  const daily = stock?.daily
  const [rows, setRows] = useState<ModifyLine[]>(lines)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // ---- 分時段的設備（雷切機）：修改訂單也能加、能改時段（2026-12-04 Bernard；原本不列）----
  // 同設備頁：午班、晚班是兩個設備，選時段的視窗（ShiftDialog）一天一列、一班一格；結果存在品項的 days，server（modify_my_order）再擋一次
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [shiftFor, setShiftFor] = useState<string | null>(null) // 開著選時段視窗的那一對（午班那個的 id）
  useEffect(() => {
    void fetchClosedDates().then(setClosed)
  }, [startDate, endDate])
  const isShift = (id: string) => SHIFT_RE.test(equipmentData[id]?.name ?? '')
  // 午班 id → 那一對（名稱去掉結尾相同的午班＋晚班）
  const shiftPairs = (() => {
    const byBase: Record<string, { noon?: string; evening?: string }> = {}
    for (const e of Object.values(equipmentData)) {
      const m = e.name.match(SHIFT_RE)
      if (m) (byBase[e.name.replace(SHIFT_RE, '')] ??= {})[m[1] === '午班' ? 'noon' : 'evening'] = e.id
    }
    return Object.fromEntries(Object.values(byBase).flatMap(p => (p.noon && p.evening ? [[p.noon, { noon: p.noon, evening: p.evening }]] : [])))
  })() as Record<string, { noon: string; evening: string }>
  const pairOf = (id: string) => Object.values(shiftPairs).find(p => p.noon === id || p.evening === id)
  const orderDays = dayKeysBetween(fromDateKey(startDate), fromDateKey(endDate))
  // 一格（班 × 天）：休息、今天已經結束、被別人借走（逐日佔用要扣掉這張單原本借的，那是自己的）
  const slotState = (id: string, s: Shift, day: string): SlotState => {
    if (shiftClosed(day, s, closed)) return 'closed'
    if (shiftPassed(day, s)) return 'past'
    const own = lines.find(l => l.id === id)
    const ownQty = own && (!own.days || own.days.includes(day)) ? own.quantity : 0
    const used = daily ? (daily[id]?.[day] ?? 0) : (reserved[id]?.reserved ?? 0)
    return (equipmentData[id]?.originalQuantity ?? 0) - used + ownQty > 0 ? 'free' : 'taken'
  }
  // 取件後已點交的時段不能改（server 也擋）
  const shiftLocked = (pair: { noon: string; evening: string }) =>
    picked && [pair.noon, pair.evening].some(id => (rows.find(r => r.id === id)?.held ?? 0) > 0)
  const confirmShift = (sel: Record<Shift, string[]>) => {
    const pair = shiftFor && shiftPairs[shiftFor]
    setShiftFor(null)
    if (!pair) return
    setRows(prev => {
      let next = prev
      for (const [id, days] of [[pair.noon, sel.noon], [pair.evening, sel.evening]] as const) {
        const cur = next.find(r => r.id === id)
        next = days.length === 0 ? next.filter(r => r.id !== id)
          : cur ? next.map(r => (r.id === id ? { ...r, quantity: 1, days } : r))
          : [...next, { id, name: equipmentData[id]?.name ?? '', deposit: equipmentData[id]?.deposit ?? 0, quantity: 1, held: 0, days }]
      }
      return next
    })
  }
  // 拿掉這一對（兩班都拿掉）
  const removeShift = (pair: { noon: string; evening: string }) =>
    setRows(prev => prev.filter(r => r.id !== pair.noon && r.id !== pair.evening))
  // 雷切機那一列的名稱下面：哪一班借哪幾天
  const shiftDaysText = (pair: { noon: string; evening: string }) =>
    ([[pair.noon, t('Noon', '午班')], [pair.evening, t('Evening', '晚班')]] as const)
      .flatMap(([id, label]) => { const d = rows.find(r => r.id === id)?.days; return d?.length ? [`${label} ${daysLabel(d, t(', ', '、'))}`] : [] })
      .join(t('; ', '；'))
  // 雷切機那一列：名稱下面寫哪一班借哪幾天；可借欄空著（一班一台，看格子）；右邊改時段（開視窗）＋拿掉，取件後已點交的鎖住
  const shiftRow = (key: string, name: string, pair: { noon: string; evening: string }) => {
    const locked = shiftLocked(pair)
    const pending = picked && [pair.noon, pair.evening].some(id => { const r = rows.find(x => x.id === id); return r && r.quantity > r.held })
    return (
      <div key={key} className={`${cols} !items-start py-3 border-b border-gray-mid`}>
        <div className="text-xs text-white">
          <div className="min-h-7 flex flex-wrap items-center gap-2">
            {name}
            {pending && <span className="text-yellow">{t('To pick up', '待點交')}</span>}
          </div>
          <div className="text-2xs text-gray-light">{shiftDaysText(pair)}</div>
        </div>
        <span />
        <div className="h-7 flex items-center justify-center gap-3">
          <button type="button" className={stepBtn} disabled={!stock || locked} onClick={() => setShiftFor(pair.noon)} aria-label={t('Change slots', '改時段')} title={t('Change slots', '改時段')}>
            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>edit</span>
          </button>
          <button type="button" className={stepBtn} disabled={!stock || locked || !fits(rows.filter(r => r.id !== pair.noon && r.id !== pair.evening))} onClick={() => removeShift(pair)} aria-label={t('Remove', '移除')} title={t('Remove', '移除')}>✕</button>
        </div>
      </div>
    )
  }

  useEscClose(!shiftFor, onCancel) // 選時段的視窗開著時 Esc 只關那一個

  // 本單原有數量已算在佔用裡，要加回來才是這張單能用的上限
  const original = (id: string) => lines.find(l => l.id === id)?.quantity ?? 0
  const available = (id: string) =>
    Math.max(0, (equipmentData[id]?.originalQuantity ?? 0) - (reserved[id]?.reserved ?? 0) + original(id))
  const minQty = (r: ModifyLine) => (picked ? r.held : 0)

  const setQty = (id: string, q: number) =>
    setRows(prev => (q <= 0 ? prev.filter(r => r.id !== id) : prev.map(r => (r.id === id ? { ...r, quantity: q } : r))))

  const addItem = (id: string) => {
    const eq = equipmentData[id]
    if (!eq) return
    setRows(prev => [...prev, { id, name: eq.name, deposit: eq.deposit, quantity: 1, held: 0 }])
  }

  // 件數與押金套用組合（湊滿一組算 1 件、押金只收一組），同 server 端 modify_my_order
  const calc = calcBundles(rows, bundles)
  // 列表同清單頁（2026-12-04 Bernard）：湊成的組合一列（數量＝組數），湊不成組的才各列一列（數量＝扣掉組合用掉的）
  const rowQty = (id: string) => rows.find(r => r.id === id)?.quantity ?? 0
  const looseQty = (id: string) => calc.left[id] ?? 0
  // 「新增設備」固定在下面，加的那一列可能在畫面外：捲過去（單件接在最後；剛好湊成組合的在最上面）
  const listRef = useRef<HTMLDivElement>(null)
  const rowCount = useRef(rows.length)
  useEffect(() => {
    if (rows.length > rowCount.current) listRef.current?.scrollTo({ top: looseQty(rows[rows.length - 1].id) > 0 ? listRef.current.scrollHeight : 0 })
    rowCount.current = rows.length
  }, [rows.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const rowOf = (id: string) => rows.find(r => r.id === id)
  // 組合有哪些零件：點名稱旁的 chevron 在原地展開（彈窗裡不再開彈窗，2026-12-04 Bernard），預設收著
  const [openSets, setOpenSets] = useState<Set<string>>(new Set())
  const toggleSet = (id: string) => setOpenSets(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })
  // 組合的 − ＋：所有零件一起加減一組的量（減到 0 的零件拿掉）
  const withSet = (list: ModifyLine[], b: Bundle, d: number) => list
    .map(r => { const c = b.items.find(x => x.equipmentId === r.id); return c ? { ...r, quantity: r.quantity + d * c.quantity } : r })
    .filter(r => r.quantity > 0)
  const changeSet = (b: Bundle, d: number) => setRows(prev => withSet(prev, b, d))
  // 某個設備改成 q 件之後的品項（0＝拿掉、還沒有的＝新增）
  const withQty = (id: string, q: number): ModifyLine[] =>
    q <= 0 ? rows.filter(r => r.id !== id)
      : rows.some(r => r.id === id) ? rows.map(r => (r.id === id ? { ...r, quantity: q } : r))
      : [...rows, { id, name: equipmentData[id]?.name ?? '', deposit: equipmentData[id]?.deposit ?? 0, quantity: q, held: 0 }]
  // 件數上下限直接鎖在按鈕上（2026-12-04 Bernard：不能加本身就是提示，不用等超過才跳字）：
  // 小量改了之後會超過 9 件的 ＋、新增選項停用；大量會低於 10 件的 − 停用。看「改了之後」的件數——補上最後一個零件湊成一組時件數反而變少
  // 本來就不合規定的舊單（例：超過 9 件）照樣能往合規的方向改，不會被鎖死
  const fits = (next: ModifyLine[]) => {
    const u = calcBundles(next, bundles).units
    return isMass ? u >= MASS_MIN || u > calc.units : u <= LITTLE_MAX || u < calc.units
  }
  const total = calc.units
  const sameDays = (a?: string[] | null, b?: string[] | null) => (a ?? []).join() === (b ?? []).join()
  const changed =
    rows.length !== lines.length || rows.some(r => r.quantity !== original(r.id) || !sameDays(r.days, lines.find(l => l.id === r.id)?.days))
  const limitError = !isMass && total > LITTLE_MAX
    ? t(`Light orders allow up to ${LITTLE_MAX} items`, `小量訂單最多 ${LITTLE_MAX} 件`)
    : isMass && total < MASS_MIN ? t(`Mass orders need at least ${MASS_MIN} items`, `大量訂單需滿 ${MASS_MIN} 件`) : null
  const canSave = !!stock && changed && rows.length > 0 && !limitError && !busy

  const handleSave = async () => {
    if (!canSave) return
    setBusy(true)
    setError(null)
    const err = await onConfirm(rows.map(r => ({ item_id: r.id, quantity: r.quantity, ...(r.days ? { days: r.days } : {}) })))
    setBusy(false)
    if (err) setError(err)
  }
  useEnterConfirm(!shiftFor, () => void handleSave(), canSave)

  // 新增選單：上架中、本單還沒有的設備，依固定分類分組。
  // 分時段的設備（雷切機）午班＋晚班併成一個選項，選了開選時段的視窗（本單已經有就在那一列改時段，這裡不列）
  const addable = Object.values(equipmentData).filter(e => !rows.some(r => r.id === e.id) && !SHIFT_RE.test(e.name))
  const addableShifts = Object.values(shiftPairs).filter(p => !rows.some(r => r.id === p.noon || r.id === p.evening))
  const groups = [
    ...EQUIPMENT_CATEGORIES.map(c => c.zh),
    ...new Set([...addable.map(e => e.category), ...addableShifts.map(p => equipmentData[p.noon].category)].filter(c => !EQUIPMENT_CATEGORIES.some(k => k.zh === c)))
  ]

  // 新增選單的選項：借完的、加了會超過件數上限的停用；雷切機那一個一格都借不到才停用
  const addOptions = groups.flatMap(g => [
    ...addableShifts.filter(p => equipmentData[p.noon].category === g).map(p => {
      const open = orderDays.some(d => (['noon', 'evening'] as const).some(s => slotState(s === 'noon' ? p.noon : p.evening, s, d) === 'free'))
      return { value: `shift:${p.noon}`, label: shiftBaseName(itemName(p.noon, equipmentData[p.noon].name)), meta: t('Pick slots', '選時段'), disabled: !open || !fits(withQty(p.noon, 1)), group: g }
    }),
    // 可借數量放右邊那一欄、清單頂端寫「可借」（2026-12-04 Bernard：原本寫在名稱後面的括號裡）
    ...addable.filter(e => e.category === g).map(e => {
      const n = available(e.id)
      return { value: e.id, label: itemName(e.id, e.name), meta: n, disabled: n <= 0 || !fits(withQty(e.id, 1)), group: g }
    })
  ])

  // − ＋ 用設備明細頁那組 icon（20px），不要圓框、不用那麼大（2026-12-30 Bernard）
  const stepBtn = `relative w-7 h-7 flex items-center justify-center text-sm font-english text-white after:absolute after:-inset-2 ${BTN}` // ::after 撐到 44px 可點範圍
  // 品項表格欄位：設備／可借／數量（表頭與每列共用；可借、數量置中）
  const cols = 'grid grid-cols-[1fr_64px_104px] gap-4 items-center'

  const { dragStyle, handle } = useSheetHandle(onCancel, 'md:hidden') // 手機＝底部面板（2026-12-30 Bernard）
  const exitRef = useDialogExit() // 關掉時播反向動畫

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 max-md:items-end"
      onClick={onCancel}
    >
      <div
        className={`dialog-box bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl max-w-[640px] w-full mx-4 max-h-[90vh] flex flex-col ${SHEET_BOX}`}
        style={dragStyle}
        onClick={e => e.stopPropagation()}
      >
        {handle}
        {/* 標題：修改訂單＋單號（單號不另起一行）。手機同其他底部面板：左右 16、沒有 X 與橫線 */}
        <div className="px-6 pt-6 pb-4 max-md:px-4 max-md:pt-1 max-md:pb-3 border-b border-gray-mid max-md:border-b-0">
          <div className="flex items-start justify-between">
            <h2 className="text-sm text-white">
              <span>{t('Edit Order', '修改訂單')}</span>
              <span className="ml-3 text-gray-light font-english">{rentalNumber}</span>
            </h2>
            <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="-mt-1 max-md:hidden" />
          </div>
        </div>

        {/* 只有這塊捲；新增設備、件數、錯誤、按鈕固定在下面（2026-12-30 Bernard） */}
        <div ref={listRef} className="px-6 pt-6 max-md:px-4 max-md:pt-0 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain">
          {/* 規則 */}
          <div className="text-white text-xs space-y-1 mb-6">
            {picked ? (
              <>
                <p>{<><span className="font-english">1.</span> {t('Picked-up orders can only add equipment; return anything you don’t need on the due date.', '已取件的訂單只能新增設備；不需要的設備到期一起歸還即可。')}</>}</p>
                <p><span className="font-english">2.</span> {isMass
                  ? t('Pick up the added equipment at the SA within 24 business hours, or it will be canceled automatically (your existing items are not affected).', '新增的設備請於 24 工作時內至系學會點交，逾時自動取消（原有設備不受影響）。')
                  : t('Pick up the added equipment and pay the extra deposit at the SA within 24 business hours, or it will be canceled automatically (your existing items are not affected).', '新增的設備請於 24 工作時內至系學會點交並補繳押金差額，逾時自動取消（原有設備不受影響）。')}</p>
              </>
            ) : (
              <p>{<><span className="font-english">1.</span> {t('Before pickup you can add or remove equipment and change quantities; the latest version counts.', '取件前可增減設備與數量，以最新內容為準。')}</>}</p>
            )}
            <p><span className="font-english">{picked ? 3 : 2}.</span> {isMass
              ? t(<>Mass orders need at least <span className="font-english">{MASS_MIN}</span> items.</>, <>大量訂單需滿 <span className="font-english">{MASS_MIN}</span> 件。</>)
              : t(<>Light orders allow up to <span className="font-english">{LITTLE_MAX}</span> items.</>, <>小量訂單最多 <span className="font-english">{LITTLE_MAX}</span> 件。</>)}</p>
          </div>

          {/* 品項：表頭寫欄位名稱，下面只放數字。最後一列不畫底線（2026-12-13 Bernard：下面緊接著新增設備的框）；
              :not(:first-child)＝一列都沒有時表頭的線照留 */}
          {stockFailed && <p role="alert" className="text-xs text-orange">
            {t('Stock unavailable. Please refresh the page.', '無法讀取庫存，請重新整理頁面。')}
            <button className="ml-2 underline text-white min-h-11" onClick={() => void refresh()}>{t('Retry', '重試')}</button>
          </p>}
          <div className="flex flex-col [&>div:last-child:not(:first-child)]:border-b-0">
            <div className={`${cols} pb-2 border-b border-gray-mid text-2xs text-gray-light`}>
              <span>{t('Equipment', '設備')}</span>
              <span className="text-center">{t('Available', '可借')}</span>
              <span className="text-center">{t('Quantity', '數量')}</span>
            </div>
            {calc.sets.map(({ bundle: b, count }) => {
              // 雷切機兩班都借＝內建的一組：名稱下面寫哪一班借哪幾天，右邊是改時段／拿掉（沒有組數可加減）
              const sp = b.items.every(c => isShift(c.equipmentId)) ? pairOf(b.items[0].equipmentId) : undefined
              if (sp) return shiftRow(b.id, shiftBaseName(itemName(sp.noon, rowOf(sp.noon)?.name ?? '')), sp)
              // 可借＝這張單最多能有幾組（扣掉零件當單件用掉的）；取件後已點交的零件不能少
              const maxSets = Math.min(...b.items.map(c => Math.floor((available(c.equipmentId) - looseQty(c.equipmentId)) / c.quantity)))
              const canDec = b.items.every(c => { const r = rowOf(c.equipmentId); return !r || r.quantity - c.quantity >= minQty(r) }) && fits(withSet(rows, b, -1))
              const canInc = b.items.every(c => rowQty(c.equipmentId) + c.quantity <= available(c.equipmentId)) && fits(withSet(rows, b, 1))
              const pending = picked && b.items.some(c => { const r = rowOf(c.equipmentId); return r && r.quantity > r.held })
              return (
                // 組合那一列靠上對齊：名稱那一行、可借、− ＋ 都是 28px 高（＝− ＋ 鈕），收著時看起來同其他列；
                // 展開零件時列變高，名稱和右邊的數字都不動，零件只在名稱下面長出來（2026-12-04 Bernard：原本 items-center，展開時名稱會往下跑）
                <div key={b.id} className={`${cols} !items-start py-3 border-b border-gray-mid`}>
                  <div className="text-xs text-white">
                    <div className="min-h-7 flex flex-wrap items-center gap-2">
                      {/* 名稱＋組合標籤＋chevron 整個是開關。標籤高度＝這行字（20px）、字小一級，不用全站 28px 的 CHIP（2026-12-04 Bernard） */}
                      <button
                        type="button"
                        onClick={() => toggleSet(b.id)}
                        aria-expanded={openSets.has(b.id)}
                        className={`flex items-center gap-2 text-left ${BTN}`}
                      >
                        {itemName(b.id, b.name)}
                        <span className="inline-flex items-center h-5 px-2 rounded-lg bg-white text-black text-2xs leading-none whitespace-nowrap">{t('Set', '組合')}</span>
                        <span className={`material-symbols-outlined transition-transform duration-300 ${openSets.has(b.id) ? 'rotate-180' : ''}`} style={{ fontSize: '20px' }} aria-hidden="true">expand_more</span>
                      </button>
                      {pending && <span className="text-yellow">{t('Includes items to pick up', '含待點交')}</span>}
                    </div>
                    <Collapse open={openSets.has(b.id)}>
                      <ul className="pt-2 space-y-1 text-2xs text-gray-light">
                        {b.items.map(c => (
                          <li key={c.equipmentId}>
                            {itemName(c.equipmentId, rowOf(c.equipmentId)?.name ?? '')} <span className="font-english">×{c.quantity}</span>
                          </li>
                        ))}
                      </ul>
                    </Collapse>
                  </div>
                  <span className="h-7 flex items-center justify-center text-xs text-gray-light font-english">{stock ? maxSets : '-'}</span>
                  <div className="flex items-center justify-center">
                    <button className={stepBtn} disabled={!stock || !canDec} onClick={() => changeSet(b, -1)} aria-label={t('Decrease', '減少')}><span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">remove</span></button>
                    <span className="w-10 text-center text-xs text-white font-english">{count}</span>
                    <button className={stepBtn} disabled={!stock || !canInc} onClick={() => changeSet(b, 1)} aria-label={t('Increase', '增加')}><span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">add</span></button>
                  </div>
                </div>
              )
            })}
            {rows.filter(r => looseQty(r.id) > 0).map(r => {
              // 雷切機只借一班：名稱照留（午班）／（晚班）
              const sp = isShift(r.id) ? pairOf(r.id) : undefined
              if (sp) return shiftRow(r.id, itemName(r.id, r.name), sp)
              const max = available(r.id) - (r.quantity - looseQty(r.id)) // 扣掉組合用掉的
              const canDec = r.quantity > minQty(r) && fits(withQty(r.id, r.quantity - 1)) // 減到 0＝移除（取件後已點交的不可）
              return (
                <div key={r.id} className={`${cols} py-3 border-b border-gray-mid`}>
                  <span className="text-xs text-white">
                    {itemName(r.id, r.name)}
                    {picked && r.held > 0 && (
                      <span className="text-gray-light ml-2">{t('Picked up', '已取')} <span className="font-english">{r.held}</span></span>
                    )}
                    {picked && r.quantity > r.held && (
                      <span className="ml-2 text-yellow">{t(<>+<span className="font-english">{r.quantity - r.held}</span> to pick up</>, <>新增 <span className="font-english">{r.quantity - r.held}</span> 待點交</>)}</span>
                    )}
                  </span>
                  <span className="text-xs text-gray-light font-english text-center">{stock ? max : '-'}</span>
                  <div className="flex items-center justify-center">
                    <button
                      className={stepBtn}
                      disabled={!stock || !canDec}
                      onClick={() => setQty(r.id, r.quantity - 1)}
                      aria-label={t('Decrease', '減少')}
                    ><span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">remove</span></button>
                    <span className="w-10 text-center text-xs text-white font-english">{looseQty(r.id)}</span>
                    <button
                      className={stepBtn}
                      disabled={!stock || looseQty(r.id) >= max || !fits(withQty(r.id, r.quantity + 1))}
                      onClick={() => setQty(r.id, r.quantity + 1)}
                      aria-label={t('Increase', '增加')}
                    ><span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">add</span></button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="shrink-0 px-6 pt-4 pb-6 max-md:px-4 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* 新增設備：共用 Select（分組＋搜尋，同後台組合「加入設備」）；value 固定空字串，選了就加進品項、選單回到提示 */}
          {/* 一個都加不了（小量滿 9 件、或都借完了）時整個停用、打不開（2026-12-04 Bernard：打開了也加不了，不如不開） */}
          <Select
            value=""
            placeholder={`＋ ${t('Add equipment', '新增設備')}`}
            searchable
            searchPlaceholder={t('Search', '搜尋')}
            columns={[t('Equipment', '設備'), t('Available', '可借')]}
            emptyText={t('No matching items', '找不到符合的項目')}
            options={addOptions}
            disabled={!stock || !addOptions.some(o => !o.disabled)}
            onChange={v => (v.startsWith('shift:') ? setShiftFor(v.slice(6)) : addItem(v))}
            className="w-full max-md:h-11 max-md:text-sm"
          />

          {/* 小計 */}
          <div className="mt-6 max-md:mt-4 text-xs flex justify-between">
            <span className={limitError ? 'text-error' : 'text-white'}>
              {/* 組合在上面已經是一列、一組算 1 件，這裡不再另外說明 */}
              {t('Total ', '共 ')}<span className="font-english">{total}</span>{t(' items', ' 件')}
              {limitError && t(` (${limitError})`, `（${limitError}）`)}
            </span>
            <span className="text-gray-light">
              {depositPaid
                ? t('The SA will work out the deposit difference on site', '押金差額由系學會現場計算')
                : <>{t('Deposit', '押金')} <span className="font-english">NT$ {Math.min(calc.deposit, 5000).toLocaleString()}</span></>}
            </span>
          </div>

          {error && (
            <p className="mt-3 text-2xs text-error">{error}</p>
          )}

          <div className="mt-6 max-md:mt-4 flex justify-end max-md:justify-between items-center gap-6">
            <button onClick={onCancel} className={`text-gray-light ${BTN} ${SHEET_CANCEL}`}>
              <span className="font-english text-xs">
                {t('Cancel', '取消')}
              </span>
            </button>
            <button
              onClick={handleSave}
              disabled={!canSave}
              className={`${DIALOG_CTA} bg-white ${BTN} ${SHEET_CTA}`}
            >
              <span className="font-english text-xs">
                {t(busy ? 'Saving…' : 'Save', '儲存')}
              </span>
            </button>
          </div>
        </div>

        {/* 選時段的視窗（同設備頁）。放在框裡面：點它的時候事件不會冒到外層背景（那裡點了＝關掉修改訂單） */}
        {stock && shiftFor && shiftPairs[shiftFor] && (() => {
          const p = shiftPairs[shiftFor]
          const name = shiftBaseName(itemName(p.noon, equipmentData[p.noon]?.name ?? ''))
          return (
            <ShiftDialog
              title={`${name}：選擇時段`}
              titleEn={`${name}: choose your slots`}
              days={orderDays}
              stateOf={(s, d) => slotState(s === 'noon' ? p.noon : p.evening, s, d)}
              initial={{ noon: rows.find(r => r.id === p.noon)?.days ?? [], evening: rows.find(r => r.id === p.evening)?.days ?? [] }}
              confirmText="OK"
              confirmTextZh="確定"
              onConfirm={confirmShift}
              onCancel={() => setShiftFor(null)}
            />
          )
        })()}
      </div>
    </div>,
    document.body
  )
}

export default ModifyOrderDialog
