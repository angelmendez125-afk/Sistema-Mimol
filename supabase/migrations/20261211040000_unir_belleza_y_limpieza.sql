-- Belleza y Limpieza (las dos 100% de Raquel) pasan a ser una sola categoría "Belleza y limpieza"
-- con las líneas Belleza y Limpieza. Así cada categoría tiene una sola dueña (salvo Moda, 50/50)
-- y un crédito puede limitarse a una sola categoría. Los productos de Limpieza (si hubiera) se mueven
-- a la línea Limpieza; los de Belleza a la línea Belleza.
do $$
declare
  v_bel uuid := (select id from categorias where nombre = 'Belleza');
  v_lim uuid := (select id from categorias where nombre = 'Limpieza');
  v_lb uuid; v_ll uuid;
begin
  if v_bel is null then return; end if;  -- ya se unieron o no existen

  update categorias set nombre = 'Belleza y limpieza' where id = v_bel;
  insert into lineas (categoria_id, nombre) values (v_bel, 'Belleza') returning id into v_lb;
  insert into lineas (categoria_id, nombre) values (v_bel, 'Limpieza') returning id into v_ll;
  update productos set linea_id = v_lb where categoria_id = v_bel and linea_id is null;

  if v_lim is not null then
    update productos set categoria_id = v_bel, linea_id = v_ll where categoria_id = v_lim;
    update venta_detalle set categoria_id = v_bel, linea_id = v_ll where categoria_id = v_lim;
    delete from categorias where id = v_lim;  -- su categoria_reparto se borra en cascada
  end if;
end $$;
