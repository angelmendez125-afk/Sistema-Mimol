import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q } from '../supabase.js';
import { agruparPagos, dias, estadoDeCuenta, formaPago, reciboAbono } from '../cobros.js';
import {
  HandCoins, ArrowLeft, FileText, Printer, Share2, Download, MessageCircle, Receipt, CheckCircle2, Clock, Wallet, CalendarCheck, Users,
} from 'lucide-react';

const wa = (tel) => { const t = (tel || '').replace(/\D/g, ''); return t.length === 10 ? '1' + t : t; };
const fechaCorta = (f) => new Date(f).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric' });
const fechaHora = (f) => new Date(f).toLocaleString('es-DO', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const inicioMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString(); };
const antiguedad = (d) => (d > 60 ? 'alerta' : d > 30 ? 'aviso' : '');
const abonoVacio = { monto: '', tipo_pago: 'efectivo', notas: '' };

/** Reparte el monto entre las facturas, de la más antigua a la más nueva (igual que registrar_abono). */
function repartir(monto, facturas) {
  let resto = Math.round(Number(monto || 0) * 100) / 100;
  return facturas.map((f) => {
    const aplica = Math.min(resto, Number(f.pendiente));
    resto = Math.round((resto - aplica) * 100) / 100;
    return { ...f, aplica };
  }).filter((f) => f.aplica > 0);
}

export default function CuentasPorCobrar() {
  const [params, setParams] = useSearchParams();
  const elegido = params.get('cliente');
  const [saldos, setSaldos] = useState([]);
  const [pendientes, setPendientes] = useState([]);
  const [cobradoMes, setCobradoMes] = useState(0);
  const [busca, setBusca] = useState('');
  const [orden, setOrden] = useState('saldo');
  const [detalle, setDetalle] = useState(null);
  const [marcadas, setMarcadas] = useState([]);
  const [abono, setAbono] = useState(abonoVacio);
  const [hecho, setHecho] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [errorAbono, setErrorAbono] = useState('');
  const [desde, setDesde] = useState('');
  const dlgAbono = useRef();
  const dlgEstado = useRef();

  async function cargar() {
    const [s, p, a] = await Promise.all([
      q(supabase.from('saldos_clientes').select('*').gt('saldo', 0).order('nombre')),
      q(supabase.from('facturas_pendientes').select('*').gt('pendiente', 0).order('fecha')),
      q(supabase.from('abonos').select('monto').gte('fecha', inicioMes())),
    ]);
    setSaldos(s); setPendientes(p); setCobradoMes(a.reduce((t, x) => t + Number(x.monto), 0));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  async function cargarDetalle(id) {
    const [cli, abonos] = await Promise.all([
      q(supabase.from('clientes').select('*').eq('id', id).single()),
      q(supabase.from('abonos').select('id, fecha, monto, tipo_pago, recibo, notas, ventas(numero), perfiles(nombre)')
        .eq('cliente_id', id).order('fecha', { ascending: false })),
    ]);
    setDetalle({ id, cli, pagos: agruparPagos(abonos) });
  }
  useEffect(() => {
    setMarcadas([]); setDetalle(null);
    if (elegido) cargarDetalle(elegido).catch((e) => setError(e.message));
  }, [elegido]);

  const porCliente = useMemo(() => {
    const m = {};
    for (const f of pendientes) (m[f.cliente_id] ||= []).push(f);
    return m;
  }, [pendientes]);

  const lista = saldos
    .map((c) => {
      const fs = porCliente[c.cliente_id] || [];
      return { ...c, facturas: fs.length, dias: fs.length ? dias(fs[0].fecha) : 0 };
    })
    .filter((c) => !busca || c.nombre.toLowerCase().includes(busca.toLowerCase()) || (c.telefono || '').includes(busca))
    .sort((a, b) => (orden === 'saldo' ? b.saldo - a.saldo : orden === 'antiguedad' ? b.dias - a.dias : a.nombre.localeCompare(b.nombre)));

  const total = saldos.reduce((s, c) => s + Number(c.saldo), 0);
  const vencido = pendientes.filter((f) => dias(f.fecha) > 30).reduce((s, f) => s + Number(f.pendiente), 0);
  const actual = saldos.find((c) => c.cliente_id === elegido);
  const facturasCli = elegido ? porCliente[elegido] || [] : [];
  const saldoCli = actual ? Number(actual.saldo) : 0;
  const seleccion = marcadas.length ? facturasCli.filter((f) => marcadas.includes(f.venta_id)) : facturasCli;
  const maxAbono = seleccion.reduce((s, f) => s + Number(f.pendiente), 0);
  const reparto = repartir(abono.monto, seleccion);

  const elegir = (id) => { setParams(id ? { cliente: id } : {}); setError(''); };
  const marcar = (id) => setMarcadas((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));

  function abrirAbono() {
    setHecho(null); setErrorAbono('');
    setAbono({ ...abonoVacio, monto: marcadas.length ? String(Math.round(maxAbono * 100) / 100) : '' });
    dlgAbono.current.showModal();
    setTimeout(() => document.getElementById('abono-monto')?.select(), 0);
  }

  async function registrar(e) {
    e.preventDefault();
    const monto = Number(abono.monto);
    if (!(monto > 0)) return setErrorAbono('Escribe el monto que entrega el cliente.');
    if (monto > maxAbono + 0.001) return setErrorAbono(`El abono no puede pasar de ${RD(maxAbono)}.`);
    setGuardando(true); setErrorAbono('');
    try {
      const recibo = await q(supabase.rpc('registrar_abono', {
        p_cliente: elegido, p_monto: monto, p_tipo_pago: abono.tipo_pago,
        p_ventas: marcadas.length ? marcadas : null, p_notas: abono.notas || null,
      }));
      await cargar();
      const nuevo = (await q(supabase.from('saldos_clientes').select('saldo').eq('cliente_id', elegido).maybeSingle()))?.saldo ?? 0;
      setHecho({ recibo, monto, saldo: Number(nuevo), facturas: reparto.map((f) => f.numero) });
      setMarcadas([]);
      cargarDetalle(elegido);
    } catch (err) { setErrorAbono(err.message); }
    setGuardando(false);
  }

  const recordatorio = actual && detalle?.cli.telefono &&
    `https://wa.me/${wa(detalle.cli.telefono)}?text=${encodeURIComponent(`Hola ${actual.nombre}, te recordamos que tu balance pendiente en Mimol es de ${RD(saldoCli)}${facturasCli.length ? ` (${facturasCli.length} factura${facturasCli.length > 1 ? 's' : ''})` : ''}. ¡Gracias!`)}`;

  return (
    <div className={'cxc' + (elegido ? ' con-detalle' : '')}>
      <h1 className="titulo cxc-titulo"><HandCoins size={24} aria-hidden="true" />Cuentas por cobrar</h1>

      <div className="rejilla cxc-kpis">
        <div className="kpi"><span><Wallet size={14} aria-hidden="true" /> Total por cobrar</span><b>{RD(total)}</b></div>
        <div className="kpi"><span><Users size={14} aria-hidden="true" /> Clientes que deben</span><b>{saldos.length}</b><small>{pendientes.length} facturas pendientes</small></div>
        <div className="kpi"><span><CalendarCheck size={14} aria-hidden="true" /> Cobrado este mes</span><b>{RD(cobradoMes)}</b></div>
        <div className="kpi"><span><Clock size={14} aria-hidden="true" /> Más de 30 días</span><b>{RD(vencido)}</b></div>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="cxc-cuerpo">
        <section className="tarjeta cxc-lista">
          <div className="fila">
            <Busqueda placeholder="Buscar cliente…" value={busca} onChange={setBusca} />
            <select value={orden} onChange={(e) => setOrden(e.target.value)} aria-label="Ordenar" style={{ flex: '0 0 auto', minWidth: 0, width: 'auto' }}>
              <option value="saldo">Mayor balance</option><option value="antiguedad">Más antiguo</option><option value="nombre">Nombre</option>
            </select>
          </div>
          <div className="cxc-clientes">
            {lista.map((c) => (
              <button key={c.cliente_id} type="button" className={'cxc-cliente' + (c.cliente_id === elegido ? ' activo' : '')} onClick={() => elegir(c.cliente_id)}>
                <span className="avatar" aria-hidden="true">{c.nombre.trim().charAt(0).toUpperCase()}</span>
                <span className="cxc-nombre"><b>{c.nombre}</b>
                  <small>{c.facturas} factura{c.facturas === 1 ? '' : 's'}{c.facturas ? ` · ${c.dias} día${c.dias === 1 ? '' : 's'}` : ''}</small></span>
                <span className={'cxc-saldo ' + antiguedad(c.dias)}>{RD(c.saldo)}</span>
              </button>
            ))}
            {!lista.length && <p className="cxc-vacio">{saldos.length ? 'Ningún cliente coincide con la búsqueda.' : '¡Nadie debe! No hay balances pendientes.'}</p>}
          </div>
        </section>

        <section className="cxc-detalle">
          {!elegido && <div className="tarjeta cxc-vacio grande"><HandCoins size={34} aria-hidden="true" /><p>Elige un cliente para ver sus facturas pendientes, registrar un abono o enviar su estado de cuenta.</p></div>}
          {elegido && !actual && detalle && (
            <div className="tarjeta">
              <button type="button" className="sec mini icono cxc-volver" onClick={() => elegir(null)}><ArrowLeft size={15} aria-hidden="true" />Clientes</button>
              <h2>{detalle.cli.nombre}</h2><p>Este cliente no tiene balance pendiente.</p>
              <div className="fila"><button type="button" className="sec icono" onClick={() => dlgEstado.current.showModal()}><FileText size={16} aria-hidden="true" />Estado de cuenta</button></div>
            </div>
          )}
          {actual && detalle && (<>
            <div className="tarjeta cxc-cabeza">
              <button type="button" className="sec mini icono cxc-volver" onClick={() => elegir(null)}><ArrowLeft size={15} aria-hidden="true" />Clientes</button>
              <div className="cxc-quien">
                <span className="avatar grande" aria-hidden="true">{actual.nombre.trim().charAt(0).toUpperCase()}</span>
                <div><h2>{actual.nombre}</h2>
                  <small>{[detalle.cli.telefono, detalle.cli.documento, Number(actual.limite_credito) ? 'Límite ' + RD(actual.limite_credito) : ''].filter(Boolean).join(' · ') || 'Sin teléfono registrado'}</small></div>
                <div className="cxc-balance"><span>Balance pendiente</span><b>{RD(saldoCli)}</b></div>
              </div>
              <div className="cxc-acciones">
                <button type="button" className="icono" onClick={abrirAbono}><HandCoins size={17} aria-hidden="true" />{marcadas.length ? `Abonar a ${marcadas.length} factura${marcadas.length > 1 ? 's' : ''}` : 'Registrar abono'}</button>
                <button type="button" className="sec icono" onClick={() => dlgEstado.current.showModal()}><FileText size={16} aria-hidden="true" />Estado de cuenta</button>
                {recordatorio && <a href={recordatorio} target="_blank" rel="noreferrer" className="boton sec"><MessageCircle size={16} aria-hidden="true" />Recordar por WhatsApp</a>}
              </div>
            </div>

            <div className="tarjeta">
              <div className="cxc-seccion"><h3>Facturas pendientes</h3>
                <small>{marcadas.length ? `${marcadas.length} marcada${marcadas.length > 1 ? 's' : ''} · ${RD(maxAbono)}` : 'Marca las facturas que paga, o abona y se aplica a las más antiguas'}</small></div>
              <div className="cxc-facturas">
                {facturasCli.map((f) => {
                  const d = dias(f.fecha), on = marcadas.includes(f.venta_id);
                  return (
                    <label key={f.venta_id} className={'cxc-factura' + (on ? ' marcada' : '')}>
                      <input type="checkbox" checked={on} onChange={() => marcar(f.venta_id)} />
                      <span className="cxc-fnum"><b>Factura #{f.numero}</b><small>{fechaCorta(f.fecha)} · <span className={'etiqueta ' + antiguedad(d)}>{d} día{d === 1 ? '' : 's'}</span></small></span>
                      <span className="cxc-fmontos"><small>Total {RD(f.total)}{Number(f.abonado) > 0 && <> · abonado {RD(f.abonado)}</>}</small><b>{RD(f.pendiente)}</b></span>
                    </label>
                  );
                })}
              </div>
            </div>
          </>)}

          {detalle && (
            <div className="tarjeta">
              <div className="cxc-seccion"><h3>Historial de pagos</h3><small>{detalle.pagos.length} pago{detalle.pagos.length === 1 ? '' : 's'}</small></div>
              {!detalle.pagos.length && <p className="cxc-vacio">Todavía no hay abonos.</p>}
              <div className="cxc-pagos">
                {detalle.pagos.map((p) => (
                  <div key={p.clave} className="cxc-pago">
                    <span className="cxc-pago-icono" aria-hidden="true"><Receipt size={16} /></span>
                    <span className="cxc-fnum">
                      <b>{p.recibo ? `Recibo #${p.recibo}` : p.inicial ? 'Abono inicial' : 'Abono'}</b>
                      <small>{fechaHora(p.fecha)} · {formaPago[p.tipo_pago]}{p.facturas.length ? ` · Fact. ${p.facturas.map((f) => '#' + f.numero).join(', ')}` : ''}{p.cajera ? ` · ${p.cajera}` : ''}</small>
                      {p.notas && !p.inicial && <small className="cxc-nota">{p.notas}</small>}
                    </span>
                    <span className="cxc-pago-monto"><b>{RD(p.monto)}</b>
                      {p.recibo && <span className="cxc-mini">
                        <button type="button" className="sec mini" title="Imprimir recibo 80 mm" aria-label="Imprimir recibo" onClick={() => accion(() => reciboAbono(p.recibo, 'imprimir'))}><Printer size={14} /></button>
                        <button type="button" className="sec mini" title="Compartir recibo" aria-label="Compartir recibo" onClick={() => accion(() => reciboAbono(p.recibo, 'compartir'))}><Share2 size={14} /></button>
                      </span>}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Registrar abono */}
      <dialog ref={dlgAbono} className="cobro">
        {!hecho ? (
          <form onSubmit={registrar} style={{ display: 'grid', gap: 12 }}>
            <h2>Registrar abono</h2>
            <div className="cobro-cliente"><span>Cliente</span><b>{actual?.nombre}</b></div>
            <div className="cobro-total"><span>{marcadas.length ? `Pendiente de ${marcadas.length} factura${marcadas.length > 1 ? 's' : ''} marcada${marcadas.length > 1 ? 's' : ''}` : 'Balance pendiente'}</span><b>{RD(maxAbono)}</b></div>
            <label>Monto que entrega<input id="abono-monto" className="cobro-monto" type="number" min="0.01" step="0.01" inputMode="decimal" required
              value={abono.monto} placeholder="0.00" onChange={(e) => { setAbono({ ...abono, monto: e.target.value }); setErrorAbono(''); }} /></label>
            <div className="cxc-rapidos">
              <button type="button" className="sec mini" onClick={() => setAbono({ ...abono, monto: String(Math.round(maxAbono * 100) / 100) })}>Todo ({RD(maxAbono)})</button>
              {seleccion.length > 1 && <button type="button" className="sec mini" onClick={() => setAbono({ ...abono, monto: String(seleccion[0].pendiente) })}>Factura más antigua</button>}
            </div>
            <div className="venta-campos dos">
              <label>Forma de pago<select value={abono.tipo_pago} onChange={(e) => setAbono({ ...abono, tipo_pago: e.target.value })}>
                <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option></select></label>
              <label>Nota (opcional)<input value={abono.notas} onChange={(e) => setAbono({ ...abono, notas: e.target.value })} placeholder="Ej.: ref. transferencia" /></label>
            </div>
            {reparto.length > 0 && (
              <div className="cxc-reparto"><span>Se aplica a</span>
                {reparto.map((f) => <div key={f.venta_id}><span>Factura #{f.numero}{f.aplica >= Number(f.pendiente) ? <> <span className="etiqueta">Saldada</span></> : ''}</span><b>{RD(f.aplica)}</b></div>)}
                <div className="cxc-reparto-total"><span>Balance después</span><b>{RD(Math.max(saldoCli - Number(abono.monto || 0), 0))}</b></div>
              </div>
            )}
            {errorAbono && <div className="error">{errorAbono}</div>}
            <div className="fila cobro-botones">
              <button type="button" className="sec" onClick={() => dlgAbono.current.close()}>Cancelar</button>
              <button disabled={guardando}>{guardando ? 'Guardando…' : 'Registrar abono'}</button>
            </div>
          </form>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="cxc-hecho"><CheckCircle2 size={40} aria-hidden="true" /><h2>Abono registrado</h2>
              <p>Recibo #{hecho.recibo} · {RD(hecho.monto)} aplicado a la{hecho.facturas.length > 1 ? 's' : ''} factura{hecho.facturas.length > 1 ? 's' : ''} {hecho.facturas.map((n) => '#' + n).join(', ')}</p></div>
            <div className="cobro-total"><span>Nuevo balance de {actual?.nombre || detalle?.cli.nombre}</span><b>{RD(hecho.saldo)}</b></div>
            <div className="cxc-acciones">
              <button type="button" className="icono" onClick={() => accion(() => reciboAbono(hecho.recibo, 'imprimir'))}><Printer size={16} aria-hidden="true" />Imprimir recibo</button>
              <button type="button" className="sec icono" onClick={() => accion(() => reciboAbono(hecho.recibo, 'compartir'))}><Share2 size={16} aria-hidden="true" />Compartir</button>
            </div>
            <button type="button" className="sec" onClick={() => dlgAbono.current.close()}>Listo</button>
          </div>
        )}
      </dialog>

      {/* Estado de cuenta */}
      <dialog ref={dlgEstado} className="cobro">
        <div style={{ display: 'grid', gap: 12 }}>
          <h2>Estado de cuenta</h2>
          <div className="cobro-cliente"><span>Cliente</span><b>{detalle?.cli.nombre}</b></div>
          <label>Movimientos desde (vacío = todos)<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <div className="cxc-opciones">
            <button type="button" className="icono" onClick={() => accion(() => estadoDeCuenta(elegido, { tipo: 'carta', accion: 'compartir', desde }))}><Share2 size={16} aria-hidden="true" />Compartir PDF</button>
            <button type="button" className="sec icono" onClick={() => accion(() => estadoDeCuenta(elegido, { tipo: 'ticket', accion: 'imprimir', desde }))}><Printer size={16} aria-hidden="true" />Imprimir 80 mm</button>
            <button type="button" className="sec icono" onClick={() => accion(() => estadoDeCuenta(elegido, { tipo: 'carta', accion: 'imprimir', desde }))}><Printer size={16} aria-hidden="true" />Imprimir carta</button>
            <button type="button" className="sec icono" onClick={() => accion(() => estadoDeCuenta(elegido, { tipo: 'carta', accion: 'descargar', desde }))}><Download size={16} aria-hidden="true" />Descargar PDF</button>
          </div>
          <small>Compartir abre WhatsApp, correo u otra app del celular. En la computadora descarga el PDF y abre WhatsApp con el mensaje.</small>
          <button type="button" className="sec" onClick={() => dlgEstado.current.close()}>Cerrar</button>
        </div>
      </dialog>
    </div>
  );
}
