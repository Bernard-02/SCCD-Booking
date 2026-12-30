/**
 * 兩選一的膠囊開關（設備頁的 單件｜組合 2026-12-03 Bernard；手機日期列的 小量｜大量、個人｜團體 2026-12-28）：
 * 灰底的全圓膠囊，裡面一顆白色圓鈕滑到選中的那半邊（transform 動畫，非 hover 可以有）；白鈕四周只露 4px 灰邊，兩半同寬（w-16）。
 * 整顆 36px＝工具鈕高（Bernard：不用太大），每半的可點高度用 ::after 撐到 44px。全圓角本身就同心：外 18px − 4px＝裡面 14px。
 * 沒選中的那半 hover＝選中的樣子（白底黑字）。
 */

import React from 'react'
import { BTN_INVERT } from './btn'

interface PillSwitchProps {
  label: string
  options: readonly [React.ReactNode, React.ReactNode]
  /** 選中的是第二個 */
  second: boolean
  onChange: (second: boolean) => void
  className?: string
}

const PillSwitch: React.FC<PillSwitchProps> = ({ label, options, second, onChange, className = '' }) => (
  <div role="radiogroup" aria-label={label} className={`relative flex-shrink-0 self-start grid grid-cols-2 p-1 rounded-full bg-gray-dark ${className}`}>
    <span aria-hidden="true" className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-white transition-transform duration-200 ease-out ${second ? 'translate-x-full' : ''}`} />
    {options.map((text, i) => {
      const on = second === (i === 1)
      return (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => onChange(i === 1)}
          className={`relative w-16 h-7 rounded-full text-sm leading-none whitespace-nowrap after:absolute after:inset-x-0 after:-inset-y-2 ${on ? 'text-black cursor-pointer' : `text-white ${BTN_INVERT}`}`}
        >
          {text}
        </button>
      )
    })}
  </div>
)

export default PillSwitch
