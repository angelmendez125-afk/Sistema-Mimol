-- Cuentas por cobrar: pendiente por factura, abonos a una o varias facturas y recibos numerados.

-- Cada abono registrado desde Cuentas por cobrar lleva un número de recibo. Si el abono se reparte
-- entre varias facturas, todas las filas comparten el mismo recibo.
create sequence if not exists recibo_abono_seq;
alter table abonos add column if not exists recibo bigint;
create index if not exists abonos_cliente_fecha_idx on abonos (cliente_id, fecha);
create index if not exists abonos_venta_idx on abonos (venta_id);
create index if not exists abonos_recibo_idx on abonos (recibo);
create index if not exists ventas_cliente_credito_idx on ventas (cliente_id, fecha) where tipo_pago = 'credito';

-- Pendiente de cada factura a crédito vigente.
-- Los abonos ligados a la factura se restan directo. Los abonos sin factura (los antiguos de la pantalla
-- Clientes), los de facturas anuladas y lo pagado de más en una factura se aplican a las más antiguas.
-- Así la suma de "pendiente" coincide con el saldo de saldos_clientes.
create or replace view facturas_pendientes with (security_invoker = true) as
with fac as (
  select v.id as venta_id, v.cliente_id, v.numero, v.fecha, v.total,
         coalesce((select sum(a.monto) from abonos a where a.venta_id = v.id), 0) as abonado_directo
  from ventas v
  where v.tipo_pago = 'credito' and v.estado = 'completada'
), libres as (
  select a.cliente_id, sum(a.monto) as monto
  from abonos a left join ventas v on v.id = a.venta_id
  where a.venta_id is null or v.estado <> 'completada' or v.tipo_pago <> 'credito'
  group by a.cliente_id
), base as (
  select f.*,
         greatest(f.total - f.abonado_directo, 0) as resto,
         coalesce(l.monto, 0) + sum(greatest(f.abonado_directo - f.total, 0)) over (partition by f.cliente_id) as libre
  from fac f left join libres l on l.cliente_id = f.cliente_id
), acum as (
  select b.*,
         sum(b.resto) over (partition by b.cliente_id order by b.fecha, b.numero rows unbounded preceding) - b.resto as antes
  from base b
)
select venta_id, cliente_id, numero, fecha, total,
       least(abonado_directo, total) + least(resto, greatest(libre - antes, 0)) as abonado,
       resto - least(resto, greatest(libre - antes, 0)) as pendiente
from acum;

-- Registra un abono del cliente y lo reparte entre sus facturas pendientes, de la más antigua a la más nueva.
-- p_ventas: facturas elegidas (null = todas). Devuelve el número de recibo.
create or replace function registrar_abono(
  p_cliente uuid,
  p_monto numeric,
  p_tipo_pago tipo_pago,
  p_ventas uuid[] default null,
  p_notas text default null
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_resto numeric := round(coalesce(p_monto, 0), 2);
  v_disponible numeric;
  v_recibo bigint;
  v_aplica numeric;
  f record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if p_tipo_pago = 'credito' then raise exception 'Un abono no puede ser a crédito'; end if;
  if v_resto <= 0 then raise exception 'El monto del abono debe ser mayor que cero'; end if;
  if p_ventas is not null and cardinality(p_ventas) = 0 then p_ventas := null; end if;

  -- Un abono a la vez por cliente, para que dos cajas no cobren la misma factura.
  perform pg_advisory_xact_lock(hashtext('abono:' || p_cliente::text));

  select coalesce(sum(pendiente), 0) into v_disponible
  from facturas_pendientes
  where cliente_id = p_cliente and pendiente > 0 and (p_ventas is null or venta_id = any (p_ventas));

  if v_disponible <= 0 then raise exception 'Este cliente no tiene facturas pendientes'; end if;
  if v_resto > v_disponible then
    raise exception 'El abono (RD$%) es mayor que lo pendiente (RD$%)',
      to_char(v_resto, 'FM999,999,990.00'), to_char(v_disponible, 'FM999,999,990.00');
  end if;

  v_recibo := nextval('recibo_abono_seq');
  for f in
    select venta_id, pendiente from facturas_pendientes
    where cliente_id = p_cliente and pendiente > 0 and (p_ventas is null or venta_id = any (p_ventas))
    order by fecha, numero
  loop
    exit when v_resto <= 0;
    v_aplica := least(v_resto, f.pendiente);
    insert into abonos (cliente_id, venta_id, monto, tipo_pago, usuario_id, notas, recibo)
    values (p_cliente, f.venta_id, v_aplica, p_tipo_pago, auth.uid(), nullif(trim(coalesce(p_notas, '')), ''), v_recibo);
    v_resto := v_resto - v_aplica;
  end loop;

  return v_recibo;
end $$;

revoke execute on function registrar_abono(uuid, numeric, tipo_pago, uuid[], text) from public, anon;
grant execute on function registrar_abono(uuid, numeric, tipo_pago, uuid[], text) to authenticated;
grant select on facturas_pendientes to authenticated;
