import { useEffect, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';
import { BarChart3, FileDown, HandCoins } from 'lucide-react';
import { formaPago } from '../cobros.js';
import { descargarReporteSocias } from '../reportePdf.js';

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
  const [cob, setCob] = useState(null);
  const [error, setError] = useState('');
  const [categoria, setCategoria] = useState('');
  const [categorias, setCategorias] = useState([]);

  useEffect(() => { q(supabase.from('categorias').select('id, nombre').order('nombre')).then(setCategorias).catch(() => {}); }, []);
  useEffect(() => {
    setError('');
    const args = { p_desde: desde, p_hasta: hasta, p_categoria: categoria || null };
    q(supabase.rpc('reporte_periodo', args)).then(setR).catch((e) => setError(e.message));
    q(supabase.rpc('reporte_cobrado', args)).then(setCob).catch(() => setCob(null));
  }, [desde, hasta, categoria]);
  const nombreCat = categorias.find((c) => c.id === categoria)?.nombre;

  const usar = (k) => { const [a, b] = rangos[k](); setDesde(iso(a)); setHasta(iso(b)); };
  const tot = (r?.por_categoria || []).reduce((s, x) => ({ ventas: s.ventas + +x.ventas, costo: s.costo + +x.costo, ganancia: s.ganancia + +x.ganancia }), { ventas: 0, costo: 0, ganancia: 0 });
  const socias = (r?.por_socia || []).filter((s) => !nombreCat || +s.ventas || +s.inversion);
  const sumaS = (k) => socias.reduce((t, s) => t + +s[k], 0);
  const [generando, setGenerando] = useState(false);
  const exportar = async () => {
    setGenerando(true);
    try { await descargarReporteSocias({ r, cob, desde, hasta, categoria: nombreCat }); } catch (e) { setError(e.message); }
    setGenerando(false);
  };
  const margen = (g, v) => (+v ? Math.round((+g / +v) * 100) + '%' : '—');

  return (
    <div>
      <h1 className="titulo"><BarChart3 size={24} aria-hidden="true" />Reportes</h1>
      <div className="tarjeta fila">
        <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <button className="sec" onClick={() => usar('hoy')}>Hoy</button>
        <button className="sec" onClick={() => usar('semana')}>Esta semana</button>
        <button className="sec" onClick={() => usar('mes')}>Este mes</button>
        <button className="sec" onClick={() => usar('mesPasado')}>Mes pasado</button>
        <label>Categoría<select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select></label>
      </div>
      {nombreCat && <p className="etiqueta aviso" style={{ display: 'inline-block', borderRadius: 8, padding: '6px 10px' }}>
        Mostrando solo {nombreCat}. <button type="button" className="mini sec" onClick={() => setCategoria('')}>Ver todas</button></p>}
      {error && <p className="error">{error}</p>}
      {r && <>
        <div className="rejilla" style={{ marginBottom: 16 }}>
          <div className="kpi"><span>Ventas{nombreCat ? ` · ${nombreCat}` : ''}</span><b>{RD(tot.ventas)}</b>
            <small>Contado {RD(r.ventas_contado)} · Crédito {RD(r.ventas_credito)}</small></div>
          <div className="kpi"><span>Costo de lo vendido</span><b>{RD(tot.costo)}</b></div>
          <div className="kpi"><span>Ganancia</span><b>{RD(tot.ganancia)}</b></div>
          <div className="kpi"><span>Por cobrar (todos los clientes)</span><b>{RD(r.por_cobrar)}</b></div>
        </div>

        <div className="tarjeta tabla">
          <div className="fila" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h2>Cuadre entre socias</h2>
            <button className="sec" style={{ flex: '0 0 auto' }} onClick={exportar} disabled={generando}><FileDown size={18} aria-hidden="true" />{generando ? 'Generando…' : 'Exportar PDF'}</button>
          </div>
          <table>
            <thead><tr><th>Socia</th><th className="num">Ventas</th><th className="num">Costo</th><th className="num">Ganancia</th><th className="num">Margen</th><th className="num">Vendido a crédito</th><th className="num">Pendiente de cobro</th><th className="num">Inversión en compras</th></tr></thead>
            <tbody>{socias.map((s) => (
              <tr key={s.socia}><td><b>{s.socia}</b></td><td className="num">{RD(s.ventas)}</td><td className="num">{RD(s.costo)}</td>
                <td className="num"><b>{RD(s.ganancia)}</b></td><td className="num">{margen(s.ganancia, s.ventas)}</td>
                <td className="num">{RD(s.ventas_credito)}</td><td className="num">{RD(s.pendiente)}</td><td className="num">{RD(s.inversion)}</td></tr>))}</tbody>
            {socias.length > 1 && <tfoot><tr><td><b>Total</b></td><td className="num"><b>{RD(sumaS('ventas'))}</b></td><td className="num"><b>{RD(sumaS('costo'))}</b></td>
              <td className="num"><b>{RD(sumaS('ganancia'))}</b></td><td className="num">{margen(sumaS('ganancia'), sumaS('ventas'))}</td>
              <td className="num"><b>{RD(sumaS('ventas_credito'))}</b></td><td className="num"><b>{RD(sumaS('pendiente'))}</b></td><td className="num"><b>{RD(sumaS('inversion'))}</b></td></tr></tfoot>}
          </table>
          <small>Incluye lo propio de cada socia más su 50% de moda. Los descuentos aplicados al total de la venta ({RD(r.descuentos_generales)}) ya están repartidos en proporción a lo que cada producto aportó a la venta.
            «Pendiente de cobro» es lo que falta por cobrar hoy de lo vendido a crédito en este periodo; los abonos sin factura se aplican primero a las facturas más viejas del cliente.</small>
        </div>

        {cob && <Cobrado cob={cob} nombreCat={nombreCat} />}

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

/** Abonos cobrados en el periodo, repartidos por socia y por línea según lo que tenía cada factura. */
function Cobrado({ cob, nombreCat }) {
  const aparte = +cob.saldo_anterior + +cob.sin_factura;
  return (
    <div className="tarjeta tabla">
      <h2><HandCoins size={20} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />Cobrado en el periodo{nombreCat ? ` · ${nombreCat}` : ''}</h2>
      <p style={{ margin: '4px 0 10px' }}><b style={{ fontSize: '1.3em' }}>{RD(cob.total)}</b>
        {cob.por_forma.length > 0 && <small> · {cob.por_forma.map((f) => `${formaPago[f.forma] || f.forma} ${RD(f.monto)}`).join(' · ')}</small>}</p>
      {+cob.total === 0 ? <p>No se cobraron abonos en este periodo.</p> : <>
        <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginBottom: 8 }}>
          <table>
            <thead><tr><th>Socia</th><th className="num">Cobrado</th></tr></thead>
            <tbody>
              {cob.por_socia.map((s) => <tr key={s.socia}><td><b>{s.socia}</b></td><td className="num">{RD(s.monto)}</td></tr>)}
              {+cob.saldo_anterior > 0 && <tr><td>Saldo anterior (sin detalle)</td><td className="num">{RD(cob.saldo_anterior)}</td></tr>}
              {+cob.sin_factura > 0 && <tr><td>Sin factura</td><td className="num">{RD(cob.sin_factura)}</td></tr>}
            </tbody>
          </table>
          <table>
            <thead><tr><th>Categoría</th><th>Línea</th><th className="num">Cobrado</th></tr></thead>
            <tbody>
              {cob.por_linea.map((l, i) => <tr key={i}><td>{l.categoria}</td><td>{l.linea || '—'}</td><td className="num">{RD(l.monto)}</td></tr>)}
              {aparte > 0 && <tr><td colSpan={2}>Saldo anterior y sin factura</td><td className="num">{RD(aparte)}</td></tr>}
            </tbody>
          </table>
        </div>
      </>}
      <small>Abonos recibidos en estas fechas (los entregados al facturar a crédito y los de Por cobrar), con la fecha del cobro, no de la factura.
        Cada abono se reparte según lo que tenía su factura: si era 60% criollos y 40% extranjeros, el abono se divide igual; moda se divide 50/50.
        Las deudas traídas de la app anterior no tienen productos y salen aparte. No se suma a «Ventas» para no contar dos veces la misma venta.</small>
    </div>
  );
}
