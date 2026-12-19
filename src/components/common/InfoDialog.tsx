/**
 * InfoDialog 組件：左側分頁、右側內容，不換頁。點右上角 close 或背景 / ESC 皆可關閉。
 * Header 的 Info icon（INFO_TABS：使用教學／系學會／關於）、訂單頁的使用說明（押金與歸還／延期規則，2026-12-18 Bernard）都用這個；
 * 新的「好幾類說明」照這個，傳自己的 tabs。
 */

import React from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import CloseButton from './CloseButton'
import { createPortal } from 'react-dom'
import SectionsContent from './SectionsContent'
import AboutContent from './AboutContent'
import { useT } from '../../stores/langStore'
import { navItemCls } from './navItem'

/** 一個分頁：左邊膠囊的名字（也是右邊的標題）、右邊的內容 */
export interface InfoDialogTab<T extends string = string> { id: T; en: string; zh: string; Content: React.FC }

export type InfoTab = 'guide' | 'sa' | 'about'

/** Header 的 Info */
export const INFO_TABS: InfoDialogTab<InfoTab>[] = [
  { id: 'guide', en: 'User Guide', zh: '使用教學', Content: () => <SectionsContent page="guide" /> },
  { id: 'sa', en: 'Student Association', zh: '系學會', Content: () => <SectionsContent page="sa" /> },
  { id: 'about', en: 'Who Made This', zh: '誰做的系統', Content: AboutContent },
]

interface InfoDialogProps<T extends string> {
  tabs: InfoDialogTab<T>[]
  tab: T | null // null＝關閉
  onTabChange: (tab: T) => void
  onClose: () => void
  /** 跟著內容：高度＝最高的那頁（最高 85dvh）、左欄寬＝最寬的分頁。內容短的用（訂單頁使用說明，2026-12-18 Bernard）；
   *  沒給＝固定 85dvh、左欄至少 200px（Header 的 ⓘ 內容長、一定會捲） */
  fit?: boolean
}

function InfoDialog<T extends string>({ tabs, tab, onTabChange, onClose, fit = false }: InfoDialogProps<T>) {
  const t = useT()
  const isOpen = tab !== null

  useEscClose(isOpen, onClose, true) // Esc 關閉＋鎖背景捲動

  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  const current = tabs.find(t => t.id === tab)!

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onClose}
    >
      {/* 對話框容器：固定高度（fit＝跟著最高的那頁），切分頁時不跳動 */}
      <div
        className={`dialog-box bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl max-w-4xl w-full mx-4 ${fit ? 'max-h-[85dvh]' : 'h-[85dvh]'} flex flex-col md:flex-row relative overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 右上：關閉 X（與右側標題同在距頂 24px；z-20 蓋過 sticky 標題） */}
        <CloseButton onClick={onClose} label={t('Close', '關閉')} className="absolute top-6 right-6 z-20" />

        {/* 左：分頁膠囊（共用 navItemCls，無 icon）；桌機寬度跟最長的分頁走（min 200px，英文 Student Association 較長；fit 不設下限，2026-12-18 Bernard）；手機版分頁橫排在上，右側留位給 X */}
        <div className={`p-6 pr-16 md:pr-6 ${fit ? '' : 'md:min-w-[200px]'} flex-shrink-0 border-b md:border-b-0 md:border-r border-gray-mid`}>
          <nav className="inline-flex md:flex-col gap-1 max-md:flex max-md:overflow-x-auto" role="tablist">
            {tabs.map(item => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === tab}
                onClick={() => onTabChange(item.id)}
                className={`${navItemCls(item.id === tab, false)} whitespace-nowrap shrink-0`}
              >
                {t(item.en, item.zh)}
              </button>
            ))}
          </nav>
        </div>

        {/* 右：標題不動、下面的內容自己捲（2026-12-15 Bernard：捲軸從內容開始，不含標題；原本整欄捲、標題 sticky）。
            標題 h-16（pt-6 與右上關閉 X 同高）；內容 key＝分頁，切換時捲動回頂端，各段 Section 標題以 top-0 黏在內容頂端 */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col" role="tabpanel">
          <h2 className="flex-shrink-0 h-16 pt-6 px-6 text-sm text-white font-normal">
            {t(current.en, current.zh)}
          </h2>
          <div key={tab} className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-6 pt-4 pb-6">
            {fit ? (
              // 每一頁疊在同一格、只顯示選中的：框高＝最高的那頁，切分頁不會忽高忽低
              <div className="grid">
                {tabs.map(x => <div key={x.id} className={`[grid-area:1/1] ${x.id === tab ? '' : 'invisible'}`}><x.Content /></div>)}
              </div>
            ) : <current.Content />}
          </div>
        </div>
      </div>

    </div>,
    document.body
  )
}

export default InfoDialog
