/**
 * React 應用入口
 */

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'

// 字型自架（原本 Google Fonts，慢網載不到）：各自依 unicode-range 拆小檔，瀏覽器只抓用到的
import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/noto-sans-tc/400.css'
import '@fontsource/noto-sans-tc/600.css'

// Tailwind CSS (包含在 index.css 中)
import './index.css'

// 引入所有原有的 CSS 文件
import '../css/common.css'
import '../css/animations.css'
import '../css/booking.css'
import '../css/numbered-area.css'
import '../css/scrollbar.css'

// 圖片不給存（2026-12-18 Bernard）：在圖片上按右鍵不跳選單（沒有「另存圖片」）、也不能拖到桌面（Firefox 不認 CSS 的 user-drag，這裡一起擋）。
// 其他地方的右鍵照常；手機長按在 css/common.css 擋
const onImage = (e: Event) => { if (e.target instanceof HTMLImageElement) e.preventDefault() }
document.addEventListener('contextmenu', onImage)
document.addEventListener('dragstart', onImage)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
