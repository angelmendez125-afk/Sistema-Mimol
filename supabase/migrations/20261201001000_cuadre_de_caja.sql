-- Cuadre de caja: turnos con fondo inicial, entradas y salidas de efectivo, y cierre con conteo por denominaciones.
-- La tienda tiene una sola gaveta: solo puede haber un turno abierto a la vez (lo comparten computadora y celular).

create sequence if not exists turno_caja_numero_seq;

create table if not exists turnos_caja (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('turno_caja_numero_seq'),
  abierto_en timestamptz not null default now(),
  abierto_por uuid references perfiles (id),
  fondo_inicial numeric(12,2) not null check (fondo_inicial >= 0),
  notas_apertura text,
  -- Cierre (vacío mientras el turno está abierto)
  cerrado_en timestamptz,
  cerrado_por uuid references perfiles (id),
  conteo jsonb,                       -- {"2000": 1, "500": 3, ...} billetes y monedas contados
  efectivo_contado numeric(12,2),
  efectivo_esperado numeric(12,2),
  diferencia numeric(12,2),           -- contado - esperado (positivo = sobrante, negativo = faltante)
  resumen jsonb,                      -- foto de las cifras del turno al cerrar
  notas_cierre text,
  check ((cerrado_en is null) = (efectivo_contado is null))
);
create unique index if not exists turnos_caja_un_abierto on turnos_caja ((true)) where cerrado_en is null;
create index if not exists turnos_caja_abierto_en_idx on turnos_caja (abierto_en desc);

-- Dinero que entra o sale de la gaveta sin ser venta ni abono (cambio extra, pago a un mensajero, gastos menores…).
create table if not exists movimientos_caja (
  id uuid primary key default gen_random_uuid(),
  turno_id uuid not null references turnos_caja (id) on delete cascade,
  fecha timestamptz not null default now(),
  tipo text not null check (tipo in ('entrada', 'salida')),
  monto numeric(12,2) not null check (monto > 0),
  motivo text not null check (trim(motivo) <> ''),
  usuario_id uuid references perfiles (id)
);
create index if not exists movimientos_caja_turno_idx on movimientos_caja (turno_id, fecha);
create index if not exists abonos_fecha_idx on abonos (fecha);
create index if not exists ventas_fecha_idx on ventas (fecha);

-- Todas leen; nadie escribe directo: solo por las funciones de abajo.
alter table turnos_caja enable row level security;
alter table movimientos_caja enable row level security;
drop policy if exists lectura on turnos_caja;
create policy lectura on turnos_caja for select to authenticated using (es_usuario());
drop policy if exists lectura on movimientos_caja;
create policy lectura on movimientos_caja for select to authenticated using (es_usuario());

-- Cifras de un turno. Cuenta todo lo registrado entre la apertura y el cierre (o ahora, si sigue abierto).
--   ventas:          ventas completadas por forma de pago (las anuladas no cuentan: ese dinero se devolvió)
--   abonos_iniciales: lo entregado al facturar a crédito, por forma de pago
--   abonos_cobros:   abonos de Por cobrar (y los antiguos de Clientes), por forma de pago
--   efectivo_esperado = fondo + ventas en efectivo + abonos en efectivo + entradas - salidas
create or replace function calcular_turno_caja(p_turno uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t turnos_caja;
  v_hasta timestamptz;
  v_ventas jsonb; v_iniciales jsonb; v_cobros jsonb; v_anuladas jsonb;
  v_entradas numeric; v_salidas numeric;
  v_ef_ventas numeric; v_ef_abonos numeric;
begin
  select * into t from turnos_caja where id = p_turno;
  if not found then raise exception 'El turno no existe'; end if;
  v_hasta := coalesce(t.cerrado_en, now());

  select coalesce(jsonb_object_agg(tipo_pago, jsonb_build_object('cantidad', n, 'total', total)), '{}')
  into v_ventas
  from (select tipo_pago::text, count(*) n, sum(total) total from ventas
        where estado = 'completada' and fecha >= t.abierto_en and fecha < v_hasta group by tipo_pago) x;

  select jsonb_build_object('cantidad', count(*), 'total', coalesce(sum(total), 0)) into v_anuladas
  from ventas where estado = 'anulada' and fecha >= t.abierto_en and fecha < v_hasta;

  select coalesce(jsonb_object_agg(tipo_pago, jsonb_build_object('cantidad', n, 'total', total)), '{}')
  into v_iniciales
  from (select tipo_pago::text, count(*) n, sum(monto) total from abonos
        where recibo is null and notas = 'Abono inicial' and fecha >= t.abierto_en and fecha < v_hasta group by tipo_pago) x;

  -- Un abono repartido entre varias facturas comparte recibo: se cuenta como un solo cobro.
  select coalesce(jsonb_object_agg(tipo_pago, jsonb_build_object('cantidad', n, 'total', total)), '{}')
  into v_cobros
  from (select tipo_pago::text, count(distinct coalesce(recibo::text, id::text)) n, sum(monto) total from abonos
        where not (recibo is null and coalesce(notas, '') = 'Abono inicial')
          and fecha >= t.abierto_en and fecha < v_hasta group by tipo_pago) x;

  select coalesce(sum(monto) filter (where tipo = 'entrada'), 0), coalesce(sum(monto) filter (where tipo = 'salida'), 0)
  into v_entradas, v_salidas
  from movimientos_caja where turno_id = t.id;

  v_ef_ventas := coalesce((v_ventas->'efectivo'->>'total')::numeric, 0);
  v_ef_abonos := coalesce((v_iniciales->'efectivo'->>'total')::numeric, 0) + coalesce((v_cobros->'efectivo'->>'total')::numeric, 0);

  return jsonb_build_object(
    'desde', t.abierto_en, 'hasta', v_hasta,
    'fondo_inicial', t.fondo_inicial,
    'ventas', v_ventas, 'anuladas', v_anuladas,
    'abonos_iniciales', v_iniciales, 'abonos_cobros', v_cobros,
    'entradas', v_entradas, 'salidas', v_salidas,
    'efectivo_ventas', v_ef_ventas, 'efectivo_abonos', v_ef_abonos,
    'efectivo_esperado', t.fondo_inicial + v_ef_ventas + v_ef_abonos + v_entradas - v_salidas
  );
end $$;

-- Lo que ve la pantalla: el resumen guardado si el turno está cerrado; si no, calculado al momento.
create or replace function resumen_turno_caja(p_turno uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_resumen jsonb;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  select resumen into v_resumen from turnos_caja where id = p_turno;
  return coalesce(v_resumen, calcular_turno_caja(p_turno));
end $$;

create or replace function abrir_turno_caja(p_fondo numeric, p_notas text default null)
returns turnos_caja language plpgsql security definer set search_path = public as $$
declare t turnos_caja;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if p_fondo is null or p_fondo < 0 then raise exception 'Escribe el fondo inicial (puede ser 0).'; end if;
  perform pg_advisory_xact_lock(hashtext('turno_caja'));
  if exists (select 1 from turnos_caja where cerrado_en is null) then
    raise exception 'Ya hay un turno de caja abierto. Ciérralo antes de abrir otro.';
  end if;
  insert into turnos_caja (fondo_inicial, notas_apertura, abierto_por)
  values (round(p_fondo, 2), nullif(trim(coalesce(p_notas, '')), ''), auth.uid())
  returning * into t;
  return t;
end $$;

create or replace function movimiento_caja(p_tipo text, p_monto numeric, p_motivo text)
returns movimientos_caja language plpgsql security definer set search_path = public as $$
declare v_turno uuid; m movimientos_caja;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if p_tipo not in ('entrada', 'salida') then raise exception 'Tipo de movimiento no válido'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'El monto debe ser mayor que cero.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  select id into v_turno from turnos_caja where cerrado_en is null for update;
  if v_turno is null then raise exception 'No hay un turno de caja abierto.'; end if;
  insert into movimientos_caja (turno_id, tipo, monto, motivo, usuario_id)
  values (v_turno, p_tipo, round(p_monto, 2), trim(p_motivo), auth.uid())
  returning * into m;
  return m;
end $$;

-- Cierra el turno: suma el conteo por denominaciones y guarda la foto de las cifras.
create or replace function cerrar_turno_caja(p_turno uuid, p_conteo jsonb, p_notas text default null)
returns turnos_caja language plpgsql security definer set search_path = public as $$
declare
  t turnos_caja;
  v_resumen jsonb;
  v_contado numeric := 0;
  v_esperado numeric;
  d record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  select * into t from turnos_caja where id = p_turno for update;
  if not found then raise exception 'El turno no existe'; end if;
  if t.cerrado_en is not null then raise exception 'Este turno ya está cerrado.'; end if;
  if p_conteo is null or jsonb_typeof(p_conteo) <> 'object' then raise exception 'Falta el conteo del efectivo.'; end if;

  for d in select key, value from jsonb_each_text(p_conteo) loop
    if d.key !~ '^[0-9]+(\.[0-9]+)?$' or d.value !~ '^[0-9]+$' then
      raise exception 'Conteo no válido (%: %)', d.key, d.value;
    end if;
    v_contado := v_contado + d.key::numeric * d.value::numeric;
  end loop;

  -- now() es fijo dentro de la transacción: el resumen llega hasta el mismo instante del cierre.
  v_resumen := calcular_turno_caja(p_turno);
  v_esperado := (v_resumen->>'efectivo_esperado')::numeric;

  update turnos_caja set
    cerrado_en = now(), cerrado_por = auth.uid(), conteo = p_conteo, efectivo_contado = round(v_contado, 2), efectivo_esperado = v_esperado,
    diferencia = round(v_contado - v_esperado, 2), resumen = v_resumen,
    notas_cierre = nullif(trim(coalesce(p_notas, '')), '')
  where id = p_turno returning * into t;
  return t;
end $$;

revoke execute on function calcular_turno_caja(uuid) from public, anon, authenticated;
revoke execute on function resumen_turno_caja(uuid) from public, anon;
revoke execute on function abrir_turno_caja(numeric, text) from public, anon;
revoke execute on function movimiento_caja(text, numeric, text) from public, anon;
revoke execute on function cerrar_turno_caja(uuid, jsonb, text) from public, anon;
grant execute on function resumen_turno_caja(uuid) to authenticated;
grant execute on function abrir_turno_caja(numeric, text) to authenticated;
grant execute on function movimiento_caja(text, numeric, text) to authenticated;
grant execute on function cerrar_turno_caja(uuid, jsonb, text) to authenticated;
grant select on turnos_caja, movimientos_caja to authenticated;
