-- Saldo anterior de clientes: lo que cada cliente ya debía en la aplicación anterior.
-- Se guarda como una "factura" a crédito sin productos (ventas.saldo_anterior = true), así
-- aparece en Cuentas por cobrar y en el estado de cuenta y se paga con abonos normales.
-- No es una venta: no tiene líneas (no entra en reportes por categoría ni en el reparto de socias),
-- no se cuenta en el cuadre de caja y no consume la numeración de facturas (usa números negativos
-- que la pantalla muestra como "Saldo anterior").

alter table ventas add column if not exists saldo_anterior boolean not null default false;
create sequence if not exists saldo_anterior_seq;

-- Registra el saldo anterior de un cliente. p_fecha: fecha de la deuda (por defecto hoy).
create or replace function registrar_saldo_anterior(
  p_cliente uuid,
  p_monto numeric,
  p_fecha date default null,
  p_notas text default null
) returns ventas
language plpgsql security definer set search_path = public as $$
declare
  v_monto numeric := round(coalesce(p_monto, 0), 2);
  v_fecha timestamptz;
  v ventas;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if v_monto <= 0 then raise exception 'El saldo anterior debe ser mayor que cero'; end if;
  if not exists (select 1 from clientes where id = p_cliente) then raise exception 'El cliente no existe'; end if;
  if p_fecha is not null and p_fecha > (now() at time zone 'America/Santo_Domingo')::date then
    raise exception 'La fecha del saldo anterior no puede ser futura';
  end if;
  -- Mediodía en hora local: el saldo queda antes que las facturas nuevas del mismo cliente.
  v_fecha := case when p_fecha is null then now()
                  else (p_fecha::timestamp + interval '12 hours') at time zone 'America/Santo_Domingo' end;

  insert into ventas (numero, fecha, cliente_id, usuario_id, tipo_pago, subtotal, total, saldo_anterior, notas)
  values (-nextval('saldo_anterior_seq'), least(v_fecha, now()), p_cliente, auth.uid(), 'credito', v_monto, v_monto, true,
          coalesce(nullif(trim(coalesce(p_notas, '')), ''), 'Saldo traído de la aplicación anterior'))
  returning * into v;
  return v;
end $$;

-- Quita un saldo anterior registrado por error (queda anulado, no se borra).
-- Solo si todavía no tiene abonos aplicados directamente.
create or replace function quitar_saldo_anterior(p_venta uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if exists (select 1 from abonos where venta_id = p_venta) then
    raise exception 'Este saldo anterior ya tiene abonos. No se puede quitar.';
  end if;
  update ventas set estado = 'anulada',
         notas = trim(coalesce(notas, '') || ' Quitado: ' || coalesce(nullif(trim(coalesce(p_motivo, '')), ''), 'registrado por error'))
  where id = p_venta and saldo_anterior and estado = 'completada';
  if not found then raise exception 'El saldo anterior no existe o ya fue quitado'; end if;
end $$;

revoke execute on function registrar_saldo_anterior(uuid, numeric, date, text) from public, anon;
grant execute on function registrar_saldo_anterior(uuid, numeric, date, text) to authenticated;
revoke execute on function quitar_saldo_anterior(uuid, text) from public, anon;
grant execute on function quitar_saldo_anterior(uuid, text) to authenticated;

-- Cuadre de caja: igual que antes, pero sin contar los saldos anteriores como ventas del turno.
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
        where estado = 'completada' and not saldo_anterior
          and fecha >= t.abierto_en and fecha < v_hasta group by tipo_pago) x;

  select jsonb_build_object('cantidad', count(*), 'total', coalesce(sum(total), 0)) into v_anuladas
  from ventas where estado = 'anulada' and not saldo_anterior and fecha >= t.abierto_en and fecha < v_hasta;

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
