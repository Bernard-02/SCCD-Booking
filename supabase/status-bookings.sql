-- 現況的逐筆借用（2026-12-01）：前台設備現況（src/components/equipment/EquipmentStatus.tsx）與空間現況（src/components/common/DailyStatus.tsx）
-- 用來列出這段期間是誰借、借幾個、哪幾天。
-- 借用人只給登入的人看：學號＋名字只留頭尾（王O明），學生要協調可以找到人；訪客只看得到數量與日期。完整名字不會離開資料庫。
-- 逾期沒還的單一直佔到還回來（docs/rental-rules.md），過了歸還日照樣列出。在 Supabase SQL Editor 執行（可重複執行）。

-- 名字只留頭尾：三個字以上＝頭＋O＋尾（王O明、歐陽小明→歐O明），兩個字＝頭＋O，一個字照舊
create or replace function public.mask_name(p_name text)
returns text
language sql
immutable
as $$
  select case
    when char_length(p_name) >= 3 then left(p_name, 1) || 'O' || right(p_name, 1)
    when char_length(p_name) = 2 then left(p_name, 1) || 'O'
    else p_name
  end;
$$;

-- 設備：每一筆＝數量、起訖、分時段設備只佔的那幾天（days）、狀態、借用人、使用原因（2026-12-15 加，同空間只給登入的人看）
-- 回傳欄位變了，create or replace 改不了，要先 drop
drop function if exists public.equipment_bookings(date, date);
create function public.equipment_bookings(p_start date, p_end date)
returns table(item_id text, quantity int, start_date date, end_date date, days date[], status text, borrower text, reason text)
language sql
security definer set search_path = public
stable
as $$
  select oi.item_id, oi.quantity, o.start_date, o.end_date, oi.days, o.status,
    case when auth.uid() is not null then s.student_id || ' ' || public.mask_name(s.name) end as borrower,
    case when auth.uid() is not null then o.reason end as reason
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.students s on s.id = o.student_id
  where oi.item_type = 'equipment'
    and o.status in ('pending', 'in-progress', 'overdue')
    and o.start_date <= p_end
    and (o.end_date >= p_start or o.status = 'overdue')
  order by oi.item_id, o.start_date;
$$;

-- 空間（編號區格子＋教室）：每一筆＝起訖、狀態、借用人（一格同時只有一個人借）、使用原因（2026-12-03 加，同借用人只給登入的人看）
-- 回傳欄位變了，create or replace 改不了，要先 drop
drop function if exists public.space_bookings(date, date);
create function public.space_bookings(p_start date, p_end date)
returns table(item_id text, start_date date, end_date date, status text, borrower text, reason text)
language sql
security definer set search_path = public
stable
as $$
  select oi.item_id, o.start_date, o.end_date, o.status,
    case when auth.uid() is not null then s.student_id || ' ' || public.mask_name(s.name) end as borrower,
    case when auth.uid() is not null then o.reason end as reason
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.students s on s.id = o.student_id
  where oi.item_type in ('space-block', 'classroom')
    and o.status in ('pending', 'in-progress', 'overdue')
    and o.start_date <= p_end
    and (o.end_date >= p_start or o.status = 'overdue')
  order by oi.item_id, o.start_date;
$$;
