-- Cotizaciones y ventas en espera: no tocan inventario ni reportes hasta que se cobran.
-- tipo 'cotizacion': se comparte en PDF y luego se puede facturar.
-- tipo 'espera': venta guardada para seguir atendiendo a otro cliente y retomarla después.
create table ventas_pendientes (
  id uuid primary key default gen_random_uuid(),
  numero bigserial unique,
  tipo text not null check (tipo in ('cotizacion', 'espera')),
  estado text not null default 'abierta' check (estado in ('abierta', 'facturada', 'descartada')),
  fecha timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  cliente_id uuid references clientes (id),
  usuario_id uuid references perfiles (id) default auth.uid(),
  tipo_precio text not null default 'consumidor' check (tipo_precio in ('consumidor', 'vendedor')),
  descuento numeric(12,2) not null default 0 check (descuento >= 0),
  -- [{producto_id, nombre, cantidad, precio, descuento}]
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  total numeric(12,2) not null default 0,
  notas text,
  venta_id uuid references ventas (id)
);
create index ventas_pendientes_abiertas on ventas_pendientes (fecha desc) where estado = 'abierta';

alter table ventas_pendientes enable row level security;
create policy lectura on ventas_pendientes for select to authenticated using (es_usuario());
create policy usuario_crea on ventas_pendientes for insert to authenticated with check (es_usuario());
create policy usuario_edita on ventas_pendientes for update to authenticated using (es_usuario()) with check (es_usuario());

grant select, insert, update on ventas_pendientes to authenticated;
grant usage on sequence ventas_pendientes_numero_seq to authenticated;
