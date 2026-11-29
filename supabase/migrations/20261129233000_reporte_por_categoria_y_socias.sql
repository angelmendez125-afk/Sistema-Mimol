-- Reportes filtrables por categoría y datos de contacto de las socias.

-- Socias: datos de contacto, editables en Ajustes (solo administradoras los ven).
alter table socias add column telefono text, add column correo text, add column documento text, add column notas text;
drop policy lectura on socias;
create policy lectura on socias for select to authenticated using (es_admin());

-- Reporte con filtro opcional por categoría (null = todas).
drop function reporte_periodo(date, date);
create function reporte_periodo(p_desde date, p_hasta date, p_categoria uuid default null)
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
        'ventas_credito', coalesce(ps.ventas_credito, 0), 'inversion', coalesce(i.inversion, 0)) order by s.nombre)
      from socias s left join por_socia ps on ps.socia = s.nombre left join inversion i on i.socia = s.nombre
      where s.activa), '[]'),
    'top', coalesce((select jsonb_agg(to_jsonb(t)) from top t), '[]'),
    'descuentos_generales', (select total from descuentos),
    'ventas_contado', (select coalesce(sum(cantidad * precio - descuento - descuento_general), 0) from det where tipo_pago <> 'credito'),
    'ventas_credito', (select coalesce(sum(cantidad * precio - descuento - descuento_general), 0) from det where tipo_pago = 'credito'),
    'por_cobrar', (select coalesce(sum(greatest(saldo, 0)), 0) from saldos_clientes)
  ) into v;
  return v;
end $$;

revoke execute on function reporte_periodo(date, date, uuid) from public, anon;
grant execute on function reporte_periodo(date, date, uuid) to authenticated;
