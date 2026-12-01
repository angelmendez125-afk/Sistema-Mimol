import { jsPDF } from 'jspdf';
import { supabase, RD, q } from './supabase.js';
import { logo, compartirPdf } from './comprobante.js';

/* Cuadre de caja: cifras del turno y reporte de cierre en 80 mm. */

export const BILLETES = [2000, 1000, 500, 200, 100, 50];
export const MONEDAS = [25, 10, 5, 1];
export const DENOMINACIONES = [...BILLETES, ...MONEDAS];

const fechaHora = (f) => new Date(f).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' });
const redondo = (n) => Math.round(Number(n || 0) * 100) / 100;
export const totalConteo = (conteo) => redondo(DENOMINACIONES.reduce((s, d) => s + d * Number(conteo?.[d] || 0), 0));

/** Sobrante, faltante o cuadra. */
export function estadoDiferencia(dif) {
  const d = redondo(dif);
  if (Math.abs(d) < 0.01) return { clase: 'cuadra', texto: 'Cuadra', signo: '' };
  return d > 0 ? { clase: 'sobra', texto: 'Sobrante', signo: '+' } : { clase: 'falta', texto: 'Faltante', signo: '-' };
}

/** Ordena el resumen que devuelve la base de datos en las líneas que muestran la pantalla y el ticket. */
export function cifras(r) {
  const t = (o, k) => Number(o?.[k]?.total || 0);
  const n = (o, k) => Number(o?.[k]?.cantidad || 0);
  const otras = ['tarjeta', 'transferencia'].map((k) => ({
    clave: k, nombre: k === 'tarjeta' ? 'Tarjeta' : 'Transferencia',
    ventas: t(r.ventas, k), abonos: t(r.abonos_iniciales, k) + t(r.abonos_cobros, k),
    cantidad: n(r.ventas, k) + n(r.abonos_iniciales, k) + n(r.abonos_cobros, k),
  })).map((o) => ({ ...o, total: o.ventas + o.abonos }));
  const tipos = ['efectivo', 'tarjeta', 'transferencia', 'credito'];
  const sum = (o) => tipos.reduce((s, k) => s + t(o, k), 0);
  return {
    efectivo: [
      { nombre: 'Fondo inicial', monto: Number(r.fondo_inicial) },
      { nombre: 'Ventas de contado', detalle: `${n(r.ventas, 'efectivo')} venta${n(r.ventas, 'efectivo') === 1 ? '' : 's'}`, monto: t(r.ventas, 'efectivo') },
      { nombre: 'Abonos iniciales (ventas a crédito)', detalle: `${n(r.abonos_iniciales, 'efectivo')}`, monto: t(r.abonos_iniciales, 'efectivo') },
      { nombre: 'Cobros de Por cobrar', detalle: `${n(r.abonos_cobros, 'efectivo')} recibo${n(r.abonos_cobros, 'efectivo') === 1 ? '' : 's'}`, monto: t(r.abonos_cobros, 'efectivo') },
      { nombre: 'Entradas de efectivo', monto: Number(r.entradas) },
      { nombre: 'Salidas de efectivo', monto: -Number(r.salidas) },
    ],
    esperado: Number(r.efectivo_esperado),
    otras,
    credito: { total: t(r.ventas, 'credito'), cantidad: n(r.ventas, 'credito') },
    anuladas: { total: Number(r.anuladas?.total || 0), cantidad: Number(r.anuladas?.cantidad || 0) },
    vendido: sum(r.ventas),
    ventas: tipos.reduce((s, k) => s + n(r.ventas, k), 0),
    cobrado: sum(r.abonos_iniciales) + sum(r.abonos_cobros),
  };
}

const SELECT_TURNO = '*, abre:perfiles!turnos_caja_abierto_por_fkey(nombre), cierra:perfiles!turnos_caja_cerrado_por_fkey(nombre)';
export const consultaTurnos = () => supabase.from('turnos_caja').select(SELECT_TURNO);

export async function cargarTurno(id) {
  const [turno, movimientos, resumen] = await Promise.all([
    q(consultaTurnos().eq('id', id).single()),
    q(supabase.from('movimientos_caja').select('*, perfiles(nombre)').eq('turno_id', id).order('fecha')),
    q(supabase.rpc('resumen_turno_caja', { p_turno: id })),
  ]);
  return { turno, movimientos, resumen };
}

/** Reporte de cierre en 80 mm (impresora POS80). */
export async function pdfCuadre({ turno, movimientos, resumen, cfg }) {
  const c = cifras(resumen);
  const conteo = DENOMINACIONES.filter((d) => Number(turno.conteo?.[d] || 0) > 0);
  const est = estadoDiferencia(turno.diferencia);
  const alto = 196 + conteo.length * 4.5 + movimientos.length * 8.5 + (turno.notas_cierre ? 9 : 0) + (c.anuladas.cantidad ? 4.5 : 0);
  const doc = new jsPDF({ unit: 'mm', format: [80, alto] });
  const x = 5, w = 70; let y = 5;
  doc.addImage(await logo('logo-ticket.png'), 'PNG', 15, y, 50, 27); y += 31;
  doc.setFontSize(8);
  [cfg?.direccion, cfg?.telefono && 'Tel. ' + cfg.telefono].filter(Boolean)
    .forEach((t) => { doc.text(t, 40, y, { align: 'center' }); y += 4; });
  y += 1; doc.setLineWidth(0.6); doc.rect(x, y, w, 9);
  doc.setFont(undefined, 'bold'); doc.setFontSize(12);
  doc.text('CUADRE DE CAJA', 40, y + 6.2, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setLineWidth(0.2); y += 13;

  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, x, y); doc.text(v, x + w, y, { align: 'right' }); y += 4.5; };
  const raya = () => { doc.line(x, y - 2, x + w, y - 2); y += 2.5; };
  const titulo = (t) => { doc.setFont(undefined, 'bold'); doc.text(t, x, y); y += 4.5; doc.setFont(undefined, 'normal'); };

  fila(`Turno #${turno.numero}`, turno.cerrado_en ? 'CERRADO' : 'ABIERTO', true);
  fila('Abierto', `${fechaHora(turno.abierto_en)}${turno.abre ? ' · ' + turno.abre.nombre : ''}`);
  fila('Cerrado', turno.cerrado_en ? `${fechaHora(turno.cerrado_en)}${turno.cierra ? ' · ' + turno.cierra.nombre : ''}` : '—');
  raya();

  titulo('EFECTIVO EN GAVETA');
  c.efectivo.forEach((l) => fila(l.nombre.replace(' (ventas a crédito)', ''), (l.monto < 0 ? '-' : '') + RD(Math.abs(l.monto))));
  raya();
  fila('Efectivo esperado', RD(c.esperado), true);
  if (turno.cerrado_en) {
    fila('Efectivo contado', RD(turno.efectivo_contado), true);
    doc.setFontSize(11);
    fila(est.texto.toUpperCase(), est.signo + RD(Math.abs(turno.diferencia)), true);
    doc.setFontSize(8);
  }
  raya();

  if (conteo.length) {
    titulo('CONTEO');
    conteo.forEach((d) => fila(`${RD(d).replace('.00', '')} x ${turno.conteo[d]}`, RD(d * turno.conteo[d])));
    raya();
  }

  titulo('OTRAS FORMAS DE PAGO');
  c.otras.forEach((o) => fila(o.nombre, RD(o.total)));
  fila(`Ventas a crédito (${c.credito.cantidad})`, RD(c.credito.total));
  if (c.anuladas.cantidad) fila(`Ventas anuladas (${c.anuladas.cantidad})`, RD(c.anuladas.total));
  raya();
  fila(`Total vendido (${c.ventas} ventas)`, RD(c.vendido), true);
  fila('Total cobrado de crédito', RD(c.cobrado), true);
  raya();

  if (movimientos.length) {
    titulo('ENTRADAS Y SALIDAS');
    movimientos.forEach((m) => {
      fila(`${m.tipo === 'entrada' ? 'Entrada' : 'Salida'} · ${fechaHora(m.fecha)}`, (m.tipo === 'salida' ? '-' : '') + RD(m.monto));
      doc.setTextColor(90); doc.text(doc.splitTextToSize(m.motivo, w - 2)[0], x + 2, y - 0.5); doc.setTextColor(0); y += 4;
    });
    raya();
  }
  if (turno.notas_cierre) { titulo('NOTA'); doc.text(doc.splitTextToSize(turno.notas_cierre, w)[0], x, y); y += 4.5; }

  y += 10;
  doc.line(x, y, x + 32, y); doc.line(x + w - 32, y, x + w, y); y += 3.5;
  doc.text('Entregado por', x + 16, y, { align: 'center' }); doc.text('Recibido por', x + w - 16, y, { align: 'center' });
  return doc;
}

/** accion: 'imprimir' | 'compartir' | 'descargar'. */
export async function cuadreCaja(id, accion = 'imprimir') {
  const [d, cfg] = await Promise.all([cargarTurno(id), q(supabase.from('configuracion').select('*').single())]);
  const doc = await pdfCuadre({ ...d, cfg });
  const nombre = `Cuadre-caja-${d.turno.numero}.pdf`;
  if (accion === 'compartir') {
    const est = estadoDiferencia(d.turno.diferencia);
    return compartirPdf(doc, nombre, `Cuadre de caja, turno #${d.turno.numero}: esperado ${RD(d.turno.efectivo_esperado)}, contado ${RD(d.turno.efectivo_contado)} (${est.texto.toLowerCase()}${est.signo ? ' ' + RD(Math.abs(d.turno.diferencia)) : ''}).`);
  }
  if (accion === 'descargar') return doc.save(nombre);
  doc.autoPrint(); window.open(doc.output('bloburl'), '_blank');
}
