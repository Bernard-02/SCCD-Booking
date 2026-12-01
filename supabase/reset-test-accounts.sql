-- =============================================================
-- 2026-12-01 重置測試過的真實帳號（學校 Google 帳號）：清掉借用紀錄，帳號本身留著、照常能登入
-- 使用方式：Supabase Dashboard → SQL Editor。先貼「1. 預覽」Run，名單對了再貼「2. 重置」Run（可重複執行）。
-- 前置：orders-rpc.sql 要先重貼（流水號改成「今年最大號 + 1」）——還是舊的「筆數 + 1」時，刪掉部分訂單後送單會撞號送不出去。
--
-- 清掉：訂單（含品項、子單）、自己的通知、後台收到關於他的通知、購物車（清空並蓋過本機那份）、停權與逾期天數。
-- 留著：登入帳號、學生資料（姓名、年級、班級、手機、會費）、登記名單、系學會身份與值班表
--   （刪帳號會連 staff_members 一起刪，所以不刪帳號）。
-- 證明檔（Storage → proofs → 帳號 id 的資料夾）SQL 刪不了，有的話到 Storage 手動刪。
--
-- 要重置哪些帳號＝兩段的 targets：預設是學校信箱（usc.edu.tw）、不是 admin。
-- 只要其中幾個，兩段都改成例如 where student_id in ('A111144048', 'A112144002')。
-- =============================================================

-- ---------- 1. 預覽（只讀，不會改任何東西）----------
with targets as (
  select id, student_id, name, email from public.students
  where email ilike '%usc.edu.tw' and role <> 'admin'
)
select t.student_id as 學號, t.name as 姓名, t.email,
  (select count(*) from public.orders o where o.student_id = t.id) as 訂單,
  (select count(*) from public.notifications n where n.student_id = t.id) as 通知,
  (select jsonb_array_length(c.items) from public.carts c where c.user_id = t.id) as 購物車品項
from targets t
order by t.student_id;


-- ---------- 2. 重置（一個 statement，全部成功或全部不動；結果列出每個帳號清掉多少）----------
with targets as (
  select id, student_id from public.students
  where email ilike '%usc.edu.tw' and role <> 'admin'
),
-- 訂單：品項跟著刪（on delete cascade）；子單同一個人，一起刪
del_orders as (
  delete from public.orders o using targets t where o.student_id = t.id
  returning o.student_id
),
-- 通知：自己的，加上後台收到的「某某送出訂單…」（連結 /admin/orders?student=學號）
del_notes as (
  delete from public.notifications n using targets t
  where n.student_id = t.id or n.link = '/admin/orders?student=' || t.student_id
  returning n.id
),
-- 購物車：清空、時間設成現在——帳號那份比本機新，下次開 app 本機也跟著清掉（直接刪掉那列的話，本機那份會再推上來）
clear_carts as (
  update public.carts c set items = '[]', details = '{}', updated_at = now()
  from targets t where c.user_id = t.id
  returning c.user_id
),
reset_students as (
  update public.students s set account_level = 0, overdue_days = 0
  from targets t where s.id = t.id
  returning s.id, s.student_id
)
select r.student_id as 學號,
  (select count(*) from del_orders d where d.student_id = r.id) as 刪掉訂單,
  (select count(*) from del_notes) as 刪掉通知_全部合計,
  (select count(*) from clear_carts) as 清空購物車_全部合計
from reset_students r
order by r.student_id;
