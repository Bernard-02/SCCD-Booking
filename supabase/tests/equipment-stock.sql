-- 僅在空白測試庫執行：psql -v ON_ERROR_STOP=1 -f supabase/tests/equipment-stock.sql
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table orders(id bigint primary key, start_date date, end_date date, status text,
  deposit_paid_at timestamptz, booking_type text default 'little', student_id uuid default auth.uid(), rental_number text);
create table equipment(id text primary key, stock_quantity int);
create table order_items(id bigint generated always as identity, order_id bigint, item_id text,
  quantity int, days date[], pickup_pending boolean default false, item_type text default 'equipment', name text);
create table students(id uuid, role text);
create table rental_blackouts(start_date date, end_date date);
\ir ../stock-update.sql

insert into equipment values ('camera',10);
insert into orders(id,start_date,end_date,status,deposit_paid_at,rental_number) values
  (1,'2026-12-21','2026-12-22','pending',null,'A'),
  (2,'2026-12-23','2026-12-23','pending',null,'B'),
  (3,'2026-12-20','2026-12-20','in-progress',now(),'C'),
  (4,'2026-12-01','2026-12-10','overdue',now(),'D'),
  (5,'2026-12-21','2026-12-23','canceled',null,'E'),
  (6,'2026-12-21','2026-12-23','returned',now(),'F');
insert into order_items(order_id,item_id,quantity,days) values
  (1,'camera',4,null),(2,'camera',5,null),(3,'camera',5,null),
  (1,'laser',1,'{2026-12-22}'),(4,'tripod',2,null),
  (5,'camera',50,null),(6,'camera',50,null);
do $$
declare
  s date := '2026-12-21';
  e date := '2026-12-23';
begin
  assert (select reserved = 5 and on_hold = 5 from equipment_reserved(s,e) where item_id='camera');
  assert (select array_agg(reserved order by day) = array[4,4,5]::bigint[]
          from equipment_reserved_daily(s,e) where item_id='camera');
  assert (select sum((row_data->>'reserved')::int) = 13 and sum((row_data->>'on_hold')::int) = 13
          from jsonb_array_elements(equipment_stock_calendar(s,e)) row_data where row_data->>'item_id'='camera');
  assert equipment_peak_reserved('camera',s,e,2) = 4;
  assert equipment_peak_reserved('laser',s,e,null,array[s,e]) = 0;
  assert equipment_peak_reserved('laser',s,e,null,array[s+1]) = 1;
  assert equipment_peak_reserved('tripod',e,e) = 2;
  assert equipment_peak_reserved('camera',e+1,e+3) = 0;
  assert (select extendable from extend_check('C',3));
  assert extend_apply(3,3,array[3]::bigint[],false) = 'C';
  update orders set deposit_paid_at=now() where id=1;
  assert (select reserved = 5 and on_hold = 1 from equipment_reserved(s,e) where item_id='camera');
  update orders set end_date=e where id=1;
  assert equipment_peak_reserved('camera',s,e) = 9;
  assert not (select extendable from extend_check('C',3));
  update orders set status='canceled' where id=2;
  assert (select reserved = 4 and on_hold = 0 from equipment_reserved(s,e) where item_id='camera');
  assert not has_function_privilege('anon','equipment_usage_by_day(date,date,text,bigint)','execute');
end;
$$;
