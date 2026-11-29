-- Mimol · Sistema de facturación
-- Esquema inicial (Supabase / PostgreSQL)

create extension if not exists pgcrypto;

-- ───────────── Socias y usuarios ─────────────
create table socias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  activa boolean not null default true
);

create type rol_usuario as enum ('administradora', 'cajera');

create table perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null,
  rol rol_usuario not null default 'cajera',
  socia_id uuid references socias (id),
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

-- ───────────── Catálogo ─────────────
create table categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  activa boolean not null default true
);

-- Reparto de cada categoría entre socias (suma 100).
create table categoria_reparto (
  categoria_id uuid not null references categorias (id) on delete cascade,
  socia_id uuid not null references socias (id),
  porcentaje numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 100),
  primary key (categoria_id, socia_id)
);

create table lineas (
  id uuid primary key default gen_random_uuid(),
  categoria_id uuid not null references categorias (id),
  nombre text not null,
  unique (categoria_id, nombre)
);

create table productos (
  id uuid primary key default gen_random_uuid(),
  codigo text unique,
  nombre text not null,
  categoria_id uuid not null references categorias (id),
  linea_id uuid references lineas (id),
  precio numeric(12,2) not null default 0 check (precio >= 0),
  costo numeric(12,2) not null default 0 check (costo >= 0),
  existencia numeric(12,2) not null default 0,
  minimo numeric(12,2) not null default 0,
  aplica_itbis boolean not null default true,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (categoria_id, linea_id, nombre)
);

-- Excepción opcional: reparto propio de un producto (si no hay filas, usa el de la categoría).
create table producto_reparto (
  producto_id uuid not null references productos (id) on delete cascade,
  socia_id uuid not null references socias (id),
  porcentaje numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 100),
  primary key (producto_id, socia_id)
);

-- ───────────── Clientes ─────────────
create table clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text,
  correo text,
  documento text,               -- cédula o RNC
  limite_credito numeric(12,2) not null default 0,
  notas text,
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

-- ───────────── Configuración ─────────────
create table configuracion (
  id boolean primary key default true check (id),
  nombre_negocio text not null default 'Mimol',
  eslogan text default 'Salud Natural y Más',
  rnc text,
  direccion text,
  telefono text,
  itbis_activo boolean not null default false,
  tasa_itbis numeric(5,2) not null default 18,
  mensaje_ticket text default 'Todo para ti, tu bienestar y tu hogar'
);
insert into configuracion default values;

-- ───────────── Ventas ─────────────
create type tipo_pago as enum ('efectivo', 'tarjeta', 'transferencia', 'credito');
create type estado_venta as enum ('completada', 'anulada');

create sequence venta_numero_seq;

create table ventas (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('venta_numero_seq'),
  fecha timestamptz not null default now(),
  cliente_id uuid references clientes (id),
  usuario_id uuid references perfiles (id),
  tipo_pago tipo_pago not null,
  subtotal numeric(12,2) not null,
  descuento numeric(12,2) not null default 0,
  itbis numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  estado estado_venta not null default 'completada',
  -- Factura electrónica DGII (se usarán al registrarse)
  ncf text,
  tipo_ecf text,
  ecf_codigo_seguridad text,
  ecf_estado text,
  notas text,
  check (tipo_pago <> 'credito' or cliente_id is not null)
);

create table venta_detalle (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas (id) on delete cascade,
  producto_id uuid not null references productos (id),
  cantidad numeric(12,2) not null check (cantidad > 0),
  precio numeric(12,2) not null,       -- precio al momento de la venta
  costo numeric(12,2) not null,        -- costo al momento de la venta
  descuento numeric(12,2) not null default 0,
  itbis numeric(12,2) not null default 0,
  categoria_id uuid not null references categorias (id),
  linea_id uuid references lineas (id)
);

-- Ganancia de cada línea de venta repartida entre socias (foto del reparto del momento).
create table venta_detalle_reparto (
  detalle_id uuid not null references venta_detalle (id) on delete cascade,
  socia_id uuid not null references socias (id),
  porcentaje numeric(5,2) not null,
  monto_venta numeric(12,2) not null,
  monto_costo numeric(12,2) not null,
  primary key (detalle_id, socia_id)
);

-- ───────────── Crédito ─────────────
create table abonos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes (id),
  venta_id uuid references ventas (id),
  fecha timestamptz not null default now(),
  monto numeric(12,2) not null check (monto > 0),
  tipo_pago tipo_pago not null check (tipo_pago <> 'credito'),
  usuario_id uuid references perfiles (id),
  notas text
);

-- ───────────── Compras e inventario ─────────────
create table compras (
  id uuid primary key default gen_random_uuid(),
  fecha timestamptz not null default now(),
  proveedor text,
  usuario_id uuid references perfiles (id),
  total numeric(12,2) not null default 0,
  notas text
);

create table compra_detalle (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references compras (id) on delete cascade,
  producto_id uuid not null references productos (id),
  cantidad numeric(12,2) not null check (cantidad > 0),
  costo numeric(12,2) not null check (costo >= 0)
);

create type tipo_movimiento as enum ('venta', 'compra', 'ajuste', 'anulacion');

create table movimientos_inventario (
  id uuid primary key default gen_random_uuid(),
  fecha timestamptz not null default now(),
  producto_id uuid not null references productos (id),
  tipo tipo_movimiento not null,
  cantidad numeric(12,2) not null,      -- positiva entra, negativa sale
  referencia_id uuid,
  motivo text,
  usuario_id uuid references perfiles (id)
);

-- ───────────── Funciones de negocio ─────────────

-- Reparto vigente de un producto (excepción o el de su categoría).
create or replace function reparto_producto(p_producto uuid)
returns table (socia_id uuid, porcentaje numeric)
language sql stable set search_path = public as $$
  select pr.socia_id, pr.porcentaje from producto_reparto pr where pr.producto_id = p_producto
  union all
  select cr.socia_id, cr.porcentaje
  from productos p join categoria_reparto cr on cr.categoria_id = p.categoria_id
  where p.id = p_producto
    and not exists (select 1 from producto_reparto x where x.producto_id = p_producto);
$$;

-- Registrar una venta completa de forma atómica.
-- p_items: [{"producto_id": "...", "cantidad": 2, "precio": 325, "descuento": 0}]
create or replace function registrar_venta(
  p_items jsonb,
  p_tipo_pago tipo_pago,
  p_cliente uuid default null,
  p_descuento numeric default 0,
  p_notas text default null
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

  insert into ventas (cliente_id, usuario_id, tipo_pago, subtotal, descuento, total, notas)
  values (p_cliente, auth.uid(), p_tipo_pago, 0, coalesce(p_descuento, 0), 0, p_notas)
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

-- Registrar una compra (entrada de mercancía) y actualizar costo y existencia.
create or replace function registrar_compra(p_items jsonb, p_proveedor text default null, p_notas text default null)
returns compras
language plpgsql security definer set search_path = public as $$
declare v_compra compras; v_item jsonb; v_total numeric := 0;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  insert into compras (proveedor, usuario_id, notas) values (p_proveedor, auth.uid(), p_notas)
  returning * into v_compra;
  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into compra_detalle (compra_id, producto_id, cantidad, costo)
    values (v_compra.id, (v_item->>'producto_id')::uuid, (v_item->>'cantidad')::numeric, (v_item->>'costo')::numeric);
    update productos set existencia = existencia + (v_item->>'cantidad')::numeric,
                         costo = (v_item->>'costo')::numeric
    where id = (v_item->>'producto_id')::uuid;
    insert into movimientos_inventario (producto_id, tipo, cantidad, referencia_id, usuario_id)
    values ((v_item->>'producto_id')::uuid, 'compra', (v_item->>'cantidad')::numeric, v_compra.id, auth.uid());
    v_total := v_total + (v_item->>'cantidad')::numeric * (v_item->>'costo')::numeric;
  end loop;
  update compras set total = v_total where id = v_compra.id returning * into v_compra;
  return v_compra;
end $$;

-- ───────────── Vistas para reportes ─────────────

-- Saldo de crédito por cliente.
create or replace view saldos_clientes as
select c.id as cliente_id, c.nombre, c.telefono, c.limite_credito,
       coalesce(v.total_credito, 0) as total_credito,
       coalesce(a.total_abonos, 0) as total_abonos,
       coalesce(v.total_credito, 0) - coalesce(a.total_abonos, 0) as saldo,
       v.primera_venta_pendiente
from clientes c
left join (select cliente_id, sum(total) total_credito, min(fecha) primera_venta_pendiente
           from ventas where tipo_pago = 'credito' and estado = 'completada' group by cliente_id) v
  on v.cliente_id = c.id
left join (select cliente_id, sum(monto) total_abonos from abonos group by cliente_id) a
  on a.cliente_id = c.id;

-- Ventas y ganancia por día, categoría, línea y socia.
create or replace view ganancia_por_socia as
select date_trunc('day', v.fecha) as dia,
       cat.nombre as categoria, l.nombre as linea, s.nombre as socia,
       sum(r.monto_venta) as ventas, sum(r.monto_costo) as costo,
       sum(r.monto_venta - r.monto_costo) as ganancia
from venta_detalle_reparto r
join venta_detalle d on d.id = r.detalle_id
join ventas v on v.id = d.venta_id and v.estado = 'completada'
join categorias cat on cat.id = d.categoria_id
left join lineas l on l.id = d.linea_id
join socias s on s.id = r.socia_id
group by 1, 2, 3, 4;

-- ───────────── Seguridad (RLS) ─────────────
create or replace function es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and rol = 'administradora' and activo);
$$;

create or replace function es_usuario() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where id = auth.uid() and activo);
$$;

do $$
declare t text;
begin
  foreach t in array array['socias','perfiles','categorias','categoria_reparto','lineas','productos',
    'producto_reparto','clientes','configuracion','ventas','venta_detalle','venta_detalle_reparto',
    'abonos','compras','compra_detalle','movimientos_inventario'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy lectura on %I for select to authenticated using (es_usuario())', t);
  end loop;
  -- Solo administradoras editan catálogo, socias, usuarios y configuración.
  foreach t in array array['socias','perfiles','categorias','categoria_reparto','lineas','productos',
    'producto_reparto','configuracion','compras','compra_detalle','movimientos_inventario'] loop
    execute format('create policy admin_escribe on %I for all to authenticated using (es_admin()) with check (es_admin())', t);
  end loop;
  -- Cajeras pueden registrar clientes y abonos.
  foreach t in array array['clientes','abonos'] loop
    execute format('create policy usuario_escribe on %I for insert to authenticated with check (es_usuario())', t);
    execute format('create policy admin_edita on %I for update to authenticated using (es_admin())', t);
  end loop;
  -- Ventas: se crean con registrar_venta(); solo administradoras anulan.
  execute 'create policy admin_anula on ventas for update to authenticated using (es_admin())';
end $$;

alter view saldos_clientes set (security_invoker = true);
alter view ganancia_por_socia set (security_invoker = true);
