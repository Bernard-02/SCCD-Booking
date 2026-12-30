-- SCCD Booking：既有資料庫逐日庫存更新（僅更新庫存相關函式）

begin;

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

create or replace function public.equipment_reserved_daily(p_start date, p_end date)
returns table(item_id text, day date, reserved bigint)
language sql
security definer set search_path = public
stable
as $$
  select u.item_id, u.day, u.reserved
  from public.equipment_usage_by_day(p_start, p_end) u
  order by u.item_id, u.day;
$$;

create or replace function public.equipment_stock_calendar(p_start date, p_end date)
returns jsonb
language sql
security definer set search_path = public
stable
as $$
  select coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb)
  from public.equipment_usage_by_day(p_start, p_end) u;
$$;

create or replace function public.modify_my_order(p_rental_number text, p_items jsonb)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_picked boolean; -- 已取件（租借中）：只能加
  v_item jsonb;
  v_id text;
  v_qty int;
  v_cur int;        -- 本單目前數量（含待點交）
  v_held int;       -- 已點交數量（取件後不可低於此）
  v_total int;
  v_reserved int;
  v_since timestamptz; -- 待點交列的起算時間（24 工作時未領自動取消）
  v_eq public.equipment%rowtype;
  v_shift boolean;     -- 分時段的設備（雷切機）
  v_days date[];       -- 這個品項要佔的日子：分時段＝選的那幾天，其餘 null＝整段
  v_old_days date[];   -- 本單原本的日子（分時段的才有）
  v_new_days date[];   -- 這次新加的日子（只檢查這些有沒有開、有沒有過）
  v_bad date;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if v_uid is null then
    raise exception '未登入';
  end if;
  if (select account_level from public.students where id = v_uid) >= 5 then
    raise exception '帳號已停權（未完成清潔歸還），無法修改訂單，請聯絡系學會';
  end if;
  if (select on_leave from public.students where id = v_uid) then
    raise exception '帳號目前標記為休學，暫停租借；復學後請洽系學會恢復';
  end if;

  select * into v_order from public.orders
    where rental_number = p_rental_number and student_id = v_uid
    for update;
  if not found then
    raise exception '查無此訂單';
  end if;
  if v_order.status not in ('pending', 'in-progress') then
    raise exception '僅待繳押金、已繳待取件、租借中的訂單可修改（逾期請先歸還）';
  end if;
  if v_order.booking_type not in ('little', 'mass-personal') or exists (
    select 1 from public.order_items where order_id = v_order.id and item_type <> 'equipment'
  ) then
    raise exception '僅設備訂單可修改品項';
  end if;
  v_picked := v_order.status = 'in-progress';

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception '訂單至少需保留一項設備';
  end if;
  if (select count(distinct i ->> 'item_id') from jsonb_array_elements(p_items) i) <> jsonb_array_length(p_items) then
    raise exception '品項重複';
  end if;
  -- 湊滿的組合算 1 件（equipment-bundles.sql）
  select o_units into v_total from public.equipment_bundle_calc(p_items);
  if v_order.booking_type = 'little' and v_total > 9 then
    raise exception '小量訂單最多 9 件（目前 % 件，整組算 1 件）', v_total;
  end if;
  if v_order.booking_type = 'mass-personal' and v_total < 10 then
    raise exception '大量訂單需滿 10 件（目前 % 件）', v_total;
  end if;

  -- 取件後只能加：已點交的設備不可移除或減少
  if v_picked and exists (
    select 1 from public.order_items oi
    where oi.order_id = v_order.id and not oi.pickup_pending
    group by oi.item_id
    having sum(oi.quantity) > coalesce((
      select max((i ->> 'quantity')::int) from jsonb_array_elements(p_items) i where i ->> 'item_id' = oi.item_id
    ), 0)
  ) then
    raise exception '已取件的設備不能減少（不需要的到期一起歸還即可）';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_id := v_item ->> 'item_id';
    v_qty := (v_item ->> 'quantity')::int;
    if v_qty is null or v_qty < 1 then
      raise exception '數量需為正整數';
    end if;

    select coalesce(sum(quantity), 0) into v_cur
      from public.order_items where order_id = v_order.id and item_id = v_id;

    -- 分時段的設備：要帶 days（選的日子）；其餘設備一律整段，帶了 days 也不理（同 submit_orders）
    v_shift := exists (select 1 from public.equipment where id = v_id and name ~ '[（(](午班|晚班)[）)]\s*$');
    v_days := null;
    v_old_days := null;
    if v_shift then
      if jsonb_typeof(v_item -> 'days') <> 'array' then
        raise exception '雷切機請選擇時段';
      end if;
      select array_agg(s.d order by s.d) into v_days
        from (select distinct x::date as d from jsonb_array_elements_text(v_item -> 'days') x) s;
      if v_days is null or v_days[1] < v_order.start_date or v_days[array_upper(v_days, 1)] > v_order.end_date then
        raise exception '雷切機選的時段不在租借日期內，請重新選擇時段';
      end if;
      select array_agg(distinct d order by d) into v_old_days
        from public.order_items oi, unnest(oi.days) d
        where oi.order_id = v_order.id and oi.item_id = v_id;
    end if;
    continue when v_qty = v_cur and v_days is not distinct from v_old_days;

    -- 鎖設備列（同 submit_orders），避免兩人同時搶最後一件
    select * into v_eq from public.equipment where id = v_id for update;
    if not found then
      raise exception '設備不存在：%', v_id;
    end if;

    if v_shift then
      -- 取件後已點交的時段不能改（要多借的另外加，會是待點交）
      if v_picked and exists (select 1 from public.order_items where order_id = v_order.id and item_id = v_id and not pickup_pending) then
        raise exception '已取件的雷切機不能改時段';
      end if;
      v_new_days := array(select unnest(v_days) except select unnest(coalesce(v_old_days, '{}'::date[])));
      -- 那一班沒開（週六日、公休整天、只休那一班）
      select min(d) into v_bad
        from unnest(v_new_days) d
        where extract(isodow from d) in (6, 7)
           or exists (select 1 from public.closed_dates c
                      where c.day = d
                        and c.shift in ('all', case when v_eq.name ~ '午班[）)]\s*$' then 'noon' else 'evening' end));
      if v_bad is not null then
        raise exception '「%」% 沒有開放（系學會休息），請改借另一班或別天', v_eq.name, to_char(v_bad, 'FMMM/FMDD');
      end if;
      -- 今天已經結束的班（午班 13:00、晚班 19:00，同 submit_orders）
      if v_today = any(v_new_days)
         and (now() at time zone 'Asia/Taipei')::time >= (case when v_eq.name ~ '午班[）)]\s*$' then time '13:00' else time '19:00' end) then
        raise exception '「%」今天的時段已經過了，請重新選擇時段', v_eq.name;
      end if;
    end if;

    if v_qty > v_cur or (v_shift and v_days is distinct from v_old_days) then
      if v_cur = 0 and not v_eq.is_active then
        raise exception '「%」已下架，無法新增', v_eq.name;
      end if;
      -- 改完後的總數與其他訂單的最高每日佔用比較，排除本單。
      v_reserved := public.equipment_peak_reserved(
        v_id, v_order.start_date, v_order.end_date, v_order.id, v_days);
      if v_qty > v_eq.stock_quantity - v_reserved then
        raise exception '「%」該時段庫存不足（最多可借 %）',
          v_eq.name, greatest(v_eq.stock_quantity - v_reserved, 0);
      end if;
    end if;

    if v_picked then
      -- 取件後：已點交的列不動，超出的數量放在一列「待點交」（每次改都重寫這列）。
      -- 計時沿用第一次新增的時間：之後再改數量不重設 24 工作時，避免一直改單續佔庫存
      select coalesce(sum(quantity), 0) into v_held
        from public.order_items where order_id = v_order.id and item_id = v_id and not pickup_pending;
      select min(changed_at) into v_since
        from public.order_items where order_id = v_order.id and item_id = v_id and pickup_pending;
      delete from public.order_items where order_id = v_order.id and item_id = v_id and pickup_pending;
      if v_qty > v_held then
        insert into public.order_items (order_id, item_type, item_id, name, quantity, deposit, changed_at, pickup_pending, days)
        values (v_order.id, 'equipment', v_id, v_eq.name, v_qty - v_held, v_eq.deposit, coalesce(v_since, now()), true, v_days);
      end if;
    else
      -- 取件前：直接改成最新數量（分時段的連日子一起換）
      update public.order_items set quantity = v_qty, days = v_days, changed_at = now()
        where order_id = v_order.id and item_id = v_id;
      if not found then
        insert into public.order_items (order_id, item_type, item_id, name, quantity, deposit, changed_at, days)
        values (v_order.id, 'equipment', v_id, v_eq.name, v_qty, v_eq.deposit, now(), v_days);
      end if;
    end if;
  end loop;

  -- 移除不在清單內的品項（取件後只會刪到「待點交」的列；已點交的上面已擋）
  delete from public.order_items oi
    where oi.order_id = v_order.id
      and (not v_picked or oi.pickup_pending)
      and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'item_id' = oi.item_id);

  -- 尚未繳押金：依最新品項重算（同 submit_orders：套用組合、cap 5,000、staff 與老師名義免押金）；已繳的差額由學會現場處理
  update public.orders
    set items_updated_at = now(),
        deposit_total = case
          when status = 'pending' and deposit_paid_at is null then
            case when public.user_role() = 'staff' or as_teacher then 0
                 else least((select o_deposit from public.equipment_bundle_calc(p_items)), 5000)
            end
          else deposit_total
        end
    where id = v_order.id;
end;
$$;

create or replace function public.extend_check(p_rental_number text, p_days int)
returns table (oi_id bigint, oi_name text, extendable boolean)
language plpgsql
security definer set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception '未登入';
  end if;
  select * into v_order from public.orders
    where rental_number = p_rental_number and student_id = v_uid;
  if not found then
    raise exception '查無此訂單';
  end if;

  return query
  select oi.id, oi.name,
    -- 分時段的設備只佔選的那幾天（order_items.days，orders-rpc.sql）：延期不會多佔日子，不用查撞期
    case when oi.days is not null then true
    when oi.item_type = 'equipment' then
      oi.quantity <= coalesce((select e.stock_quantity from public.equipment e where e.id = oi.item_id), 0)
        - public.equipment_peak_reserved(
            oi.item_id, v_order.end_date + 1, v_order.end_date + p_days, v_order.id)
    else
      not exists (
        select 1
        from public.order_items x
        join public.orders o2 on o2.id = x.order_id
        where x.item_type in ('space-block', 'classroom')
          and x.item_id = oi.item_id
          and o2.id <> v_order.id
          and o2.status in ('pending', 'in-progress', 'overdue')
          and o2.start_date <= v_order.end_date + p_days
          and (o2.end_date >= v_order.end_date + 1 or o2.status = 'overdue'))
    end
  from public.order_items oi
  where oi.order_id = v_order.id;
end;
$$;

create or replace function public.extend_apply(
  p_order_id bigint, p_days int, p_item_ids bigint[], p_apply boolean, p_handler text default null)
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_new_end date;
  v_item record;
  v_stock int;
  v_reserved int;
  v_conflicts text[] := '{}';
  v_selected int;
  v_total_items int;
  v_root_id bigint;
  v_root_number text;
  v_suffix int;
  v_child_number text;
  v_child_id bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception '查無此訂單';
  end if;

  v_new_end := v_order.end_date + p_days;

  -- 寒暑假封鎖：延長區間不得跨入封鎖期；看借用人的身份（學會按通過時 user_role() 是學會自己的），admin／staff 不受限
  if (select role from public.students where id = v_order.student_id) = 'student' and exists (
    select 1 from public.rental_blackouts b
    where b.start_date <= v_new_end
      and b.end_date >= v_order.end_date + 1
  ) then
    raise exception '無法延期：延長期間適逢寒暑假封鎖，最後歸還日為放假前一日';
  end if;

  -- 選取品項必須全屬於本單
  select count(*) into v_selected from public.order_items
    where order_id = v_order.id and id = any(p_item_ids);
  if v_selected <> array_length(p_item_ids, 1) then
    raise exception '選取品項與訂單不符';
  end if;
  select count(*) into v_total_items from public.order_items where order_id = v_order.id;

  -- 逐選取品項撞期檢查（設備鎖列，與 extend_my_order 同邏輯）
  for v_item in
    select id, item_type, item_id, name, quantity, days
    from public.order_items where order_id = v_order.id and id = any(p_item_ids)
  loop
    continue when v_item.days is not null; -- 分時段的設備只佔選的那幾天，延期不會多佔（同 extend_check）
    if v_item.item_type = 'equipment' then
      select stock_quantity into v_stock
        from public.equipment where id = v_item.item_id for update;

      v_reserved := public.equipment_peak_reserved(
        v_item.item_id, v_order.end_date + 1, v_new_end, v_order.id);

      if v_item.quantity > coalesce(v_stock, 0) - v_reserved then
        v_conflicts := v_conflicts || v_item.name;
      end if;
    else
      if exists (
        select 1
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        where oi.item_type in ('space-block', 'classroom')
          and oi.item_id = v_item.item_id
          and o.id <> v_order.id
          and o.status in ('pending', 'in-progress', 'overdue')
          and o.start_date <= v_new_end
          and (o.end_date >= v_order.end_date + 1 or o.status = 'overdue')
      ) then
        v_conflicts := v_conflicts || v_item.name;
      end if;
    end if;
  end loop;

  if array_length(v_conflicts, 1) > 0 then
    raise exception '無法延期：「%」於延長期間已被其他訂單預約',
      array_to_string(v_conflicts, '」、「');
  end if;

  if not p_apply then
    return v_order.rental_number;
  end if;

  -- 全選 → 不拆單，等同整單延期
  if v_selected = v_total_items then
    update public.orders
      set end_date = v_new_end, has_extended = true, extend_request = null, extended_by = p_handler
      where id = v_order.id;
    return v_order.rental_number;
  end if;

  -- 拆單：子單＝延期品項；單號＝根單號續流水；parent_order_id 一律指根單
  v_root_id := coalesce(v_order.parent_order_id, v_order.id);
  select rental_number into v_root_number from public.orders where id = v_root_id;
  select count(*) + 1 into v_suffix from public.orders where parent_order_id = v_root_id;
  v_child_number := v_root_number || '-' || v_suffix;

  insert into public.orders
    (rental_number, student_id, start_date, end_date, booking_type, status,
     deposit_total, has_extended, parent_order_id, reason, class_name, teacher, as_teacher, proof_path, extended_by)
  values
    (v_child_number, v_order.student_id, v_order.start_date, v_new_end, v_order.booking_type,
     'in-progress', 0, true, v_root_id, v_order.reason, v_order.class_name, v_order.teacher,
     v_order.as_teacher, v_order.proof_path, p_handler)
  returning id into v_child_id;

  update public.order_items set order_id = v_child_id where id = any(p_item_ids);

  -- 原單：延期權用掉（整張單僅乙次）
  update public.orders set has_extended = true, extend_request = null where id = v_order.id;

  return v_child_number;
end;
$$;
revoke all on function public.extend_apply(bigint, int, bigint[], boolean, text) from public, anon, authenticated;

create or replace function public.admin_extend_order(p_rental_number text, p_days int, p_handler text default null)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_new_end date;
  v_item record;
  v_stock int;
  v_reserved int;
  v_conflicts text[] := '{}';
begin
  p_handler := public.operator_handler(p_handler); -- 值班：admin 或學會成員（operator-access.sql）
  if p_days < 1 or p_days > 7 then
    raise exception '延期天數需為 1-7 天（更長請分次延）';
  end if;

  select * into v_order from public.orders
    where rental_number = p_rental_number for update;
  if not found then
    raise exception '查無此訂單';
  end if;
  if v_order.status not in ('in-progress', 'overdue') then
    raise exception '僅租借中／逾期的訂單可延期';
  end if;

  v_new_end := v_order.end_date + p_days;

  -- 撞期檢查（與 extend_my_order 同邏輯；先來後到不可破）
  for v_item in
    select item_type, item_id, name, quantity, days
    from public.order_items where order_id = v_order.id
  loop
    continue when v_item.days is not null; -- 分時段的設備只佔選的那幾天（order_items.days，orders-rpc.sql），延期不會多佔
    if v_item.item_type = 'equipment' then
      select stock_quantity into v_stock
        from public.equipment where id = v_item.item_id for update;

      v_reserved := public.equipment_peak_reserved(
        v_item.item_id, v_order.end_date + 1, v_new_end, v_order.id);

      if v_item.quantity > coalesce(v_stock, 0) - v_reserved then
        v_conflicts := v_conflicts || v_item.name;
      end if;
    else
      if exists (
        select 1
        from public.order_items oi
        join public.orders o on o.id = oi.order_id
        where oi.item_type in ('space-block', 'classroom')
          and oi.item_id = v_item.item_id
          and o.id <> v_order.id
          and o.status in ('pending', 'in-progress', 'overdue')
          and o.start_date <= v_new_end
          and (o.end_date >= v_order.end_date + 1 or o.status = 'overdue')
      ) then
        v_conflicts := v_conflicts || v_item.name;
      end if;
    end if;
  end loop;

  if array_length(v_conflicts, 1) > 0 then
    raise exception '無法延期：「%」於延長期間已被其他訂單預約，請先協調該訂單',
      array_to_string(v_conflicts, '」、「');
  end if;

  update public.orders
    set end_date = v_new_end,
        status = 'in-progress', -- overdue 經協調延期後回到租借中
        extended_by = p_handler
    where id = v_order.id;

  insert into public.notifications (student_id, type, title, message, link)
  values (v_order.student_id, 'success', '延期成功',
          '訂單 ' || v_order.rental_number || ' 已由系學會協助延期 ' || p_days ||
          ' 天，新歸還日 ' || to_char(v_new_end, 'YYYY-MM-DD') || '。', '/profile');
end;
$$;

commit;
