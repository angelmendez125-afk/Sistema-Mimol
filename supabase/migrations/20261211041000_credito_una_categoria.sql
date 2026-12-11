-- Política: un crédito, una categoría. Así cada abono es de una sola dueña (salvo Moda, 50/50).
-- Si en caja se vende a crédito un carrito con productos de varias categorías, se crea una factura
-- a crédito por cada categoría, todo en una sola operación (si una falla, no se guarda ninguna).
-- El descuento adicional y el abono inicial se reparten en proporción al monto de cada factura.
-- Devuelve las facturas creadas, ordenadas por número.
create or replace function registrar_venta_credito(
  p_items jsonb,
  p_cliente uuid,
  p_descuento numeric default 0,
  p_notas text default null,
  p_tipo_precio text default 'consumidor',
  p_confirmar_sin_existencia boolean default false,
  p_abono numeric default 0,
  p_abono_tipo tipo_pago default 'efectivo'
) returns setof ventas
language plpgsql security definer set search_path = public as $$
declare
  v_desc numeric := round(greatest(coalesce(p_descuento, 0), 0), 2);
  v_abono numeric := round(greatest(coalesce(p_abono, 0), 0), 2);
  v_base numeric;
  v_n int;
  v_i int := 0;
  v_desc_resto numeric;
  v_desc_g numeric;
  v_ventas ventas[] := '{}';
  v_venta ventas;
  v_total numeric;
  v_abono_resto numeric;
  v_ab numeric;
  g record;
begin
  if not es_usuario() then raise exception 'No autorizado'; end if;
  if p_cliente is null then raise exception 'Para vender a crédito elige un cliente.'; end if;
  if p_abono_tipo = 'credito' then raise exception 'Un abono no puede ser a crédito'; end if;
  if jsonb_array_length(coalesce(p_items, '[]')) = 0 then raise exception 'La venta no tiene productos'; end if;

  -- Monto de cada categoría (después del descuento de cada línea), para repartir el descuento adicional.
  create temp table if not exists _grupos (categoria_id uuid, nombre text, items jsonb, base numeric) on commit drop;
  delete from _grupos;
  insert into _grupos
  select p.categoria_id, c.nombre, jsonb_agg(i order by ord),
         sum((i->>'cantidad')::numeric * coalesce((i->>'precio')::numeric, p.precio) - coalesce((i->>'descuento')::numeric, 0))
  from jsonb_array_elements(p_items) with ordinality as x(i, ord)
  join productos p on p.id = (i->>'producto_id')::uuid
  join categorias c on c.id = p.categoria_id
  group by p.categoria_id, c.nombre;

  if exists (select 1 from jsonb_array_elements(p_items) i
             where not exists (select 1 from productos p where p.id = (i->>'producto_id')::uuid)) then
    raise exception 'Producto no encontrado';
  end if;

  select sum(base), count(*) into v_base, v_n from _grupos;
  if v_desc > coalesce(v_base, 0) then raise exception 'El descuento es mayor que la venta'; end if;
  v_desc_resto := v_desc;

  for g in select * from _grupos order by nombre loop
    v_i := v_i + 1;
    v_desc_g := case when v_i = v_n or v_base <= 0 then v_desc_resto else round(v_desc * g.base / v_base, 2) end;
    v_desc_g := least(v_desc_g, v_desc_resto);
    v_desc_resto := v_desc_resto - v_desc_g;
    v_venta := registrar_venta(g.items, 'credito', p_cliente, v_desc_g, p_notas, p_tipo_precio, p_confirmar_sin_existencia);
    v_ventas := v_ventas || v_venta;
  end loop;

  -- Abono inicial repartido en proporción al total de cada factura (la última se lleva el redondeo).
  select sum(total) into v_total from unnest(v_ventas);
  v_abono := least(v_abono, coalesce(v_total, 0));
  if v_abono > 0 then
    v_abono_resto := v_abono; v_i := 0;
    foreach v_venta in array v_ventas loop
      v_i := v_i + 1;
      v_ab := case when v_i = cardinality(v_ventas) then v_abono_resto else round(v_abono * v_venta.total / v_total, 2) end;
      v_ab := least(v_ab, v_abono_resto, v_venta.total);
      v_abono_resto := v_abono_resto - v_ab;
      if v_ab > 0 then
        insert into abonos (cliente_id, venta_id, monto, tipo_pago, usuario_id, notas)
        values (p_cliente, v_venta.id, v_ab, p_abono_tipo, auth.uid(), 'Abono inicial');
      end if;
    end loop;
  end if;

  return query select * from unnest(v_ventas) order by numero;
end $$;

revoke execute on function registrar_venta_credito(jsonb, uuid, numeric, text, text, boolean, numeric, tipo_pago) from public, anon;
grant execute on function registrar_venta_credito(jsonb, uuid, numeric, text, text, boolean, numeric, tipo_pago) to authenticated;
