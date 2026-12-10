// Importar desde Excel lo que los clientes ya debían en la aplicación anterior (saldo anterior).
// Una fila por factura pendiente: así el estado de cuenta conserva el detalle de cada una.

export const COLUMNAS_SALDOS = [
  { clave: 'cliente', titulo: 'Cliente *', ancho: 30 },
  { clave: 'monto', titulo: 'Monto pendiente *', ancho: 18 },
  { clave: 'factura', titulo: 'Factura anterior', ancho: 18 },
  { clave: 'fecha', titulo: 'Fecha (opcional)', ancho: 16 },
  { clave: 'telefono', titulo: 'Teléfono (opcional)', ancho: 18 },
];

export const normalNombre = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();
const normalTitulo = (t) => normalNombre(t).replace(/[*()]/g, ' ').replace(/\s+/g, ' ').trim();

const numero = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/RD\$|\$|,|\s/gi, ''));
  return Number.isFinite(n) ? n : NaN;
};

/** Fecha AAAA-MM-DD a partir de una celda (fecha de Excel, 31/12/2026 o 2026-12-31). '' si está vacía, null si no se entiende. */
function fecha(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Nota con la que se guarda cada saldo; también sirve para no cargar dos veces la misma factura. */
export const notaSaldo = (factura) => (factura ? `${factura} de la app anterior` : 'Saldo traído de la aplicación anterior');

export async function descargarPlantillaSaldos() {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const titulo = COLUMNAS_SALDOS.map((c) => ({ value: c.titulo, fontWeight: 'bold', backgroundColor: '#E5F4E4' }));
  const ejemplo = ['Nombre del cliente', 1500, 'FAC-000123', null, null];
  await writeExcelFile([
    { sheet: 'Saldos', data: [titulo, ejemplo], columns: COLUMNAS_SALDOS.map((c) => ({ width: c.ancho })) },
  ]).toFile('Plantilla-saldos-anteriores-Mimol.xlsx');
}

/**
 * Lee el archivo y compara cada fila con los clientes actuales.
 * clientes: [{ cliente_id, nombre }]. yaCargadas: Set de `${cliente_id}|${nota}` de saldos anteriores vigentes.
 * Estado de cada fila: 'existe' (cliente ya registrado) | 'nuevo' (se crea) | 'cargado' (ya estaba) | 'error'.
 */
export async function leerSaldos(archivo, clientes, yaCargadas = new Set()) {
  const { readSheet } = await import('read-excel-file/browser');
  const hoja = await readSheet(archivo);
  const iTitulo = hoja.findIndex((f) => f.some((c) => normalTitulo(c) === 'cliente'));
  if (iTitulo < 0) throw new Error('No encontré la fila de títulos. El archivo debe tener las columnas "Cliente" y "Monto pendiente".');
  const titulos = hoja[iTitulo].map(normalTitulo);
  const busca = (...ts) => titulos.findIndex((t) => ts.includes(t));
  const pos = {
    cliente: busca('cliente', 'nombre'),
    monto: busca('monto pendiente', 'pendiente', 'monto', 'saldo', 'balance'),
    factura: busca('factura anterior', 'factura', 'no. factura', 'numero'),
    fecha: busca('fecha opcional', 'fecha'),
    telefono: busca('telefono opcional', 'telefono'),
  };
  if (pos.monto < 0) throw new Error('Falta la columna "Monto pendiente".');

  const porNombre = Object.fromEntries(clientes.map((c) => [normalNombre(c.nombre), c]));
  const vistas = new Set();
  return hoja.slice(iTitulo + 1).map((f, i) => {
    if (f.every((c) => c === null || c === undefined || String(c).trim() === '')) return null;
    const celda = (k) => (pos[k] >= 0 ? f[pos[k]] : null);
    const texto = (k) => { const v = celda(k); return v === null || v === undefined ? '' : String(v).trim(); };
    const fila = {
      numero: iTitulo + i + 2, cliente: texto('cliente').replace(/\s+/g, ' '), factura: texto('factura'),
      telefono: texto('telefono'), monto: numero(celda('monto')), fecha: fecha(celda('fecha')), errores: [],
    };
    if (!fila.cliente) fila.errores.push('falta el cliente');
    if (fila.monto === null || Number.isNaN(fila.monto) || fila.monto <= 0) fila.errores.push('el monto debe ser mayor que cero');
    else fila.monto = Math.round(fila.monto * 100) / 100;
    if (fila.fecha === null) fila.errores.push('la fecha no se entiende (usa 31/12/2026)');
    else if (fila.fecha > new Date().toLocaleDateString('en-CA')) fila.errores.push('la fecha no puede ser futura');
    const llave = normalNombre(fila.cliente) + '|' + (fila.factura ? normalNombre(fila.factura) : 'fila' + fila.numero);
    if (fila.factura && vistas.has(llave)) fila.errores.push('la factura está repetida en el archivo');
    vistas.add(llave);
    if (fila.errores.length) return { ...fila, estado: 'error' };

    const existente = porNombre[normalNombre(fila.cliente)];
    if (existente && fila.factura && yaCargadas.has(`${existente.cliente_id}|${notaSaldo(fila.factura)}`)) {
      return { ...fila, estado: 'cargado', cliente_id: existente.cliente_id, nombre: existente.nombre };
    }
    return existente
      ? { ...fila, estado: 'existe', cliente_id: existente.cliente_id, nombre: existente.nombre }
      : { ...fila, estado: 'nuevo', nombre: fila.cliente };
  }).filter(Boolean);
}
