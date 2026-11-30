-- Reporte por socia: lo que falta por cobrar de las ventas a crédito del periodo.

-- Pendiente de cada venta a crédito. Los abonos hechos a una factura se aplican a esa factura;
-- los abonos generales del cliente (y lo que sobre) se aplican a sus facturas más viejas primero.
-- La suma por cliente es igual a su saldo en saldos_clientes (cuando es positivo).
create function pendiente_por_venta()
returns table (venta_id uuid, pendiente numeric) language sql stable set search_path = public as $$
  with cred as (
    select v.id, v.cliente_id, v.fecha, v.numero, v.total,
           least(v.total, coalesce((select sum(a.monto) from abonos a where a.venta_id = v.id), 0)) as ligado
    from ventas v
    where v.tipo_pago = 'credito' and v.estado = 'completada'
  ),
  resto as (
    select c.id, c.cliente_id, c.total - c.ligado as resto,
           sum(c.total - c.ligado) over (partition by c.cliente_id order by c.fecha, c.numero) as acumulado
    from cred c
  ),
  libre as (
    select a.cliente_id,
           sum(a.monto) - coalesce((select sum(c.ligado) from cred c where c.cliente_id = a.cliente_id), 0) as monto
    from abonos a group by a.cliente_id
  )
  select r.id, greatest(0, least(r.resto, r.acumulado - coalesce(l.monto, 0)))
  from resto r left join libre l on l.cliente_id = r.cliente_id
$$;

revoke execute on function pendiente_por_venta() from public, anon, authenticated;

-- Reporte: igual que antes, y en por_socia se agrega "pendiente" (lo que falta por cobrar hoy
-- de lo vendido a crédito en el periodo, repartido según lo que aportó cada socia a cada factura).
create or replace function reporte_periodo(p_desde date, p_hasta date, p_categoria uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ini timestamptz := (p_desde::timestamp at time zone 'America/Santo_Domingo');
  v_fin timestamptz := ((p_hasta + 1)::timestamp at time zone 'America/Santo_Domingo');
  v jsonb;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;

  with det as (
    select d.*, v.tipo_pago
    from venta_detalle d join ventas v on v.id = d.venta_id
    where v.estado = 'completada' and v.fecha >= v_ini and v.fecha < v_fin
      and (p_categoria is null or d.categoria_id = p_categoria)
  ),
  por_categoria as (
    select c.nombre as categoria, l.nombre as linea,
           sum(d.cantidad) as unidades,
           sum(d.cantidad * d.precio - d.descuento - d.descuento_general) as ventas,
           sum(d.cantidad * d.costo) as costo,
           sum(d.cantidad * d.precio - d.descuento - d.descuento_general - d.cantidad * d.costo) as ganancia
    from det d join categorias c on c.id = d.categoria_id left join lineas l on l.id = d.linea_id
    group by 1, 2
  ),
  por_socia as (
    select s.nombre as socia,
           sum(r.monto_venta) as ventas, sum(r.monto_costo) as costo,
           sum(r.monto_venta - r.monto_costo) as ganancia,
           sum(r.monto_venta) filter (where d.tipo_pago = 'credito') as ventas_credito
    from det d join venta_detalle_reparto r on r.detalle_id = d.id join socias s on s.id = r.socia_id
    group by 1
  ),
  -- Lo que aportó cada factura a crédito en total (todas sus líneas), para repartir su pendiente.
  base_venta as (
    select d.venta_id, sum(r.monto_venta) as base
    from venta_detalle d join venta_detalle_reparto r on r.detalle_id = d.id
    where d.venta_id in (select venta_id from det where tipo_pago = 'credito')
    group by 1
  ),
  pendiente as (
    select s.nombre as socia, sum(pv.pendiente * r.monto_venta / b.base) as pendiente
    from det d
    join venta_detalle_reparto r on r.detalle_id = d.id
    join socias s on s.id = r.socia_id
    join base_venta b on b.venta_id = d.venta_id and b.base > 0
    join pendiente_por_venta() pv on pv.venta_id = d.venta_id
    where d.tipo_pago = 'credito'
    group by 1
  ),
  inversion as (
    select s.nombre as socia, sum(cd.cantidad * cd.costo * rp.porcentaje / 100) as inversion
    from compra_detalle cd join compras co on co.id = cd.compra_id
    cross join lateral reparto_producto(cd.producto_id) rp
    join socias s on s.id = rp.socia_id
    where co.estado = 'completada' and co.fecha >= v_ini and co.fecha < v_fin
      and (p_categoria is null or exists (select 1 from productos p where p.id = cd.producto_id and p.categoria_id = p_categoria))
    group by 1
  ),
  top as (
    select p.nombre, sum(d.cantidad) as unidades, sum(d.cantidad * d.precio - d.descuento - d.descuento_general) as ventas
    from det d join productos p on p.id = d.producto_id group by 1 order by 3 desc limit 10
  ),
  descuentos as (
    select coalesce(sum(descuento_general), 0) as total from det
  )
  select jsonb_build_object(
    'por_categoria', coalesce((select jsonb_agg(to_jsonb(x) order by x.categoria, x.linea) from por_categoria x), '[]'),
    'por_socia', coalesce((select jsonb_agg(jsonb_build_object(
        'socia', s.nombre,
        'ventas', coalesce(ps.ventas, 0), 'costo', coalesce(ps.costo, 0), 'ganancia', coalesce(ps.ganancia, 0),
        'ventas_credito', coalesce(ps.ventas_credito, 0), 'pendiente', round(coalesce(pe.pendiente, 0), 2),
        'inversion', coalesce(i.inversion, 0)) order by s.nombre)
      from socias s left join por_socia ps on ps.socia = s.nombre left join inversion i on i.socia = s.nombre
      left join pendiente pe on pe.socia = s.nombre
      where s.activa), '[]'),
    'top', coalesce((select jsonb_agg(to_jsonb(t)) from top t), '[]'),
    'descuentos_generales', (select total from descuentos),
    'ventas_contado', (select coalesce(sum(cantidad * precio - descuento - descuento_general), 0) from det where tipo_pago <> 'credito'),
    'ventas_credito', (select coalesce(sum(cantidad * precio - descuento - descuento_general), 0) from det where tipo_pago = 'credito'),
    'por_cobrar', (select coalesce(sum(greatest(saldo, 0)), 0) from saldos_clientes)
  ) into v;
  return v;
end $$;
