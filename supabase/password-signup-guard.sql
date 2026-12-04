-- =============================================================
-- 2026-12-03 學號密碼帳號也要先登記（Bernard：只有後台匯入／登記的帳號才能登入）
-- 使用方式：Supabase Dashboard → SQL Editor → 貼上 → Run（可重複執行）
--
-- 問題：Supabase 開放註冊（Google 第一次登入要靠它建帳號，不能關），anon key 又在前端程式碼裡，
-- 任何人都能直接打 signUp 建一個學號密碼帳號：handle_new_user 的非 Google 那條不檢查登記名單，
-- 學號、姓名、年級都照對方填的寫進 students。拿學生的學校信箱註冊的話，本人之後用 Google 登入還可能接到這個別人設了密碼的帳號上。
--
-- 改成：不是 Google 建立的帳號（signUp、Dashboard「Add user」都算）
--   1. 學校信箱一律擋（學校帳號只能走 Google）
--   2. Email 要先在後台會員管理「新增會員」登記過（login_allowlist.email）
-- 只擋新建立，已經有的帳號（sccdsa、測試帳號 sccdtest）照常登入。
-- 以後要開測試帳號：會員管理新增會員、Email 填非學校信箱（例 test02@example.com），再用那個 Email 註冊。
-- =============================================================

create or replace function public.guard_password_signup()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' then
    return new; -- Google 的檢查（學校網域、登記名單）在 handle_new_user（members-v2.sql）
  end if;
  if lower(new.email) like '%usc.edu.tw' then
    raise exception '請使用學校 Google 帳號登入';
  end if;
  if not exists (select 1 from public.login_allowlist where lower(email) = lower(new.email)) then
    raise exception '此帳號尚未登記，請聯繫系學會';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_password_signup on auth.users;
create trigger guard_password_signup
  before insert on auth.users
  for each row execute function public.guard_password_signup();
