/**
 * vitest 共用設定
 * 彈窗卸載時 useDialogExit 會在 body 留一份複製品播關的動畫（0.2 秒後才移除）；
 * 測試之間清掉，不然下一個測試會同時找到兩份（例：兩個「確認」鈕）
 */

import { afterEach } from 'vitest'

afterEach(() => {
  document.querySelectorAll('.dialog-closing').forEach(n => n.remove())
})
