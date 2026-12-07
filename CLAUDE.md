# SCCD Booking

實踐大學 SCCD（實踐媒體傳達設計系）設備與空間租借系統。學生可預約設備、教室、以及 A5F 編號區域空間。使用者介面為繁體中文。

## Stack

- **React 18** + TypeScript (strict mode) + Vite 5
- **React Router v7** — SPA 路由
- **Zustand** — 收藏（bookmark）狀態、介面語言（`stores/langStore.ts`）
- **Tailwind CSS v4** (`@tailwindcss/vite`) 共存於舊的 `css/*.css` 檔案
- **動畫**：原生 CSS（transition、`@keyframes`，共用的在 `css/animations.css`），不裝動畫庫（2026-11-06 定；gsap 從沒被 import 過，已移除）
- **其他**：jspdf、html2canvas（Profile 收據用，按下去才動態載入：`utils/pdf.ts`）

## 目錄結構

```
src/
  App.tsx                       # 路由配置
  main.tsx                      # 入口，全量載入舊 css/*.css
  pages/                        # 各個頁面（前台 Equipment／Space／RentalList…、後台 Admin*Page）
  components/
    layouts/                    # Header、Footer、BottomNav（手機底部分頁列）、MainLayout
    equipment/                  # EquipmentGrid（清單＋明細面板）、EquipmentStatus（現況）、ShiftDialog（雷切機選時段）
    cart/                       # CartList、DateEditDialog
    common/                     # Toast、ConfirmDialog、BookingDetailsDialog
    space/                      # ClassroomList、SpaceAreaMap
    profile/                    # ExtendDialog、ChangePickupDialog（公休改取件日）
    admin/                      # 後台共用 UI 語彙（adminUi）、OrderActionDialog、MfaGate（2FA 關卡）
  contexts/                     # AuthContext、DateSelectionContext
  hooks/                        # useCart、useConfirmDialog、useOrderSubmission、useCartValidation、useEnterConfirm（對話框 Enter＝確認）
  stores/bookmarkStore.ts       # Zustand 收藏 store
  stores/langStore.ts           # 前台中／EN 切換（useT），後台只有中文
  services/                     # Supabase 存取層（supabase client、auth、orders、equipment、space、admin…）
  utils/                        # authTypes、authStorage、storageKeys、timeUtils、gradeUtils
  data/contactInfo.ts           # 系學會聯絡資訊的項目與順序（文字從 site_content 讀）
  data/siteContent.ts           # 後台可改的欄位型文字＋內建預設（關於／聯絡方式／延期規則）
  data/siteSections.ts          # 段落型說明頁（使用教學／系學會）的內建段落與積木種類；後台拖曳排序、滑入面板編輯
  types/equipment.ts
css/                            # 舊的樣式，由 main.tsx 全量 import
public/                         # 靜態資源（Area SVG 區域圖、Images、Icons）
api/keepalive.js                # Vercel Cron 每天戳一下 Supabase（免費方案 7 天沒人用會暫停；vercel.json 的 crons，SPA rewrite 排除 /api）
supabase/                       # 資料庫 SQL（schema、RPC、pg_cron、各次變更；在 Supabase SQL Editor 執行）
docs/rental-rules.md            # 租借規則單一事實來源（改租借邏輯前必讀）
docs/roadmap.md                 # 完成路線圖（階段 1-6 與任務清單）
docs/supabase-backend-plan.md   # 後端定案與接線規劃（Supabase）
docs/sa-discussion.md           # 待與系學會討論的規則（開會用，決議後回寫 rental-rules）
docs/google-login-setup.md      # 學校 Google 登入的 Google Cloud／Supabase 一次性設定步驟
docs/drive-upload-setup.md      # 大量訂單核對單存學會 Drive 的 Apps Script 部署步驟
docs/bookmark-system.md         # 收藏系統設計文檔
```

## 常用指令

```bash
npm run dev        # Vite dev server，port 3000，自動開瀏覽器
npm run build      # tsc 型別檢查 + vite build → dist/
npm run preview    # 預覽 production build
npx tsc --noEmit   # 僅型別檢查，不產生檔案
npm test           # vitest 單元測試（timeUtils／gradeUtils／useCart／useCartValidation）
```

## 遷移背景

原本是純 HTML/JS 靜態站（根目錄 `*.html`＋`js/*.js`），已全部遷移成 React SPA 並刪除舊檔。
入口 `index.html` → `src/main.tsx` → `App.tsx`；`vite.config.ts` 的 `appType: 'spa'` 讓 `/space` 等路徑 fallback 到 `index.html`。
遷移前備份（`legacy/`、`old-html-backup/`）2026-10-27 已刪，舊站原貌在 commit `3e86295`。

## 認證流程

- **登入狀態**：`localStorage.sccd_login_data`（記住我）或 `sessionStorage.sccd_login_data`（僅此次）；
  Supabase 憑證（`sb-*`）也跟著放同一邊（`services/supabase.ts` 自訂 storage＋`persistAuth`），沒勾記住我關分頁即真的登出。
  裡面的學生資料是登入當下的快照：開 app 時背景重讀一次（`authService.fetchMyProfile`），自己改了資料（手機）用 `AuthContext.updateUser` 寫回去，不要另存一份 state（2026-11-14）。
  **Google 登入不記住**（2026-11-21 Bernard 改，原本一律記住）：每次開站自己按一下 Google 鈕——開站自動跳進去他覺得怪，按一下也很快。
  登入只存在那個分頁（sessionStorage）：關掉分頁就登出，重新整理、同一個分頁裡換頁不會。之前記在 localStorage 的 Google 登入由 `authStorage.isLoginExpired` 當作過期清掉。
  學號密碼登入也一樣不記住（2026-12-04 Bernard 拿掉「記住我」）；之前記在 localStorage 的登入（Google、學號密碼）一律由 `isLoginExpired` 當作過期清掉
- **學號密碼帳號也要先登記**（2026-12-03，`supabase/password-signup-guard.sql`，Bernard 2026-12-03 已貼；擋下沒登記的註冊這件事還沒實測）：Supabase 開放註冊不能關（Google 第一次登入靠它建帳號），
  所以在 `auth.users` 加 before insert trigger：不是 Google 建的帳號，學校信箱一律擋、Email 要在 `login_allowlist` 登記過。測試帳號 `sccdtest`（大三，學號密碼登入，原學號 TEST01）是貼之前建的
- **過期**：閒置效期 30 天——每次開 app 把 `loginTime` 續成現在，`loginTime + expiresIn < now` 才過期，過期連 Supabase 一起登出；
  app 資料在但 Supabase 憑證已沒了也視為登出。**admin 例外**（2026-11-06，後台在學會共用電腦上用）：登入起算固定 12 小時、不續期，分頁開著也會到期
  （`authStorage.isLoginExpired`＋`AdminLayout` 每分鐘檢查，導回 `/?expired=1` 顯示提示）；真正的防線在 `user_role()`（`supabase/admin-session-limit.sql`，看 `auth.sessions.created_at`）。
  **後台 2FA**（2026-11-07 先關閉：`AdminRoute` 的 `MFA_ENABLED`＋`supabase/admin-session-limit.sql` 的 aal 那行，上線前決定要不要開回來，見 roadmap）：帳密或 Google 登入後由 `AdminRoute` 的 `components/admin/MfaGate` 接手（Supabase TOTP，免費；第一次顯示 QR 綁定，之後輸入 6 位數驗證碼），`user_role()` 要求 JWT `aal2`，只過第一步拿不到後台權限。
  **後台分權**（2026-11-08）：最高權限＝`role=admin`（`sccdsa`），整個後台；學會成員＝會員管理標「系學會」（`staff_members`，`students.role` 仍是 student，借東西的規則照舊）用自己的帳號，只能用側欄「值班」（訂單、A5F 編號區、通知），不限同時登入的裝置數。
  判斷都在 `supabase/operator-access.sql`：`backend_access()`（admin／operator／expired／none，學會成員同樣登入滿 12 小時失效）、值班 RPC 開頭的 `operator_handler`（學會成員的經手人強制記本人）、值班頁讀資料走 `operator_*` RPC。**不要為了值班頁開 `orders`／`students` 的 RLS**：`fetchMyOrders` 靠 RLS 篩，開了學會成員自己的訂單頁會撈到所有人的單。前端 `AdminRoute`（`AdminOnly` 包營業時間、文字內容）與 `AdminLayout` 依 `role` 隱藏，學會成員從 Profile 左選單「後台」進來（手機在「我的」分頁最下面）。
  **學會成員看得到設備／空間／會員管理但不能改**（2026-11-14，側欄「查看」）：各頁用 `canEdit`（role=admin）藏掉新增、選取、開關、修改；會員資料走 `operator_members` RPC（`supabase/sa-feedback-2026-11.sql`），寫入照舊只有 admin 的 RLS。
  登出用 `scope: 'local'` 只登出這台。後台帳號改用學會 Gmail 登入、換屆交接見 `docs/google-login-setup.md`
- **登入實作**（2026-10-24 改學校 Google 帳號）：登入頁的 Google 鈕是 Google 自己畫的（`authService.renderGoogleButton`，2026-11-10 改，樣式只能用 Google 給的選項）→
  選完帳號在本頁拿到 ID token，`AuthContext.loginWithGoogle` → `signInWithIdToken` 撈 profile，不跳頁；Google 畫面顯示本站網址（不買 Supabase 自訂網域），Client ID 在環境變數 `VITE_GOOGLE_CLIENT_ID`；資格在 DB trigger 把關（`supabase/google-login.sql`：
  網域 gm／gm1／gm2.usc.edu.tw，**且學號或 Email 要先在後台會員管理「新增會員」登記過**＝`login_allowlist`，`members-v2.sql`，2026-10-25 改封閉名單，不再依學號格式自動放行），
  第一次登入自動建學生資料（年級／班別由學號給初值、姓名用 Google 名字）。不另寄驗證信——Google 登入本身即驗證。
  登入頁預設 Google（學生與後台都走這條，2026-11-09 定），學號＋密碼（`supabaseLogin`）退為 Google 鈕下方「學號密碼登入」鈕當備援（與「訪客模式」左右並排，2026-11-10）；不做 SMTP、沒有忘記密碼，`sccdsa` 的密碼到 Supabase 後台重設。
  Supabase 已開 Google provider、接上 OAuth 用戶端（2026-11-10 確認），**還沒用真實帳號實測**（docs/google-login-setup.md「E. 測試」）。LINE／IG 內建瀏覽器會被 Google 擋，登入頁會提示。
  舊的 mock 登入已移除，認證共用型別留在 `utils/authTypes.ts`
- **保護路由**：目前僅 `/profile` 包在 `ProtectedRoute` 中，其他路由都是公開的
- **登入後一律進首頁（型錄）**（2026-11-19 定）：不回到上次停的頁面，`ProtectedRoute` 導去登入頁不帶 `redirect_url`。
  還會帶的只有訪客按加入清單（`useCart.loginPath`，登入後回原頁還原選取）與後台到期（回 `/admin/orders`）
- **登入頁手機版面**（2026-11-19）：外框 `min-h-dvh`（不用 `min-h-screen`：手機的 100vh 含被網址列擋住的部分，置中的內容底部會被切），
  手機間距收緊、按鈕左右 padding 收緊；工作室／攝影棚連結一個一行、有字（2026-11-29 Bernard，原本並排只留 icon）。
  線框鈕（學號密碼登入／訪客模式、工作室連結）的內距統一（2026-11-30 Bernard）：外緣到 icon、右邊 icon 到外緣 18px＝icon 到上下緣的距離（icon 四周一樣寬），icon 到字 8px（同內頁選單膠囊），高度一律 56（比照學號密碼登入），
  寬度照版面，桌機手機同（`HomePage` 的 `OUTLINE_CARD`；不套 icon 側少 4px 的規則）。先後試過對齊 Google 鈕的頭像（8px）、G 標誌（12px），Bernard 都嫌太擠，
  所以左緣不跟上面的 Google 鈕對齊。Google 鈕是它自己畫的，內距改不了。
  登入（學號密碼登入／訪客模式那一排）和工作室連結之間一條 gray-mid 分隔線，上下一樣寬：桌機各 40px、手機各 24px（2026-12-03 Bernard）。
  375×553（iPhone SE 的 Safari 可視範圍）Google 登入一頁放得下，學號密碼表單因此要捲一點。桌機照舊
- **登入頁沒有「登入中…」那一頁**（2026-11-30 Bernard 拿掉，同其他頁的「載入中」）：確認還在的登入時（同一個分頁重新整理到登入頁、或學號密碼勾了記住我；`AuthContext.isLoading`，最久 4 秒）、已登入正要跳走，
  `HomePage` 是黑底（不畫表單，免得閃一下又跳走）；選完 Google 帳號等後端回應時表單照常顯示。學號密碼送出後登入鈕改字「登入中…」。
  `isLoading` 的初值看有沒有記住的登入（沒有就直接是 false），訪客開登入頁不會先黑一下

## Storage Key 對照

| Key | 用途 |
|---|---|
| `sccd_login_data` | 登入資料（同時存於 local + session） |
| `sccd-rental-cart_{studentId}` | 購物車，依學號分開（注意前綴 `-` 不是 `_`）；訪客沒有購物車（`cartHelpers.cartKey`）。本機那份，帳號那份在 `carts` 表（`services/cartService`） |
| `sccd_booking_details_{studentId}` | 購物車各單的借用資訊（同上依學號分開、同上跟帳號同步；讀寫用 `cartHelpers.readDetails`／`writeDetails`） |
| `sccd_cart_updated_{studentId}` | 本機購物車／借用資訊最後修改時間（ms），跟帳號那份比誰新 |
| `sccd_equipment_dates` | 設備日期選擇（24h 過期） |
| `sccd_space_dates` | 空間日期選擇（24h 過期） |
| `sccd_bookmarks` 或 `sccd_bookmarks_{studentId}` | 收藏（依是否登入） |
| `sccd_admin_handler` | 後台上次選擇的值班經手人（`ADMIN_HANDLER_KEY`） |
| `sccd_lang` | 前台介面語言（`zh`／`en`，zustand persist） |
| `sccd_catalog_entered` | sessionStorage：型錄頁卡片進場動畫這個分頁已播過，再進來不重播 |

## 日期選擇邏輯

`DateSelectionContext` 同時管理「設備日期」與「空間日期」，各自又有 `littleDates`（小量）與 `massDates`（大量）兩組。`bookingType` 可為 `little`、`mass-personal`、`mass-group`。超過 24 小時未送單會自動清除過期的日期選擇；起租日過了會自動推到今天（大量設備最早今天＋3 天，比這早才推，2026-11-20 修：原本選得比較晚也會被改成今天＋3 天）。購物車裡已有這一類的單時都不動，見「日期列跟著購物車裡的單」。

## 租借規則（改租借邏輯前必讀）

業務規則的單一事實來源是 **`docs/rental-rules.md`**——包含三種 bookingType 在設備／空間頁的 UI 對應表、押金「即時擋 vs 結算 cap」分工、數量與天數上限、逾期罰款等，以及每條規則在程式裡的位置。規則的權威來源（系學會使用說明 Google 文件）連結也在該文件開頭。

最容易踩的坑：空間頁的 Group 團體對應 `mass-group`、設備頁的 Mass 大量對應 `mass-personal`，兩者押金與豁免邏輯不同——動這些判斷前先讀 rental-rules.md 第 1、4 節。

## 後端（Supabase，已接線）與尚未完成 → 見 docs/roadmap.md

整體現況（2026-07）：**階段 1 後端接線已完成**——登入（學號→email→Auth）、訂單（`submit_orders` RPC transaction）、庫存扣減、空間佔用、通知、延期全部走 **Supabase**（Auth + PostgreSQL + RLS）。資料庫端 SQL 在 `supabase/`（schema、seed、auth-setup、orders-rpc），前端統一走 `src/services/`（supabase client、equipment、space、orders、notifications、auth）。環境變數 `.env`（範本 `.env.example`）。

**改後端注意**：規則把關（庫存互斥、空間衝突、押金、流水號、會費、一類別一張）都在 `submit_orders` RPC 的 transaction 內，前端檢查只是 UX；動資料表結構（含改名）前先全域搜尋引用。plpgsql 的 `if` 條件裡 `case` 要加括號，不然第一個 `then` 會被當成 if 的 then。剩餘階段（管理後台 → 規則補完 → 品質 → 手機版 → 部署）與任務清單在 **`docs/roadmap.md`**。摘要：

- **上線目標 2026-12-31**（2026-11-14 定）：上線前剩下的事與時程（草案）在 roadmap.md 最上面「上線倒數」——版面調整（多數要等 Bernard 說怎麼改）、實測與驗收、上線設定與正式資料；做完一項回去勾那一節。
- **階段 2 管理後台**：功能已完成，剩版面調整。自建 `/admin`（`AdminLayout` 側欄兩組〔小字組名＋icon 膠囊，同前台 Profile；後台只有中文；左上「SCCDSA／Booking 後台」兩行＋今天日期，與各頁標題同高（pt-10，不跟前台 Header 對齊）〕：值班＝訂單（上方各狀態數量，原總覽 2026-10-24 拿掉）／A5F 編號區（原名空間地圖，教室不列）／通知（2026-11-02 從左上鈴鐺改成獨立頁 `/admin/notifications`：清單由 AdminLayout 抓、Outlet context 傳入，標題右「全部已讀」鈕；側欄 icon 有未讀粉紅點）；設定＝設備管理／空間管理／會員管理〔含系學會＝經手人名單〕／文字內容〔2026-11-02 加、11-03 段落化：使用教學／系學會＝段落清單拖曳排序＋右側滑入面板改標題與積木（`site_sections` 表，`supabase/site-sections.sql`，整頁一次儲存）；關於／聯絡方式／延期規則仍是固定欄位（`site_content`），清空＝回內建〕／營業時間〔2026-10-26 改版：左「假期 & 休息日」月曆整合休息日／法定假日（自動匯入）／寒暑假封鎖，點日期開小視窗新增或刪除；右值班時間表 週一～五 × 午班／晚班、每格 1～5 位系學會（還沒啟用的也能排，`supabase/pending-staff.sql`），編輯→確定一次寫入；規則見 docs/admin-hours.md〕）已上線——訂單全覽、收押金、整單歸還＋罰款、值班經手人追溯、公休日／封鎖維護皆完成；代客延期、拆單、代取消、助教直借、畢業生停用亦已完成（清單見 roadmap.md；手動建單 2026-10-04 定案不做）。admin 帳號學號 `sccdsa`。
  後台通知（2026-11-02）：學生送單／改品項／延期／取消由 `orders` trigger 發給 admin（`supabase/admin-notifications.sql`），
  側欄鈴鐺（`NotificationPanel` 與前台共用）點一則跳 `/admin/orders?student=學號`。
- **階段 3 規則補完**：已完成。2026-11-07 落地學會決議（`supabase/rules-2026-11.sql`，執行順序在檔頭）：起租日最遠 30 天、一類別一張、設備天數依年級（大五大六）、已繳未取件自動取消＋退押金、公休改取件日、公休分時段、老師名義與證明檔（私有 bucket `proofs`）、系學會費、罰款由學會填、F 區。grade 慣例見 rental-rules.md「年級限制」。
- **階段 4 品質**：測試已有基礎（vitest：`timeUtils`／`useCart`／`useCartValidation`，`npm test`）；tech debt、零散 TODO 仍在。
- **訂單生命週期**：情境 1／6／7（逾時取消、逾期標記罰款、停權）已定案實作——pg_cron 三排程，見 `docs/order-lifecycle.md`。公休集合（`fetchClosedDates`）裡，整天＝日期、只休一班＝`日期:noon`／`日期:evening`（`timeUtils.closedKey`）。
- **2026-11-14 學會實測後的調整**（清單與未定事項在 roadmap.md 階段 1.5；SQL `supabase/sa-feedback-2026-11.sql`，執行順序在檔頭，Bernard 2026-11-14 已執行；之後加的「雷切機兩班押金內建」「通知點一則已讀」「雷切機撞到休息」＝`equipment-bundles.sql` → 這支 → `orders-rpc.sql`，2026-11-19 確認已貼）：
  延期改申請制（學生送 `orders.extend_request`，學會在訂單頁「通過延期」才真的延／拆子單，沒確認照原歸還日）；學生可自己取消還沒繳押金的單（`cancel_my_order`）；
  收押金與取件一律分兩步、各選經手人（小量單也會經過「已繳待取件」，收完押金接著跳取件確認框；沒取件的自動取消只限有預選取件時段的大量設備），收罰款也記經手人；沒留手機不能送單；清單頁送出前跳確認框；
  清單裡被別人先借走的空間標出來並鎖住送出鈕；訂單頁「清除已完成」＝封存（`orders.archived_at`，不刪資料：訂單要留紀錄）；
  後台待繳費的單顯示到期時間點「期限 11/16（一）20:00」（`timeUtils.pendingDeadline`），不寫剩幾小時（週五關門後送的單期限是週一）；學生這邊（Profile 訂單卡、送出確認視窗）2026-12-07 改寫實際能繳的最後時間點「請於 12/4（五）19:00 前繳交押金」＝期限前最後一班值班結束（`timeUtils.lastPayTime`；期限常落在半夜或週末，週五凌晨送的單期限是週一凌晨），過了寫「已過繳交時間，將自動取消」；自動取消照舊看期限本身。
  後台通知頁點一則＝那則已讀（`operator_mark_notification_read`，`AdminLayout` 的 `markRead` 經 Outlet context 給通知頁）。
  組合的刪除收在修改對話框裡（先確認，刪掉後 toast 可復原）：可復原的刪除用 `useToast` 的第三個參數 `undo`（`showToast(訊息, 'success', { label: '復原', run })`）。
- **過了最後營業時間，今天就不能借**（歸還日 2026-11-14、起租日 2026-12-07 Bernard）：過了今天的最後營業時間，起租日、歸還日都不能是今天、最早明天（設備、空間都一樣；今天已經沒辦法取件）。
  最後營業時間跟著學會的班（2026-12-07 Bernard）：晚班有開 19:00、晚班休息 13:00、週末或整天公休今天整天不能借；公休集合由 `fetchClosedDates` 抓到時記進 `timeUtils`（`rememberClosedDates`，`DateSelectionProvider` 一開就抓），同步的 `minEndDate` 預設讀那份——
  `timeUtils.minEndDate`／`minStartDate`／`periodExpired`（只看起租日，歸還日不會比它早），選日期（`DatePickerBar`、`DateEditDialog`）、日期列自動往後推（`DateSelectionContext`）、`useCart.addToCart`、清單頁的「已過期」、`submit_orders` 都看它。規則見 rental-rules.md §2。
- **設備頁、空間頁的「清單／現況」切換**（設備 2026-11-14、空間 2026-11-29，前台）：切換鈕 `ViewToggle`（`components/common/DailyStatus`）兩頁共用：一顆 icon 鈕、不寫字，顯示的是點了會換過去的那個；桌機在右上角（2026-12-01 Bernard 從兩顆有字改成一顆）。
  桌機右上角那一列（搜尋框＋切換鈕）跟左邊返回箭頭的中線對齊（2026-12-03 Bernard：原本離表頭太近）：放在內容外面一層不佔高度的 `container`（往上凸 6px，放進內容那層會被 overflow-hidden 切掉），`EquipmentPage`／`SpacePage` 同寫法。
  兩頁的逐筆借用都用 `supabase/status-bookings.sql`（`equipment_bookings`、`space_bookings`、遮名 `mask_name`；2026-12-01 原本的 equipment-bookings.sql 併進來；2026-12-03 `space_bookings` 多回 `reason`＝使用原因，已貼、2026-12-04 確認線上有回 reason）。
  狀態顏色 `BOOKING_STATUS`＝借出中 cyan／已預約 yellow（2026-12-01 Bernard 從灰改）／逾期 error；空間現況沒人借的日子＝可租借 green/50（同地圖，關閉的空間不畫），佔不佔某一天 `bookingOccupies`（都在 `DailyStatus`，兩頁共用）。
  **空間**（`DailyStatus`，2026-12-01 Bernard 改版，參考學會原本的試算表）：一列一個、一欄一天，從今天排到放假前一天（下一個 `rental_blackouts`，後台營業時間頁設定；沒設定就 31 天），左右捲、不翻頁。上方不寫說明（2026-12-03 Bernard，同設備）。
  一天一個 `CHIP`（2026-12-01 Bernard：原本連續幾天併成一長條、塞滿整列，太壓迫）：沒人借的寫「可租借」，有人借的寫借用人的名字（一行，寫不下截斷）；桌機滑過、手機點一下浮出卡片＝學號＋名字、狀態與起訖、使用原因（2026-12-03 Bernard；名字照舊遮成王O明。
  卡片 fixed＋portal 到 body，表格一捲就收，點別處收回）；訪客只看得到狀態、沒有卡片。
  資料留一份在記憶體（`loadSpaceStatus`），空間頁一打開就先抓，切到現況直接畫、背景再抓新的。現況模式不顯示日期列（設備、空間都是，只藏不卸載）。圖例（`StatusLegend`，設備頁不列可租借）桌機在左欄左下角、離底 24px（2026-12-02 Bernard：日期列收掉後貼底太低，往上一點就好、不用跟清單模式同高）；`lg` 以下照舊在表格上方那行。教室、編號區分開（照左邊分類，`SpacePage` 的 `statusRows`）。
  編號區最左邊一欄區域（同一區併成一格＝rowSpan；2026-12-01 Bernard），再來一欄編號（窄）；教室沒有區域欄、名稱欄寬。兩欄左右捲時都釘在左邊。
  列高：編號區 36px；教室一律 64px（A508 名稱下多一行「不開放」，三間同高）；字都上下置中（`rowH`）。
  往下捲時區域名黏在表頭下面：沒捲、黏住、捲到一區最後被推上去，字離上／下那條線都是 12px（表頭高度固定 65px，`top-[77px]`＝65＋12；td 的 `py-3`），改表頭高度要一起改。
  後台關閉的空間（A508、後陽台）也列出來（`spaceService.useClosedSpaceBlocks`），灰字＋「不開放」（教室標在名稱下、整區關閉標在區域名下）；借的地方照舊不能選。
  沒人借的日子畫灰色 chip「不開放」（gray-dark 底、gray-light 字，2026-12-03 Bernard：原本空著看不出是不能借），空間的圖例最後也多這一項。
  **設備**（`components/equipment/EquipmentStatus`，2026-12-01 Bernard 改版）：不再一天一格——逐日夠不夠由清單選日期後的綠／橘／粉負責，現況回答「誰拿著、什麼時候還、找誰協調」。
  一列一個設備＝圖片、名稱、存放地點（`equipment.location`）、總量／在庫／借用中三欄（今天；在庫橘＝部分借出、粉＝借完）。
  雷切機的午班、晚班同清單併成一列（2026-12-03 Bernard；名稱去掉結尾＝`bundleUtils.shiftBaseName`）：展開裡每一筆寫哪一班＋借的那幾天；總量 1、借用中＝兩班裡借出較多的那班，只有一班被借時在庫 0 標橘不標粉（另一班還能借）。
  借用中只算今天佔著的，**起租日還沒到的單照樣列在展開裡、但不算借用中**（2026-12-01 Bernard），在庫＝總量－借用中。
  起租日到了還沒來取件的也算借用中（Bernard：沒來取件照規定會自動取消、釋放回去）。
  上方不寫說明（2026-12-02 Bernard），表頭不動、只有清單捲（同清單檢視），往下捲時表頭固定、不會捲到右上角的切換鈕底下。每一列都有展開箭頭，沒有單的 20%（停用的樣子）。有人借的整列可以點開：這學期內的每一筆＝數量、借用人、狀態（逾期排最前面）、起租日／歸還日（白字，分時段的雷切機寫使用日；2026-12-02 Bernard），
  旁邊（手機在下面）一條時間軸＝這學期：今天起到下一個寒暑假的最後一天（2026-12-02 Bernard，含假期，假期那段變暗）。寒暑假只看後台營業時間頁設定的（`rental_blackouts`，「新增」→寒暑假），不自己猜，沒設定就先排 31 天，
  同一個設備的幾筆對齊同一條刻度（今天、每月 1 號、放假那天寫寒假／暑假）；逾期的一路畫到底（一直佔到還回來）。
  圖例（借出中／已預約／逾期，沒有可租借）同空間：桌機在左欄左下角、lg 以下接在上方說明後面（`StatusLegend available={false}`）。
  **借用人只給登入的人看**：學號＋名字只留頭尾（王O明），要協調可以找到人；遮名在 SQL 裡做（`auth.uid()` 是 null＝訪客就不回），完整名字不會送到前端。
  **後台不做現況頁**（2026-12-01 Bernard：後台看訂單就好）。
- **設備清單：單個、組合分開借**（2026-11-15，前台）：每個組合自己一列（`EquipmentGrid` 的 `bundleRows`，列的 id＝組合 id，排在單件前面、標「組合」chip、數量＝組數），
  單件那幾列沒有「單個／整組」下拉；單個加入組合內的設備時照舊跳「要整組借嗎？」。規則見 rental-rules.md §3.1。
  「要整組借嗎？」（2026-12-07 Bernard）：不寫說明文字，一張組合卡片＝圖、名稱、押金／組、可借幾組，點了展開零件（數量跟著組數）；下面組數同清單（桌機 − ＋ 只有字、數字可以打，手機有框＝`btn.ts` 的 `STEP_BOX`）；按鈕＝取消｜單件加入（灰底）｜整組加入。
  **單件、組合分開列**（2026-12-03 Bernard）：設備頁左欄分類下面一顆「單件｜組合」膠囊（Bernard 給的參考是一顆開關：灰底全圓膠囊、白色圓鈕滑到選中那半，四周露 4px 灰邊，高 36〔＝工具鈕，Bernard 嫌 44 太大〕、兩半各 64），預設單件＝只列單個設備、組合＝只列組合（`EquipmentGrid` 的 `bundleMode`）；
  列出來的組合名稱後面不再標「組合」chip；組合模式的表格表頭寫「押金/組」（列裡不再標 /組，卡片照標），名稱後面多一欄「內容」（40px＝收藏欄寬，再寬名稱在 1280 會斷行）：ⓘ 點了開純資訊視窗列零件（圖、名稱、一組幾個；`ConfirmDialog` 的 `closeOnly`），名稱下面不再列零件（2026-12-04 Bernard）。分類、搜尋、狀態篩選兩邊都吃；單件模式下加入組合內的設備照舊問要不要整組借。只有清單有，現況模式不顯示。手機在分類膠囊與清單之間。
- **分時段的設備（雷切機）**（2026-11-14）：只能在營業時間用，借午班、晚班或兩班。資料是兩個設備「雷切機（午班）」「雷切機（晚班）」各 1 台（佔用各算各的），
  型錄把**名稱結尾（午班）／（晚班）、其餘相同**的一對併成一張卡片（`EquipmentGrid` 的 `shiftGroups`），按加入清單開選時段的視窗（`components/equipment/ShiftDialog`）：
  一天一列、午班／晚班各一格，可以跨天、每天選不同的班。選的日子存在品項的 `days`（`CartItem.days`／`order_items.days`，null＝整段），**只佔那幾天**——
  算設備佔用的地方都要看它（`submit_orders`、`equipment_reserved`、`equipment_reserved_daily`；延期遇到有 `days` 的品項不查撞期），顯示用 `timeUtils.daysLabel`。
  兩班都有借＝一組、押金算一份——內建規則、不用在後台建組合（前端 `bundleUtils.shiftPairBundles` 接在 `loadBundles` 後面，server `equipment_bundle_calc`，兩邊同規則）。
  那一班沒開的日子（週六日、公休整天、只休那一班）借不到，今天已經結束的班也不能借（午班 13:00、晚班 19:00：`timeUtils.SHIFT_END`／`shiftPassed`，
  時間另外寫死在 `AdminHoursPage` 的 `SHIFTS` 與 `submit_orders`，要改三處一起改）：視窗裡那一格不能點（`slotState`），`submit_orders` 再擋一次。「修改訂單」也能加雷切機、改時段（2026-12-04 Bernard：`ModifyOrderDialog` 新增選單裡一個「雷切機（選時段）」開同一個 `ShiftDialog`，那一列寫哪一班哪幾天、右邊改時段／拿掉；server `modify_my_order` 照 `submit_orders` 的規則擋，只查這次新加的日子；取件後已點交的時段不能改）。
  改名時結尾的（午班）／（晚班）和「雷切」（一年級上傳證明靠它認）要留著。規則見 rental-rules.md §9。
  SQL（2026-11-14 加 `days`）：`orders-rpc.sql` → `partial-availability.sql` → `partial-extend.sql` → `admin-actions.sql`。Bernard 2026-11-19 說都貼了；
  `order_items.days` 欄位確認在，後三支只改函式內容、從外面驗不到，登入走雷切機流程時確認（細節見 roadmap.md「上線倒數」第 1 節）。
- **部分時段可借用**（2026-11-02）：設備卡（含整組，看零件逐日）／地圖格／教室依「你選的區間逐日夠不夠」分綠／橘／粉（設備看卡片上填的數量，最好的一天可借幾件＝數量上限；同類型有未歸還單時日期列會清掉已存的日期），橘的點加入開 `components/common/PartialDialog`
  選一段（依日期順序、預設第一段），該類日期改成那段、清單同類品項一起改（同類型限一單，不開第二張）。SQL：`partial-availability.sql`（兩支逐日 RPC；沒執行時前端自動退回整段判定）。
- **空間頁選格**（2026-12-01 Bernard）：個人／團體切換時清空還沒加入的格子（押金規則不同，個人選的不帶到團體，`SpacePage` 的 `prevBookingType`）。
  一次加很多格＝同步一次加完（`useCart.addToCart` 成功時回傳加完的 `cart`，當下一格的 `base`），清單數字一次跳到位、toast 馬上出現；原本每格隔 100ms 依序加。
- **階段 5 RWD 與手機版**：前台 RWD 與手機版面 2026-11-06 完成（Equipment／Space／RentalList／Profile、導覽、日期列、地圖格子清單），待實機驗收；後台 2026-11-10 補基礎 RWD（只防破版，不另做手機版面），待人工確認。標準見下方「手機版（RWD）標準」，清單見 roadmap.md。
- **階段 5.5 無障礙**（2026-11-02 加）：至少鍵盤可操作——Calendar 日期格／地圖格／訂單卡等 16 處可點非按鈕元素、對話框焦點管理、全站 focus-visible、Toast aria-live；清單見 roadmap.md。
- **階段 6 部署**：維持 Vercel（`vercel.json`）＋環境變數、正式資料填入。

## 手機版（RWD）標準

- **範圍**（2026-11-06 定）：前台先做 RWD，再調手機版面；後台不做手機版面，只做基礎 RWD 防破版（2026-11-10 補）：
  `md` 以下側欄變頂部橫向選單（`AdminLayout`）、工具列換行、搜尋框全寬、表格維持左右捲、訂單頁釘在右邊的欄位取消釘選、對話框可捲、左右兩欄的頁面改上下排（營業時間 `xl` 以下）。
- **斷點**：以 Tailwind 的 `md`（768px）為手機／桌機分界，桌面內的寬度差異用內建 `lg`／`xl`，不另設自訂斷點。Equipment／Space／日期列的左欄版面 `lg` 以上才有，以下分類移到上方；清單頁摘要 `lg` 以下併入同一欄。
- **寫法**：手機覆寫一律用 `max-md:`／`max-lg:`，桌機 class 不動（改動最小、不會誤傷桌機）。Tailwind v4 的 `hover:` 只在有滑鼠的裝置生效，不用另外處理觸控黏住。
- **清單列**：`EquipmentGrid`／`ClassroomList` 用 `card:` 變體（`src/index.css`，容器 < 940px 改卡片），看容器寬不看視窗。父層要有 `@container`，且不要放在含 `fixed` 子元素（全螢幕圖片）的外層，container 會變成 fixed 的定位基準。
- **模式**：優先用響應式 class 寫成單份 JSX（參考 `HomePage` 登入頁）。差太多的區塊才用「同頁兩份 JSX」——桌機 `hidden md:block`／`md:flex`、手機 `md:hidden`（參考 `BookingResourcesPage`）；`hidden` 只是 CSS 隱藏，兩份都會 mount，自己抓資料的元件（如 `EquipmentGrid`）不要用這招，改用 `matchMedia` 只 mount 一份。
- **字級**（2026-11-06 定）：手機另有一組字級，在 `src/index.css` 的 `@media` 覆寫 token（18／20／24／28／40），主要內文 `text-sm` 手機 14px（2026-11-11 改）、`text-xs` 12、`text-2xs` 11（2026-11-29 Bernard 改，原本 14／12，xs 跟 sm 一樣大）；不寫死 px，手機沒有剛好的 token 就用最接近的；元件照寫 `text-*` 就好，排版真的塞不下才加 `max-md:text-*`。手機輸入框固定 16px，否則 iOS 聚焦會放大整頁；提示字（placeholder）縮回 14px＝旁邊的內文（2026-12-06 Bernard：16px 的提示字看起來很大；iOS 看的是輸入框本身的字級，不受影響）。
- **收合**（2026-11-06 定）：桌機一次呈現、手機可收起的內容用 `Collapse` 的 `below="md"`／`"lg"`（純 CSS，以上永遠展開）。目前有空間頁編號區的地圖圖例（標題列「狀態」鈕）、使用教學段落（設備頁、空間頁教室的狀態篩選 `lg` 以下改成篩選選單 `FilterMenu`，見「下拉選單」）；日期列 `lg` 以下預設收著（自己一套，見下面「手機日期列」）；設備卡片不收合，其餘欄位在明細面板（見下面「設備頁手機版面」）。**警示、缺貨與送出條件不收**，學生要看得到為什麼不能送出
  （例外：清單頁 `lg` 以下收在「完成額外資訊」那一條裡，沒完成時那一條是黃的，見下面「清單頁手機版面」）。
  圓圈線寬一律 2px（`.custom-checkbox` 全站）＝Material icon 的線寬，擺在 icon 旁邊才不會顯得細。
  **勾的樣式**（2026-12-01 Bernard）：**全站勾選框一律長得跟清單左邊選取訂單的圈一樣**＝Material `radio_button_unchecked` 灰／`check_circle` 綠（線框圈＋勾、不填底）——
  `.custom-checkbox`（所有 `<input type="checkbox">`，前後台）用 CSS 畫成同樣子（框線＋`::before` 遮罩畫勾），但沒勾、勾了都是**白色**（同一天 Bernard 改：綠的留給狀態圈＝清單頁送出條件的 `StatusCircle`、左邊選取訂單的圈，直接用 icon）。
  **有底色的勾**（清單「資訊已填」鈕）＝方頭方角的粗勾（SVG 自己畫，24 格裡線寬 2.75，不寫 round；自架的 Material 字型沒有 wght 軸，調不粗）。
- **日曆**：`Calendar` 內部用 `hooks/useIsMobile`，手機自動單月，呼叫端不用傳 prop。排列差異用 CSS 就好，`useIsMobile` 只給渲染內容不同的地方（其他斷點用同檔的 `useMedia(query)`）。
  選好整段之後，起租日上限（最遠 30 天）之後的日子不能再點來當新的起租日，但選中的那段照樣亮綠（`Calendar` 的 `isSelectedPast`；`css/booking.css` 的選中樣式不再限 `.cursor-pointer`；2026-12-03 Bernard 回報選了 1/31 卻不亮）。
  例外：`lg` 以下日期列的日曆面板用 `variant="scroll"`（本月起三個月直排往下捲、沒有翻月箭頭；星期列固定在上面、只有月份那塊捲——不用 sticky，捲上去的數字會從上面透出來；每欄與月份置中）；購物車的 `DateEditDialog` 手機仍是單月翻頁。
- **捲軸**：全站預設藏起來，桌機要白色細捲軸的容器加 `custom-scrollbar`（`css/scrollbar.css`）；手機（md 以下）連 `custom-scrollbar` 也不畫（2026-12-06 Bernard）。
- **觸控**：hover-only 的互動（tooltip、hover 預覽）必須有觸控替代；可點擊目標最小 44×44px，icon 鈕接 `TAP`（`components/common/btn.ts`，撐大點擊範圍但版面不變）。A5F 地圖格子手機上點不到（玻璃牆最窄 2.4px），`lg` 以下由 `SpacePage` 的格子清單代替，雙指縮放用瀏覽器原生。
- **加到主畫面**（2026-11-19，手機往 app 方向走的第一步）：`public/manifest.webmanifest`＋`public/Icons`（佔位圖，等 Bernard 出圖；路徑大寫 I，Vercel 分大小寫）＋`index.html` 的幾行 meta。
  不做 service worker、推播。瀏海／底部橫條沒有另外處理：沒開 `viewport-fit=cover`，iOS 自己留白，顏色＝`body` 的黑底（`src/index.css`）。
  **還沒實機測**（iPhone 主畫面模式的 Google 登入可能傳不回來），測項在 roadmap。
- **手機底部分頁列**（2026-11-19，`components/layouts/BottomNav`，第一版、Bernard 還沒看過）：`md` 以下 `Footer` 整個換成它（`useIsMobile` 只掛一份），
  五格＝空間／設備／清單／訂單／我的（2026-11-21 Bernard：原本的「首頁」拆成空間、設備兩格，不用每次進型錄再選），順序照租借流程；
  **手機沒有型錄頁**：`/catalog` 在手機轉去 `/space`（`BookingResourcesPage`，登入後、訪客模式、返回鈕的落點都經過它），桌機照舊。選中白字＋實心 icon、未選中灰字。高度 62px：上下各 10px（2026-11-29 Bernard；原本上 16 兼當跟頁面內容的間距，貼著它的區塊要自己留下邊距）。
  訂單、我的是 `ProfilePage` 的兩個分頁，分頁放網址：`/profile`＝訂單、`/profile?tab=me`＝個人資料（桌機左選單也改寫網址）；手機沒有左選單，
  手機的「我的」（2026-11-20 Bernard 定）：最上面帳號狀態＝跟桌機同一張卡片（文字在左、狀態 icon 在右；2026-12-06 Bernard，原本置中、沒卡片），下面一串選單（`components/profile/MobileSettings`，不畫線）＝個人資料／語言／其他連結／（學會成員才有的後台）／登出；
  前三個點進內頁，內頁放網址 `?tab=me&view=info｜lang｜links`（手機返回鍵回得來），Header 只有左邊的返回箭頭、內頁標題在箭頭下面一列（`Header` 的 `ME_VIEWS`，標題由 `ProfilePage` 畫），
  進出同通知頁整頁推進來（`pageSlide`；Header 的 `pageReady` 因此也看 `search`）。個人資料內頁＝原本的欄位直排、每項間距 24px；語言內頁選中文／English；其他連結內頁三個外部連結。
  帳號狀態與欄位是同一個 `ProfileDataSection`（`part` 決定畫哪一塊，用 `hidden` 藏、一直掛著，進出內頁不重抓訂單）。桌機照舊：一頁、左選單、語言與連結在 Footer。手機 Header 沒有 Cart（在分頁列）。
  訂單／我的沒登入照舊由 `ProtectedRoute` 導去登入；清單頁訪客看得到（空的＋「登入以開始租借」）。
  通知頁亮著的是「我的」（鈴鐺只在那裡）。icon 24px、與文字間距 2px（2026-12-06 Bernard 嫌購物車徽章太大時從 20px／6px 改回，同 Material 3 底部列；整列高度不變）。
- **手機通知**（2026-11-20，Bernard 定）：鈴鐺只在「我的」的 Header 右邊，其他頁（含通知頁本身）沒有。點了**整頁**（連 Header）從右邊蓋在「我的」上面，
  通知頁 Header 的返回箭頭＝整頁往右退出去，底部分頁列不動——`utils/pageSlide`（瀏覽器原生 View Transitions，Chrome 111／Safari 18 起，沒有的直接換頁；
  動畫在 `css/animations.css`；等新頁的 `Header` 掛上來才開始動，1 秒沒等到就不播；有單元測試）。`Header` 把已經抓到的清單用 router state 帶過去，滑進來時就有內容。
  手機的返回手勢／瀏覽器上一頁沒有這個動畫。
  退出的動畫要寫 `forwards`（2026-12-06 修）：沒寫的話播完到轉場收掉之間有一個畫格，舊畫面截圖跳回原位＝閃一下剛離開的那頁；自己寫的離場動畫都要停在終點。
  **電腦 DevTools 模擬手機（有設 DPR 的機型）看會「閃一下」**：動畫期間前一頁是瀏覽器拍的快照，模擬 DPR 時快照是用螢幕真正的解析度拍再放大，字會糊 0.3 秒；
  真正的 DPR 下快照跟原畫面逐像素相同（2026-11-20 量過 1／1.5／2 倍；iPhone 沒測）。要不要為了模擬器也乾淨而換做法（兩頁都用真的畫面疊），等 Bernard。
  **其他頁看不到有沒有未讀**——要不要在「我的」那格加未讀點，等 Bernard。
- **手機 Header**（2026-11-19，Bernard 定）：`md` 以下不放站名——左 這一頁的標題（2026-11-21 從中間改靠左；`Header` 的 `MOBILE_TITLES`，看網址：空間／設備／清單／訂單／我的／通知）、
  右 Info＋通知鈴（鈴只在「我的」，見上一條；Info 移到右邊是我配合標題靠左排的，Bernard 還沒看過）。
  點進去的內頁（`subPage`＝通知、「我的」的內頁）Header 只有左邊的返回箭頭、右邊沒有 icon，**標題在箭頭下面一列靠左**（2026-11-21 Bernard；
  頁面自己的 `h1`：`NotificationsPage`、`ProfilePage` 的內頁），所以每一頁的標題左緣都在 16px；標題到下面第一行字一律 24px（清單／列自己有上距的，`h1` 的 `mb` 扣掉）。
  空間／設備是底部分頁，沒有返回箭頭。五個分頁頁面自己的標題與 `BackButton` 加 `max-md:hidden`（新的分頁照做，並把標題加進 `MOBILE_TITLES`；新的內頁則是自己畫 `h1`）。
- **手機日期列**（2026-11-19，Bernard 定；`DatePickerBar` 的 `compact`＝`lg` 以下，用 `useMedia` 只畫一種版面）：預設收著一列（起訖日＋類型 chip＋編輯鈕）→
  按了展開（類型＋已選日期／起訖日／確定）→ 再點起訖日才從下往上滑出日曆面板（2026-11-30 從整頁改成同設備明細的 `components/common/BottomSheet`，高 80dvh；
  把手／點外面／Esc＝關，底部左重置、右確定，不另外列起訖日），日曆裡選的是暫存（`draft`），**按確定才寫入**、關掉不寫入。
  類型與已選日期是點了就套用，展開那塊的「確定」只是收起。桌機（`lg` 以上）照舊：點起租日往上展開雙月日曆、選完歸還日自動收。
- **日期列跟著購物車裡的單**（2026-11-20，Bernard 定；設備、空間、桌機、手機都一樣）：一類一次只有一張單，東西加進購物車之後日期就不是自己選的——
  購物車裡已有這一類還沒送出的單時，日期列的日期與類型就是那張單的，**過期的也照樣顯示**（黃字＋「已過期」，不清空、不自動換成今天），重置鈕停用。
  點日期不開日曆：跳提示，確定後開 `DateEditDialog` 改**那張單**的日期（購物車裡這一類的東西一起改，日期列跟著換）；另一條路是到購物車清掉那張單。
  `DateEditDialog` 版面（2026-12-03 Bernard 改版）：標題（右上角 info＋X；缺貨提醒收在 info 裡，hover 出現、觸控點一下開關）→ 合併標籤（同清單的「設備・小量」；過了今天最後營業時間才在下面多一行黃字原因）→ 日曆 → 最下面一列「原始時段 大日期 → 新的時段 大日期」（標籤在日期左邊、上下置中，同日期列的「起租日 2026/12/07」；左灰右白、箭頭在正中間、不加框；日期 text-xl；xl 以下上下排、箭頭朝下，手機標籤在日期上面）；md 以上左右邊距 64px（平板寬度不貼邊）。
  過期的單加不進新東西（`useCart.checkBookingTypeConflict`，同時段也擋，提示先重選日期）。購物車沒有這一類的單才是自己選。
  `DatePickerBar` 聽購物車的 storage 事件重讀；有未歸還訂單時不套（那邊會清空日期）。
  `DateSelectionContext` 原本每分鐘會把過期的起租日推到今天，購物車有單時不推（`followsCart`），不然兩邊每分鐘互相蓋——Bernard 看到「購物車過期、設備頁卻是別的日期」就是這個。
- **設備頁手機版面**（2026-11-19，Bernard 定，第一版）：`lg` 以下由上到下＝搜尋列（`adminUi` 的 `SearchBox`＋切換檢視一顆〔顯示的是點了會換過去的那個〕＋狀態篩選 icon 鈕；
  搜尋比對名稱，清單、現況都吃；桌機的搜尋框在右上角切換鈕左邊（`w-56`），2026-12-03 Bernard；
  空間頁只有教室有搜尋框〔清單、現況都吃，`SpacePage` 的 `searchedClassrooms`〕，編號區沒有）→ 分類膠囊（橫排左右捲，負邊距伸到螢幕邊、不被 `.container` 的左右邊距切掉；外層兩層 `max-lg:overflow-visible` 才不會被裁；
  點了的那顆自動捲到畫面中間）→ 清單。三塊之間的間距 24px（2026-11-20 從 12px 加倍）。
  卡片（`card:`）只列狀態、圖片、名稱、分類（全部／收藏時，排在名稱下面；2026-11-29 從上面改）、押金、總數量、加入鈕；點卡片或加入鈕從下往上滑出明細面板（`EquipmentGrid` 裡 portal 到 body，z 1500：在 Header 上、Toast 下），
  由上到下＝把手、圖片、名稱（右邊收藏）、分類、押金、總數量、可借、待繳，最下面數量（− ＋ 有框）＋「加入清單」（先收面板再走 `handleAddToCart`，選段／選時段／整組的視窗照舊接著開）。
  面板沒有 X、裡面不畫分隔線與外框（2026-11-20）：點把手、把手往下拉超過 80px、點面板外面、Esc 都會收起（只有把手那一條能拖）。
  表格（桌機）照舊一列直接選數量加入。一列的數字集中在 `rowInfo(item)`、數量鈕在 `stepper()`，表格、卡片、面板共用；表格與卡片的加入鈕是兩顆、CSS 切換（卡片那顆 `after:inset-0` 撐滿整張卡片）。
  空間頁還沒照這個改。
- **清單頁手機版面**（2026-11-20，Bernard 定，同日調過第二輪）：底部（`lg` 以下，`RentalListPage` 的 `compact`，用 `useMedia`；桌機照舊是右欄）固定兩條，外層自己上下各留 6px（2026-11-29）、最上面的橫線伸到螢幕兩邊（負邊距抵掉 `.container` 的左右邊距；清單空的時候沒有這條線，空狀態的提示在剩下那塊的正中間，2026-11-29）——
  上「完成額外資訊」（沒有外框：前面一個 icon＋字，還有沒完成的＝黃、都完成＝綠＋改字「額外資訊已完成」，箭頭維持白色；預設收著，點了往上展開：過期 → 填寫借用資訊 → 缺貨等其他），
  下 選取／總押金（標籤在上、金額 `text-sm` 在下）／送出。**同意條款的勾選與 24 小時說明在送出後的確認視窗裡**（勾了才能按送出；桌機照舊在右欄勾）。
  押金明細不另外列（每張單自己有金額）。「選取」從頁面上方搬到左下角（手機沒有上面那一列了），選取／取消／清除跟送出同高 44（2026-12-06 Bernard，原本 36）；選取模式那一條變成左「取消」「清除」、右「送出」（總押金收掉，放不下）。
  **選取模式下送出＝只送選中的訂單**（2026-12-01 Bernard，桌機手機同；原本選取只用來清除、一律整車送）：設備、空間本來就是不同的單，填好一張就能先送，
  送出條件、總押金、確認視窗都只看選中的（`RentalListPage` 的 `submitCart`），沒選的留在購物車；平常（不在選取模式）照舊整車送。選取模式還沒選訂單時，檢查清單／「完成額外資訊」那一條不顯示。
  停權提示不收，固定在那一條上面。
  清單（`md` 以下，`CartList` 的 `mobile`，用 `useIsMobile`）每張單：第一行 日期 ›（`text-sm`，2026-11-29 從寫死的 16px 改；點了照這個日期去設備／空間頁加東西，不能加時只是字、沒有 ›）＋借用資訊 icon 鈕（黃＝沒填、綠勾＝填了）＋展開鈕；
  第二行 標籤（類別與類型併成一個「設備・小量」，2026-12-01 Bernard，桌機同；訂單頁的訂單卡與編輯日期彈窗也是同一套字：設備・小量／設備・大量／空間・個人／空間・團體，2026-12-04；＋組合 chip）與這張單的押金；過期的在標籤右邊多一個黃色 chip（見「過期的單整個鎖住」）；品項＝圖片、名稱／押金上下排、名稱右邊 − 數量 ＋（有框 36px，同設備頁明細面板）。
  **品項列上沒有 ✕，往左滑露出刪除鈕**（`CartList` 的 `ItemRow`：原生橫向捲動＋scroll-snap，不寫手勢；桌機照舊 ✕）。
  **左右滑只給品項列**：包住清單的捲動容器要寫 `overflow-x-hidden`——只寫 `overflow-y-auto` 時 x 也會變 auto，裡面有東西凸出去幾 px（撐大點擊範圍的 `after:-inset-1`）整個清單就會跟著左右晃。
  手機預設全部展開（`expandedEquipment`／`expandedSpace` 在手機上記的是「收起來的」）。選取模式下第一行放不下，收掉 › 與借用資訊鈕，點日期＝選取這張單。
- **清單裡組合自己一列、一組算 1 件**（2026-12-03 Bernard，桌機手機同；原本是表頭的組合標籤、零件各列一列）：購物車存的還是零件（`calcBundles` 湊組），`CartList` 先列湊成的組合（圖、名稱＋「組合」標籤、下面一行內含零件、− 組數 ＋、押金以組計），再列湊不成組的單件（數量＝扣掉組合用掉的）。
  Profile 的「修改訂單」（`ModifyOrderDialog`）同一套（2026-12-04 Bernard）：組合一列、可借＝最多幾組，小計不再寫「（含…整組算 1 件）」；
  名稱＋小「組合」標籤（高 20＝那行字、text-2xs，不用 28px 的 `CHIP`）＋chevron 是開關，點了在原地展開零件（彈窗裡不再開彈窗），預設收著。按儲存後關掉視窗、跳 toast「已更新訂單」＋復原（把改之前的品項再存一次；中間被別人借走會復原失敗，toast 說明）。
  組合那一列的 − ＋ ✕ 一次動所有零件（`changeSet`；✕＝整組刪掉），零件缺貨時那一列標出來、可以「拆開」（缺貨的零件減到可借數量）；單件那一列的 ✕ 只拿掉單件那幾個。件數（標題、每張單、Header／分頁列徽章）都用 `cartHelpers.cartItemCount(cart, bundles)`，組合一組算 1。
- **整區都借寫「全部」**（2026-12-06 Bernard，桌機手機同）：清單裡一區的開放格子全借時寫「中庭（全部）」，不一格一格列（`CartList`；訂單明細 `OrderDetail` 本來就這樣）。
- **訂單頁搜尋＋篩選**（2026-12-06 Bernard，桌機手機同；`ProfilePage` 的 `RentalHistorySection`）：上面那一列＝搜尋框（`SearchBox`，桌機 `w-56`、手機撐滿）＋篩選鈕（同設備頁，有篩選時粉點）＋使用說明，這列捲動時黏住。
  搜尋比對單號、品項名稱（中英）、日期、使用原因；篩選鈕點了往下彈出選單（`FilterMenu`，2026-12-07 Bernard，原本是下面展開一區灰鈕）：左欄種類／狀態／月份、右欄勾選——都多選，沒選＝全部：種類四種、狀態（卡片上會出現的七種，含待取件、待繳罰款）、月份＝1～12 月、不分年（2026-12-07 Bernard），借用期間碰到其中一個月就列（`timeUtils.monthsTouched`，跨年照算）；重置清掉篩選、不清搜尋。
  **篩不出東西的選項不給點**（2026-12-07 Bernard）：在搜尋＋另外兩組條件下沒有任何一張單是這個值，那個選項就停用（20%、not-allowed）；同一組裡是「或」，所以算的時候不看自己這組。已經勾著的照樣能取消（`ProfilePage` 的 `reachable`、`FilterMenu` 選項的 `disabled`）。
- **每張單的表頭黏在清單頂端**（2026-12-03 Bernard，桌機手機同）：日期、標籤、按鈕、過期提示那幾行捲動時黏住，只有下面的品項在捲，捲到下一張單時被推上去（`CartList` 每組最上面包一層 `sticky top-0 bg-black`）。頁面標題「清單 (N)」與選取鈕本來就在捲動區外面、不動。
- **過期的單整個鎖住**（2026-11-20，Bernard 定，桌機手機都一樣）：日期過期的單只能改日期（標籤右邊的黃色 chip「已過期，重選日期 ✎」，點了開 `DateEditDialog`；2026-12-07 Bernard，原本是標籤下面整條黃色的第三行）或整張刪掉（選取 → 清除），裡面的品項不能動——
  品項清單變淡＋`inert`（數量、✕、左滑、點圖放大都不作用，`CartList`），日期黃字（2026-12-07 Bernard：比灰字明顯，同日期列的已過期）、押金與標籤照常白字（同日 Bernard：不用跟著變灰），**展開鈕不變灰**（還能收起展開）。
- **驗證寬度**：手機以 375px 為基準寬度檢查，後台以 1280px 為最窄桌面寬度，橫向都不得出現頁面級卷軸。自動截圖不要登入 `sccdsa` 開 `/admin`：2FA 未綁定時每次載入都會重建未驗證的 factor，後台版面由人工確認。

## 已知 Tech Debt

- **過大頁面／元件**：`ProfilePage`、`SpacePage`、`RentalListPage`、`DatePickerBar`、`CartList` 皆 700–820 行，做手機版動到時順手拆 hook。
- **`DateSelectionContext` 複雜度**：一個 context 同時管設備／空間日期，可拆成兩個 context 降低耦合與 re-render。
- **CSS 雙軌並行**：Tailwind v4 與舊 `css/*.css` 共存（2026-11-30 清掉沒用到的樣式後剩五檔約 570 行：common＝容器／checkbox／Toast／隱藏捲軸、booking＝日曆日期數字、numbered-area＝A5F 地圖、scrollbar、animations＝共用動畫照規定留著），Header／Footer、清單空狀態、字型族已搬完，其餘長期漸進遷移。
- ~~**Bundle 過大**~~：已用 `React.lazy` 做路由層 code-splitting（`App.tsx`），`jspdf`+`html2canvas` 改在下載收據時動態 import。
- ~~**Storage key 命名混用**~~：已抽 `utils/storageKeys.ts`（receipts／notifications）與 `utils/authStorage.ts`（登入）集中管理。

## 程式風格規則

- 註解以繁體中文為主，符合既有慣例。
- **前台文字中英分開**：不要再寫「Login 登入」並列，一律 `const t = useT()` 後 `{t('Login', '登入')}`（也可傳 JSX）；
  桌機 Footer 右下直接寫字切換（中文介面寫「EN」、英文介面寫「中文」＝點了切過去的那個，2026-11-29 從地球 icon 改）、手機在「我的」的語言內頁，預設中文。後台 `/admin` 不切換。
  PDF 收據（`components/profile/OrderReceipt`）跟著介面語言、只出一種語言（2026-12-04 Bernard，原本中英並列）；品項名稱用 `useItemName`，借用人與使用原因照填的原樣。
  設備、組合、教室的名稱用 `useItemName()`（`equipmentService`，依 id 查 `en_name`，空白退回中文）：訂單與購物車存的是中文名快照，不要直接顯示 `item.name`。
- **提示文字（Toast、ConfirmDialog、alert、錯誤訊息）一律中英兩版、各自維護**（2026-10-23 定）：
  元件內用 `t(英, 中)`、ConfirmDialog 的 `messageEn`；hook／service／事件裡用 `tr(英, 中)`（`stores/langStore`，讀當下語言）。
  SQL `raise exception` 維持中文，英文在 `utils/serverErrors.ts` 對照——**新增或修改學生會看到的 server 錯誤時，那裡要一起加英文**。
  新寫的提示文字直接附英文；既有英文由使用者校稿後可直接改。
- **說明文字不寫死在元件裡**（2026-11-02 定，2026-11-03 分兩層）：
  段落型頁（ⓘ 使用教學／系學會）走 `site_sections`——一頁一串段落，一段＝標題＋一串積木（段落／編號條列／項目＋說明／連結／聯絡方式，存 `blocks` jsonb）；
  後台段落清單拖曳排序、點一列右側滑入面板改標題與積木（積木也拖曳、增刪），標題顯示時自動編號；內建段落在 `data/siteSections.ts`，前台 `SectionsContent` 用 `useSiteSections(page)`。
  欄位型（關於／聯絡方式／延期規則）走 `site_content`：在 `data/siteContent.ts` 加 key（含中英內建預設），元件用 `useSiteContent()`；條列用 `zipLines`。
  Toast／錯誤訊息等綁行為的提示文字不走這套。
- 檔頭常有 `/** 功能說明 */` 區塊註解。
- 路徑 alias：`@/*` → `src/*`。
- TypeScript 設定為 `strict: true`，並啟用 `noUnusedLocals` 與 `noUnusedParameters`，build 時型別錯誤會擋住。
- **hover 一律即時變化，不加 fade**（2026-10-23 定）：hover 變色／變透明不要寫 `transition-colors`、`transition-opacity`、`transition`；
  非 hover 的動畫照常（展開收合、刪除淡出、選取模式位移、chevron 旋轉、圖片 hover 放大這類 transform）。
- **hover＝它的 active 狀態**（2026-11-10 定為總原則，前後台同；樣式在 `components/common/btn.ts`、`navItem.ts`，不另寫 hover／disabled class）：
  滑過去直接顯示「選中／開著」時的樣子，不是單純變淡。**只有本身沒有 active 狀態的按鈕才用 `BTN` 的整顆 50%**（送出這類 CTA、純 icon 鈕、文字連結）。停用一律整顆 20%。
  - 灰底鈕（`bg-gray-dark`）接 `BTN_INVERT`：hover＝白底黑字（`toolBtn`／`textBtn`、`filled` 下拉、日期鈕、分頁膠囊、`BTN_TOOL`，開著／選中時也是白底黑字）；灰框的表單下拉 hover＝展開時的白框。
    搜尋框（`adminUi` 的 `SearchBox`，前後台）同一套：hover／focus＝白底黑字，icon 黑、佔位字 gray-mid、清除鈕 hover 黑、反白黑底白字（2026-12-03 Bernard；原本 focus 是 gray-mid 底）。
    全站的反白（`::selection` 白底黑字，`css/common.css`）包在 `@layer base` 裡，白底的元件才能用 `selection:` 蓋過去——Bernard 以為搜尋框不能全選，其實是選了看不出來。
  - 左側選單／分類膠囊走 `navItemCls`：未選中 hover＝選中的白底黑字；選中是 gray-dark 底的次層項目（空間頁子分類）hover 用 `NAV_HOVER` 灰底，專案許可區 hover 黃字。
  - 線框鈕（白線白字）接 `BTN_OUTLINE`：hover 反白＝白底黑字，只給動作型（後台 `actionBtn`、購物車「＋ 新增」、型錄 − ＋），toggle 不用；連結版（登入頁兩張卡）自己寫 `hover:bg-white hover:border-white hover:text-black`。
  - 圖例兼狀態篩選（設備／空間頁左下角，`btn.ts` 的 `legendFilterCls`）：選中白字、不加 hover；沒選中灰字，hover＝白字（2026-12-03 Bernard，原本整顆 50%）。
  - 危險動作（前後台側欄「登出」）：hover 紅字＋gray-dark 底，不用選中的白底。
  - 滑過就出現說明框的 ⓘ（借用資訊的負責老師、修改日期視窗右上角、設備／教室表頭的待繳押金）：游標一律 `cursor-default`、不變淡，說明框出現就是回饋（2026-12-04 Bernard）；點了會開視窗的 ⓘ（Header、組合「內容」欄）才是手指。
  - **已經是 active 的不加 hover**：選中的膠囊、目前所在頁的 icon（Footer /profile 頭像、Header /cart）、開著下拉／彈出清單的開關鈕（Header 通知鈴、Footer 連結）——寫 `${active ? 'cursor-pointer' : BTN}`。
  - `<a>` 沒有 :enabled，直接寫 `hover:opacity-50`（或對應的 active 樣子）；仍可點、點了跳提示的 aria-disabled 鈕自己寫 `opacity-20 cursor-not-allowed`。Profile 訂單卡整列 hover 反白是卡片不是按鈕，維持。
- **顏色只用 `src/index.css` `@theme` 的 token**（2026-11-01 定，前後台同一套；`--color-*: initial` 已關掉 Tailwind 預設色盤，寫 `text-zinc-400` 會沒效果、build 不擋）：
  黑白＋四階灰 `gray-light`（輔助文字）／`gray-mid`（線、框、佔位）／`gray-dark`（灰鈕、chip、tooltip、選單 hover 底，2026-11-02 加，前後台灰鈕同這個）／`gray-darker`（面板底）；狀態色 `green`／`pink`（品牌粉）／`error`／`yellow`／`orange`／`cyan`，意義表在 token 註解。
  不寫 hex、不寫 `text-[#…]`；inline style 用 `var(--color-xxx)`。透明層只給疊在別的東西上的（表格列 hover、遮罩），只有 `white/10`、`white/50`、`black/80`；鈕／chip 本身的底是「一個東西」，用 `gray-dark` 不用 `white/10`；地圖可借用＝`green/50`。
  數字徽章一律 `btn.ts` 的 `BADGE`（2026-12-01 Bernard：前後台統一成後台那款 20px、圓角 8px，**純色底、不疊透明度**）：灰鈕上的 gray-mid 白字（選中／hover gray-light 黑字）、購物車白底黑字、未讀粉底黑字。例外：手機底部分頁列蓋在 icon 上的購物車數量（2026-12-06 Bernard 嫌 20px 太大）＝16px 高、10px 字、2px 黑框隔開白色 icon（`BottomNav`，同 Material 3 大徽章）。
  訂單狀態 chip 前後台同一份顏色（`adminUi` 的 `STATUS_META`，已取消＝gray-light 黑字，2026-12-01 對齊後台）。
  有色底的 chip 一律黑字。舊 `css/colors.css` 與 `.text-gray-scale*` 已刪，`hover:text-white` 不用再加 `!`。
- **頁面外框四邊一樣寬**（2026-11-11 定，前台）：`--gutter`（`css/common.css`，桌機 `max(1.2rem, 2vw)`、手機 1rem〔2026-11-20 從 1.5rem 縮小〕）＝`.container` 左右、Header 的 `mt`、Footer 的 `pb`；頁面 `main` 的上距寫 `pt-[calc(var(--gutter)+4rem)]`（手機 `+3rem`）留給 Header。
  手機 Header 那一帶共 64px（上 16、icon 24、下 24）＝Material 3 頂部列的高度，iOS 是 44；2026-11-21 Bernard 問過會不會太窄，確認是業界標準、維持
  （電腦模擬器裡網頁頂端就是畫面邊緣所以顯得擠，真機上面還有網址列／狀態列）。後台 `AdminLayout` 有自己的邊距，不套。
- **圓角三級**（2026-10-22 定）：`rounded-lg` 8px＝按鈕、chip、左側選單膠囊（chip 一律用 `components/common/btn.ts` 的 `CHIP`：
  h-7／px-3／text-xs＝28px 高、14px 字（手機 12px），2026-12-03 Bernard 從 24px／12px 放大（中文 12px 太小；28px＝清單「資訊已填／新增」小按鈕的高度）；前後台同；底色字色各處自己給，有 icon 加 `!pl-2 gap-1`；
  `leading-none`、用字本身置中、不補 padding：中文墨跡高度是奇數，28px 裡一定差 1px，補了只是從偏上變偏下，2026-12-03 量過）；
  `rounded-xl` 12px＝tooltip（待繳押金 ⓘ）、地圖說明框與覆蓋提示、後台大縮圖（Toast 2026-11-01 改 8px，表格小縮圖 6px 改 8px）；
  `rounded-2xl` 16px＝彈窗（ConfirmDialog／InfoDialog 等 lightbox）與下拉選單、訂單卡片，以及登入頁高 56px 以上的大按鈕／輸入框。
  **圓框裡的圓框**（2026-12-01 Bernard）：內層貼著外層的角（上、左或下、右只隔外層的 padding）時，內層圓角＝外層圓角 − padding（例：下拉清單 `rounded-2xl` 16px＋`p-2` 8px → 選項與搜尋框 `rounded-lg` 8px）；
  padding ≥ 外層圓角（例：彈窗 16px 圓角、24px 內距裡的按鈕）時已經不算同心，內層照它自己的圓角等級；內層不在角落（例：標題列下面的縮圖）也一樣。框線不另外扣。
  2026-12-01 全站掃過，只有後台下拉清單與清單頁過期黃條裡的鉛筆鈕不合，已改；同日下拉清單與後台日期 popover 從 8px 改回 16px（下拉選單那級）。
  黑底上的大線框（Profile 訂單卡、型錄兩張卡、登入頁線框鈕）與彈窗的框（所有 `dialog-box`、通知面板、日期列「已選日期」、營業時間點日期的小視窗）框寬 `border-[1.5px]`（2026-12-01 Bernard：1px 太細）；
  **彈出來的框一律 1.5px**（2026-12-06 Bernard，前後台同）：下拉清單（`Select`，前後台共用）、Footer 連結選單也是，裡面的選項離外框 8px（原本 4px，太擠）；新做的彈出選單照這個。
  本來就沒有框的彈出（tooltip、現況的浮出卡片這類 gray-dark 底的）不加框，也不畫指向觸發點的小三角形（2026-12-07 Bernard：全站拿掉）。
  輸入框、小的線框鈕（`BTN_OUTLINE`）維持 1px。
- **垃圾桶 vs 圓圈 X**（2026-12-04 Bernard 同意）：垃圾桶（`delete`）＝真的刪掉、東西就不見（清單刪品項／「清除」、空間頁清掉選格、後台刪組合／段落／休息日）；取消但留紀錄的用圓圈 X（`cancel`，訂單頁「取消訂單」：訂單變「已取消」、照樣查得到）。新的按鈕照這個選。
- **對話框按 Enter＝確認**（2026-11-14 定，前後台同）：`ConfirmDialog`／`FormDialog` 內建；自己用 `createPortal` 寫的對話框要接 `hooks/useEnterConfirm(open, onConfirm, canConfirm)`
  （多層對話框只有最上面那個收；選字中、textarea、焦點在按鈕上、下拉清單用掉的 Enter 不搶）。刪除、取消訂單這類收不回來的確認不接（`variant="danger"` 自動排除）。
- **彈窗的按鈕**（2026-12-07 Bernard，前後台同）：按鈕上面不畫橫線；主要鈕（確認／儲存／送出）＝`btn.ts` 的 `DIALOG_CTA`＋`bg-white`（實心 36px、白底黑字），危險動作（刪除、取消訂單；`ConfirmDialog` 的 `variant="danger"`）＝`bg-error` 黑字；取消照舊灰字、沒有底。
  兩個動作都要的（「單件加入｜整組加入」）次要的那顆在主要鈕左邊、同尺寸 gray-dark 底白字（`ConfirmDialog` 的 `secondaryText`／`onSecondary`），兩顆實心鈕之間 12px。
  按鈕離內容、離彈窗底邊各 24px（＝左右內距）。只有一段文字的確認框（`ConfirmDialog` 沒有 children），文字上下距都是 16px（2026-12-07 Bernard：上下寫一樣的數字；原本為了行高留白下距補成 18）。小的彈出框（後台日期區間的「完成」、營業時間點日期的「新增」「刪除整段」）用同一顆鈕。新的彈窗照這個，不要再寫純文字的確認鈕。
- **彈窗開關都有動畫**（2026-11-29 Bernard，前後台同）：開＝背景淡入、框從 95% 放大，關＝反向。自己用 `createPortal` 寫的彈窗：背景那層 `ref={useDialogExit()}`＋class `dialog-backdrop`、框加 `dialog-box`
  （`hooks/useDialogExit`，動畫在 `css/animations.css`）。關掉時元件已卸載，hook 把最後的畫面複製一份播完再移除，所以父層 `{x && <Dialog/>}` 直接拿掉也有關的動畫、呼叫端不用改。
  Esc 關閉（前台的順便鎖背景捲動）用 `hooks/useEscClose(open, onClose, lockScroll)`，不要再各寫一份 keydown。
  X 關閉鈕一律 `components/common/CloseButton`（看起來 24px、可點範圍 ::after 撐到 44px）；點圖放大用 `components/common/ImageLightbox`（清單、設備、教室共用，2026-12-01；2026-12-06 Bernard：圖片最大 960×720、左右至少留 `--gutter` 不貼螢幕邊（寬圖被寬度卡住、高圖被高度卡住，小圖不放大），手機 X 在圖片右上角外面、離圖 12px——放螢幕右上角會疊在透出來的 Header icon 上；桌機 X 固定在同一個位置、不跟著圖片大小跑（2026-12-07 Bernard）：右緣對齊 `--gutter`、高度＝頁面第一行〔返回箭頭那行，同 Toast〕，圖片左右各再讓出 36px 不壓到它）。
- **Toast 位置**（2026-12-01 Bernard，`css/common.css` 的 `.toast`，前後台同）：桌機在 Header 下面、與頁面第一行內容同高（`top: var(--gutter)+4rem`＝`main` 的上距），右緣對齊 `--gutter`（同 Header 的 icon），從右邊滑進來；
  手機在底部分頁列（62px）上方隔一個 gutter、置中，從下面浮上來（常見的 snackbar 位置）。原本桌機 64px／右 32px、手機上面 16px 蓋住 Header，是舊靜態站沿用下來的。
  2026-12-03 Bernard：桌機改成跟返回箭頭那一行上下置中（`top`＝main 的上距＋12px、`translate: 0 -50%`，字多換行也一樣置中；跟設備／空間頁右上角的搜尋列同一條中線，toast 出來時剛好蓋住它）。
- **下拉選單一律用 `components/admin/adminUi` 的 `Select`，不寫原生 `<select>`**（2026-11-02 定，前後台同；原生展開的清單改不了樣式）：
  表單用預設（透明底灰框，跟容器底色）、工具列用 `filled`、卡片列裡的小下拉用 `size="xs"`，選項多的加 `searchable`；選項帶一個數字（例：可借幾個）用 `meta`＋`columns` 在清單頂端寫欄位名稱，數字那欄 64px 置中（2026-12-04 Bernard：比寫在名稱後面的括號好讀；修改訂單的「新增設備」＝設備／可借）。表單下拉的清單跟按鈕一樣寬、名稱太長換行；`filled` 與 `xs` 的清單可以比按鈕寬（2026-12-04 Bernard）。
  不是下拉、但一樣是「點了彈出一串選項」的也照它的樣子：桌機 Footer 右下的連結選單（工作室／專業攝影棚／官網）＝一個框（gray-darker 底、1.5px 框、16px 圓角、p-2）裝三行，每行 36px 高、8px 圓角、hover white/10，字維持原本的 text-sm（2026-12-04 Bernard，原本三張各自有框的卡片）。
  **篩選一律用 `adminUi` 的 `FilterMenu`**（2026-12-07 Bernard：跟後台的下拉一樣，點了往下彈出；前台訂單頁、設備頁與空間頁教室的手機版）：灰底 filter_alt 方鈕（開著白底黑字、有篩選時粉點），清單外觀同 `Select`；
  一律多選，勾選框用全站的圓圈（`.custom-checkbox`，Bernard：用我們多選的設計）。只有一組條件＝直接列選項（狀態篩選在名稱前有圖例色塊）；好幾組＝左右兩欄（Bernard 給的參考圖）：左欄組名（icon、選了幾個的徽章，選中 gray-dark 底），點了右欄換成那組的選項，不用點進點出；
  兩欄 112＋176px，375 寬的手機扣掉兩邊 16px 剛好放得下（中英都量過）。有篩選時左欄最下面（只有一組時在選項下面）多「重置」。桌機設備／空間頁左下角的圖例兼篩選照舊。後台的篩選本來就是 `Select filled`，不動。
- **前面有 icon 的按鈕／選項，icon 那側 padding 少 4px**（例：`pl-3 pr-4`，參考 ProfilePage 左側選單）：
  Material Symbols 的圖形四周自帶約 2–4px 留白，數值等距看起來會偏寬；同 Material 3 按鈕規格（有 icon 側 16dp、另一側 24dp）。
  補償放在外框 padding，不要用 icon 負邊距。
- **按鈕裡有文字，先去掉文字本身的 line-height（`leading-none`）再調 padding**（2026-11-29 Bernard 定）：
  高度靠 padding 撐的按鈕／標籤，line-height 會在字的上下各多一截看不見的留白，padding 寫多少看起來就不是多少；`leading-none` 之後，看到的留白才是寫的數字。
  會換行的文字不要用（行會黏在一起）。固定高度＋`items-center` 置中的（`h-11` 的鈕、`CHIP` 的 `h-6`）也一樣加 `leading-none`，用字本身置中（2026-11-30 Bernard）；
  字只會落在整數裝置像素上，改了 line-height 可能差 1px，加完要量。還是偏的才補上方 padding，而且依字級量（`CHIP` 量過不用補，見 `components/common/btn.ts`）。
  2026-12-01 加了 `BTN_TOOL`、後台 `toolBtn`（固定高度，中文量過正好置中），以及高度靠 padding 撐的 `NAV_ITEM`、空間頁 `SUB_ITEM`、後台 `actionBtn`、通知面板「全部已讀」——
  高度維持原本（Bernard），padding 改成扣掉行高後的實際數字：`NAV_ITEM` 上下 9px（手機 8）＝桌機 38／手機 36，沒 icon 的 11px；`SUB_ITEM` 8px＝34；`actionBtn` 7px（手機 6）＝30。
- **舊 `css/*.css` 不可再定義與 Tailwind 同名的 class**（如 `.cursor-pointer`、`.opacity-30`）：未分層的規則永遠蓋過
  Tailwind 的 `disabled:`／`hover:` 變體（2026-10-22 停用按鈕仍顯示 pointer 即此因，booking.css 裡的同名 class 已刪）。
- **英文字距**（2026-10-27 定，2026-11-01 補 EN 模式）：有英文就要有字距（Inter 官方 Dynamic Metrics，`src/index.css` 依字級 token 給 `--tracking-en`），中文不套。
  中文模式：純英數元素（含日期、金額、單號、學號、英數輸入框）一律寫 `font-english`；中英混排的容器標 `font-chinese`、裡面的英數再包 `font-english`。
  EN 模式：`html[lang="en"]` 全域套字距、不必逐個加；`font-chinese` 子樹與 icon 除外——所以會隨語言切換的文字（t／tr）不要標 `font-chinese`，
  `font-chinese` 只給 DB 中文資料與寫死的中文。後台 `AdminLayout` 把 `<html lang>` 固定 zh-TW。舊的 `font-['Inter',…]` 寫法已全數移除，不要再寫。
  `font-english` 的字型也接 Noto Sans TC（2026-12-01）：裡面混到中文（t() 切成中文、日期旁的中文字）不會掉到系統字型，但會吃到英文字距（字級越大越緊，最多 −2%）。
