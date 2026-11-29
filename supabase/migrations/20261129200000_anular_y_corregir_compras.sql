-- Anular y corregir compras hechas con error.
-- Una compra no se borra: se anula (sale de nuevo la mercancía del inventario y deja de contar
-- en la inversión de las socias). Corregir = anular la original y registrar la compra correcta
-- con la misma fecha, en un solo paso.
alter table compras add column estado text not null default 'completada' check (estado in ('completada', 'anulada'));
alter table compras add column anulada_en timestamptz;
alter table compras add column anulada_por uuid references perfiles (id);
alter table compras add column motivo_anulacion text;
alter table compras add column reemplazada_por uuid references compras (id);

create or replace function anular_compra(p_compra uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare d record; v_ultimo numeric;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indica el motivo de la anulación'; end if;
  update compras set estado = 'anulada', anulada_en = now(), anulada_por = auth.uid(), motivo_anulacion = p_motivo
  where id = p_compra and estado = 'completada';
  if not found then raise exception 'La compra no existe o ya está anulada'; end if;

  for d in select cd.producto_id, cd.cantidad, cd.costo from compra_detalle cd where cd.compra_id = p_compra for update loop
    update productos set existencia = existencia - d.cantidad where id = d.producto_id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, motivo, usuario_id)
    values (d.producto_id, 'anulacion', -d.cantidad, p_compra, 'Compra anulada: ' || p_motivo, auth.uid());

    -- Si el costo actual del producto vino de esta compra, vuelve al de la compra válida anterior.
    select cd.costo into v_ultimo
    from compra_detalle cd join compras c on c.id = cd.compra_id
    where cd.producto_id = d.producto_id and c.estado = 'completada'
    order by c.fecha desc limit 1;
    if v_ultimo is not null then
      update productos set costo = v_ultimo where id = d.producto_id and costo = d.costo;
    end if;
  end loop;
end $$;

create or replace function corregir_compra(p_compra uuid, p_items jsonb, p_proveedor text default null,
  p_notas text default null, p_motivo text default 'Corrección')
returns compras language plpgsql security definer set search_path = public as $$
declare v_fecha timestamptz; v_nueva compras;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  select fecha into v_fecha from compras where id = p_compra;
  perform anular_compra(p_compra, coalesce(nullif(trim(p_motivo), ''), 'Corrección'));
  v_nueva := registrar_compra(p_items, p_proveedor, p_notas);
  update compras set fecha = v_fecha where id = v_nueva.id returning * into v_nueva;
  update compras set reemplazada_por = v_nueva.id where id = p_compra;
  return v_nueva;
end $$;

revoke execute on function anular_compra(uuid, text) from public, anon;
revoke execute on function corregir_compra(uuid, jsonb, text, text, text) from public, anon;
grant execute on function anular_compra(uuid, text) to authenticated;
grant execute on function corregir_compra(uuid, jsonb, text, text, text) to authenticated;

-- Reporte: las compras anuladas no cuentan como inversión.
create or replace function reporte_periodo(p_desde date, p_hasta date)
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
  ),
  por_categoria as (
    select c.nombre as categoria, l.nombre as linea,
           sum(d.cantidad) as unidades,
           sum(d.cantidad * d.precio - d.descuento) as ventas,
           sum(d.cantidad * d.costo) as costo,
           sum(d.cantidad * d.precio - d.descuento - d.cantidad * d.costo) as ganancia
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
    group by 1
  ),
  top as (
    select p.nombre, sum(d.cantidad) as unidades, sum(d.cantidad * d.precio - d.descuento) as ventas
    from det d join productos p on p.id = d.producto_id group by 1 order by 3 desc limit 10
  ),
  descuentos as (
    select coalesce(sum(descuento), 0) as total from ventas
    where estado = 'completada' and fecha >= v_ini and fecha < v_fin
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
    'por_cobrar', (select coalesce(sum(greatest(saldo, 0)), 0) from saldos_clientes)
  ) into v;
  return v;
end $$;
