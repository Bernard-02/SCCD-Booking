/**
 * 手機明細頁（設備、教室共用，2026-12-29 Bernard）：滿版、從右邊推進來，底下那頁跟著往左退 30%（css/animations.css 的 data-detail）。
 * 由上到下＝返回／ⓘ（數字說明）→ 1:1 圖片 → 分類 chip → 名稱 → 數字各一行；最下面固定＝（數量）、押金＋加入清單。
 * 寬的視窗（平板直放）內容最寬 512 置中。z 1500：在 Header（1000）上、Toast（2000）下。
 * 加入清單後留在這一頁（可能還要再加），整組借、選時段的視窗直接疊在上面。
 * 用法：const detail = useDetailPage()；列上 detail.open(id, 按鈕)；<DetailPage detail={detail} open=… />
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { BTN, CHIP, TAP } from './btn'
import ConfirmDialog from './ConfirmDialog'
import { useEscClose } from '../../hooks/useEscClose'
import { useT } from '../../stores/langStore'
import { slidePage } from '../../utils/pageSlide'

/** 開著哪一列記在瀏覽紀錄的 state：手機的返回手勢／返回鍵收起明細、不會離開這一頁。onDismiss＝明細收起來了；
 *  key＝記在 state 的哪個欄位（同一頁有兩種推進來的頁時要不同：說明頁 InfoPage 用自己的） */
export const useDetailPage = (onDismiss?: (id: string) => void, key = 'item') => {
  const navigate = useNavigate()
  const location = useLocation()
  const openId = (location.state as Record<string, string | undefined> | null)?.[key]
  const lastId = useRef(openId) // 關掉後留著，滑出去的過程內容才不會先消失
  if (openId) lastId.current = openId
  const panelRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (openId) { panelRef.current?.focus({ preventScroll: true }); return }
    opener.current?.focus({ preventScroll: true })
    opener.current = null
    if (lastId.current) onDismiss?.(lastId.current)
  }, [openId])

  return {
    openId,
    lastId: lastId.current,
    panelRef,
    open: (id: string, from: HTMLElement) => {
      opener.current = from
      navigate(location.pathname + location.search, { state: { ...location.state, [key]: id } })
    },
    close: () => {
      if (!openId) return // 正在滑出去，再點一次不要多退一頁
      // 從清單點品項進來的：返回＝整頁退回清單
      if (location.state.cover) slidePage('pop', () => navigate(-1), true)
      else navigate(-1)
    }
  }
}

/** 整頁推進來的外殼（明細、說明頁 InfoPage 共用）：蓋住整個畫面，底下那頁不卸載、選到一半的東西都還在 */
export const SlideOver: React.FC<{ detail: ReturnType<typeof useDetailPage>; open: boolean; label: string; children: React.ReactNode }> = ({ detail, open, label, children }) => {
  // 上面還有彈窗（ⓘ、整組借、選時段）時 Esc 只關那個；剛關掉的會留 0.2 秒播動畫，所以不管哪個先收到都不會連明細一起關
  useEscClose(open, () => { if (!document.querySelector('.dialog-backdrop')) detail.close() })
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-detail', open)
    return () => document.documentElement.removeAttribute('data-detail')
  }, [open])

  return createPortal(
    // visibility 只有關的時候延後（滑出去的過程還看得到）；開的時候要馬上可見，焦點才移得進去
    <div className={`fixed inset-0 z-[1500] overflow-hidden ${open ? '' : 'invisible transition-[visibility] duration-300'}`}>
      <div
        ref={detail.panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`h-full bg-black outline-none transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? '' : 'translate-x-full'}`}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}

interface DetailPageProps {
  detail: ReturnType<typeof useDetailPage>
  open: boolean
  label: string // 讀屏唸的名稱
  /** 沒有資料（還沒開過）時不給 */
  item?: {
    image: string
    chip: string
    title: string
    note?: React.ReactNode
    rows: [label: string, value: React.ReactNode, cls?: string][]
    hint?: React.ReactNode // 加不了的原因：這一頁看不到日期列
    quantity?: React.ReactNode
    price: [label: string, value: string]
    add: React.ButtonHTMLAttributes<HTMLButtonElement>
    addable: boolean
  }
  terms: [term: string, meaning: string][] // ⓘ 的數字說明
  action?: React.ReactNode // ⓘ 右邊（設備的收藏）
}

const DetailPage: React.FC<DetailPageProps> = ({ detail, open, label, item, terms, action }) => {
  const t = useT()
  const [termsOpen, setTermsOpen] = useState(false)
  useEffect(() => { if (!open) setTermsOpen(false) }, [open])

  return (
    <>
      <SlideOver detail={detail} open={open} label={label}>
        {item && (
          <div className="h-full w-full max-w-lg mx-auto flex flex-col text-white">
            {/* 同手機內頁的 Header：上 gutter、icon 24、下 24 */}
            <div className="flex-shrink-0 flex items-center justify-between px-[var(--gutter)] pt-[var(--gutter)] pb-6">
              <button type="button" onClick={() => detail.close()} aria-label={t('Back', '返回')} className={`flex ${TAP} ${BTN}`}>
                <span className="material-symbols-outlined">arrow_back</span>
              </button>
              <div className="flex items-center gap-6">
                <button type="button" onClick={() => setTermsOpen(true)} aria-haspopup="dialog" aria-label={t('What these numbers mean', '數字說明')} className={`flex ${TAP} ${BTN}`}>
                  <span className="material-symbols-outlined">info</span>
                </button>
                {action}
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-[var(--gutter)] pb-4">
              <img src={item.image} alt="" className="w-full aspect-square object-cover rounded-2xl bg-gray-darker" />
              <span className={`${CHIP} mt-6 bg-gray-dark text-gray-light`}>{item.chip}</span>
              <h2 className="mt-3 break-words text-lg font-normal">{item.title}</h2>
              {item.note && <p className="mt-2 text-xs text-gray-light">{item.note}</p>}
              {/* 一行一個：左標題、右數字（靠右對齊） */}
              <dl className="mt-6 space-y-2">
                {item.rows.map(([name, value, cls = '']) => (
                  <div key={name} className="flex items-center justify-between">
                    <dt className="text-sm text-gray-light">{name}</dt>
                    <dd className={`whitespace-nowrap text-lg font-english ${cls}`}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {item.hint}
            <div className="flex-shrink-0 px-[var(--gutter)] pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {item.quantity && (
                <div className="mb-4 flex items-center justify-between text-sm">
                  <span aria-hidden="true">{t('Quantity', '數量')}</span>
                  <div className="flex items-center">{item.quantity}</div>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <div className="shrink-0 whitespace-nowrap">
                  <div className="text-xs leading-none text-gray-light">{item.price[0]}</div>
                  <div className="mt-2 text-lg leading-none font-english">{item.price[1]}</div>
                </div>
                <button
                  type="button"
                  {...item.add}
                  className={`min-w-0 w-44 h-12 rounded-full bg-white text-black text-sm leading-none flex items-center justify-center gap-2 ${item.addable ? BTN : 'opacity-20 cursor-not-allowed'}`}
                >
                  <span className="material-symbols-outlined w-5 shrink-0 overflow-hidden" style={{ fontSize: '20px' }} aria-hidden="true">add_shopping_cart</span>
                  {t('Add', '加入清單')}
                </button>
              </div>
            </div>
          </div>
        )}
      </SlideOver>
      <ConfirmDialog isOpen={termsOpen} sheet title="數字說明" titleEn="What these numbers mean" cancelText="" confirmText="Got it" confirmTextZh="我知道了" onConfirm={() => setTermsOpen(false)} onCancel={() => setTermsOpen(false)}>
        <dl className="space-y-4 text-xs max-md:text-sm">
          {terms.map(([term, meaning]) => (
            <div key={term}>
              <dt className="text-white">{term}</dt>
              <dd className="mt-1 text-gray-light">{meaning}</dd>
            </div>
          ))}
        </dl>
      </ConfirmDialog>
    </>
  )
}

export default DetailPage
