-- SCCD Booking — 送單 RPC
-- 一次 checkout 可能含多個時段（多張訂單），全部包在同一個 transaction：
-- 要嘛全部成立（訂單＋品項＋通知），要嘛全部不算，不會有半張訂單。
-- 使用方式：SQL Editor 貼上執行一次（可重複執行）。

-- 分時段的設備（雷切機）只借其中幾天（2026-11-14 Bernard 定：型錄按加入清單開視窗，一天一列選午班／晚班，可以跨天）：
-- days＝這個品項實際佔用的日子，null＝整段每一天（一般設備一律 null）。佔用的計算都要看它：
-- 這支的 submit_orders／equipment_reserved、partial-availability.sql 的 equipment_reserved_daily；
-- 延期（partial-extend.sql、admin-actions.sql）遇到有 days 的品項不查撞期——延期不會多佔日子。
-- 加了這欄之後要接著重貼：partial-availability.sql → partial-extend.sql → admin-actions.sql
alter table public.order_items add column if not exists days date[];

-- 既有資料庫先更新本檔，再更新 partial-availability、modify-order、partial-extend、admin-actions。
-- 逐日佔用只供 RPC 內部使用。一般設備含首尾兩天，逾期算到查詢結束。
create or replace function public.equipment_usage_by_day(
  p_start date, p_end date, p_item text default null, p_exclude bigint default null
) returns table(item_id text, day date, reserved bigint, on_hold bigint)
language sql stable security invoker set search_path = public
as $$
  select oi.item_id, d.day::date, sum(oi.quantity)::bigint,
         coalesce(sum(oi.quantity) filter (
           where (o.status = 'pending' and o.deposit_paid_at is null)
              or (oi.pickup_pending and o.booking_type = 'little')
         ), 0)::bigint
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  cross join lateral generate_series(greatest(o.start_date, p_start)::timestamp,
    (case when o.status = 'overdue' then p_end else least(o.end_date, p_end) end)::timestamp,
    interval '1 day') as d(day)
  where oi.item_type = 'equipment'
    and (p_item is null or oi.item_id = p_item)
    and o.id is distinct from p_exclude
    and o.status in ('pending', 'in-progress', 'overdue')
    and o.start_date <= p_end and (o.end_date >= p_start or o.status = 'overdue')
    and (oi.days is null or d.day::date = any(oi.days))
  group by oi.item_id, d.day;
$$;
revoke execute on function public.equipment_usage_by_day(date,date,text,bigint) from public, anon, authenticated;

-- 同一天加總，跨日取最高。雷切機只檢查要借的班次日期。
create or replace function public.equipment_peak_reserved(
  p_item text, p_start date, p_end date, p_exclude bigint default null, p_days date[] default null
) returns bigint
language sql stable security invoker set search_path = public
as $$
  select coalesce(max(u.reserved), 0)
  from public.equipment_usage_by_day(p_start, p_end, p_item, p_exclude) u
  where p_days is null or u.day = any(p_days);
$$;
revoke execute on function public.equipment_peak_reserved(text,date,date,bigint,date[]) from public, anon, authenticated;

create or replace function public.submit_orders(p_orders jsonb)
returns text[]
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_year int := extract(year from now())::int;
  v_seq int;
  v_order jsonb;
  v_item jsonb;
  v_order_id bigint;
  v_rental text;
  v_numbers text[] := '{}';
  v_equip_dep int;
  v_space_dep int;
  v_stock int;
  v_reserved int;
  v_grade text;
  v_sophomore_up boolean; -- 大二以上（含碩士）；grade 未填從嚴視為大一
  v_is_equip boolean;     -- 本單為設備單（分單後一張單全設備或全空間）
  v_open text;            -- 同類別未歸還單的單號（設備、空間各限一張）
  v_open_type text;       -- 該單的 booking_type（錯誤訊息用）
  v_senior boolean;       -- 大四以上（含延畢的大五、大六）：設備不限天數
  v_as_teacher boolean;   -- 老師名義（押金歸零）
  v_proof text;           -- 證明文件路徑（bucket proofs）
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_total int;            -- 本單件數（設備算數量、整組算 1；空間每格 1）
  v_dep int;              -- 單價（從資料表讀，不信任前端）
  v_active boolean;
  v_name text;            -- 設備名稱（讀資料表的，不信任前端）
  v_shift boolean;        -- 分時段的設備（名稱結尾（午班）／（晚班），目前是雷切機）
  v_days date[];          -- 這個品項要佔用的日子：分時段的設備＝選的那幾天，其餘＝整段每一天
  v_shift_day date;       -- 分時段的設備撞到休息：哪一天
begin
  if v_uid is null then
    raise exception '未登入';
  end if;
  -- 同一帳號的送單依序執行，後一筆才看得到前一筆新增的未歸還訂單。
  perform 1 from public.students where id = v_uid for update;
  -- 停權檢查（情境 7）：未完成清潔歸還者不可再使用預約系統（擋送單，不擋登入）
  if (select account_level from public.students where id = v_uid) >= 5 then
    raise exception '帳號已停權（未完成清潔歸還），無法送出預約，請聯絡系學會';
  end if;
  -- 休學擋單（2026-10-01，後台會員管理標記；欄位見 members.sql）：同停權，只擋新借
  if (select on_leave from public.students where id = v_uid) then
    raise exception '帳號目前標記為休學，暫停租借；復學後請洽系學會恢復';
  end if;
  -- 已畢業（2026-10-04，後台手動標記；欄位見 members.sql）：不能再借。有東西沒還的仍可登入處理歸還
  if (select graduated from public.students where id = v_uid) then
    raise exception '帳號已停用（已畢業），無法送出預約';
  end if;
  -- 罰款欠繳擋單（情境 13，2026-09-26）：有未繳清的罰款者不可再下單（僅擋 student）
  if public.user_role() = 'student' and exists (
    select 1 from public.orders
    where student_id = v_uid and coalesce(penalty_total, 0) > 0 and penalty_paid = false
  ) then
    raise exception '有未繳清的罰款，請先至系學會繳清後再預約';
  end if;
  -- 系學會費（2026-11-07）：只看學生；系秘、admin 不用繳
  if public.user_role() = 'student' and not (select dues_paid from public.students where id = v_uid) then
    raise exception '尚未繳交系學會費，請先至系學會繳交後再預約';
  end if;
  -- 手機號碼（2026-11-14 學會測試後加）：學會要聯絡得到借用人，沒填不能送單；前端清單頁送出前會先請學生填
  if public.user_role() = 'student' and coalesce(trim((select phone from public.students where id = v_uid)), '') = '' then
    raise exception '請先填寫手機號碼再預約';
  end if;
  if p_orders is null or jsonb_array_length(p_orders) = 0 then
    raise exception '沒有可送出的訂單';
  end if;

  -- 年級慣例：'2'–'6' 或含「大二…大六／碩」字樣視為大二以上，其餘（含未填）從嚴視為大一
  select grade into v_grade from public.students where id = v_uid;
  v_sophomore_up := coalesce(v_grade, '') ~ '^[2-6]$'
                 or coalesce(v_grade, '') ~ '(大二|大三|大四|大五|大六|碩)';
  v_senior := coalesce(v_grade, '') ~ '^[4-6]$' or coalesce(v_grade, '') ~ '(大四|大五|大六)';

  for v_order in select * from jsonb_array_elements(p_orders) loop
    -- 寒暑假封鎖（情境 11-a）：學生的租借區間與任一封鎖區間重疊即擋；admin／staff 不受限。
    if public.user_role() = 'student' and exists (
      select 1 from public.rental_blackouts b
      where b.start_date <= (v_order ->> 'end_date')::date
        and b.end_date >= (v_order ->> 'start_date')::date
    ) then
      raise exception '所選租借期間為寒暑假封鎖期，暫不開放租借';
    end if;

    -- 設備／空間分單（rental-rules 新規則 4，2026-10-02 實作）：一張單只能全是設備或全是空間
    if (select count(distinct (i ->> 'item_type' = 'equipment'))
          from jsonb_array_elements(v_order -> 'items') i) > 1 then
      raise exception '設備與空間須分開成兩張訂單';
    end if;
    v_is_equip := (v_order -> 'items' -> 0 ->> 'item_type') = 'equipment';

    -- 基本規則（2026-10-04 補 server 端，原僅前端）：類型配對、數量、日期、天數上限
    if v_order ->> 'booking_type' not in ('little', case when v_is_equip then 'mass-personal' else 'mass-group' end) then
      raise exception '訂單類型不符';
    end if;
    if exists (select 1 from jsonb_array_elements(v_order -> 'items') i
               where coalesce((i ->> 'quantity')::int, 0) < 1
                  or (i ->> 'item_type' <> 'equipment' and (i ->> 'quantity')::int <> 1)) then
      raise exception '數量需為正整數';
    end if;
    if (select count(distinct i ->> 'item_id') from jsonb_array_elements(v_order -> 'items') i)
       <> jsonb_array_length(v_order -> 'items') then
      raise exception '品項重複';
    end if;
    -- 設備：湊滿的組合算 1 件（equipment-bundles.sql）；空間每格 1
    if v_is_equip then
      select o_units into v_total from public.equipment_bundle_calc(v_order -> 'items');
    else
      select sum((i ->> 'quantity')::int) into v_total from jsonb_array_elements(v_order -> 'items') i;
    end if;
    if v_is_equip and v_order ->> 'booking_type' = 'little' and v_total > 9 then
      raise exception '小量訂單最多 9 件（目前 % 件，整組算 1 件）', v_total;
    end if;
    if v_order ->> 'booking_type' <> 'little' and v_total < 10 then
      raise exception '大量／團體訂單需滿 10 件（目前 % 件）', v_total;
    end if;
    if (v_order ->> 'start_date')::date < v_today
       or (v_order ->> 'end_date')::date < (v_order ->> 'start_date')::date then
      raise exception '租借日期不正確，請重新選擇';
    end if;
    -- 起租日最早＝學會下一個還有班的日子（設備、空間都一樣；2026-12-08 Bernard）：今天還有沒結束的班（午班 13:00、晚班 19:00，
    -- 休息的班不算）就是今天，否則往後第一個有開班的日子——週一～四關門後＝明天、週五關門後與週六日＝週一、連假＝假期後第一天。
    -- 起租日之前沒有班可以繳押金取件。歸還日不會早於起租日，看起租日就夠（歸還日 2026-11-14、起租日 2026-12-07 起看這條）。
    -- 同前端 timeUtils.minEndDate／periodExpired；班的結束時間同下面雷切機那段，學會改時間要一起改
    if (v_order ->> 'start_date')::date < (
      select coalesce(min(g::date), v_today + 60)
        from generate_series(v_today, v_today + 59, interval '1 day') g
        where extract(isodow from g) not in (6, 7)
          and exists (select 1 from (values ('noon', time '13:00'), ('evening', time '19:00')) s(shift, ends)
                      where not exists (select 1 from public.closed_dates c
                                        where c.day = g::date and c.shift in ('all', s.shift))
                        and (g::date > v_today or (now() at time zone 'Asia/Taipei')::time < s.ends))
    ) then
      raise exception '系學會現在沒有營業，起租日請從下一個營業日開始選';
    end if;
    if v_is_equip and v_order ->> 'booking_type' = 'mass-personal'
       and (v_order ->> 'start_date')::date < v_today + 3 then
      raise exception '大量設備需於 3 天前預約';
    end if;
    -- 起租日最遠今天起 30 天（2026-11-06 學會決議），四種類型相同，只有系秘不受限；同前端 timeUtils.maxStartDate
    if public.user_role() <> 'staff' and (v_order ->> 'start_date')::date > v_today + 30 then
      raise exception '起租日最遠只能選今天起 30 天內';
    end if;
    -- 天數上限（迄日－起日）同 gradeUtils.maxRentalDays：設備 30，大四以上不限；空間 14，大四以上與碩士 30
    if not (v_is_equip and v_senior)
       and (v_order ->> 'end_date')::date - (v_order ->> 'start_date')::date >
           (case when v_is_equip or v_senior or coalesce(v_grade, '') ~ '碩' then 30 else 14 end) then
      raise exception '租借天數超過上限';
    end if;
    -- 個人空間一個時段一間教室（2026-11-07 Bernard 定，團體可以借一間以上）：明文檢查，教室押金改了也擋得住
    if not v_is_equip and v_order ->> 'booking_type' = 'little'
       and (select count(*) from jsonb_array_elements(v_order -> 'items') i where i ->> 'item_type' = 'classroom') > 1 then
      raise exception '個人空間一個時段只能借一間教室';
    end if;

    -- 老師名義（2026-11-06 學會決議，四種類型都能選）：要老師名稱＋證明文件，押金在下面歸零。
    -- 檔案內容由學會看，系統只確認是本人上傳的檔案
    v_as_teacher := coalesce((v_order ->> 'as_teacher')::boolean, false);
    v_proof := nullif(v_order ->> 'proof_path', '');
    if v_proof is not null and (
      split_part(v_proof, '/', 1) <> v_uid::text
      or not exists (select 1 from storage.objects o where o.bucket_id = 'proofs' and o.name = v_proof)
    ) then
      raise exception '證明文件不存在，請重新上傳';
    end if;
    if v_as_teacher and (v_proof is null or coalesce(trim(v_order ->> 'teacher'), '') = '') then
      raise exception '老師名義需填老師名稱並上傳證明文件';
    end if;
    -- 雷切機一年級要授課教師核可（2026-11-07 Bernard 定）：上傳證明，押金照收；每次 2 小時由學會現場看
    if public.user_role() = 'student' and not v_sophomore_up and v_proof is null and exists (
      select 1 from jsonb_array_elements(v_order -> 'items') i
      join public.equipment e on e.id = i ->> 'item_id'
      where e.name like '%雷切%'
    ) then
      raise exception '一年級借雷切機需上傳授課教師核可證明';
    end if;

    -- 一類別一張（2026-11-06 學會決議，取代 rental-rules 新規則 7 的四格）：設備、空間各只能有一張未歸還，
    -- 小量與大量、個人與團體不能並存；系秘也受限。未歸還＝pending／in-progress／overdue
    -- （returned／canceled 才算結案，含拆單的子單）。同次送出的多張單也會互擋（前一張已寫入本 transaction）。
    -- 購物車層 useCart 另擋同類別第二個時段（UX）。
    select o.rental_number, o.booking_type into v_open, v_open_type
      from public.orders o
      where o.student_id = v_uid
        and o.status in ('pending', 'in-progress', 'overdue')
        and exists (select 1 from public.order_items oi
                    where oi.order_id = o.id and oi.item_type = 'equipment') = v_is_equip
      limit 1;
    if v_open is not null then
      raise exception '您已有一張未歸還的%訂單（%），需歸還後才能再借%',
        case when v_is_equip
          then case when v_open_type = 'little' then '小量設備' else '大量設備' end
          else case when v_open_type = 'little' then '個人空間' else '團體空間' end
        end,
        v_open,
        case when v_is_equip then '設備' else '空間' end;
    end if;

    -- 大量設備預選繳押金／取件時段（新規則 3，見 mass-pickup.sql）。
    -- ponytail: 時段是否為值班時段、是否在 24 工作時內由前端選單把關；這裡只守必填與日期範圍
    --（選錯時段只影響學生自己，逾時未繳仍由 auto-cancel 取消）
    if v_is_equip and v_order ->> 'booking_type' = 'mass-personal' then
      if coalesce(v_order ->> 'deposit_slot', '') = '' or coalesce(v_order ->> 'pickup_slot', '') = ''
         or v_order ->> 'deposit_date' is null then
        raise exception '大量設備訂單需選擇繳押金與取件時段';
      end if;
      if (v_order ->> 'deposit_date')::date < (now() at time zone 'Asia/Taipei')::date
         or (v_order ->> 'deposit_date')::date > (v_order ->> 'start_date')::date then
        raise exception '繳押金日期需介於今天與起租日之間，請重新選擇時段';
      end if;
    end if;

    -- 庫存檢查：鎖定設備列（for update），避免兩人同時搶最後一件。
    -- 佔用 = 生效訂單（pending / in-progress / overdue）中與本時段重疊的數量
    -- 押金於伺服器端計算：單價一律讀資料表（不信任前端傳值），設備／空間各 cap 5,000
    v_equip_dep := 0;
    v_space_dep := 0;
    for v_item in select * from jsonb_array_elements(v_order -> 'items') loop
      if v_item ->> 'item_type' = 'equipment' then
        select name, stock_quantity, deposit, is_active into v_name, v_stock, v_dep, v_active
          from public.equipment
          where id = v_item ->> 'item_id'
          for update;
        if not found then
          raise exception '設備不存在：%', v_item ->> 'name';
        end if;
        if not v_active then
          raise exception '「%」已下架，請從購物車移除', v_item ->> 'name';
        end if;

        -- 這個品項要佔用哪幾天。分時段的設備（名稱結尾（午班）／（晚班），目前是雷切機）可以只借其中幾天：
        -- 前台選時段的視窗（ShiftDialog）把選的日子放在 days，下面存進 order_items.days。
        -- 沒帶 days＝整段每一天；一般設備是帶回去用的，一律整段，帶了 days 也不理（不然可以只佔一天、實際借走整段）
        v_shift := v_name ~ '[（(](午班|晚班)[）)]\s*$';
        if v_shift and jsonb_typeof(v_item -> 'days') = 'array' then
          select array_agg(s.d order by s.d) into v_days
            from (select distinct x::date as d from jsonb_array_elements_text(v_item -> 'days') x) s;
          if v_days is null or v_days[1] < (v_order ->> 'start_date')::date
             or v_days[array_upper(v_days, 1)] > (v_order ->> 'end_date')::date then
            raise exception '「%」選的時段不在租借日期內，請重新選擇時段', v_name;
          end if;
        else
          select array_agg(g::date) into v_days
            from generate_series((v_order ->> 'start_date')::date, (v_order ->> 'end_date')::date, interval '1 day') g;
        end if;

        -- 分時段的設備只能在營業時間用（2026-11-14 學會）：要用的日子裡那一班沒開（週六日、公休整天、只休那一班）就擋。
        -- 前台選時段的視窗已經不能點這些格子，這裡是防線：加入清單後才新增的公休、沒選時段的舊購物車
        if v_shift then
          select min(d) into v_shift_day
            from unnest(v_days) d
            where extract(isodow from d) in (6, 7)
               or exists (select 1 from public.closed_dates c
                          where c.day = d
                            and c.shift in ('all', case when v_name ~ '午班[）)]\s*$' then 'noon' else 'evening' end));
          if v_shift_day is not null then
            raise exception '「%」% 沒有開放（系學會休息），請改日期或改借另一班', v_name, to_char(v_shift_day, 'FMMM/FMDD');
          end if;
          -- 今天已經結束的班不能借，只能借之後的（Bernard 2026-11-14）：午班到 13:00、晚班到 19:00——
          -- 同後台營業時間頁寫死的 SHIFTS、前端 timeUtils.SHIFT_END，學會改時間三處一起改
          if v_today = any(v_days)
             and (now() at time zone 'Asia/Taipei')::time >= (case when v_name ~ '午班[）)]\s*$' then time '13:00' else time '19:00' end) then
            raise exception '「%」今天的時段已經過了，請重新選擇時段', v_name;
          end if;
        end if;

        v_reserved := public.equipment_peak_reserved(
          v_item ->> 'item_id', (v_order ->> 'start_date')::date, (v_order ->> 'end_date')::date,
          null, case when v_shift then v_days end);

        if (v_item ->> 'quantity')::int > v_stock - v_reserved then
          raise exception '「%」該時段庫存不足（剩餘 %）',
            v_item ->> 'name', greatest(v_stock - v_reserved, 0);
        end if;

      elsif v_item ->> 'item_type' in ('space-block', 'classroom') then
        -- A508 限大二以上（rental-rules「年級限制」；前端擋是 UX，這裡是防線）
        if v_item ->> 'item_id' = 'A508' and not v_sophomore_up then
          raise exception 'A508 教室僅限大二以上（含碩士）借用';
        end if;

        -- 空間衝突檢查：鎖定該格（序列化同格併發），時段重疊即擋
        select deposit, is_active into v_dep, v_active from public.space
          where id = v_item ->> 'item_id'
          for update;
        if not found then
          raise exception '空間不存在：%', v_item ->> 'name';
        end if;
        if not v_active then
          raise exception '「%」目前未開放，請從購物車移除', v_item ->> 'name';
        end if;
        v_space_dep := v_space_dep + v_dep;

        if exists (
          select 1
          from public.order_items oi
          join public.orders o on o.id = oi.order_id
          where oi.item_type in ('space-block', 'classroom')
            and oi.item_id = v_item ->> 'item_id'
            and o.status in ('pending', 'in-progress', 'overdue')
            and o.start_date <= (v_order ->> 'end_date')::date
            and (o.end_date >= (v_order ->> 'start_date')::date or o.status = 'overdue') -- 逾期沒還一直佔
        ) then
          raise exception '「%」該時段已被預約', v_item ->> 'name';
        end if;
      else
        raise exception '品項類型不正確';
      end if;
    end loop;

    -- 設備押金套用組合（湊滿一組只收一組，equipment-bundles.sql）
    if v_is_equip then
      select o_deposit into v_equip_dep from public.equipment_bundle_calc(v_order -> 'items');
    end if;
    v_equip_dep := least(v_equip_dep, 5000);
    v_space_dep := least(v_space_dep, 5000);

    -- 系秘（情境 10）：只有免押金，其餘比照一般使用者（2026-11-14 改，原本送出即 in-progress）——
    -- 沒有押金要繳，送出就是「已繳待取件」（pending＋deposit_paid_at，沒有 paid_by），到學會取件才 in-progress；仍守先來後到。
    -- 老師名義也免押金，但照走待繳押金流程：學生到學會核對證明，學會按收押金（0 元），不符就取消訂單
    if public.user_role() = 'staff' or v_as_teacher then
      v_equip_dep := 0;
      v_space_dep := 0;
    end if;

    -- 流水號：當年度最大號 + 1（每年重置；子單 '#2026001-2' 取前面的根單號）。
    -- 用最大號不用筆數：刪掉中間幾張（清測試帳號）不會撞號（2026-12-01）。同秒併發撞號時
    -- rental_number 的 unique constraint 會讓整筆交易失敗，前端重送即可（系上規模足夠）
    select coalesce(max(substring(rental_number from '^#[0-9]{4}([0-9]+)')::int), 0) + 1 into v_seq
      from public.orders
      where rental_number like '#' || v_year || '%';
    v_rental := '#' || v_year || lpad(v_seq::text, 3, '0');

    insert into public.orders
      (rental_number, student_id, start_date, end_date, booking_type, status,
       deposit_total, reason, class_name, teacher, deposit_date, deposit_slot, pickup_slot,
       as_teacher, proof_path, deposit_paid_at)
    values
      (v_rental, v_uid,
       (v_order ->> 'start_date')::date, (v_order ->> 'end_date')::date,
       v_order ->> 'booking_type',
       'pending',
       v_equip_dep + v_space_dep,
       v_order ->> 'reason', v_order ->> 'class_name', v_order ->> 'teacher',
       (v_order ->> 'deposit_date')::date, v_order ->> 'deposit_slot', v_order ->> 'pickup_slot',
       v_as_teacher, v_proof,
       case when public.user_role() = 'staff' then now() end)
    returning id into v_order_id;

    insert into public.order_items (order_id, item_type, item_id, name, quantity, deposit, days)
    select v_order_id,
           i ->> 'item_type',
           i ->> 'item_id',
           i ->> 'name',
           (i ->> 'quantity')::int,
           case when i ->> 'item_type' = 'equipment'
             then (select e.deposit from public.equipment e where e.id = i ->> 'item_id')
             else (select s.deposit from public.space s where s.id = i ->> 'item_id') end,
           -- 分時段的設備選的日子（上面驗過都在租借日期內）；其餘 null＝整段
           case when i ->> 'item_type' = 'equipment' and jsonb_typeof(i -> 'days') = 'array'
                 and exists (select 1 from public.equipment e
                             where e.id = i ->> 'item_id' and e.name ~ '[（(](午班|晚班)[）)]\s*$')
             then array(select distinct x::date from jsonb_array_elements_text(i -> 'days') x order by 1) end
    from jsonb_array_elements(v_order -> 'items') i;

    insert into public.notifications (student_id, type, title, message, link)
    values (v_uid, 'success', '預約成功',
            case when public.user_role() = 'staff'
              then '訂單 ' || v_rental || ' 已送出（免押金），請至系學會取件。'
              when v_as_teacher
              then '訂單 ' || v_rental || ' 已送出，請於 24 小時內至系學會核對證明文件。'
              else '訂單 ' || v_rental || ' 已送出，請於 24 小時內繳交押金。' end, '/profile');

    v_numbers := v_numbers || v_rental;
  end loop;

  return v_numbers;
end;
$$;

-- 後台：收押金／取件。僅 admin（情境 4；大量設備預繳見 mass-pickup.sql）。
--   p_pickup = true（預設）：收押金＋取件同時進行，或已預繳者來取件 → in-progress，租借開始。
--   p_pickup = false：只收押金 → 仍為 pending，記 deposit_paid_at（＝已繳待取件）。
--   2026-11-14 起後台一律分兩次叫（先 false 收押金、再 true 取件，各帶各的經手人；小量單也一樣）：收押金的人不一定是交付設備的人。
--   「同時進行」那條路（pending 未繳直接 p_pickup = true）前端不再走，函式照舊支援。
-- p_handler = 值班經手幹部姓名（快照：收押金寫 paid_by、取件寫 picked_up_by；名單見 staff-members.sql）。
-- p_deposit_total = 已繳待取件的單在繳押金後被學生改過品項時，學會現場補收／退還後的押金總額（null＝不變）。
drop function if exists public.admin_mark_paid(text);                -- 舊簽名（未帶經手人）
drop function if exists public.admin_mark_paid(text, text);          -- 舊簽名（未帶取件選項）
drop function if exists public.admin_mark_paid(text, text, boolean); -- 舊簽名（未帶押金調整）
create or replace function public.admin_mark_paid(
  p_rental_number text, p_handler text default null, p_pickup boolean default true,
  p_deposit_total int default null)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  p_handler := public.operator_handler(p_handler); -- 值班：admin 或學會成員（operator-access.sql）

  select * into v_order from public.orders
    where rental_number = p_rental_number and status = 'pending'
    for update;
  if not found then
    raise exception '訂單不存在或非待繳押金／待取件狀態';
  end if;
  if not p_pickup and v_order.deposit_paid_at is not null then
    raise exception '此訂單已收過押金，請改按「取件」';
  end if;
  -- 不開放提前取件（2026-11-06 學會決議）：有預選取件時段的單到取件日才能取；一般訂單繳押金當下取件不受影響
  if p_pickup and v_order.pickup_slot is not null
     and coalesce(v_order.pickup_date, v_order.start_date) > (now() at time zone 'Asia/Taipei')::date then
    raise exception '還沒到取件日，只能先收押金';
  end if;
  if p_deposit_total < 0 then
    raise exception '押金金額不可為負';
  end if;

  -- set 內引用的欄位皆為更新前的值
  update public.orders
    set status = case when p_pickup then 'in-progress' else 'pending' end,
        deposit_paid_at = coalesce(deposit_paid_at, now()),
        deposit_total = coalesce(p_deposit_total, deposit_total),
        paid_by = case when deposit_paid_at is null then p_handler else paid_by end,
        picked_up_by = case when p_pickup then p_handler else picked_up_by end
    where id = v_order.id;

  insert into public.notifications (student_id, type, title, message, link)
  values (v_order.student_id, 'success',
          case when p_pickup then '租借開始' else '押金已確認' end,
          '訂單 ' || p_rental_number ||
          case when p_pickup then
                 case when v_order.deposit_paid_at is null then ' 押金已收並完成取件，租借開始。'
                      else ' 已完成取件，租借開始。' end
               else ' 押金已收，請於 ' || to_char(coalesce(v_order.pickup_date, v_order.start_date), 'MM/DD') || ' '
                    || coalesce(v_order.pickup_slot, '值班時段') || ' 取件。' end,
          '/profile');
end;
$$;

-- 後台整單歸還已改走 admin_mark_returned_partial（partial-extend.sql，全勾＝整單），舊版移除（2026-10-04）
drop function if exists public.admin_mark_returned(text, integer);
drop function if exists public.admin_mark_returned(text, integer, text);

-- 查詢設備在指定時段的佔用量（給型錄顯示可借數量；只回傳統計，不含個資）
-- reserved＝最高單日佔用；on_hold＝待繳全數釋出後，整段最高佔用會減少多少
--   （待繳押金的單＋小量單取件後新增、尚未點交補押金的品項；已繳待取件與大量單取件後新增＝押金已繳，直接扣）
--   pickup_pending 欄位見 modify-order.sql（需先執行）
-- 分時段的設備只佔選的那幾天（order_items.days）：那幾天有落在查詢區間才算
create or replace function public.equipment_reserved(p_start date, p_end date)
returns table(item_id text, reserved bigint, on_hold bigint)
language sql
security definer set search_path = public
stable
as $$
  select u.item_id, max(u.reserved), max(u.reserved) - max(u.reserved - u.on_hold)
  from public.equipment_usage_by_day(p_start, p_end) u
  group by u.item_id;
$$;

-- 查詢指定時段被佔用的空間（區塊／教室）id（給地圖與教室列表顯示；不含個資）
-- on_hold＝佔著的單裡有押金還沒繳的（同 equipment_reserved；沒繳會自動取消、空出來），給教室列表的「待繳押金」（2026-12-18 Bernard）
-- 回傳多一欄，create or replace 改不了回傳型別，所以先 drop（前端沒有這欄時當 false）
drop function if exists public.space_occupied(date, date);
create or replace function public.space_occupied(p_start date, p_end date)
returns table(item_id text, on_hold boolean)
language sql
security definer set search_path = public
stable
as $$
  select oi.item_id,
         bool_or(o.status = 'pending' and o.deposit_paid_at is null) as on_hold
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.item_type in ('space-block', 'classroom')
    and o.status in ('pending', 'in-progress', 'overdue')
    and o.start_date <= p_end
    and (o.end_date >= p_start or o.status = 'overdue') -- 逾期沒還一直佔到還回來
  group by oi.item_id;
$$;

-- 學生延期已改走 extend_my_order_partial（partial-extend.sql，全勾＝整單延，含撞期／封鎖檢查），舊版移除（2026-10-04）
drop function if exists public.extend_my_order(text, integer);
