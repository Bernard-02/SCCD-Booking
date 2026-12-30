-- SCCD Booking — 後台帳號登入滿 12 小時權限失效（2026-11-06）；2FA 2026-11-07 先關閉，見下方註解掉的 aal 那行
-- 後台在學會共用電腦上用：只有帳密不夠，admin session 也不能一直續。前端（MfaGate、authStorage.isLoginExpired）只是畫面，這裡才是真正的防線：
-- 後台 RPC 與 RLS 的權限判斷全都走 user_role()，只改這支就全部涵蓋。
-- 2FA 看 JWT 的 aal（通過驗證碼才是 aal2，帳密或 Google 登入都只到 aal1）。
-- 不用 Supabase Pro 的 Time-box：那是全專案設定，學生也會一起被登出。
-- 登入時間看 auth.sessions.created_at（token 續期不會變）；session 被刪（登出、改密碼）時權限也立刻失效，不必等 access token 到期。
-- 期限要改：這裡的 interval 和 src/utils/authStorage.ts 的 ADMIN_SESSION_MS 一起改。
-- 使用方式（2FA 關閉）：先在 SQL Editor 貼上執行（可重複執行），再上線 MFA_ENABLED = false 的前端；順序反了，後台會判定沒權限、把人登出。
-- 2FA 開回來：先上線 AdminRoute 的 MFA_ENABLED = true（沒有 MfaGate 就沒地方輸入驗證碼，後台會全部失效），再取消下面 aal 那行的註解、重貼這份。
-- 還原：重貼 schema.sql 裡的 user_role()（create 改成 create or replace）。

-- 先確認讀得到 auth.sessions：user_role() 是全站權限判斷，讀不到會讓所有查詢報錯，這行失敗就整份不套用
select 1 from auth.sessions limit 1;

create or replace function public.user_role()
returns text
language sql
security definer set search_path = public
stable
as $$
  select coalesce((
    select case
      when s.role = 'admin' and (
        -- auth.jwt() ->> 'aal' is distinct from 'aal2' or
        not exists (
          select 1 from auth.sessions a
          where a.id = (auth.jwt() ->> 'session_id')::uuid
            and a.created_at > now() - interval '12 hours'
        )
      ) then 'anon'
      else s.role
    end
    from public.students s
    where s.id = auth.uid()
  ), 'anon');
$$;
