-- Ajustes de inventario, anulación de ventas y reportes.

create or replace function ajustar_inventario(p_producto uuid, p_existencia numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_actual numeric;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  select existencia into v_actual from productos where id = p_producto for update;
  if v_actual is null then raise exception 'Producto no encontrado'; end if;
  if p_existencia = v_actual then return; end if;
  update productos set existencia = p_existencia where id = p_producto;
  insert into movimientos_inventario (producto_id, tipo, cantidad, motivo, usuario_id)
  values (p_producto, 'ajuste', p_existencia - v_actual, p_motivo, auth.uid());
end $$;

create or replace function anular_venta(p_venta uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  update ventas set estado = 'anulada', notas = trim(coalesce(notas, '') || ' Anulada: ' || p_motivo)
  where id = p_venta and estado = 'completada';
  if not found then raise exception 'La venta no existe o ya está anulada'; end if;
  for d in select producto_id, cantidad from venta_detalle where venta_id = p_venta loop
    update productos set existencia = existencia + d.cantidad where id = d.producto_id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, motivo, usuario_id)
    values (d.producto_id, 'anulacion', d.cantidad, p_venta, p_motivo, auth.uid());
  end loop;
end $$;

-- Las ventas a crédito anuladas no deben contar en el saldo (ya filtrado por estado en la vista).

-- Reporte de un periodo: ganancia por categoría/línea, cuadre por socia e inversión en compras.
-- p_desde / p_hasta son fechas locales (América/Santo_Domingo); p_hasta es inclusiva.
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
    where co.fecha >= v_ini and co.fecha < v_fin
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

-- Usuarios: el perfil se crea automáticamente al crear el usuario en Supabase Auth.
create or replace function crear_perfil_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into perfiles (id, nombre, rol)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)),
          -- El primer usuario del sistema es administradora; los demás, cajeras.
          case when exists (select 1 from perfiles) then 'cajera'::rol_usuario else 'administradora'::rol_usuario end);
  return new;
end $$;

create trigger al_crear_usuario after insert on auth.users
for each row execute function crear_perfil_nuevo_usuario();

-- Correo del usuario visible para administradoras en Ajustes.
create or replace function usuarios_con_correo()
returns table (id uuid, nombre text, rol rol_usuario, activo boolean, correo text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre, p.rol, p.activo, u.email::text
  from perfiles p join auth.users u on u.id = p.id
  where es_admin() order by p.nombre;
$$;

do $$
declare f text;
begin
  foreach f in array array['usuarios_con_correo()','reporte_periodo(date, date)','anular_venta(uuid, text)',
    'ajustar_inventario(uuid, numeric, text)','registrar_venta(jsonb, tipo_pago, uuid, numeric, text)',
    'registrar_compra(jsonb, text, text)','crear_perfil_nuevo_usuario()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['usuarios_con_correo()','reporte_periodo(date, date)','anular_venta(uuid, text)',
    'ajustar_inventario(uuid, numeric, text)','registrar_venta(jsonb, tipo_pago, uuid, numeric, text)',
    'registrar_compra(jsonb, text, text)'] loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
