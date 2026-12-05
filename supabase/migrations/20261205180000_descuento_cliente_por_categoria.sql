-- Cada categoría decide si acepta el % de descuento automático del cliente.
-- Por defecto todas lo aceptan (como hasta ahora); se cambia en Ajustes > Categorías y reparto.
alter table categorias add column if not exists acepta_descuento_cliente boolean not null default true;
