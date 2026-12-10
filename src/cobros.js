import { jsPDF } from 'jspdf';
import { supabase, RD, q, nombreFactura, refFactura } from './supabase.js';
import { logo, compartirPdf } from './comprobante.js';

/* Cuentas por cobrar: estado de cuenta (carta y 80 mm) y recibo de abono (80 mm). */

export const formaPago = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', credito: 'Crédito' };
export const dias = (f) => Math.max(Math.floor((Date.now() - new Date(f).getTime()) / 86400000), 0);
const fechaCorta = (f) => new Date(f).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fechaHora = (f) => new Date(f).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' });

/** Junta en un solo pago las filas de abono que comparten recibo (un abono repartido entre varias facturas). */
export function agruparPagos(abonos) {
  const grupos = new Map();
  for (const a of abonos) {
    const clave = a.recibo ? 'r' + a.recibo : 'a' + a.id;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave, recibo: a.recibo, fecha: a.fecha, tipo_pago: a.tipo_pago, notas: a.notas,
        cajera: a.perfiles?.nombre, inicial: !a.recibo && a.notas === 'Abono inicial', monto: 0, facturas: [],
      });
    }
    const g = grupos.get(clave);
    g.monto += Number(a.monto);
    if (a.ventas?.numero) g.facturas.push({ numero: a.ventas.numero, monto: Number(a.monto) });
  }
  return [...grupos.values()].sort((x, y) => new Date(y.fecha) - new Date(x.fecha));
}

const conceptoPago = (p) => (p.recibo ? `Abono · recibo #${p.recibo}` : p.inicial ? 'Abono inicial' : 'Abono');
const aplicadoA = (p) => (p.facturas.length ? 'Fact. ' + p.facturas.map((f) => refFactura(f.numero)).join(', ') : '');

/** Datos del estado de cuenta. `desde` (AAAA-MM-DD, opcional) muestra el saldo anterior y los movimientos desde esa fecha. */
export async function cargarEstadoCuenta(clienteId, desde = '') {
  const [cliente, ventas, abonos, pendientes, cfg] = await Promise.all([
    q(supabase.from('clientes').select('*').eq('id', clienteId).single()),
    q(supabase.from('ventas').select('id, numero, fecha, total').eq('cliente_id', clienteId)
      .eq('tipo_pago', 'credito').eq('estado', 'completada').order('fecha')),
    q(supabase.from('abonos').select('id, fecha, monto, tipo_pago, recibo, notas, venta_id, ventas(numero), perfiles(nombre)')
      .eq('cliente_id', clienteId).order('fecha')),
    q(supabase.from('facturas_pendientes').select('*').eq('cliente_id', clienteId).gt('pendiente', 0).order('fecha')),
    q(supabase.from('configuracion').select('*').single()),
  ]);
  const pagos = agruparPagos(abonos);
  const todos = [
    ...ventas.map((v) => ({ fecha: v.fecha, orden: 0, concepto: v.numero < 0 ? 'Saldo anterior (aplicación anterior)' : `Factura #${v.numero} a crédito`, detalle: '', cargo: Number(v.total), abono: 0 })),
    ...pagos.map((p) => ({ fecha: p.fecha, orden: 1, concepto: conceptoPago(p), detalle: [formaPago[p.tipo_pago], aplicadoA(p)].filter(Boolean).join(' · '), cargo: 0, abono: p.monto })),
  ].sort((a, b) => new Date(a.fecha) - new Date(b.fecha) || a.orden - b.orden);

  const inicio = desde ? new Date(desde + 'T00:00') : null;
  let saldoAnterior = 0, balance = 0;
  const movimientos = [];
  for (const m of todos) {
    balance += m.cargo - m.abono;
    if (inicio && new Date(m.fecha) < inicio) saldoAnterior = balance;
    else movimientos.push({ ...m, balance });
  }
  return {
    cliente, cfg, desde, pendientes, pagos, movimientos, saldoAnterior,
    cargos: movimientos.reduce((s, m) => s + m.cargo, 0),
    abonos: movimientos.reduce((s, m) => s + m.abono, 0),
    saldo: balance,
  };
}

/** Estado de cuenta tamaño carta. */
export async function pdfEstadoCarta(d) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const verde = [31, 81, 48], tinta = [35, 48, 31], gris = [107, 111, 102], terracota = [201, 80, 47];
  let y = 15;
  doc.addImage(await logo('logo-blanco.jpg'), 'JPEG', 15, y, 55, 30);
  doc.setFontSize(18); doc.setTextColor(...verde); doc.setFont(undefined, 'bold');
  doc.text('ESTADO DE CUENTA', 200, y + 8, { align: 'right' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(10); doc.setTextColor(...tinta);
  doc.text('Emitido: ' + fechaHora(new Date()), 200, y + 15, { align: 'right' });
  doc.text(d.desde ? `Movimientos desde el ${fechaCorta(d.desde + 'T00:00')}` : 'Todos los movimientos', 200, y + 20, { align: 'right' });
  y = 52;
  [d.cfg.direccion, d.cfg.telefono && 'Tel. ' + d.cfg.telefono, d.cfg.rnc && 'RNC ' + d.cfg.rnc].filter(Boolean)
    .forEach((t) => { doc.text(t, 15, y); y += 5; });
  y += 3; doc.setFont(undefined, 'bold'); doc.text('Cliente', 15, y); doc.setFont(undefined, 'normal'); y += 5;
  [d.cliente.nombre, d.cliente.documento && 'Cédula/RNC: ' + d.cliente.documento, d.cliente.telefono, d.cliente.correo]
    .filter(Boolean).forEach((t) => { doc.text(t, 15, y); y += 5; });

  // Resumen en recuadros.
  y += 4;
  const cajas = [
    ...(d.desde ? [['Balance al inicio', d.saldoAnterior]] : []),
    ['Compras a crédito', d.cargos], ['Abonos recibidos', d.abonos], ['Balance pendiente', d.saldo],
  ];
  const ancho = (185 - (cajas.length - 1) * 4) / cajas.length;
  cajas.forEach(([t, v], i) => {
    const x = 15 + i * (ancho + 4), ultimo = i === cajas.length - 1;
    if (ultimo) { doc.setFillColor(...terracota); doc.roundedRect(x, y, ancho, 17, 2, 2, 'F'); doc.setTextColor(255); }
    else { doc.setDrawColor(230, 220, 199); doc.roundedRect(x, y, ancho, 17, 2, 2, 'S'); doc.setTextColor(...gris); }
    doc.setFontSize(8.5); doc.text(t.toUpperCase(), x + 4, y + 6);
    doc.setFontSize(13); doc.setFont(undefined, 'bold');
    if (!ultimo) doc.setTextColor(...verde);
    doc.text(RD(v), x + 4, y + 13.5);
    doc.setFont(undefined, 'normal');
  });
  doc.setTextColor(...tinta); doc.setFontSize(10); y += 27;

  const encabezado = (cols) => {
    doc.setFillColor(...verde); doc.rect(15, y - 5, 185, 8, 'F'); doc.setTextColor(255); doc.setFontSize(9);
    cols.forEach(([t, x, a]) => doc.text(t, x, y, { align: a || 'left' }));
    doc.setTextColor(...tinta); y += 8;
  };
  const salto = (cols) => { if (y > 255) { doc.addPage(); y = 20; encabezado(cols); } };

  // Facturas pendientes.
  doc.setFontSize(12); doc.setTextColor(...verde); doc.setFont(undefined, 'bold');
  doc.text('Facturas pendientes', 15, y); doc.setFont(undefined, 'normal'); y += 7;
  const colsP = [['Factura', 18], ['Fecha', 45], ['Días', 85, 'right'], ['Total', 125, 'right'], ['Abonado', 160, 'right'], ['Pendiente', 197, 'right']];
  if (!d.pendientes.length) { doc.setFontSize(10); doc.setTextColor(...gris); doc.text('No hay facturas pendientes.', 15, y); doc.setTextColor(...tinta); y += 8; }
  else {
    encabezado(colsP); doc.setFontSize(9.5);
    d.pendientes.forEach((f) => {
      salto(colsP);
      doc.text(refFactura(f.numero), 18, y); doc.text(fechaCorta(f.fecha), 45, y); doc.text(String(dias(f.fecha)), 85, y, { align: 'right' });
      doc.text(RD(f.total), 125, y, { align: 'right' }); doc.text(RD(f.abonado), 160, y, { align: 'right' });
      doc.setFont(undefined, 'bold'); doc.text(RD(f.pendiente), 197, y, { align: 'right' }); doc.setFont(undefined, 'normal');
      doc.setDrawColor(239, 233, 220); doc.line(15, y + 2.5, 200, y + 2.5); y += 7;
    });
    y += 3;
  }

  // Movimientos con balance corrido.
  y += 4; salto(colsP);
  doc.setFontSize(12); doc.setTextColor(...verde); doc.setFont(undefined, 'bold');
  doc.text('Movimientos', 15, y); doc.setFont(undefined, 'normal'); y += 7;
  const colsM = [['Fecha', 18], ['Concepto', 42], ['Cargo', 140, 'right'], ['Abono', 168, 'right'], ['Balance', 197, 'right']];
  encabezado(colsM); doc.setFontSize(9.5);
  if (d.desde) {
    doc.setTextColor(...gris); doc.text(fechaCorta(d.desde + 'T00:00'), 18, y); doc.text('Balance al inicio', 42, y);
    doc.text(RD(d.saldoAnterior), 197, y, { align: 'right' }); doc.setTextColor(...tinta); y += 7;
  }
  d.movimientos.forEach((m) => {
    salto(colsM);
    doc.text(fechaCorta(m.fecha), 18, y);
    doc.text(m.concepto, 42, y);
    if (m.detalle) { doc.setFontSize(8); doc.setTextColor(...gris); doc.text(doc.splitTextToSize(m.detalle, 75)[0], 42, y + 3.8); doc.setFontSize(9.5); doc.setTextColor(...tinta); }
    if (m.cargo) doc.text(RD(m.cargo), 140, y, { align: 'right' });
    if (m.abono) { doc.setTextColor(62, 142, 47); doc.text('-' + RD(m.abono), 168, y, { align: 'right' }); doc.setTextColor(...tinta); }
    doc.text(RD(m.balance), 197, y, { align: 'right' });
    doc.setDrawColor(239, 233, 220); doc.line(15, y + (m.detalle ? 6 : 2.5), 200, y + (m.detalle ? 6 : 2.5));
    y += m.detalle ? 10 : 7;
  });
  if (!d.movimientos.length) { doc.setTextColor(...gris); doc.text('Sin movimientos en este periodo.', 18, y); y += 7; }

  y += 4; if (y > 250) { doc.addPage(); y = 20; }
  doc.setDrawColor(...terracota); doc.line(120, y, 200, y); y += 7;
  doc.setFontSize(12); doc.setFont(undefined, 'bold'); doc.setTextColor(...tinta);
  doc.text('Balance pendiente', 160, y, { align: 'right' }); doc.text(RD(d.saldo), 197, y, { align: 'right' });
  doc.setFont(undefined, 'italic'); doc.setFontSize(10); doc.setTextColor(...gris);
  doc.text(d.cfg.mensaje_ticket || '', 107, 268, { align: 'center' });
  return doc;
}

/** Estado de cuenta en 80 mm (impresora térmica POS80). */
export async function pdfEstadoTicket(d) {
  const lineasMov = d.movimientos.length + (d.desde ? 1 : 0);
  const alto = 104 + d.pendientes.length * 4.5 + lineasMov * 8.5 + (d.desde ? 5 : 0);
  const doc = new jsPDF({ unit: 'mm', format: [80, alto] });
  const x = 5, w = 70; let y = 5;
  doc.addImage(await logo('logo-ticket.png'), 'PNG', 15, y, 50, 27); y += 31;
  doc.setFontSize(8);
  [d.cfg.direccion, d.cfg.telefono && 'Tel. ' + d.cfg.telefono].filter(Boolean)
    .forEach((t) => { doc.text(t, 40, y, { align: 'center' }); y += 4; });
  y += 1; doc.setLineWidth(0.6); doc.rect(x, y, w, 9);
  doc.setFont(undefined, 'bold'); doc.setFontSize(12);
  doc.text('ESTADO DE CUENTA', 40, y + 6.2, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setLineWidth(0.2); y += 13;
  doc.text('Emitido: ' + fechaHora(new Date()), x, y); y += 4;
  doc.text('Cliente: ' + d.cliente.nombre, x, y); y += 4;
  if (d.cliente.telefono) { doc.text('Tel. ' + d.cliente.telefono, x, y); y += 4; }
  doc.line(x, y, x + w, y); y += 4;
  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, x, y); doc.text(v, x + w, y, { align: 'right' }); y += 4.5; };

  doc.setFont(undefined, 'bold'); doc.text('FACTURAS PENDIENTES', x, y); y += 4.5; doc.setFont(undefined, 'normal');
  if (!d.pendientes.length) { doc.text('Ninguna', x, y); y += 4.5; }
  d.pendientes.forEach((f) => fila(`${refFactura(f.numero)}  ${fechaCorta(f.fecha)}  (${dias(f.fecha)} d)`, RD(f.pendiente)));
  doc.line(x, y - 1.5, x + w, y - 1.5); y += 3;

  doc.setFont(undefined, 'bold'); doc.text('MOVIMIENTOS', x, y); y += 4.5; doc.setFont(undefined, 'normal');
  if (d.desde) { fila(`${fechaCorta(d.desde + 'T00:00')} Balance al inicio`, RD(d.saldoAnterior)); }
  d.movimientos.forEach((m) => {
    doc.text(`${fechaCorta(m.fecha)} ${m.concepto}`.slice(0, 48), x, y); y += 4;
    doc.setTextColor(90);
    doc.text(m.cargo ? '+' + RD(m.cargo) : '-' + RD(m.abono), x + 2, y);
    doc.text('Bal. ' + RD(m.balance), x + w, y, { align: 'right' });
    doc.setTextColor(0); y += 4.5;
  });
  doc.line(x, y - 1.5, x + w, y - 1.5); y += 3;
  doc.setFontSize(11); fila('BALANCE', RD(d.saldo), true); doc.setFontSize(8);
  y += 2; doc.setFont(undefined, 'italic');
  doc.text(d.cfg.mensaje_ticket || '¡Gracias por su preferencia!', 40, y, { align: 'center' });
  return doc;
}

const nombreEstado = (d, tipo) => `Estado-de-cuenta-${d.cliente.nombre.replace(/[^\p{L}\p{N}]+/gu, '-')}${tipo === 'ticket' ? '-80mm' : ''}.pdf`;
const textoEstado = (d) => `Hola ${d.cliente.nombre}, te comparto tu estado de cuenta de Mimol. Balance pendiente: ${RD(d.saldo)}.`;

/** acción: 'imprimir' | 'descargar' | 'compartir'; tipo: 'carta' | 'ticket'. */
export async function estadoDeCuenta(clienteId, { tipo = 'carta', accion = 'imprimir', desde = '' } = {}) {
  const d = await cargarEstadoCuenta(clienteId, desde);
  const doc = tipo === 'ticket' ? await pdfEstadoTicket(d) : await pdfEstadoCarta(d);
  const nombre = nombreEstado(d, tipo);
  if (accion === 'compartir') return compartirPdf(doc, nombre, textoEstado(d), d.cliente.telefono);
  if (accion === 'descargar') return doc.save(nombre);
  doc.autoPrint(); window.open(doc.output('bloburl'), '_blank');
}

/* ───────────── Recibo de abono ───────────── */

async function cargarRecibo(recibo) {
  const filas = await q(supabase.from('abonos')
    .select('fecha, monto, tipo_pago, notas, cliente_id, ventas(numero), clientes(nombre, telefono, documento), perfiles(nombre)')
    .eq('recibo', recibo).order('fecha'));
  if (!filas.length) throw new Error('No se encontró el recibo #' + recibo);
  const [cfg, saldo, pend] = await Promise.all([
    q(supabase.from('configuracion').select('*').single()),
    q(supabase.from('saldos_clientes').select('saldo').eq('cliente_id', filas[0].cliente_id).maybeSingle()),
    q(supabase.from('facturas_pendientes').select('venta_id, numero, pendiente').eq('cliente_id', filas[0].cliente_id)),
  ]);
  const quedan = Object.fromEntries(pend.map((p) => [p.numero, Number(p.pendiente)]));
  return { recibo, filas, cfg, saldo: saldo ? Number(saldo.saldo) : 0, quedan, total: filas.reduce((s, f) => s + Number(f.monto), 0) };
}

/** Recibo de abono en 80 mm. */
export async function pdfRecibo(r) {
  const f0 = r.filas[0];
  const alto = 104 + r.filas.length * 9 + (f0.notas ? 5 : 0);
  const doc = new jsPDF({ unit: 'mm', format: [80, alto] });
  const x = 5, w = 70; let y = 5;
  doc.addImage(await logo('logo-ticket.png'), 'PNG', 15, y, 50, 27); y += 31;
  doc.setFontSize(8);
  [r.cfg.direccion, r.cfg.telefono && 'Tel. ' + r.cfg.telefono, r.cfg.rnc && 'RNC ' + r.cfg.rnc].filter(Boolean)
    .forEach((t) => { doc.text(t, 40, y, { align: 'center' }); y += 4; });
  y += 1; doc.setLineWidth(0.6); doc.rect(x, y, w, 9);
  doc.setFont(undefined, 'bold'); doc.setFontSize(12);
  doc.text('RECIBO DE ABONO', 40, y + 6.2, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setLineWidth(0.2); y += 13;
  doc.text(`Recibo #${r.recibo}   ${fechaHora(f0.fecha)}`, x, y); y += 4;
  doc.text('Cliente: ' + f0.clientes.nombre, x, y); y += 4;
  if (f0.perfiles) { doc.text('Recibido por: ' + f0.perfiles.nombre, x, y); y += 4; }
  doc.line(x, y, x + w, y); y += 4;
  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, x, y); doc.text(v, x + w, y, { align: 'right' }); y += 4.5; };
  doc.setFont(undefined, 'bold'); doc.text('APLICADO A', x, y); y += 4.5;
  r.filas.forEach((f) => {
    fila(f.ventas ? nombreFactura(f.ventas.numero) : 'Factura —', RD(f.monto));
    doc.setTextColor(90); doc.text(`Pendiente hoy: ${RD(r.quedan[f.ventas?.numero] ?? 0)}`, x + 2, y - 0.5); doc.setTextColor(0); y += 4.5;
  });
  doc.line(x, y - 2, x + w, y - 2); y += 3;
  doc.setFontSize(11); fila('TOTAL ABONADO', RD(r.total), true); doc.setFontSize(8);
  fila('Forma de pago', formaPago[f0.tipo_pago]);
  if (f0.notas) fila('Nota', f0.notas.slice(0, 32));
  doc.line(x, y - 2, x + w, y - 2); y += 3;
  doc.setFontSize(10); fila('Balance pendiente hoy', RD(r.saldo), true); doc.setFontSize(8);
  y += 3; doc.setFont(undefined, 'italic');
  doc.text(r.cfg.mensaje_ticket || '¡Gracias por su pago!', 40, y, { align: 'center' });
  return doc;
}

/** accion: 'imprimir' | 'compartir' | 'descargar'. */
export async function reciboAbono(recibo, accion = 'imprimir') {
  const r = await cargarRecibo(recibo);
  const doc = await pdfRecibo(r);
  const nombre = `Recibo-Mimol-${recibo}.pdf`;
  if (accion === 'compartir') {
    const c = r.filas[0].clientes;
    return compartirPdf(doc, nombre, `Hola ${c.nombre}, recibimos tu abono de ${RD(r.total)}. Balance pendiente: ${RD(r.saldo)}. ¡Gracias!`, c.telefono);
  }
  if (accion === 'descargar') return doc.save(nombre);
  doc.autoPrint(); window.open(doc.output('bloburl'), '_blank');
}
