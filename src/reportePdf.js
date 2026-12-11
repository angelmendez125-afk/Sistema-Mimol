import { jsPDF } from 'jspdf';
import { RD } from './supabase.js';

async function logo() {
  const blob = await (await fetch(import.meta.env.BASE_URL + 'logo-blanco.jpg')).blob();
  return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
}

const fechaLarga = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric' });
const margen = (g, v) => (+v ? Math.round((+g / +v) * 100) + '%' : '—');

/** Reporte de ganancias por socia (tamaño carta, horizontal) con el detalle por categoría. */
export async function pdfReporteSocias({ r, cob, desde, hasta, categoria }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'landscape' });
  const W = 279.4, x0 = 15, x1 = W - 15;
  const verde = [31, 81, 48], tinta = [35, 48, 31], gris = [107, 111, 102];
  let y = 12;
  doc.addImage(await logo(), 'JPEG', x0, y, 45, 25);
  doc.setFontSize(18); doc.setTextColor(...verde); doc.setFont(undefined, 'bold');
  doc.text('Ganancias por socia', x1, y + 8, { align: 'right' });
  doc.setFont(undefined, 'normal'); doc.setFontSize(10); doc.setTextColor(...tinta);
  doc.text(desde === hasta ? fechaLarga(desde) : `Del ${fechaLarga(desde)} al ${fechaLarga(hasta)}`, x1, y + 15, { align: 'right' });
  if (categoria) doc.text('Solo categoría: ' + categoria, x1, y + 20, { align: 'right' });
  doc.setTextColor(...gris); doc.setFontSize(8);
  doc.text('Generado ' + new Date().toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' }), x1, y + 25, { align: 'right' });
  y = 46;

  // Tabla genérica: columnas [titulo, ancho, alineación], filas de textos, última fila opcional en negrita.
  const tabla = (titulo, cols, filas, total) => {
    doc.setFontSize(12); doc.setFont(undefined, 'bold'); doc.setTextColor(...verde); doc.text(titulo, x0, y); y += 4;
    doc.setFontSize(9); doc.setFillColor(...verde); doc.rect(x0, y, x1 - x0, 8, 'F'); doc.setTextColor(255);
    const pos = []; let cx = x0;
    cols.forEach(([, ancho]) => { pos.push(cx); cx += ancho; });
    const escribir = (vals) => vals.forEach((v, i) => {
      const [, ancho, der] = cols[i];
      doc.text(String(v), der ? pos[i] + ancho - 2 : pos[i] + 2, y + 5.4, { align: der ? 'right' : 'left' });
    });
    escribir(cols.map((c) => c[0])); y += 8;
    doc.setTextColor(...tinta); doc.setFont(undefined, 'normal');
    filas.forEach((f, i) => {
      if (y > 195) { doc.addPage(); y = 15; }
      if (i % 2) { doc.setFillColor(244, 241, 234); doc.rect(x0, y, x1 - x0, 7.5, 'F'); }
      escribir(f); y += 7.5;
    });
    if (total) {
      doc.setDrawColor(201, 80, 47); doc.setLineWidth(0.4); doc.line(x0, y, x1, y);
      doc.setFont(undefined, 'bold'); escribir(total); doc.setFont(undefined, 'normal'); y += 8;
    }
    y += 6;
  };

  const socias = r.por_socia.filter((s) => !categoria || +s.ventas || +s.inversion);
  const suma = (k) => socias.reduce((t, s) => t + +s[k], 0);
  tabla('Cuadre entre socias', [
    ['Socia', 36], ['Ventas', 29, 1], ['Costo', 29, 1], ['Ganancia', 29, 1], ['Margen', 17, 1],
    ['Vendido a crédito', 33, 1], ['Pendiente de cobro', 36, 1], ['Inversión en compras', 40.4, 1],
  ], socias.map((s) => [s.socia, RD(s.ventas), RD(s.costo), RD(s.ganancia), margen(s.ganancia, s.ventas),
    RD(s.ventas_credito), RD(s.pendiente), RD(s.inversion)]),
  ['Total', RD(suma('ventas')), RD(suma('costo')), RD(suma('ganancia')), margen(suma('ganancia'), suma('ventas')),
    RD(suma('ventas_credito')), RD(suma('pendiente')), RD(suma('inversion'))]);

  doc.setFontSize(8); doc.setTextColor(...gris);
  doc.text(doc.splitTextToSize(
    'Cada socia incluye lo suyo más su 50% de moda. "Pendiente de cobro" es lo que falta por cobrar hoy de lo vendido a crédito '
    + 'en este periodo: los abonos se aplican a su factura, o a las facturas más viejas del cliente si no indican factura. '
    + `Por cobrar de todos los clientes (cualquier fecha): ${RD(r.por_cobrar)}.`, x1 - x0), x0, y - 3);
  y += 8;

  if (cob && +cob.total > 0) {
    if (y > 140) { doc.addPage(); y = 15; }
    const formas = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
    const filas = [
      ...cob.por_socia.map((s) => ['Socia', s.socia, RD(s.monto)]),
      ...cob.por_linea.map((l) => ['Línea', l.categoria + (l.linea ? ' · ' + l.linea : ''), RD(l.monto)]),
    ];
    if (+cob.saldo_anterior > 0) filas.push(['Aparte', 'Saldo anterior (sin detalle)', RD(cob.saldo_anterior)]);
    if (+cob.sin_factura > 0) filas.push(['Aparte', 'Sin factura', RD(cob.sin_factura)]);
    tabla('Cobrado en el periodo (abonos)', [['Reparto', 40], ['Socia o línea', 150], ['Cobrado', 59.4, 1]], filas,
      ['Total cobrado', cob.por_forma.map((f) => `${formas[f.forma] || f.forma} ${RD(f.monto)}`).join(' · '), RD(cob.total)]);
    doc.setFontSize(8); doc.setTextColor(...gris);
    doc.text(doc.splitTextToSize('Abonos con fecha de cobro en este periodo. Cada abono se reparte según lo que tenía su factura; '
      + 'el reparto por socia y el reparto por línea son dos formas de ver el mismo dinero (no se suman entre sí).', x1 - x0), x0, y - 3);
    y += 8;
  }

  const cats = r.por_categoria;
  const tc = cats.reduce((t, c) => ({ u: t.u + +c.unidades, v: t.v + +c.ventas, c: t.c + +c.costo, g: t.g + +c.ganancia }), { u: 0, v: 0, c: 0, g: 0 });
  if (y > 150) { doc.addPage(); y = 15; }
  tabla('Ganancia por categoría', [
    ['Categoría', 60], ['Línea', 40], ['Unidades', 25, 1], ['Ventas', 32, 1], ['Costo', 32, 1], ['Ganancia', 32, 1], ['Margen', 28.4, 1],
  ], cats.map((c) => [c.categoria, c.linea || '—', +c.unidades, RD(c.ventas), RD(c.costo), RD(c.ganancia), margen(c.ganancia, c.ventas)]),
  cats.length ? ['Total', '', tc.u, RD(tc.v), RD(tc.c), RD(tc.g), margen(tc.g, tc.v)] : null);
  if (!cats.length) { doc.setFontSize(10); doc.setTextColor(...tinta); doc.text('No hay ventas en este periodo.', x0, y - 3); }
  return doc;
}

export async function descargarReporteSocias(datos) {
  const doc = await pdfReporteSocias(datos);
  doc.save(`Ganancias-por-socia-${datos.desde}${datos.desde === datos.hasta ? '' : '_' + datos.hasta}.pdf`);
}
