-- Dos precios (vendedor y consumidor) y descuento automático por cliente.

-- El precio registrado en productos es el de VENDEDOR. Si la categoría tiene recargo,
-- el precio de consumidor = precio × (1 + recargo/100), redondeado según configuración.
-- Un producto puede fijar su propio precio de consumidor (precio_consumidor).
-- La regla puede calcularse sobre el precio de vendedor o sobre el costo, y una línea
-- (p. ej. Criollos) puede tener su propia regla, que manda sobre la de su categoría.
alter table categorias add column recargo_consumidor numeric(8,4) check (recargo_consumidor >= 0);
alter table categorias add column base_consumidor text not null default 'precio' check (base_consumidor in ('precio', 'costo'));
alter table lineas add column recargo_consumidor numeric(8,4) check (recargo_consumidor >= 0);
alter table lineas add column base_consumidor text check (base_consumidor in ('precio', 'costo'));
alter table productos add column precio_consumidor numeric(12,2) check (precio_consumidor >= 0);
alter table configuracion add column redondeo_precio numeric(8,2) not null default 1 check (redondeo_precio > 0);

-- Clientes: descuento automático y tipo de precio que se les aplica.
alter table clientes add column descuento_pct numeric(5,2) not null default 0
  check (descuento_pct >= 0 and descuento_pct <= 100);
alter table clientes add column tipo_precio text not null default 'consumidor'
  check (tipo_precio in ('consumidor', 'vendedor'));

alter table ventas add column tipo_precio text not null default 'consumidor'
  check (tipo_precio in ('consumidor', 'vendedor'));

-- Precio de consumidor calculado.
create or replace function calcular_precio_consumidor(p_precio numeric, p_costo numeric, p_base text,
  p_recargo numeric, p_fijo numeric, p_redondeo numeric)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_fijo is not null then p_fijo
    when p_recargo is null or p_recargo = 0 then p_precio
    -- Sin costo registrado no se puede calcular sobre el costo: se usa el precio de vendedor.
    when p_base = 'costo' and coalesce(p_costo, 0) = 0 then p_precio
    else ceil((case when p_base = 'costo' then p_costo else p_precio end) * (1 + p_recargo / 100) / p_redondeo) * p_redondeo
  end;
$$;

create or replace view productos_precios with (security_invoker = true) as
select p.*,
       p.precio as precio_vendedor,
       calcular_precio_consumidor(p.precio, p.costo,
         coalesce(l.base_consumidor, c.base_consumidor),
         coalesce(l.recargo_consumidor, c.recargo_consumidor),
         p.precio_consumidor, cfg.redondeo_precio) as precio_venta_consumidor,
       coalesce(l.recargo_consumidor, c.recargo_consumidor, 0) > 0 or p.precio_consumidor is not null as tiene_dos_precios
from productos p
join categorias c on c.id = p.categoria_id
left join lineas l on l.id = p.linea_id
cross join configuracion cfg;

-- Saldos: se agregan descuento y tipo de precio del cliente (columnas al final).
create or replace view saldos_clientes with (security_invoker = true) as
select c.id as cliente_id, c.nombre, c.telefono, c.limite_credito,
       coalesce(v.total_credito, 0) as total_credito,
       coalesce(a.total_abonos, 0) as total_abonos,
       coalesce(v.total_credito, 0) - coalesce(a.total_abonos, 0) as saldo,
       v.primera_venta_pendiente,
       c.descuento_pct, c.tipo_precio
from clientes c
left join (select cliente_id, sum(total) total_credito, min(fecha) primera_venta_pendiente
           from ventas where tipo_pago = 'credito' and estado = 'completada' group by cliente_id) v
  on v.cliente_id = c.id
left join (select cliente_id, sum(monto) total_abonos from abonos group by cliente_id) a
  on a.cliente_id = c.id;

-- registrar_venta: guarda el tipo de precio usado.
drop function registrar_venta(jsonb, tipo_pago, uuid, numeric, text);
create function registrar_venta(
  p_items jsonb,
  p_tipo_pago tipo_pago,
  p_cliente uuid default null,
  p_descuento numeric default 0,
  p_notas text default null,
  p_tipo_precio text default 'consumidor'
) returns ventas
language plpgsql security definer set search_path = public as $$
declare
  v_venta ventas;
  v_item jsonb;
  v_prod productos;
  v_det uuid;
  v_cfg configuracion;
  v_sub numeric := 0;
  v_itbis numeric := 0;
  v_linea numeric;
  v_linea_itbis numeric;
  r record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  select * into v_cfg from configuracion;

  insert into ventas (cliente_id, usuario_id, tipo_pago, subtotal, descuento, total, notas, tipo_precio)
  values (p_cliente, auth.uid(), p_tipo_pago, 0, coalesce(p_descuento, 0), 0, p_notas, coalesce(p_tipo_precio, 'consumidor'))
  returning * into v_venta;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_prod from productos where id = (v_item->>'producto_id')::uuid for update;
    if not found then raise exception 'Producto no encontrado'; end if;

    v_linea := (v_item->>'cantidad')::numeric * coalesce((v_item->>'precio')::numeric, v_prod.precio)
               - coalesce((v_item->>'descuento')::numeric, 0);
    v_linea_itbis := case when v_cfg.itbis_activo and v_prod.aplica_itbis
                          then round(v_linea * v_cfg.tasa_itbis / 100, 2) else 0 end;

    insert into venta_detalle (venta_id, producto_id, cantidad, precio, costo, descuento, itbis, categoria_id, linea_id)
    values (v_venta.id, v_prod.id, (v_item->>'cantidad')::numeric,
            coalesce((v_item->>'precio')::numeric, v_prod.precio), v_prod.costo,
            coalesce((v_item->>'descuento')::numeric, 0), v_linea_itbis,
            v_prod.categoria_id, v_prod.linea_id)
    returning id into v_det;

    for r in select * from reparto_producto(v_prod.id) loop
      insert into venta_detalle_reparto (detalle_id, socia_id, porcentaje, monto_venta, monto_costo)
      values (v_det, r.socia_id, r.porcentaje,
              round(v_linea * r.porcentaje / 100, 2),
              round((v_item->>'cantidad')::numeric * v_prod.costo * r.porcentaje / 100, 2));
    end loop;

    update productos set existencia = existencia - (v_item->>'cantidad')::numeric where id = v_prod.id;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, usuario_id)
    values (v_prod.id, 'venta', -(v_item->>'cantidad')::numeric, v_venta.id, auth.uid());

    v_sub := v_sub + v_linea;
    v_itbis := v_itbis + v_linea_itbis;
  end loop;

  update ventas set subtotal = v_sub, itbis = v_itbis,
         total = v_sub - coalesce(p_descuento, 0) + v_itbis
  where id = v_venta.id returning * into v_venta;

  return v_venta;
end $$;

revoke execute on function registrar_venta(jsonb, tipo_pago, uuid, numeric, text, text) from public, anon;
grant execute on function registrar_venta(jsonb, tipo_pago, uuid, numeric, text, text) to authenticated;

-- Criollos: precio de consumidor = costo × 435/175 (175 → 435), redondeado hacia arriba a RD$5.
update lineas set recargo_consumidor = round((435.0 / 175 - 1) * 100, 4), base_consumidor = 'costo'
where nombre = 'Criollos';
update configuracion set redondeo_precio = 5;
