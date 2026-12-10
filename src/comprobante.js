import { jsPDF } from 'jspdf';
import { supabase, RD } from './supabase.js';

// Ticket: logo en blanco y negro (impresora térmica). Factura: logo a color sobre fondo blanco.
const logos = {};
export async function logo(archivo) {
  if (logos[archivo]) return logos[archivo];
  const blob = await (await fetch(import.meta.env.BASE_URL + archivo)).blob();
  logos[archivo] = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  return logos[archivo];
}

export async function cargarVenta(id) {
  const { data, error } = await supabase
    .from('ventas')
    .select('*, perfiles(nombre), clientes(nombre, telefono, correo, documento), venta_detalle(cantidad, precio, descuento, itbis, productos(nombre)), abonos(monto, tipo_pago, fecha)')
    .eq('id', id).single();
  if (error) throw new Error(error.message);
  const { data: cfg } = await supabase.from('configuracion').select('*').single();
  // Ventas a crédito: abono entregado con la factura y balance del cliente.
  let credito = null;
  if (data.tipo_pago === 'credito') {
    const abonado = (data.abonos || []).reduce((s, a) => s + Number(a.monto), 0);
    const { data: saldo } = await supabase.from('saldos_clientes').select('saldo').eq('cliente_id', data.cliente_id).maybeSingle();
    credito = { abonado, pendiente: Math.max(Number(data.total) - abonado, 0), saldoCliente: saldo ? Number(saldo.saldo) : null };
  }
  return { venta: data, cfg, credito };
}

const fecha = (f) => new Date(f).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' });
const pago = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', credito: 'Crédito' };

const pctDe = (venta) => (Number(venta.subtotal) > 0 ? ` (${Math.round(Number(venta.descuento) / Number(venta.subtotal) * 10000) / 100}%)` : '');
const condicion = (venta) => (venta.tipo_pago === 'credito' ? 'CRÉDITO' : 'CONTADO');

/** Ticket de 80 mm (impresora térmica). */
export async function pdfTicket({ venta, cfg, credito }) {
  const items = venta.venta_detalle;
  const alto = 111 + items.length * 9 + (credito ? 22 : 0);
  const doc = new jsPDF({ unit: 'mm', format: [80, alto] });
  const x = 5, w = 70; let y = 5;
  doc.addImage(await logo('logo-ticket.png'), 'PNG', 15, y, 50, 27); y += 31;
  doc.setFontSize(8);
  [cfg.direccion, cfg.telefono && 'Tel. ' + cfg.telefono, cfg.rnc && 'RNC ' + cfg.rnc].filter(Boolean)
    .forEach((t) => { doc.text(t, 40, y, { align: 'center' }); y += 4; });
  // Condición de la venta, bien visible: CONTADO o CRÉDITO.
  y += 1; doc.setLineWidth(0.6); doc.rect(x, y, w, 9);
  doc.setFont(undefined, 'bold'); doc.setFontSize(13);
  doc.text(condicion(venta), 40, y + 6.3, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setLineWidth(0.2); y += 13;
  doc.text(`Ticket #${venta.numero}   ${fecha(venta.fecha)}`, x, y); y += 4;
  if (venta.ncf) { doc.text('NCF: ' + venta.ncf, x, y); y += 4; }
  if (venta.clientes) { doc.text('Cliente: ' + venta.clientes.nombre, x, y); y += 4; }
  if (venta.perfiles) { doc.text('Atendido por: ' + venta.perfiles.nombre, x, y); y += 4; }
  doc.line(x, y, x + w, y); y += 4;
  items.forEach((d) => {
    doc.text(doc.splitTextToSize(d.productos.nombre, w)[0], x, y); y += 4;
    doc.text(`${Number(d.cantidad)} x ${RD(d.precio)}`, x + 2, y);
    doc.text(RD(d.cantidad * d.precio - d.descuento), x + w, y, { align: 'right' }); y += 5;
  });
  doc.line(x, y, x + w, y); y += 5;
  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, x, y); doc.text(v, x + w, y, { align: 'right' }); y += 5; };
  fila('Subtotal', RD(venta.subtotal));
  if (Number(venta.descuento)) fila(`Descuento${pctDe(venta)}`, '-' + RD(venta.descuento));
  if (Number(venta.itbis)) fila('ITBIS', RD(venta.itbis));
  doc.setFontSize(11); fila('TOTAL', RD(venta.total), true); doc.setFontSize(8);
  fila('Pago', pago[venta.tipo_pago]);
  if (credito) {
    doc.line(x, y - 2, x + w, y - 2); y += 2;
    fila('Abono recibido', RD(credito.abonado));
    fila('Pendiente esta factura', RD(credito.pendiente), true);
    if (credito.saldoCliente !== null) fila('Balance total del cliente', RD(credito.saldoCliente));
  }
  y += 3; doc.setFont(undefined, 'italic');
  doc.text(cfg.mensaje_ticket || '¡Gracias por su compra!', 40, y, { align: 'center' });
  return doc;
}

/** Factura tamaño carta. */
export async function pdfFactura({ venta, cfg, credito }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  let y = 15;
  doc.addImage(await logo('logo-blanco.jpg'), 'JPEG', 15, y, 60, 33);
  doc.setFontSize(18); doc.setTextColor(31, 81, 48); doc.text('FACTURA', 200, y + 8, { align: 'right' });
  // Condición de la venta, bien visible: CONTADO (verde) o CRÉDITO (terracota).
  const cond = condicion(venta);
  if (venta.tipo_pago === 'credito') doc.setFillColor(201, 80, 47); else doc.setFillColor(31, 81, 48);
  doc.roundedRect(150, y + 11, 50, 9, 1.5, 1.5, 'F');
  doc.setFontSize(13); doc.setFont(undefined, 'bold'); doc.setTextColor(255);
  doc.text(cond, 175, y + 17.6, { align: 'center' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(10); doc.setTextColor(35, 48, 31);
  doc.text(`No. ${String(venta.numero).padStart(6, '0')}`, 200, y + 25, { align: 'right' });
  doc.text(fecha(venta.fecha), 200, y + 30, { align: 'right' });
  if (venta.ncf) doc.text('NCF: ' + venta.ncf, 200, y + 35, { align: 'right' });
  if (venta.perfiles) doc.text('Atendido por: ' + venta.perfiles.nombre, 200, y + (venta.ncf ? 40 : 35), { align: 'right' });
  y = venta.ncf ? 62 : 57;
  [cfg.direccion, cfg.telefono && 'Tel. ' + cfg.telefono, cfg.rnc && 'RNC ' + cfg.rnc].filter(Boolean)
    .forEach((t) => { doc.text(t, 15, y); y += 5; });
  if (venta.clientes) {
    y += 3; doc.setFont(undefined, 'bold'); doc.text('Cliente', 15, y); doc.setFont(undefined, 'normal'); y += 5;
    [venta.clientes.nombre, venta.clientes.documento && 'Cédula/RNC: ' + venta.clientes.documento, venta.clientes.telefono]
      .filter(Boolean).forEach((t) => { doc.text(t, 15, y); y += 5; });
  }
  y += 5;
  doc.setFillColor(31, 81, 48); doc.rect(15, y - 5, 185, 8, 'F'); doc.setTextColor(255);
  doc.text('Descripción', 18, y); doc.text('Cant.', 125, y, { align: 'right' });
  doc.text('Precio', 160, y, { align: 'right' }); doc.text('Importe', 197, y, { align: 'right' });
  doc.setTextColor(35, 48, 31); y += 9;
  venta.venta_detalle.forEach((d) => {
    doc.text(doc.splitTextToSize(d.productos.nombre, 95)[0], 18, y);
    doc.text(String(Number(d.cantidad)), 125, y, { align: 'right' });
    doc.text(RD(d.precio), 160, y, { align: 'right' });
    doc.text(RD(d.cantidad * d.precio - d.descuento), 197, y, { align: 'right' });
    y += 7;
    if (y > 240) { doc.addPage(); y = 20; }
  });
  doc.setDrawColor(201, 80, 47); doc.line(120, y, 200, y); y += 7;
  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, 160, y, { align: 'right' }); doc.text(v, 197, y, { align: 'right' }); y += 6; };
  fila('Subtotal', RD(venta.subtotal));
  if (Number(venta.descuento)) fila(`Descuento${pctDe(venta)}`, '-' + RD(venta.descuento));
  fila('ITBIS', RD(venta.itbis));
  doc.setFontSize(12); fila('TOTAL', RD(venta.total), true); doc.setFontSize(10);
  fila('Forma de pago', pago[venta.tipo_pago]);
  if (credito) {
    y += 2; doc.setDrawColor(201, 80, 47); doc.line(120, y - 4, 200, y - 4);
    fila('Abono recibido', RD(credito.abonado));
    fila('Pendiente de esta factura', RD(credito.pendiente), true);
    if (credito.saldoCliente !== null) fila('Balance total del cliente', RD(credito.saldoCliente));
  }
  doc.setFont(undefined, 'italic'); doc.setTextColor(107, 111, 102);
  doc.text(cfg.mensaje_ticket || '', 107, 265, { align: 'center' });
  return doc;
}

export async function generar(id, tipo = 'ticket') {
  const datos = await cargarVenta(id);
  const doc = tipo === 'factura' ? await pdfFactura(datos) : await pdfTicket(datos);
  const nombre = `${tipo === 'factura' ? 'Factura' : 'Ticket'}-Mimol-${datos.venta.numero}.pdf`;
  return { doc, nombre, datos };
}

export async function imprimir(id, tipo) {
  const { doc } = await generar(id, tipo);
  doc.autoPrint();
  window.open(doc.output('bloburl'), '_blank');
}

export async function descargar(id, tipo) {
  const { doc, nombre } = await generar(id, tipo);
  doc.save(nombre);
}

/** Comparte el PDF con el menú del dispositivo (WhatsApp, correo, etc.). */
export async function compartir(id, tipo) {
  const { doc, nombre, datos } = await generar(id, tipo);
  const texto = `Hola${datos.venta.clientes ? ' ' + datos.venta.clientes.nombre : ''}, gracias por tu compra en Mimol. Total: ${RD(datos.venta.total)}.`;
  return compartirPdf(doc, nombre, texto, datos.venta.clientes?.telefono, ' Te envío el comprobante adjunto.');
}

/* ───────────── Cotizaciones ───────────── */

async function cargarCotizacion(id) {
  const { data, error } = await supabase.from('ventas_pendientes')
    .select('*, clientes(nombre, telefono, correo, documento), perfiles(nombre)').eq('id', id).single();
  if (error) throw new Error(error.message);
  const { data: cfg } = await supabase.from('configuracion').select('*').single();
  return { cot: data, cfg };
}

/** Cotización tamaño carta: mismos datos que la factura, sin afectar inventario. */
export async function pdfCotizacion({ cot, cfg }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  let y = 15;
  doc.addImage(await logo('logo-blanco.jpg'), 'JPEG', 15, y, 60, 33);
  doc.setFontSize(18); doc.setTextColor(31, 81, 48); doc.text('COTIZACIÓN', 200, y + 8, { align: 'right' });
  doc.setFontSize(10); doc.setTextColor(35, 48, 31);
  doc.text(`No. C-${String(cot.numero).padStart(5, '0')}`, 200, y + 15, { align: 'right' });
  doc.text(fecha(cot.actualizada || cot.fecha), 200, y + 20, { align: 'right' });
  if (cot.perfiles) doc.text('Preparada por: ' + cot.perfiles.nombre, 200, y + 25, { align: 'right' });
  y = 55;
  [cfg.direccion, cfg.telefono && 'Tel. ' + cfg.telefono, cfg.rnc && 'RNC ' + cfg.rnc].filter(Boolean)
    .forEach((t) => { doc.text(t, 15, y); y += 5; });
  if (cot.clientes) {
    y += 3; doc.setFont(undefined, 'bold'); doc.text('Cliente', 15, y); doc.setFont(undefined, 'normal'); y += 5;
    [cot.clientes.nombre, cot.clientes.documento && 'Cédula/RNC: ' + cot.clientes.documento, cot.clientes.telefono]
      .filter(Boolean).forEach((t) => { doc.text(t, 15, y); y += 5; });
  }
  y += 5;
  doc.setFillColor(31, 81, 48); doc.rect(15, y - 5, 185, 8, 'F'); doc.setTextColor(255);
  doc.text('Descripción', 18, y); doc.text('Cant.', 125, y, { align: 'right' });
  doc.text('Precio', 160, y, { align: 'right' }); doc.text('Importe', 197, y, { align: 'right' });
  doc.setTextColor(35, 48, 31); y += 9;
  let bruto = 0, descLineas = 0;
  cot.items.forEach((d) => {
    const imp = Number(d.cantidad) * Number(d.precio);
    bruto += imp; descLineas += Number(d.descuento || 0);
    doc.text(doc.splitTextToSize(d.nombre, 95)[0], 18, y);
    doc.text(String(Number(d.cantidad)), 125, y, { align: 'right' });
    doc.text(RD(d.precio), 160, y, { align: 'right' });
    doc.text(RD(imp), 197, y, { align: 'right' });
    y += 7;
    if (y > 240) { doc.addPage(); y = 20; }
  });
  doc.setDrawColor(201, 80, 47); doc.line(120, y, 200, y); y += 7;
  const fila = (t, v, b) => { doc.setFont(undefined, b ? 'bold' : 'normal'); doc.text(t, 160, y, { align: 'right' }); doc.text(v, 197, y, { align: 'right' }); y += 6; };
  fila('Subtotal', RD(bruto));
  const desc = descLineas + Number(cot.descuento || 0);
  if (desc) fila('Descuento', '-' + RD(desc));
  doc.setFontSize(12); fila('TOTAL', RD(cot.total), true); doc.setFontSize(10);
  y += 6; doc.setFont(undefined, 'normal'); doc.setTextColor(107, 111, 102);
  doc.text('Precios sujetos a disponibilidad. Cotización válida por 15 días.', 15, y);
  if (cot.notas) { y += 5; doc.text(doc.splitTextToSize(cot.notas, 185), 15, y); }
  doc.setFont(undefined, 'italic');
  doc.text(cfg.mensaje_ticket || '', 107, 265, { align: 'center' });
  return doc;
}

async function generarCotizacion(id) {
  const datos = await cargarCotizacion(id);
  return { doc: await pdfCotizacion(datos), nombre: `Cotizacion-Mimol-C${datos.cot.numero}.pdf`, datos };
}

export async function descargarCotizacion(id) {
  const { doc, nombre } = await generarCotizacion(id);
  doc.save(nombre);
}

export async function compartirCotizacion(id) {
  const { doc, nombre, datos } = await generarCotizacion(id);
  const c = datos.cot.clientes;
  const texto = `Hola${c ? ' ' + c.nombre : ''}, te comparto la cotización de Mimol. Total: ${RD(datos.cot.total)}.`;
  return compartirPdf(doc, nombre, texto, c?.telefono);
}

/*
 * El celular solo abre el menú de compartir si se llama justo después del toque.
 * Mientras se buscan los datos y se arma el PDF, ese "permiso del toque" puede vencerse
 * (sobre todo con internet lento) y el navegador responde "Permission denied".
 * En ese caso el PDF queda listo y se muestra un botón para compartirlo con un toque nuevo.
 */
let pendiente = null;
const oyentes = new Set();
const avisar = () => oyentes.forEach((fn) => fn(pendiente));
export function alCambiarPendiente(fn) { oyentes.add(fn); return () => oyentes.delete(fn); }
export function descartarPendiente() { pendiente = null; avisar(); }

/** Se llama directo desde el toque del botón "Compartir ahora": no espera nada antes de compartir. */
export async function compartirPendiente() {
  const p = pendiente;
  if (!p) return;
  pendiente = null; avisar();
  try { await navigator.share({ files: [p.archivo], title: p.archivo.name, text: p.texto }); }
  catch (e) { if (e.name !== 'AbortError') throw e; }
}

/** Comparte un PDF con el menú del dispositivo; en computadora lo descarga y abre WhatsApp con el mensaje. */
export async function compartirPdf(doc, nombre, texto, telefono, nota = ' Te envío el PDF adjunto.') {
  const archivo = new File([doc.output('blob')], nombre, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: nombre, text: texto });
      return 'compartido';
    } catch (e) {
      if (e.name !== 'NotAllowedError') throw e;
      pendiente = { archivo, texto }; avisar();
      return 'pendiente';
    }
  }
  doc.save(nombre);
  const tel = (telefono || '').replace(/\D/g, '');
  const num = tel.length === 10 ? '1' + tel : tel;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(texto + nota)}`, '_blank');
  return 'descargado';
}
