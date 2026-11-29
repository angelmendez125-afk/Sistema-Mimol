import { useEffect, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';

const iso = (d) => d.toLocaleDateString('en-CA');
const rangos = {
  hoy: () => [new Date(), new Date()],
  semana: () => { const h = new Date(); const d = new Date(h); d.setDate(h.getDate() - ((h.getDay() + 6) % 7)); return [d, h]; },
  mes: () => { const h = new Date(); return [new Date(h.getFullYear(), h.getMonth(), 1), h]; },
  mesPasado: () => { const h = new Date(); return [new Date(h.getFullYear(), h.getMonth() - 1, 1), new Date(h.getFullYear(), h.getMonth(), 0)]; },
};

export default function Reportes() {
  const [desde, setDesde] = useState(iso(rangos.mes()[0]));
  const [hasta, setHasta] = useState(iso(new Date()));
  const [r, setR] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    q(supabase.rpc('reporte_periodo', { p_desde: desde, p_hasta: hasta })).then(setR).catch((e) => setError(e.message));
  }, [desde, hasta]);

  const usar = (k) => { const [a, b] = rangos[k](); setDesde(iso(a)); setHasta(iso(b)); };
  const tot = (r?.por_categoria || []).reduce((s, x) => ({ ventas: s.ventas + +x.ventas, costo: s.costo + +x.costo, ganancia: s.ganancia + +x.ganancia }), { ventas: 0, costo: 0, ganancia: 0 });
  const margen = (g, v) => (+v ? Math.round((+g / +v) * 100) + '%' : '—');

  return (
    <div>
      <h1>Reportes</h1>
      <div className="tarjeta fila">
        <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <button className="sec" onClick={() => usar('hoy')}>Hoy</button>
        <button className="sec" onClick={() => usar('semana')}>Esta semana</button>
        <button className="sec" onClick={() => usar('mes')}>Este mes</button>
        <button className="sec" onClick={() => usar('mesPasado')}>Mes pasado</button>
      </div>
      {error && <p className="error">{error}</p>}
      {r && <>
        <div className="rejilla" style={{ marginBottom: 16 }}>
          <div className="kpi"><span>Ventas</span><b>{RD(tot.ventas)}</b></div>
          <div className="kpi"><span>Costo de lo vendido</span><b>{RD(tot.costo)}</b></div>
          <div className="kpi"><span>Ganancia</span><b>{RD(tot.ganancia)}</b></div>
          <div className="kpi"><span>Por cobrar (todos los clientes)</span><b>{RD(r.por_cobrar)}</b></div>
        </div>

        <div className="tarjeta tabla">
          <h2>Cuadre entre socias</h2>
          <table>
            <thead><tr><th>Socia</th><th className="num">Ventas</th><th className="num">Costo</th><th className="num">Ganancia</th><th className="num">Margen</th><th className="num">Vendido a crédito</th><th className="num">Inversión en compras</th></tr></thead>
            <tbody>{r.por_socia.map((s) => (
              <tr key={s.socia}><td><b>{s.socia}</b></td><td className="num">{RD(s.ventas)}</td><td className="num">{RD(s.costo)}</td>
                <td className="num"><b>{RD(s.ganancia)}</b></td><td className="num">{margen(s.ganancia, s.ventas)}</td>
                <td className="num">{RD(s.ventas_credito)}</td><td className="num">{RD(s.inversion)}</td></tr>))}</tbody>
          </table>
          <small>Incluye lo propio de cada socia más su 50% de moda. Los descuentos aplicados al total de la venta ({RD(r.descuentos_generales)}) ya están repartidos en proporción a lo que cada producto aportó a la venta.</small>
        </div>

        <div className="tarjeta tabla">
          <h2>Ganancia por categoría</h2>
          <table>
            <thead><tr><th>Categoría</th><th>Línea</th><th className="num">Unidades</th><th className="num">Ventas</th><th className="num">Costo</th><th className="num">Ganancia</th><th className="num">Margen</th></tr></thead>
            <tbody>{r.por_categoria.map((c, i) => (
              <tr key={i}><td>{c.categoria}</td><td>{c.linea || '—'}</td><td className="num">{+c.unidades}</td><td className="num">{RD(c.ventas)}</td>
                <td className="num">{RD(c.costo)}</td><td className="num"><b>{RD(c.ganancia)}</b></td><td className="num">{margen(c.ganancia, c.ventas)}</td></tr>))}</tbody>
          </table>
          {!r.por_categoria.length && <p>No hay ventas en este periodo.</p>}
        </div>

        <div className="tarjeta tabla">
          <h2>Productos más vendidos</h2>
          <table><tbody>{r.top.map((t) => (
            <tr key={t.nombre}><td>{t.nombre}</td><td className="num">{+t.unidades} uds.</td><td className="num">{RD(t.ventas)}</td></tr>))}</tbody></table>
        </div>
      </>}
    </div>
  );
}
