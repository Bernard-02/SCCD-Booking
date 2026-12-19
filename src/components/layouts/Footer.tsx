/**
 * Footer 組件
 * 桌機：左 Profile icon＋學號姓名（登出在 Profile 頁側欄底部）、中 Copyright（Easter Egg）、右 語言切換＋link icon（工作室／攝影棚／官網）
 * 手機（md 以下，2026-11-19）：整個換成底部分頁列 BottomNav；語言與外部連結在「我的」分頁（MobileSettings）
 */

import { BTN, TAP } from '@/components/common/btn'
import React, { useState, useRef, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useIsMobile } from '../../hooks/useIsMobile'
import { usePopExit } from '../../hooks/useDialogExit'
import { useLangStore, useT } from '../../stores/langStore'
import BottomNav from './BottomNav'

export const EXTERNAL_LINKS = [
  { en: 'Studio', zh: '工作室', icon: 'desk', href: 'https://drive.google.com/drive/folders/1LimCk34X8UdWWo4hQx4a3AWDxrfX8bdL?usp=drive_link' },
  { en: 'Film Studio', zh: '專業攝影棚', icon: 'photo_camera', href: 'https://drive.google.com/drive/folders/1z6eI-UGdBTNubM7bjw-0Erf4puDikobK?usp=drive_link' },
  { en: 'To SCCD', zh: '官網', icon: 'school', href: 'https://sccd.usc.edu.tw/' },
]

const Footer: React.FC = () => {
  const { currentUser } = useAuth()
  const t = useT()
  const { pathname } = useLocation()
  const isMobile = useIsMobile()
  const toggleLang = useLangStore((s) => s.toggleLang)
  const [linksMenuOpen, setLinksMenuOpen] = useState(false)
  const linksExit = usePopExit() // 連結選單收起時縮回去
  const [isHovering, setIsHovering] = useState(false)
  const [easterEggText, setEasterEggText] = useState('')
  const [showEasterEgg, setShowEasterEgg] = useState(false)
  const animationIntervalRef = useRef<NodeJS.Timeout | null>(null)
  const isAnimatingRef = useRef(false)

  // 彩蛋絕對定位疊在原文上：原文要比彩蛋長，否則會蓋到旁邊的 To SCCD
  const originalText = 'Copyright © SCCDSA All rights reserved.'
  const targetText = 'SHIH CHIEN COMMUNICATIONS DESIGN'
  const maxLength = Math.min(originalText.length, targetText.length)
  const truncatedTarget = targetText.substring(0, maxLength)

  const randomChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%&*?~+=_|\\/<>[]{}'

  const getRandomChar = () => randomChars[Math.floor(Math.random() * randomChars.length)]

  const generateRandomString = (length: number) =>
    Array.from({ length }, getRandomChar).join('')

  const animateToTarget = () => {
    if (isAnimatingRef.current) return
    isAnimatingRef.current = true

    let currentStep = 0
    const totalSteps = Math.ceil(2000 / 50)
    const charsToReveal = Math.ceil(maxLength / totalSteps * 4)

    setEasterEggText(generateRandomString(maxLength))
    setShowEasterEgg(true)

    animationIntervalRef.current = setInterval(() => {
      if (!isHovering) {
        if (animationIntervalRef.current) clearInterval(animationIntervalRef.current)
        isAnimatingRef.current = false
        return
      }

      currentStep++
      const revealedChars = Math.min(Math.floor(currentStep * charsToReveal), maxLength)

      let displayText = ''
      for (let i = 0; i < maxLength; i++) {
        if (i < revealedChars) {
          displayText += truncatedTarget[i] || ' '
        } else {
          displayText += getRandomChar()
        }
      }

      setEasterEggText(displayText)

      if (revealedChars >= maxLength) {
        if (animationIntervalRef.current) clearInterval(animationIntervalRef.current)
        isAnimatingRef.current = false
        setEasterEggText(truncatedTarget)
      }
    }, 50)
  }

  const animateToOriginal = () => {
    if (animationIntervalRef.current) {
      clearInterval(animationIntervalRef.current)
    }

    isAnimatingRef.current = true
    let currentStep = 0
    const totalSteps = Math.ceil(300 / 30)

    animationIntervalRef.current = setInterval(() => {
      currentStep++
      const progress = currentStep / totalSteps

      if (progress >= 1) {
        if (animationIntervalRef.current) clearInterval(animationIntervalRef.current)
        setShowEasterEgg(false)
        isAnimatingRef.current = false
        return
      }

      let displayText = ''
      for (let i = 0; i < maxLength; i++) {
        if (Math.random() < progress * 0.8) {
          displayText += getRandomChar()
        } else {
          displayText += easterEggText[i] || getRandomChar()
        }
      }
      setEasterEggText(displayText)
    }, 30)
  }

  useEffect(() => {
    if (isHovering) {
      animateToTarget()
    } else {
      animateToOriginal()
    }

    return () => {
      if (animationIntervalRef.current) {
        clearInterval(animationIntervalRef.current)
      }
    }
  }, [isHovering])

  // 點選單外關閉
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('.links-dropdown-container')) setLinksMenuOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // 只掛一份：BottomNav 自己讀購物車，不用 CSS 藏
  if (isMobile) return <BottomNav />

  return (
    <footer className="bg-transparent pt-6 pb-[var(--gutter)]">
      <div className="container">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end">
          {/* 左：Profile（登出放在 Profile 頁側欄底部，就在這個頭像上方） */}
          <div className="justify-self-start">
            <Link
              to="/profile"
              className={`flex items-center gap-2 text-white ${TAP} ${pathname.startsWith('/profile') ? '' : 'hover:opacity-50'}`}
              aria-label={t('Profile', '我的')}
            >
              <span className="material-symbols-outlined">account_circle</span>
              {currentUser && <span className="text-xs"><span className="font-english">{currentUser.studentId}</span> {currentUser.name}</span>}
            </Link>
          </div>

          {/* 中：Copyright（hover 彩蛋） */}
          <div
            className="relative font-english font-bold text-white text-center text-sm"
            onMouseEnter={() => setIsHovering(true)}
            onMouseLeave={() => setIsHovering(false)}
          >
            <p>
              <span style={{ opacity: showEasterEgg ? 0 : 1 }}>
                <span className="font-english uppercase">Copyright © SCCDSA</span>
                <span className="font-english"> All rights reserved.</span>
              </span>
              <span className="absolute inset-0 whitespace-nowrap" style={{ opacity: showEasterEgg ? 1 : 0 }}>
                {easterEggText}
              </span>
            </p>
          </div>

          {/* 右：語言切換＋外部連結（往上開）。語言直接寫字、寫的是點了會切過去的那個（中文介面寫 EN），2026-11-29 Bernard 從地球 icon 改 */}
          <div className="links-dropdown-container relative justify-self-end flex items-center gap-6">
            <button
              type="button"
              onClick={toggleLang}
              className={`flex items-center text-white text-sm ${TAP} ${BTN}`}
              aria-label={t('切換為中文', 'Switch to English')}
            >
              {t(<span className="font-chinese">中文</span>, <span className="font-english">EN</span>)}
            </button>
            <button
              type="button"
              onClick={() => setLinksMenuOpen(!linksMenuOpen)}
              className={`flex items-center text-white ${TAP} ${linksMenuOpen ? 'cursor-pointer' : BTN}`}
              aria-label="Links"
              aria-expanded={linksMenuOpen}
            >
              <span className="material-symbols-outlined text-md">link</span>
            </button>

            {/* 一個框裝三行連結，樣子同下拉選單（adminUi 的 Select：gray-darker 底、1.5px 框、16px 圓角、p-2；選項 8px 圓角、hover white/10；2026-12-04 Bernard，原本三張各自有框的卡片）。
                選項兩邊都是 icon，左右各 8px；固定 36px 高（同 Select 的選項）＋leading-none，用字本身置中 */}
            {linksMenuOpen && (
              <div ref={linksExit} className="pop-in origin-bottom-right absolute bottom-full right-0 mb-4 min-w-[240px] p-2 bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl" style={{ zIndex: 1000 }}>
                {EXTERNAL_LINKS.map(({ en, zh, icon, href }) => (
                  <a
                    key={href}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setLinksMenuOpen(false)}
                    className="flex items-center gap-3 h-9 px-2 rounded-lg text-white text-sm leading-none hover:bg-white/10 whitespace-nowrap no-underline"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{icon}</span>
                    <span className="flex-1">{t(en, zh)}</span>
                    <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>arrow_outward</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </footer>
  )
}

export default Footer
