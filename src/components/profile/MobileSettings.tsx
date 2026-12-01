/**
 * 手機「我的」分頁的選單與內頁（2026-11-19；2026-11-20 Bernard 改成選單＋內頁）：手機沒有 Footer 與 Profile 左選單（改底部分頁列 BottomNav），
 * 帳號狀態（ProfilePage）下面是一串選單——個人資料／語言／其他連結點了進內頁，後台（學會成員才有）與登出直接動作。列與列之間不畫線。
 * 內頁放網址（/profile?tab=me&view=info｜lang｜links）：手機的返回鍵回得來，Header 據此換成返回箭頭＋內頁標題（Header 的 ME_VIEWS）；
 * 進內頁同通知頁整頁從右邊推進來（utils/pageSlide）。個人資料的內頁由 ProfilePage 畫，語言、其他連結在這裡。桌機不顯示。
 */

import { BTN } from '@/components/common/btn'
import { useNavigate } from 'react-router-dom'
import { EXTERNAL_LINKS } from '../layouts/Footer'
import { ME_VIEWS } from '../layouts/Header'
import { useLangStore, useT, type Lang } from '../../stores/langStore'
import { slidePage } from '../../utils/pageSlide'

// 一列 44px（觸控目標下限）
const ROW = 'flex items-center gap-3 w-full py-3 text-sm text-left'
const ICON = { fontSize: '20px' }
const MENU_ICONS: Record<string, string> = { info: 'person', lang: 'language', links: 'link' }
// 語言名稱不跟著介面語言翻：各寫各的
const LANGS: [Lang, string, string][] = [['zh', '中文', 'font-chinese'], ['en', 'English', 'font-english']]

interface MobileSettingsProps {
  view: string | null // 目前在哪個內頁（null＝選單）
  hasBackend: boolean // 學會成員才有後台入口
  onBackend: () => void
  onLogout: () => void
}

const MobileSettings = ({ view, hasBackend, onBackend, onLogout }: MobileSettingsProps) => {
  const t = useT()
  const navigate = useNavigate()
  const lang = useLangStore((s) => s.lang)
  const toggleLang = useLangStore((s) => s.toggleLang)

  if (view === 'lang') {
    return (
      <div>
        {LANGS.map(([code, label, font]) => (
          <button key={code} type="button" onClick={() => lang !== code && toggleLang()} aria-pressed={lang === code} className={`${ROW} text-white ${lang === code ? 'cursor-pointer' : BTN}`}>
            <span className={`flex-1 ${font}`}>{label}</span>
            {lang === code && <span className="material-symbols-outlined" style={ICON}>check</span>}
          </button>
        ))}
      </div>
    )
  }

  if (view === 'links') {
    return (
      <div>
        {EXTERNAL_LINKS.map(({ en, zh, icon, href }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={`${ROW} text-white no-underline hover:opacity-50`}>
            <span className="material-symbols-outlined" style={ICON}>{icon}</span>
            <span className="flex-1">{t(en, zh)}</span>
            <span className="material-symbols-outlined text-gray-light" style={{ fontSize: '18px' }}>arrow_outward</span>
          </a>
        ))}
      </div>
    )
  }

  const [, langLabel, langFont] = LANGS.find(l => l[0] === lang)!
  return (
    <div>
      {Object.entries(ME_VIEWS).map(([id, [en, zh]]) => (
        <button key={id} type="button" onClick={() => slidePage('push', () => navigate(`/profile?tab=me&view=${id}`))} className={`${ROW} text-white ${BTN}`}>
          <span className="material-symbols-outlined" style={ICON}>{MENU_ICONS[id]}</span>
          <span className="flex-1">{t(en, zh)}</span>
          {id === 'lang' && <span className={`text-gray-light ${langFont}`}>{langLabel}</span>}
          <span className="material-symbols-outlined text-gray-light" style={ICON}>chevron_right</span>
        </button>
      ))}
      {/* 後台原則上用電腦，手機只有基礎 RWD（不破版），入口照樣給 */}
      {hasBackend && (
        <button type="button" onClick={onBackend} className={`${ROW} text-white ${BTN}`}>
          <span className="material-symbols-outlined" style={ICON}>admin_panel_settings</span>
          <span>{t('Admin', '後台')}</span>
        </button>
      )}
      {/* 危險動作：hover 紅字（同桌機側欄的登出） */}
      <button type="button" onClick={onLogout} className={`${ROW} cursor-pointer text-gray-light hover:text-error`}>
        <span className="material-symbols-outlined" style={ICON}>logout</span>
        <span>{t('Log out', '登出')}</span>
      </button>
    </div>
  )
}

export default MobileSettings
