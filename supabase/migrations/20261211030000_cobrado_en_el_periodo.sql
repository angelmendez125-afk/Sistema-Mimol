-- Reportes: "Cobrado en el periodo".
-- Suma los abonos cobrados entre dos fechas (los iniciales al facturar a crédito y los de Por cobrar)
-- y reparte cada abono entre las socias y las líneas en proporción a lo que tenía su factura.
-- Ejemplo: factura de RD$1,000 con RD$600 de criollos y RD$400 de extranjeros; un abono de RD$500
-- cuenta RD$300 para criollos y RD$200 para extranjeros. Moda se divide según su reparto (50/50).
-- Los abonos a deudas de la app anterior (saldo_anterior, sin productos) y los que no tienen una factura
-- vigente (antiguos sin factura o de facturas anuladas) no se pueden repartir y salen aparte.
create or replace function reporte_cobrado(p_desde date, p_hasta date, p_categoria uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Santo_Domingo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Santo_Domingo');
  v jsonb;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;

  with ab as (
    select a.id, a.monto, a.tipo_pago::text as forma, a.venta_id, v.saldo_anterior,
           (v.id is not null and v.estado = 'completada') as vigente
    from abonos a left join ventas v on v.id = a.venta_id
    where a.fecha >= v_ini and a.fecha < v_fin
  ),
  neto as (
    select d.id as detalle_id, d.venta_id, d.categoria_id, d.linea_id,
           d.cantidad * d.precio - d.descuento - d.descuento_general as neto
    from venta_detalle d
    where d.venta_id in (select venta_id from ab where vigente)
  ),
  base as (
    select venta_id, sum(neto) as base from neto group by 1 having sum(neto) > 0
  ),
  -- Parte de cada abono que le toca a cada producto de su factura.
  piezas as (
    select ab.id as abono_id, ab.forma, n.detalle_id, n.categoria_id, n.linea_id,
           ab.monto * n.neto / b.base as monto
    from ab join base b on b.venta_id = ab.venta_id join neto n on n.venta_id = ab.venta_id
    where ab.vigente and (p_categoria is null or n.categoria_id = p_categoria)
  ),
  -- Abonos que no se pueden repartir por producto.
  aparte as (
    select ab.forma, case when ab.vigente and ab.saldo_anterior then 'saldo_anterior' else 'sin_factura' end as tipo, ab.monto
    from ab
    where p_categoria is null
      and not exists (select 1 from base b where b.venta_id = ab.venta_id and ab.vigente)
  ),
  todo as (
    select forma, monto from piezas union all select forma, monto from aparte
  ),
  por_socia as (
    select s.nombre as socia, sum(p.monto * r.porcentaje / 100) as monto
    from piezas p join venta_detalle_reparto r on r.detalle_id = p.detalle_id join socias s on s.id = r.socia_id
    group by 1
  ),
  por_linea as (
    select c.nombre as categoria, l.nombre as linea, sum(p.monto) as monto
    from piezas p join categorias c on c.id = p.categoria_id left join lineas l on l.id = p.linea_id
    group by 1, 2
  )
  select jsonb_build_object(
    'total', round(coalesce((select sum(monto) from todo), 0), 2),
    'por_forma', coalesce((select jsonb_agg(jsonb_build_object('forma', forma, 'monto', round(m, 2)) order by m desc)
                  from (select forma, sum(monto) m from todo group by 1) x), '[]'),
    'por_socia', coalesce((select jsonb_agg(jsonb_build_object('socia', socia, 'monto', round(monto, 2)) order by socia) from por_socia), '[]'),
    'por_linea', coalesce((select jsonb_agg(jsonb_build_object('categoria', categoria, 'linea', linea, 'monto', round(monto, 2)) order by categoria, linea) from por_linea), '[]'),
    'saldo_anterior', round(coalesce((select sum(monto) from aparte where tipo = 'saldo_anterior'), 0), 2),
    'sin_factura', round(coalesce((select sum(monto) from aparte where tipo = 'sin_factura'), 0), 2)
  ) into v;
  return v;
end $$;

revoke execute on function reporte_cobrado(date, date, uuid) from public, anon;
grant execute on function reporte_cobrado(date, date, uuid) to authenticated;
