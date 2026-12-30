/**
 * 說明頁（手機，2026-12-29 Bernard：使用教學不要做成彈窗）：桌機的 InfoDialog 在手機改成整頁從右邊推進來（SlideOver，同設備明細），
 * 返回箭頭、標題、分類膠囊固定，下面的內容自己捲。Header 的 ⓘ、訂單頁的使用說明共用。
 * 用法：const info = useDetailPage(undefined, 'info')；info.open(分頁 id, 按鈕)；<InfoPage detail={info} tabs={…} title=… />
 */

import { useEffect, useState } from 'react'
import { BTN, TAP } from './btn'
import { SlideOver, type useDetailPage } from './DetailPage'
import type { InfoDialogTab } from './InfoDialog'
import { navItemCls } from './navItem'
import { useT } from '../../stores/langStore'

const InfoPage = ({ detail, tabs, title }: { detail: ReturnType<typeof useDetailPage>; tabs: InfoDialogTab[]; title: string }) => {
  const t = useT()
  const [tab, setTab] = useState(tabs[0].id)
  useEffect(() => { if (detail.openId) setTab(detail.openId) }, [detail.openId]) // 每次打開從指定的那類開始
  const { Content } = tabs.find(x => x.id === tab) ?? tabs[0]

  return (
    <SlideOver detail={detail} open={!!detail.openId} label={title}>
      {detail.lastId && (
        <div className="h-full flex flex-col text-white">
          {/* 同手機內頁：箭頭一列、標題在下面一列 */}
          <div className="flex-shrink-0 px-[var(--gutter)] pt-[var(--gutter)]">
            <button type="button" onClick={() => detail.close()} aria-label={t('Back', '返回')} className={`flex ${TAP} ${BTN}`}>
              <span className="material-symbols-outlined">arrow_back</span>
            </button>
            <h1 className="mt-6 text-md font-normal">{title}</h1>
          </div>
          {/* 分類膠囊同設備頁手機版的分類：高 36、選中 semibold；不放 icon（2026-12-30 Bernard） */}
          <div role="tablist" className="flex-shrink-0 flex gap-1 overflow-x-auto px-[var(--gutter)] pt-6 pb-4">
            {tabs.map(x => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={x.id === tab}
                onClick={e => { setTab(x.id); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}
                className={`${navItemCls(x.id === tab, false)} relative h-9 whitespace-nowrap shrink-0 after:absolute after:inset-x-0 after:-inset-y-1 ${x.id === tab ? '' : 'max-lg:font-normal'}`}
              >
                {t(x.en, x.zh)}
              </button>
            ))}
          </div>
          {/* key＝分類：切換時捲回頂端。內容元件跟桌機視窗共用、寫 text-xs；整頁讀長文字用 14px，這裡把 text-xs 換成 sm 的大小 */}
          <div key={tab} role="tabpanel" className="[--text-xs:var(--text-sm)] flex-1 min-h-0 overflow-y-auto overscroll-contain px-[var(--gutter)] pb-[max(1rem,env(safe-area-inset-bottom))]">
            <Content />
          </div>
        </div>
      )}
    </SlideOver>
  )
}

export default InfoPage
