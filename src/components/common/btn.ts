/**
 * 按鈕狀態共用 class。總原則（2026-11-10）：hover＝它的 active 狀態（灰底鈕 BTN_INVERT、線框 BTN_OUTLINE、選單 navItemCls）；
 * BTN 的 hover 整顆 50% 只給本身沒有 active 狀態的鈕（CTA、純 icon 鈕）。停用一律整顆 20%（從 100% 調，不分字色底色）；
 * 不加 transition（CLAUDE.md）。hover 用 enabled: 所以停用時不作用；<a> 沒有 :enabled，連結直接寫 hover:opacity-50。
 * aria-disabled（仍可點、點了跳提示）的鈕沒有 :disabled，自己寫 'opacity-20 cursor-not-allowed'（見 EquipmentGrid 加入清單）。
 */
export const BTN = 'cursor-pointer enabled:hover:opacity-50 disabled:cursor-not-allowed disabled:opacity-20'
/** 圖例兼狀態篩選（設備／空間頁左下角的全時段／不可借用／部分時段）：選中白字；沒選中灰字、hover＝選中的白字
 *  （hover＝它的 active 狀態，2026-12-03 Bernard；原本是 BTN 的整顆 50%）。字色寫在按鈕上，裡面的字繼承。 */
export const legendFilterCls = (on: boolean) => `flex items-center gap-2 cursor-pointer text-xs ${on ? 'text-white' : 'text-gray-light hover:text-white'}`
/** icon 鈕的觸控面積：24px icon 撐到 44px、負邊距抵銷，版面不變（CLAUDE.md RWD 標準：可點目標最小 44×44）。 */
export const TAP = 'p-2.5 -m-2.5'
/** 灰底鈕（工具鈕、filled 下拉、日期鈕、分頁膠囊，2026-11-09 定）：hover 直接顯示 active 的樣子＝白底黑字；只有沒有 active 狀態的 CTA 才用 BTN 的 50%。
 *  停用同 BTN 20%。span／label 沒有 :enabled，自己寫 group-hover:bg-white group-hover:text-black。 */
export const BTN_INVERT = 'cursor-pointer enabled:hover:bg-white enabled:hover:text-black disabled:cursor-not-allowed disabled:opacity-20'
/** 線框鈕（2026-11-02 定）：白線白字，hover 反白＝白底黑字（借「選中」的白底黑字語彙，所以只給動作型——點交／延期／新增／− ＋；
 *  toggle 的白底已代表選中，不用這個）；整顆變淡會像快停用。停用同 BTN 20%。<a> 沒有 :enabled，連結自己寫 hover:bg-white hover:text-black。 */
export const BTN_OUTLINE = `border border-white text-white ${BTN_INVERT}`
/** 工具鈕（全選／清除／選取這類 icon＋文字的操作鈕，2026-10-31 定灰底 chip，底色 gray-dark）：接 BTN_INVERT 用；沒 icon 時另加 !pl-3。 */
export const BTN_TOOL = 'h-9 pl-2 pr-3 rounded-lg bg-gray-dark flex items-center gap-1 text-sm font-normal leading-none whitespace-nowrap text-white'
/** 彈窗右下的主要鈕（確認／儲存／送出，2026-12-07 Bernard 全站統一）：實心 36px，白底黑字；危險動作（刪除、取消訂單）error 底黑字（有色底一律黑字）。
 *  底色各處自己給，後面接 BTN（hover 50%、停用 20%）。取消照舊灰字、沒有底；按鈕上面不畫橫線，離內容與彈窗底邊各 24px（＝左右內距）。 */
export const DIALOG_CTA = 'h-9 px-4 rounded-lg text-black leading-none'
/** 彈窗的按鈕在手機（md 以下）上下排（2026-12-30 Bernard）：DIALOG_STACK 接在按鈕列（主要鈕在上、取消在最下面），
 *  DIALOG_STACK_BTN 接在每顆按鈕（整條寬、44px 高、字 14 的膠囊）。桌機照舊靠右一排 */
export const DIALOG_STACK = 'max-md:flex-col-reverse max-md:items-stretch max-md:gap-2'
export const DIALOG_STACK_BTN = 'max-md:h-11 max-md:w-full max-md:rounded-full max-md:[&>span]:text-sm'
/** 手機（md 以下）改成底部面板的彈窗（編輯日期、延期、借用資訊，2026-12-29 Bernard）：框接 SHEET_BOX＋useSheetHandle 的把手，
 *  底部一排＝左 SHEET_CANCEL、右 SHEET_CTA（44px 膠囊），按鈕列加 max-md:justify-between。桌機照舊置中 */
export const SHEET_BOX = 'dialog-sheet max-md:w-full max-md:mx-0 max-md:max-w-lg max-md:max-h-[calc(100dvh-3rem)] max-md:border-0 max-md:rounded-b-none'
export const SHEET_CANCEL = 'max-md:h-11 max-md:min-w-11 max-md:text-left max-md:[&>span]:text-sm'
export const SHEET_CTA = 'max-md:h-11 max-md:px-6 max-md:rounded-full max-md:[&>span]:text-sm'
/** 數量的 − ＋：20px icon、沒有框，桌機手機同（2026-12-30 Bernard），點擊範圍撐到 44px。設備表格與明細、清單、整組借的組數共用，裡面放 StepIcon；後面接 text-white 與 BTN */
export const STEP_BOX = 'relative w-5 h-7 shrink-0 flex items-center justify-center after:absolute after:-inset-x-3 after:-inset-y-2'
/** chip／標籤共用 class（2026-11-01 收斂，前後台同）：28px 高、14px 字（手機 12px）、左右 12px、圓角 8px（CLAUDE.md 圓角三級）。
 *  2026-12-03 Bernard 從 24px 高／12px 字（手機 11）放大：中文 12px 在黑底上太小；28px＝旁邊小按鈕（清單的資訊已填／新增）的高度，一列對齊。
 *  底色與字色各處自己給（有色底黑字、gray-dark 底白字）；前面有 icon 的加 `!pl-2 gap-1`（icon 側少 4px）。
 *  leading-none：拿掉行高、用字本身置中（2026-11-30 Bernard）。2026-12-03 量過：中文字的墨跡高度是奇數（桌機約 13px、手機約 11px），放在 28px 裡一定差 1px；
 *  不補時偏上 1px（DPR 1.5 剛好置中），補 pt-px 只是改成偏下，所以不補。
 *  字只能落在整數裝置像素上，依 chip 在畫面上的位置還會差 1 個裝置像素（改字級或字型要重量，量法見 2026-11-30） */
/** 數字徽章（分頁上的計數、購物車數量、未讀數；2026-12-01 Bernard 統一成後台這款）：20px 高、圓角 8px、純色底，不疊透明度。
 *  leading-none 後數字偏上（量過：桌機 12px 偏 0.5、手機 11px 偏 1），上方補 1px／手機 2px 拉回中間。
 *  底色字色各處自己給：灰鈕上的＝gray-mid 白字（選中／hover 時 gray-light 黑字）、黑底上的＝gray-dark、購物車＝白底黑字、未讀＝粉底黑字。 */
export const BADGE = 'inline-flex items-center justify-center min-w-5 h-5 px-1.5 pt-px max-md:pt-0.5 rounded-lg text-2xs font-english font-normal leading-none'
export const CHIP = 'inline-flex items-center align-middle h-7 px-3 rounded-lg text-xs leading-none whitespace-nowrap'
/** 小 chip（高 20、text-2xs）：一行小字旁邊的狀態標籤（現況的借出中／已預約／逾期），28px 的 CHIP 在那裡太大（2026-12-15 Bernard）。同修改訂單的「組合」標籤。手機 11px 的字偏上，上方補 1px：(20−1−11)÷2＋1＝5，字剛好落在整數像素、不同螢幕縮放都一樣（補 0 或 2 會落在半像素，有的偏高有的偏低，2026-12-30） */
export const CHIP_SM = 'inline-flex items-center h-5 px-2 max-md:pt-px rounded-lg text-2xs leading-none whitespace-nowrap'
/** ⓘ 說明框（滑過出現的 tooltip）：從 ⓘ 那一點放大淡入、離開時縮回去（2026-12-14 Bernard，原本直接貼出來；同 Material tooltip 的 80%＋淡入）。
 *  TIP 一直掛著，起點各處自己給 origin-*（指向 ⓘ：在 ⓘ 上面置中＝origin-bottom，往下開靠右＝origin-top-right）；
 *  TIP_HIDDEN＝藏著、滑過外層 group 出現，觸控點開時拿掉它。系統設定減少動態時直接出現。 */
export const TIP = 'transition-[opacity,scale,visibility] duration-150 ease-out motion-reduce:transition-none'
export const TIP_HIDDEN = 'invisible opacity-0 scale-80 group-hover:visible group-hover:opacity-100 group-hover:scale-100'
