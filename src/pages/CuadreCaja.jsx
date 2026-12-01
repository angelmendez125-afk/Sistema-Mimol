import { useEffect, useRef, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';
import { BILLETES, MONEDAS, cifras, consultaTurnos, cargarTurno, cuadreCaja, estadoDiferencia, totalConteo } from '../cuadre.js';
import {
  Calculator, LockOpen, Lock, ArrowDownToLine, ArrowUpFromLine, Banknote, Coins, Printer, Share2, Download, RefreshCw,
  Wallet, Receipt, HandCoins, CreditCard, CheckCircle2, History, ArrowLeft,
} from 'lucide-react';

const hoy = () => new Date().toLocaleDateString('en-CA');
const haceDias = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
const hora = (f) => new Date(f).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' });
const fechaHora = (f) => new Date(f).toLocaleString('es-DO', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const sinCentavos = (n) => RD(n).replace('.00', '');
const movVacio = { tipo: 'salida', monto: '', motivo: '' };
const MOTIVOS = { salida: ['Pago a mensajero', 'Gasto menor', 'Retiro para depósito', 'Devolución a cliente'], entrada: ['Cambio (sencillo)', 'Aporte de efectivo'] };

/** Diferencia contado - esperado con su color. */
function Diferencia({ valor, grande }) {
  const e = estadoDiferencia(valor);
  return <span className={'cq-dif ' + e.clase + (grande ? ' grande' : '')}>{e.texto}{e.signo && <b>{e.signo}{RD(Math.abs(valor))}</b>}</span>;
}

export default function CuadreCaja() {
  const [abierto, setAbierto] = useState(undefined);      // turno abierto (null = caja cerrada)
  const [datos, setDatos] = useState(null);               // { turno, movimientos, resumen }
  const [ultimo, setUltimo] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [desde, setDesde] = useState(haceDias(30));
  const [hasta, setHasta] = useState(hoy());
  const [fondo, setFondo] = useState('');
  const [notaApertura, setNotaApertura] = useState('');
  const [contando, setContando] = useState(false);
  const [conteo, setConteo] = useState({});
  const [notaCierre, setNotaCierre] = useState('');
  const [mov, setMov] = useState(movVacio);
  const [cerrado, setCerrado] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [errorMov, setErrorMov] = useState('');
  const dlgMov = useRef();
  const dlgCerrado = useRef();

  async function cargar() {
    const [ab, ul] = await Promise.all([
      q(consultaTurnos().is('cerrado_en', null).maybeSingle()),
      q(consultaTurnos().not('cerrado_en', 'is', null).order('cerrado_en', { ascending: false }).limit(1).maybeSingle()),
    ]);
    setAbierto(ab); setUltimo(ul);
    setDatos(ab ? await cargarTurno(ab.id) : null);
  }
  async function cargarHistorial() {
    const fin = new Date(hasta + 'T00:00'); fin.setDate(fin.getDate() + 1);
    setHistorial(await q(consultaTurnos().not('cerrado_en', 'is', null)
      .gte('abierto_en', new Date(desde + 'T00:00').toISOString()).lt('abierto_en', fin.toISOString())
      .order('abierto_en', { ascending: false })));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);
  useEffect(() => { cargarHistorial().catch((e) => setError(e.message)); }, [desde, hasta]);
  // Mientras el turno está abierto, las cifras se ponen al día solas (otras cajas pueden estar vendiendo).
  useEffect(() => {
    if (!abierto || contando) return;
    const t = setInterval(() => cargarTurno(abierto.id).then(setDatos).catch(() => {}), 60000);
    return () => clearInterval(t);
  }, [abierto, contando]);

  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));
  const avisar = () => window.dispatchEvent(new Event('mimol:turno'));

  async function abrir(e) {
    e.preventDefault(); setError(''); setGuardando(true);
    try {
      await q(supabase.rpc('abrir_turno_caja', { p_fondo: Number(fondo || 0), p_notas: notaApertura }));
      setFondo(''); setNotaApertura(''); await cargar(); avisar();
    } catch (er) { setError(er.message); }
    setGuardando(false);
  }

  function abrirMov(tipo) { setMov({ ...movVacio, tipo }); setErrorMov(''); dlgMov.current.showModal(); setTimeout(() => document.getElementById('mov-monto')?.focus(), 0); }
  async function guardarMov(e) {
    e.preventDefault(); setGuardando(true); setErrorMov('');
    try {
      await q(supabase.rpc('movimiento_caja', { p_tipo: mov.tipo, p_monto: Number(mov.monto), p_motivo: mov.motivo }));
      dlgMov.current.close(); setDatos(await cargarTurno(abierto.id));
    } catch (er) { setErrorMov(er.message); }
    setGuardando(false);
  }

  async function empezarConteo() {
    setConteo({}); setNotaCierre(''); setError('');
    setDatos(await cargarTurno(abierto.id)); setContando(true);
    setTimeout(() => document.getElementById('den-2000')?.focus(), 0);
  }
  async function cerrar(e) {
    e.preventDefault();
    const contado = totalConteo(conteo);
    if (!window.confirm(`¿Cerrar el turno #${abierto.numero} con ${RD(contado)} contados? Después de cerrar no se puede cambiar.`)) return;
    setGuardando(true); setError('');
    try {
      const limpio = Object.fromEntries(Object.entries(conteo).filter(([, n]) => Number(n) > 0).map(([d, n]) => [d, Math.floor(Number(n))]));
      const t = await q(supabase.rpc('cerrar_turno_caja', { p_turno: abierto.id, p_conteo: limpio, p_notas: notaCierre }));
      setCerrado(t); setContando(false); dlgCerrado.current.showModal();
      await Promise.all([cargar(), cargarHistorial()]); avisar();
    } catch (er) { setError(er.message); }
    setGuardando(false);
  }

  if (abierto === undefined) return <div><h1 className="titulo"><Calculator size={24} aria-hidden="true" />Cuadre de caja</h1>{error ? <p className="error">{error}</p> : <p>Cargando…</p>}</div>;

  const c = datos && cifras(datos.resumen);
  const contado = totalConteo(conteo);
  const dif = c ? Math.round((contado - c.esperado) * 100) / 100 : 0;
  const filaDen = (d, Icono) => {
    const n = conteo[d] ?? '';
    return (
      <label key={d} className="cq-den">
        <span className="cq-den-nombre"><Icono size={15} aria-hidden="true" />{sinCentavos(d)}</span>
        <input id={'den-' + d} type="number" min="0" step="1" inputMode="numeric" placeholder="0" value={n}
          onChange={(e) => setConteo({ ...conteo, [d]: e.target.value })} aria-label={`Cantidad de ${sinCentavos(d)}`} />
        <span className="cq-den-sub">{Number(n) > 0 ? RD(d * Number(n)) : '—'}</span>
      </label>
    );
  };

  return (
    <div className="cq">
      <h1 className="titulo"><Calculator size={24} aria-hidden="true" />Cuadre de caja</h1>
      {error && <p className="error">{error}</p>}

      {!abierto && (
        <form className="tarjeta cq-abrir" onSubmit={abrir}>
          <div className="cq-abrir-cabeza">
            <span className="cq-icono cerrado" aria-hidden="true"><Lock size={22} /></span>
            <div><h2>La caja está cerrada</h2>
              <small>{ultimo ? `Último cierre: turno #${ultimo.numero}, ${fechaHora(ultimo.cerrado_en)}${ultimo.cierra ? ' por ' + ultimo.cierra.nombre : ''}.` : 'Abre el primer turno con el efectivo que hay en la gaveta.'}</small></div>
          </div>
          <label>Fondo inicial (efectivo con que abre la gaveta)
            <input className="cobro-monto" type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={fondo} onChange={(e) => setFondo(e.target.value)} autoFocus /></label>
          <div className="cxc-rapidos">
            {[1000, 2000, 3000, 5000].map((m) => <button key={m} type="button" className="sec mini" onClick={() => setFondo(String(m))}>{sinCentavos(m)}</button>)}
            {ultimo && <button type="button" className="sec mini" onClick={() => setFondo(String(Number(ultimo.fondo_inicial)))}>Igual que el anterior ({RD(ultimo.fondo_inicial)})</button>}
          </div>
          <label>Nota (opcional)<input value={notaApertura} onChange={(e) => setNotaApertura(e.target.value)} placeholder="Ej.: turno de la mañana" /></label>
          <button className="icono" disabled={guardando}><LockOpen size={17} aria-hidden="true" />{guardando ? 'Abriendo…' : 'Abrir turno'}</button>
        </form>
      )}

      {abierto && datos && (<>
        <div className="tarjeta cq-cabeza">
          <span className="cq-icono" aria-hidden="true"><LockOpen size={22} /></span>
          <div className="cq-cabeza-texto">
            <h2>Turno #{abierto.numero} <span className="etiqueta">Abierto</span></h2>
            <small>Desde {fechaHora(abierto.abierto_en)}{abierto.abre ? ` · abrió ${abierto.abre.nombre}` : ''} · fondo {RD(abierto.fondo_inicial)}{abierto.notas_apertura ? ` · ${abierto.notas_apertura}` : ''}</small>
          </div>
          {!contando && <div className="cq-acciones">
            <button type="button" className="sec icono" onClick={() => abrirMov('entrada')}><ArrowDownToLine size={16} aria-hidden="true" />Entrada</button>
            <button type="button" className="sec icono" onClick={() => abrirMov('salida')}><ArrowUpFromLine size={16} aria-hidden="true" />Salida</button>
            <button type="button" className="sec icono" onClick={() => accion(() => cuadreCaja(abierto.id, 'imprimir'))} title="Imprimir un corte parcial (X) sin cerrar el turno"><Printer size={16} aria-hidden="true" />Corte parcial</button>
            <button type="button" className="icono" onClick={() => accion(empezarConteo)}><Lock size={16} aria-hidden="true" />Cerrar turno</button>
          </div>}
        </div>

        <div className="rejilla cxc-kpis">
          <div className="kpi"><span><Wallet size={14} aria-hidden="true" /> Efectivo esperado en gaveta</span><b>{RD(c.esperado)}</b><small>Actualizado {hora(datos.resumen.hasta)}</small></div>
          <div className="kpi"><span><Receipt size={14} aria-hidden="true" /> Vendido en el turno</span><b>{RD(c.vendido)}</b><small>{c.ventas} venta{c.ventas === 1 ? '' : 's'}{c.credito.cantidad ? ` · ${RD(c.credito.total)} a crédito` : ''}</small></div>
          <div className="kpi"><span><HandCoins size={14} aria-hidden="true" /> Cobrado de crédito</span><b>{RD(c.cobrado)}</b><small>Abonos iniciales y de Por cobrar</small></div>
          <div className="kpi"><span><CreditCard size={14} aria-hidden="true" /> Tarjeta y transferencia</span><b>{RD(c.otras[0].total + c.otras[1].total)}</b><small>No entra en la gaveta</small></div>
        </div>

        <div className="cq-cuerpo">
          <section className="tarjeta">
            <div className="cxc-seccion"><h3>Efectivo en gaveta</h3>
              <button type="button" className="sec mini icono" onClick={() => accion(async () => setDatos(await cargarTurno(abierto.id)))}><RefreshCw size={13} aria-hidden="true" />Actualizar</button></div>
            <div className="cq-lineas">
              {c.efectivo.map((l) => (
                <div key={l.nombre} className={l.monto < 0 ? 'resta' : ''}><span>{l.nombre}{l.detalle && <small> · {l.detalle}</small>}</span><b>{l.monto < 0 ? '−' : ''}{RD(Math.abs(l.monto))}</b></div>
              ))}
              <div className="cq-total"><span>Efectivo esperado</span><b>{RD(c.esperado)}</b></div>
            </div>
            <h3 className="cq-sub">Otras formas de pago</h3>
            <div className="cq-lineas">
              {c.otras.map((o) => <div key={o.clave}><span>{o.nombre}<small> · ventas {RD(o.ventas)} + abonos {RD(o.abonos)}</small></span><b>{RD(o.total)}</b></div>)}
              <div><span>Ventas a crédito<small> · {c.credito.cantidad}</small></span><b>{RD(c.credito.total)}</b></div>
              {c.anuladas.cantidad > 0 && <div className="apagado"><span>Ventas anuladas (no cuentan)<small> · {c.anuladas.cantidad}</small></span><b>{RD(c.anuladas.total)}</b></div>}
            </div>
          </section>

          {!contando ? (
            <section className="tarjeta">
              <div className="cxc-seccion"><h3>Entradas y salidas</h3><small>{datos.movimientos.length ? `${datos.movimientos.length} movimiento${datos.movimientos.length === 1 ? '' : 's'}` : ''}</small></div>
              {!datos.movimientos.length && <p className="cxc-vacio">Sin movimientos. Registra aquí el dinero que sale de la gaveta (un pago, un gasto) o que entra sin ser venta (cambio).</p>}
              <div className="cxc-pagos">
                {datos.movimientos.map((m) => (
                  <div key={m.id} className="cxc-pago">
                    <span className={'cxc-pago-icono ' + m.tipo} aria-hidden="true">{m.tipo === 'entrada' ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}</span>
                    <span className="cxc-fnum"><b>{m.motivo}</b><small>{m.tipo === 'entrada' ? 'Entrada' : 'Salida'} · {hora(m.fecha)}{m.perfiles ? ` · ${m.perfiles.nombre}` : ''}</small></span>
                    <span className={'cq-mov-monto ' + m.tipo}>{m.tipo === 'salida' ? '−' : '+'}{RD(m.monto)}</span>
                  </div>
                ))}
              </div>
              <div className="cq-acciones movil">
                <button type="button" className="sec icono" onClick={() => abrirMov('entrada')}><ArrowDownToLine size={16} aria-hidden="true" />Entrada</button>
                <button type="button" className="sec icono" onClick={() => abrirMov('salida')}><ArrowUpFromLine size={16} aria-hidden="true" />Salida</button>
              </div>
            </section>
          ) : (
            <form className="tarjeta cq-conteo" onSubmit={cerrar}>
              <div className="cxc-seccion"><h3>Contar el efectivo</h3><small>Escribe cuántos hay de cada uno</small></div>
              <div className="cq-dens">
                <div className="cq-grupo"><span>Billetes</span>{BILLETES.map((d) => filaDen(d, Banknote))}</div>
                <div className="cq-grupo"><span>Monedas</span>{MONEDAS.map((d) => filaDen(d, Coins))}</div>
              </div>
              <div className="cq-resultado">
                <div><span>Contado</span><b>{RD(contado)}</b></div>
                <div><span>Esperado</span><b>{RD(c.esperado)}</b></div>
                <div className={'cq-resultado-dif ' + estadoDiferencia(dif).clase}><span>Diferencia</span><Diferencia valor={dif} grande /></div>
              </div>
              <label>Nota del cierre {Math.abs(dif) >= 0.01 ? '(explica la diferencia si la sabes)' : '(opcional)'}
                <input value={notaCierre} onChange={(e) => setNotaCierre(e.target.value)} placeholder={Math.abs(dif) >= 0.01 ? 'Ej.: se dio de más una devuelta' : ''} /></label>
              <div className="fila cobro-botones">
                <button type="button" className="sec icono" onClick={() => setContando(false)}><ArrowLeft size={16} aria-hidden="true" />Volver</button>
                <button className="icono" disabled={guardando}><Lock size={16} aria-hidden="true" />{guardando ? 'Cerrando…' : 'Cerrar turno'}</button>
              </div>
            </form>
          )}
        </div>
      </>)}

      <section className="tarjeta">
        <div className="cxc-seccion"><h3 className="titulo"><History size={18} aria-hidden="true" />Historial de cierres</h3>
          <div className="fila cq-fechas">
            <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          </div>
        </div>
        {!historial.length && <p className="cxc-vacio">No hay turnos cerrados en estas fechas.</p>}
        <div className="cq-historial">
          {historial.map((t) => (
            <div key={t.id} className="cq-turno">
              <span className={'cxc-pago-icono ' + estadoDiferencia(t.diferencia).clase} aria-hidden="true"><Lock size={15} /></span>
              <span className="cxc-fnum"><b>Turno #{t.numero}</b>
                <small>{fechaHora(t.abierto_en)} – {hora(t.cerrado_en)}{t.cierra ? ` · ${t.cierra.nombre}` : ''}</small>
                {t.notas_cierre && <small className="cxc-nota">{t.notas_cierre}</small>}</span>
              <span className="cq-turno-cifras"><small>Esperado {RD(t.efectivo_esperado)}</small><small>Contado <b>{RD(t.efectivo_contado)}</b></small></span>
              <Diferencia valor={Number(t.diferencia)} />
              <span className="cxc-mini">
                <button type="button" className="sec mini" title="Imprimir 80 mm" aria-label={`Imprimir cuadre del turno ${t.numero}`} onClick={() => accion(() => cuadreCaja(t.id, 'imprimir'))}><Printer size={14} /></button>
                <button type="button" className="sec mini" title="Compartir PDF" aria-label={`Compartir cuadre del turno ${t.numero}`} onClick={() => accion(() => cuadreCaja(t.id, 'compartir'))}><Share2 size={14} /></button>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Entrada o salida de efectivo */}
      <dialog ref={dlgMov} className="cobro">
        <form onSubmit={guardarMov} style={{ display: 'grid', gap: 12 }}>
          <h2>{mov.tipo === 'entrada' ? 'Entrada de efectivo' : 'Salida de efectivo'}</h2>
          <div className="cxc-opciones">
            <button type="button" className={(mov.tipo === 'salida' ? '' : 'sec ') + 'icono'} onClick={() => setMov({ ...mov, tipo: 'salida' })}><ArrowUpFromLine size={16} aria-hidden="true" />Sale dinero</button>
            <button type="button" className={(mov.tipo === 'entrada' ? '' : 'sec ') + 'icono'} onClick={() => setMov({ ...mov, tipo: 'entrada' })}><ArrowDownToLine size={16} aria-hidden="true" />Entra dinero</button>
          </div>
          <label>Monto<input id="mov-monto" className="cobro-monto" type="number" min="0.01" step="0.01" inputMode="decimal" required placeholder="0.00"
            value={mov.monto} onChange={(e) => setMov({ ...mov, monto: e.target.value })} /></label>
          <label>Motivo<input required value={mov.motivo} onChange={(e) => setMov({ ...mov, motivo: e.target.value })} placeholder="¿Para qué es?" /></label>
          <div className="cxc-rapidos">{MOTIVOS[mov.tipo].map((m) => <button key={m} type="button" className="sec mini" onClick={() => setMov({ ...mov, motivo: m })}>{m}</button>)}</div>
          {errorMov && <div className="error">{errorMov}</div>}
          <div className="fila cobro-botones">
            <button type="button" className="sec" onClick={() => dlgMov.current.close()}>Cancelar</button>
            <button disabled={guardando}>{guardando ? 'Guardando…' : 'Registrar'}</button>
          </div>
        </form>
      </dialog>

      {/* Turno cerrado */}
      <dialog ref={dlgCerrado} className="cobro">
        {cerrado && <div style={{ display: 'grid', gap: 12 }}>
          <div className="cxc-hecho"><CheckCircle2 size={40} aria-hidden="true" /><h2>Turno #{cerrado.numero} cerrado</h2>
            <p>Esperado {RD(cerrado.efectivo_esperado)} · contado {RD(cerrado.efectivo_contado)}</p></div>
          <div className={'cobro-total cq-final ' + estadoDiferencia(cerrado.diferencia).clase}><Diferencia valor={Number(cerrado.diferencia)} grande /></div>
          <div className="cxc-opciones">
            <button type="button" className="icono" onClick={() => accion(() => cuadreCaja(cerrado.id, 'imprimir'))}><Printer size={16} aria-hidden="true" />Imprimir 80 mm</button>
            <button type="button" className="sec icono" onClick={() => accion(() => cuadreCaja(cerrado.id, 'compartir'))}><Share2 size={16} aria-hidden="true" />Compartir</button>
            <button type="button" className="sec icono" onClick={() => accion(() => cuadreCaja(cerrado.id, 'descargar'))}><Download size={16} aria-hidden="true" />Descargar PDF</button>
            <button type="button" className="sec" onClick={() => dlgCerrado.current.close()}>Listo</button>
          </div>
        </div>}
      </dialog>
    </div>
  );
}
