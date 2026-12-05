// Plantilla de Excel para cargar o actualizar productos del inventario.
// La existencia no se carga aquí: entra por Compras para que el costo y el historial queden bien.

export const COLUMNAS = [
  { clave: 'codigo', titulo: 'Código', ancho: 12 },
  { clave: 'nombre', titulo: 'Nombre *', ancho: 40 },
  { clave: 'categoria', titulo: 'Categoría *', ancho: 16 },
  { clave: 'linea', titulo: 'Línea', ancho: 14 },
  { clave: 'precio', titulo: 'Precio de venta *', ancho: 16 },
  { clave: 'costo', titulo: 'Costo', ancho: 12 },
  { clave: 'minimo', titulo: 'Mínimo', ancho: 10 },
  { clave: 'precio_consumidor', titulo: 'Precio consumidor fijo', ancho: 22 },
  { clave: 'aplica_itbis', titulo: 'Lleva ITBIS (Sí/No)', ancho: 18 },
  { clave: 'activo', titulo: 'Activo (Sí/No)', ancho: 14 },
];

const normal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[*()/]/g, ' ')
  .replace(/\s+/g, ' ').trim().toLowerCase();
const llave = (cat, lin, nom) => [cat, lin || '', nom].map(normal).join('|');

/** Descarga la plantilla con los productos actuales y una hoja con las categorías válidas. */
export async function descargarPlantilla(productos, categorias, lineas) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const cat = Object.fromEntries(categorias.map((c) => [c.id, c.nombre]));
  const lin = Object.fromEntries(lineas.map((l) => [l.id, l.nombre]));
  const titulo = COLUMNAS.map((c) => ({ value: c.titulo, fontWeight: 'bold', backgroundColor: '#E5F4E4' }));
  const filas = productos.map((p) => [
    p.codigo || null, p.nombre, cat[p.categoria_id] || null, lin[p.linea_id] || null,
    Number(p.precio), Number(p.costo), Number(p.minimo),
    p.precio_consumidor === null || p.precio_consumidor === undefined ? null : Number(p.precio_consumidor),
    p.aplica_itbis ? 'Sí' : 'No', p.activo ? 'Sí' : 'No',
  ]);
  const guia = [
    [{ value: 'Categoría', fontWeight: 'bold' }, { value: 'Líneas', fontWeight: 'bold' }],
    ...categorias.map((c) => [c.nombre, lineas.filter((l) => l.categoria_id === c.id).map((l) => l.nombre).join(', ') || null]),
    [null, null],
    ['Instrucciones', null],
    ['Cada fila es un producto. Para agregar, escribe filas nuevas debajo.', null],
    ['Si la fila tiene un código que ya existe, ese producto se actualiza.', null],
    ['Sin código, se busca por nombre, categoría y línea.', null],
    ['Precio de venta: el precio del producto. En Moda (y toda categoría sin regla de consumidor) es el único precio.', null],
    ['En categorías con dos precios (p. ej. naturales), el precio de venta es el de vendedor.', null],
    ['Precio consumidor fijo vacío = se calcula con la regla de la categoría o línea. En Moda déjalo vacío.', null],
    ['La existencia no va aquí: cárgala en Compras.', null],
  ];
  await writeExcelFile([
    { sheet: 'Productos', data: [titulo, ...filas], columns: COLUMNAS.map((c) => ({ width: c.ancho })) },
    { sheet: 'Categorías', data: guia, columns: [{ width: 18 }, { width: 40 }] },
  ]).toFile('Plantilla-productos-Mimol.xlsx');
}

const numero = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/RD\$|\$|,|\s/gi, ''));
  return Number.isFinite(n) ? n : NaN;
};
const siNo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v;
  const t = normal(v);
  if (['si', 's', 'x', '1', 'true', 'verdadero'].includes(t)) return true;
  if (['no', 'n', '0', 'false', 'falso'].includes(t)) return false;
  return undefined;
};

const NOMBRES = { codigo: 'código', nombre: 'nombre', categoria_id: 'categoría', linea_id: 'línea', precio: 'precio',
  costo: 'costo', minimo: 'mínimo', precio_consumidor: 'precio consumidor', aplica_itbis: 'ITBIS', activo: 'activo' };
const vacio = (a) => a === null || a === undefined;
function igual(k, v, a) {
  if (k === 'precio_consumidor') return v === null ? vacio(a) : !vacio(a) && Number(a) === v;
  if (['precio', 'costo', 'minimo'].includes(k)) return Number(a) === v;
  return (v ?? null) === (a ?? null);
}

/**
 * Lee el archivo y compara cada fila con el inventario actual.
 * Devuelve filas con estado: 'nuevo' | 'actualiza' | 'igual' | 'error'.
 */
export async function leerPlantilla(archivo, productos, categorias, lineas) {
  const { readSheet } = await import('read-excel-file/browser');
  const hoja = await readSheet(archivo);
  const iTitulo = hoja.findIndex((f) => f.some((c) => normal(c) === 'nombre'));
  if (iTitulo < 0) throw new Error('No encontré la fila de títulos. Usa la plantilla descargada (debe tener la columna "Nombre").');
  const titulos = hoja[iTitulo].map(normal);
  const pos = Object.fromEntries(COLUMNAS.map((c) => [c.clave, titulos.indexOf(normal(c.titulo))]));
  // Acepta también títulos cortos ("Precio", "Lleva ITBIS", "Activo").
  const alias = { precio: ['precio', 'precio vendedor', 'precio de venta', 'precio venta'], aplica_itbis: ['lleva itbis', 'itbis'], activo: ['activo'], precio_consumidor: ['precio consumidor'] };
  Object.entries(alias).forEach(([k, ts]) => { if (pos[k] < 0) pos[k] = titulos.findIndex((t) => ts.includes(t)); });
  if (pos.categoria < 0) throw new Error('Falta la columna "Categoría".');

  const catPorNombre = Object.fromEntries(categorias.map((c) => [normal(c.nombre), c]));
  const porCodigo = Object.fromEntries(productos.filter((p) => p.codigo).map((p) => [normal(p.codigo), p]));
  const porLlave = Object.fromEntries(productos.map((p) => [llave(
    categorias.find((c) => c.id === p.categoria_id)?.nombre, lineas.find((l) => l.id === p.linea_id)?.nombre, p.nombre), p]));
  const vistos = new Set();

  return hoja.slice(iTitulo + 1).map((f, i) => {
    const celda = (k) => (pos[k] >= 0 ? f[pos[k]] : null);
    const texto = (k) => { const v = celda(k); return v === null || v === undefined ? '' : String(v).trim(); };
    const fila = { numero: iTitulo + i + 2, nombre: texto('nombre'), codigo: texto('codigo'), errores: [] };
    if (f.every((c) => c === null || c === undefined || String(c).trim() === '')) return null;
    if (!fila.nombre) fila.errores.push('falta el nombre');

    const cat = catPorNombre[normal(texto('categoria'))];
    if (!cat) fila.errores.push(texto('categoria') ? `la categoría "${texto('categoria')}" no existe` : 'falta la categoría');
    let lin = null;
    if (cat && texto('linea')) {
      lin = lineas.find((l) => l.categoria_id === cat.id && normal(l.nombre) === normal(texto('linea')));
      if (!lin) fila.errores.push(`la línea "${texto('linea')}" no existe en ${cat.nombre}`);
    }
    const nums = {};
    ['precio', 'costo', 'minimo', 'precio_consumidor'].forEach((k) => {
      nums[k] = numero(celda(k));
      if (Number.isNaN(nums[k]) || nums[k] < 0) fila.errores.push(`${COLUMNAS.find((c) => c.clave === k).titulo.replace(' *', '')} no es un número válido`);
    });
    const itbis = siNo(celda('aplica_itbis')), activo = siNo(celda('activo'));
    if (itbis === undefined) fila.errores.push('"Lleva ITBIS" debe ser Sí o No');
    if (activo === undefined) fila.errores.push('"Activo" debe ser Sí o No');

    const id = fila.codigo ? `c:${normal(fila.codigo)}` : `n:${llave(cat?.nombre, lin?.nombre, fila.nombre)}`;
    if (vistos.has(id)) fila.errores.push('está repetido en el archivo');
    vistos.add(id);
    if (fila.errores.length) return { ...fila, estado: 'error' };

    const existente = (fila.codigo && porCodigo[normal(fila.codigo)]) || porLlave[llave(cat.nombre, lin?.nombre, fila.nombre)];
    const datos = {
      codigo: fila.codigo || existente?.codigo || null,
      nombre: fila.nombre, categoria_id: cat.id, linea_id: lin?.id || null,
      precio: nums.precio ?? (existente ? Number(existente.precio) : 0),
      costo: nums.costo ?? (existente ? Number(existente.costo) : 0),
      minimo: nums.minimo ?? (existente ? Number(existente.minimo) : 0),
      precio_consumidor: nums.precio_consumidor,
      aplica_itbis: itbis ?? (existente ? existente.aplica_itbis : true),
      activo: activo ?? (existente ? existente.activo : true),
    };
    if (!existente) return { ...fila, estado: 'nuevo', datos };
    const cambios = Object.fromEntries(Object.entries(datos).filter(([k, v]) => !igual(k, v, existente[k])));
    return Object.keys(cambios).length
      ? { ...fila, estado: 'actualiza', id: existente.id, cambios, detalle: Object.keys(cambios).map((k) => NOMBRES[k]) }
      : { ...fila, estado: 'igual' };
  }).filter(Boolean);
}
