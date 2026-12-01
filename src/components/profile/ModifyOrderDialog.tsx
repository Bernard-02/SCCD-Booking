/**
 * 修改訂單品項（學生，order-lifecycle 情境 3）：小量／大量設備單改原單、不另開新單。
 * 取件前可增減、改數量；取件後只能加（已點交的不能減，新增的待學會點交）。
 * 可借數量＝庫存 − 該時段佔用＋本單原有數量；規則最終由 server 端 modify_my_order 把關。
 */

import { BTN } from '@/components/common/btn'
import React, { useEffect, useState } from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import CloseButton from '../common/CloseButton'
import { Select } from '../admin/adminUi'
import { createPortal } from 'react-dom'
import { useEquipmentData, useBundles, useItemName, fetchEquipmentReserved, type ReservedInfo } from '../../services/equipmentService'
import { calcBundles, SHIFT_RE } from '../../utils/bundleUtils'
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
}

interface Props {
  rentalNumber: string
  startDate: string // YYYY-MM-DD
  endDate: string
  isMass: boolean
  picked: boolean      // 已取件（租借中）：只能加
  depositPaid: boolean // 已繳押金：差額由學會現場計算
  lines: ModifyLine[]
  onConfirm: (items: { item_id: string; quantity: number }[]) => Promise<string | null> // 失敗回傳原因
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
  const [reserved, setReserved] = useState<Record<string, ReservedInfo>>({})
  const [rows, setRows] = useState<ModifyLine[]>(lines)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchEquipmentReserved(startDate, endDate).then(setReserved).catch(() => setReserved({}))
  }, [startDate, endDate])

  useEscClose(true, onCancel)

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
  const total = calc.units
  const changed =
    rows.length !== lines.length || rows.some(r => r.quantity !== original(r.id))
  const limitError = !isMass && total > LITTLE_MAX
    ? t(`Light orders allow up to ${LITTLE_MAX} items`, `小量訂單最多 ${LITTLE_MAX} 件`)
    : isMass && total < MASS_MIN ? t(`Mass orders need at least ${MASS_MIN} items`, `大量訂單需滿 ${MASS_MIN} 件`) : null
  const canSave = changed && rows.length > 0 && !limitError && !busy

  const handleSave = async () => {
    if (!canSave) return
    setBusy(true)
    setError(null)
    const err = await onConfirm(rows.map(r => ({ item_id: r.id, quantity: r.quantity })))
    setBusy(false)
    if (err) setError(err)
  }
  useEnterConfirm(true, () => void handleSave(), canSave)

  // 新增選單：上架中、本單還沒有的設備，依固定分類分組。
  // ponytail: 分時段的設備（雷切機）不列——要選哪幾天的哪一班，這裡沒有選時段的視窗；要加就取消重借，常用到再做
  const addable = Object.values(equipmentData).filter(e => !rows.some(r => r.id === e.id) && !SHIFT_RE.test(e.name))
  const groups = [
    ...EQUIPMENT_CATEGORIES.map(c => c.zh),
    ...new Set(addable.map(e => e.category).filter(c => !EQUIPMENT_CATEGORIES.some(k => k.zh === c)))
  ]

  // − ＋ 純文字鈕（無外框，同型錄數量調整）；點擊區保留 28px
  const stepBtn = `relative w-7 h-7 flex items-center justify-center text-sm font-english text-white after:absolute after:-inset-2 ${BTN}` // ::after 撐到 44px 可點範圍
  // 品項表格欄位：設備／可借／數量（表頭與每列共用；可借、數量置中）
  const cols = 'grid grid-cols-[1fr_64px_104px] gap-4 items-center'

  const exitRef = useDialogExit() // 關掉時播反向動畫

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onCancel}
    >
      <div
        className="dialog-box bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl max-w-[640px] w-[90%] mx-4 max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* 標題 */}
        {/* 標題：修改訂單＋單號（單號不另起一行） */}
        <div className="px-6 pt-6 pb-4 border-b border-gray-mid">
          <div className="flex items-start justify-between">
            <h2 className="text-sm text-white">
              <span>{t('Edit Order', '修改訂單')}</span>
              <span className="ml-3 text-gray-light font-english">{rentalNumber}</span>
            </h2>
            <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="-mt-1" />
          </div>
        </div>

        <div className="px-6 py-6 overflow-y-auto">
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

          {/* 品項：表頭寫欄位名稱，下面只放數字 */}
          <div className="flex flex-col">
            <div className={`${cols} pb-2 border-b border-gray-mid text-2xs text-gray-light`}>
              <span>{t('Equipment', '設備')}</span>
              <span className="text-center">{t('Available', '可借')}</span>
              <span className="text-center">{t('Quantity', '數量')}</span>
            </div>
            {rows.map(r => {
              const max = available(r.id)
              const canDec = r.quantity > minQty(r) // 減到 0＝移除（取件後已點交的不可）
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
                  <span className="text-xs text-gray-light font-english text-center">{max}</span>
                  <div className="flex items-center justify-center">
                    <button
                      className={stepBtn}
                      disabled={!canDec}
                      onClick={() => setQty(r.id, r.quantity - 1)}
                      aria-label={t('Decrease', '減少')}
                    >−</button>
                    <span className="w-8 text-center text-xs text-white font-english">{r.quantity}</span>
                    <button
                      className={stepBtn}
                      disabled={r.quantity >= max}
                      onClick={() => setQty(r.id, r.quantity + 1)}
                      aria-label={t('Increase', '增加')}
                    >+</button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* 新增設備：共用 Select（分組＋搜尋，同後台組合「加入設備」）；value 固定空字串，選了就加進品項、選單回到提示 */}
          <Select
            value=""
            placeholder={`＋ ${t('Add equipment', '新增設備')}`}
            searchable
            searchPlaceholder={t('Search', '搜尋')}
            emptyText={t('No matching items', '找不到符合的項目')}
            options={groups.flatMap(g =>
              addable.filter(e => e.category === g).map(e => {
                const n = available(e.id)
                return { value: e.id, label: `${itemName(e.id, e.name)}（${t('available', '可借')} ${n}）`, disabled: n <= 0, group: g }
              })
            )}
            onChange={addItem}
            className="mt-4 w-full"
          />

          {/* 小計 */}
          <div className="mt-6 text-xs flex justify-between">
            <span className={limitError ? 'text-error' : 'text-white'}>
              {t('Total ', '共 ')}<span className="font-english">{total}</span>{t(' items', ' 件')}
              {calc.sets.length > 0 && <>
                {t(' (incl. ', '（含 ')}
                {calc.sets.map((s, i) => <React.Fragment key={s.bundle.id}>{i > 0 && t(', ', '、')}{itemName(s.bundle.id, s.bundle.name)} <span className="font-english">×{s.count}</span></React.Fragment>)}
                {t('; a set counts as 1)', '，整組算 1 件）')}
              </>}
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

          <div className="border-t border-gray-mid my-4"></div>

          <div className="flex justify-end gap-6">
            <button onClick={onCancel} className={`text-gray-light ${BTN}`}>
              <span className="font-english text-xs">
                {t('Cancel', '取消')}
              </span>
            </button>
            <button
              onClick={handleSave}
              disabled={!canSave}
              className={`text-white ${BTN}`}
            >
              <span className="font-english text-xs">
                {t(busy ? 'Saving…' : 'Save', '儲存')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default ModifyOrderDialog
