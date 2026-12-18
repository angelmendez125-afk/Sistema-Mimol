import { useEffect, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q, refFactura } from '../supabase.js';
import { useSesion } from '../App.jsx';
import { Users, HandCoins, History, FileSpreadsheet } from 'lucide-react';
import { descargarPlantillaSaldos, leerSaldos, normalNombre, notaSaldo } from '../excelSaldos.js';
import { useNavigate } from 'react-router-dom';

const hoy = () => new Date().toLocaleDateString('en-CA');
const saldoVacio = { monto: '', fecha: '', notas: '' };
const vacio = { id: null, nombre: '', telefono: '', correo: '', documento: '', limite_credito: 0, descuento_pct: 0, tipo_precio: 'consumidor', notas: '' };

export default function Clientes() {
  const { admin } = useSesion();
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [soloDeben, setSoloDeben] = useState(false);
  const [form, setForm] = useState(vacio);
  const [detalle, setDetalle] = useState(null);
  const [error, setError] = useState('');
  const dlg = useRef();
  const dlgSaldo = useRef();
  const [saldo, setSaldo] = useState(saldoVacio);
  const [errorSaldo, setErrorSaldo] = useState('');
  const [guardandoSaldo, setGuardandoSaldo] = useState(false);
  const dlgImp = useRef(), archivo = useRef();
  const [imp, setImp] = useState(null); // { filas, cargando, hechas, error, fin }
  const navegar = useNavigate();

  async function cargar() {
    setClientes(await q(supabase.from('saldos_clientes').select('*').order('nombre')));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  async function verDetalle(c) {
    setError('');
    const [cli, ventas, abonos] = await Promise.all([
      q(supabase.from('clientes').select('*').eq('id', c.cliente_id).single()),
      q(supabase.from('ventas').select('id, numero, fecha, total, tipo_pago, estado, saldo_anterior, notas').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
      q(supabase.from('abonos').select('*').eq('cliente_id', c.cliente_id).order('fecha', { ascending: false })),
    ]);
    setDetalle({ ...c, cli, ventas, abonos });
  }

  async function guardar(e) {
    e.preventDefault();
    const { id, saldo_inicial, ...resto } = form;
    // Un campo numérico borrado llega como "" y la base de datos no lo acepta: vacío = 0.
    const d = { ...resto, limite_credito: Number(resto.limite_credito) || 0, descuento_pct: Number(resto.descuento_pct) || 0 };
    try {
      if (id) await q(supabase.from('clientes').update(d).eq('id', id));
      else {
        const nuevo = await q(supabase.from('clientes').insert(d).select('id').single());
        // Cliente que ya debía en la aplicación anterior: se registra su saldo anterior de una vez.
        if (Number(saldo_inicial) > 0) {
          await q(supabase.rpc('registrar_saldo_anterior', { p_cliente: nuevo.id, p_monto: Number(saldo_inicial) }));
        }
      }
      dlg.current.close(); await cargar();
      if (detalle && id === detalle.cliente_id) verDetalle(detalle);
    } catch (err) { setError(err.message); }
  }

  async function refrescarDetalle() {
    const todos = await q(supabase.from('saldos_clientes').select('*').order('nombre'));
    setClientes(todos);
    const c = todos.find((x) => x.cliente_id === detalle.cliente_id);
    if (c) await verDetalle(c);
  }

  async function guardarSaldo(e) {
    e.preventDefault();
    setErrorSaldo(''); setGuardandoSaldo(true);
    try {
      await q(supabase.rpc('registrar_saldo_anterior', {
        p_cliente: detalle.cliente_id, p_monto: Number(saldo.monto), p_fecha: saldo.fecha || null, p_notas: saldo.notas || null,
      }));
      dlgSaldo.current.close(); await refrescarDetalle();
    } catch (err) { setErrorSaldo(err.message); }
    setGuardandoSaldo(false);
  }

  async function abrirExcel(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setError('');
    try {
      const previos = await q(supabase.from('ventas').select('cliente_id, notas').eq('saldo_anterior', true).eq('estado', 'completada'));
      const filas = await leerSaldos(f, clientes, new Set(previos.map((v) => `${v.cliente_id}|${v.notas}`)));
      if (!filas.length) throw new Error('El archivo no tiene filas con saldos.');
      setImp({ filas, hechas: 0 }); dlgImp.current.showModal();
    } catch (err) { setError(err.message); }
  }

  // Crea los clientes que faltan y registra un saldo anterior por fila, de la factura más vieja a la más nueva.
  async function importar() {
    const filas = imp.filas.filter((f) => f.estado === 'existe' || f.estado === 'nuevo')
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || a.factura.localeCompare(b.factura, 'es', { numeric: true }));
    setImp({ ...imp, cargando: true, error: '' });
    const ids = {};
    let hechas = 0;
    try {
      for (const f of filas) {
        let id = f.cliente_id || ids[normalNombre(f.nombre)];
        if (!id) {
          id = (await q(supabase.from('clientes').insert({ nombre: f.nombre, telefono: f.telefono || null }).select('id').single())).id;
          ids[normalNombre(f.nombre)] = id;
        }
        await q(supabase.rpc('registrar_saldo_anterior', { p_cliente: id, p_monto: f.monto, p_fecha: f.fecha || null, p_notas: notaSaldo(f.factura) }));
        hechas += 1; setImp((x) => ({ ...x, hechas }));
      }
      setImp((x) => ({ ...x, cargando: false, fin: true }));
    } catch (err) {
      setImp((x) => ({ ...x, cargando: false, fin: true, error: `Se cargaron ${hechas} de ${filas.length}. Error: ${err.message}. Vuelve a subir el mismo archivo: las facturas ya cargadas se saltan.` }));
    }
    await cargar();
  }

  async function quitarSaldo(v) {
    const motivo = window.prompt(`¿Por qué se quita el saldo anterior de ${RD(v.total)}?`, 'Registrado por error');
    if (motivo === null) return;
    try { await q(supabase.rpc('quitar_saldo_anterior', { p_venta: v.id, p_motivo: motivo })); await refrescarDetalle(); }
    catch (err) { setError(err.message); }
  }

  const lista = clientes.filter((c) => (!soloDeben || Number(c.saldo) > 0) &&
    (!busca || c.nombre.toLowerCase().includes(busca.toLowerCase()) || (c.telefono || '').includes(busca)));
  const totalDeuda = clientes.reduce((s, c) => s + Math.max(Number(c.saldo), 0), 0);

  return (
    <div>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h1 className="titulo"><Users size={24} aria-hidden="true" />Clientes</h1>
        <div className="cli-acciones">
          {admin && <button className="sec icono" onClick={() => archivo.current.click()}
            title="Cargar desde Excel lo que los clientes ya debían en la aplicación anterior">
            <FileSpreadsheet size={16} aria-hidden="true" />Importar saldos<span className="solo-ancho"> anteriores</span></button>}
          <input ref={archivo} type="file" accept=".xlsx" hidden onChange={abrirExcel} />
          <button onClick={() => { setForm(vacio); dlg.current.showModal(); }}>Nuevo cliente</button>
        </div>
      </div>
      <div className="tarjeta fila">
        <Busqueda placeholder="Buscar por nombre o teléfono…" value={busca} onChange={setBusca} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={soloDeben} onChange={(e) => setSoloDeben(e.target.checked)} />Solo con saldo pendiente</label>
        <span>Total por cobrar: <b>{RD(totalDeuda)}</b></span>
      </div>
      {error && <p className="error">{error}</p>}

      {detalle && (
        <div className="tarjeta">
          <div className="fila" style={{ justifyContent: 'space-between' }}>
            <h2>{detalle.nombre}</h2>
            <div style={{ display: 'flex', gap: 6, flex: 0 }}>
              {admin && <button className="mini sec" onClick={() => { setForm({ ...vacio, ...detalle.cli }); dlg.current.showModal(); }}>Editar</button>}
              <button className="mini sec" onClick={() => setDetalle(null)}>Cerrar</button>
            </div>
          </div>
          <p>{detalle.cli.telefono} {detalle.cli.documento && `· ${detalle.cli.documento}`} {detalle.cli.correo && `· ${detalle.cli.correo}`}</p>
          <div className="rejilla">
            <div className="kpi"><span>Saldo pendiente</span><b>{RD(detalle.saldo)}</b></div>
            <div className="kpi"><span>Límite de crédito</span><b>{Number(detalle.limite_credito) ? RD(detalle.limite_credito) : 'Sin límite'}</b></div>
            <div className="kpi"><span>Total abonado</span><b>{RD(detalle.total_abonos)}</b></div>
            <div className="kpi"><span>Descuento y precio</span><b>{Number(detalle.cli.descuento_pct) ? `${Number(detalle.cli.descuento_pct)}%` : 'Sin descuento'}</b>
              <span>{detalle.cli.tipo_precio === 'vendedor' ? 'Precio de vendedor' : 'Precio de consumidor'}</span></div>
          </div>
          <div className="fila" style={{ marginTop: 12 }}>
            <button type="button" className="icono" style={{ flex: 0 }} onClick={() => navegar(`/cobros?cliente=${detalle.cliente_id}`)}>
              <HandCoins size={16} aria-hidden="true" />{Number(detalle.saldo) > 0 ? 'Registrar abono · estado de cuenta' : 'Estado de cuenta'}</button>
            {admin && <button type="button" className="sec icono" style={{ flex: 0 }} onClick={() => { setSaldo(saldoVacio); setErrorSaldo(''); dlgSaldo.current.showModal(); }}>
              <History size={16} aria-hidden="true" />Agregar saldo anterior</button>}
          </div>
          <div className="rejilla" style={{ marginTop: 12, alignItems: 'start' }}>
            <div className="tabla"><h3>Compras</h3><table><tbody>{detalle.ventas.map((v) => (
              <tr key={v.id}><td>{v.saldo_anterior ? <b>Saldo anterior</b> : refFactura(v.numero)}<br /><small>{v.saldo_anterior && /^\S+ de la app anterior$/.test(v.notas || '') ? v.notas.split(' ')[0] + ' · ' : ''}{new Date(v.fecha).toLocaleDateString('es-DO')}</small></td>
                <td>{v.saldo_anterior ? <span className="etiqueta" title={v.notas || ''}>App anterior</span>
                  : v.tipo_pago === 'credito' ? <span className="etiqueta aviso">Crédito</span> : v.tipo_pago}{v.estado === 'anulada' && <span className="etiqueta alerta">{v.saldo_anterior ? 'Quitado' : 'Anulada'}</span>}
                  {admin && v.saldo_anterior && v.estado === 'completada' && <> <button type="button" className="mini sec" onClick={() => quitarSaldo(v)}>Quitar</button></>}</td>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{RD(v.total)}</td></tr>))}</tbody></table></div>
            <div className="tabla"><h3>Abonos</h3><table><tbody>{detalle.abonos.map((a) => (
              <tr key={a.id}><td>{new Date(a.fecha).toLocaleDateString('es-DO')}</td><td>{a.tipo_pago}</td><td className="num">{RD(a.monto)}</td></tr>))}</tbody></table></div>
          </div>
        </div>
      )}

      <div className="tarjeta tabla">
        <table>
          <thead><tr><th>Cliente</th><th>Teléfono</th><th>Desc.</th><th className="num">Saldo</th><th>Deuda desde</th><th></th></tr></thead>
          <tbody>{lista.map((c) => (
            <tr key={c.cliente_id}>
              <td>{c.nombre}{c.tipo_precio === 'vendedor' && <> <span className="etiqueta">Vendedor</span></>}</td><td>{c.telefono}</td>
              <td>{Number(c.descuento_pct) ? `${Number(c.descuento_pct)}%` : ''}</td>
              <td className="num">{Number(c.saldo) > 0 ? <b>{RD(c.saldo)}</b> : RD(0)}</td>
              <td>{Number(c.saldo) > 0 && c.primera_venta_pendiente ? new Date(c.primera_venta_pendiente).toLocaleDateString('es-DO') : ''}</td>
              <td><button className="mini sec" onClick={() => verDetalle(c)}>Ver</button></td>
            </tr>))}</tbody>
        </table>
      </div>

      <dialog ref={dlg}>
        <form onSubmit={guardar} style={{ display: 'grid', gap: 10 }}>
          <h2>{form.id ? 'Editar cliente' : 'Nuevo cliente'}</h2>
          <label>Nombre<input required value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
          <div className="fila">
            <label>Teléfono / WhatsApp<input value={form.telefono || ''} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="809-555-0000" /></label>
            <label>Cédula o RNC<input value={form.documento || ''} onChange={(e) => setForm({ ...form, documento: e.target.value })} /></label>
          </div>
          <div className="fila">
            <label>Correo<input type="email" value={form.correo || ''} onChange={(e) => setForm({ ...form, correo: e.target.value })} /></label>
            <label>Límite de crédito (0 = sin límite)<input type="number" min="0" value={form.limite_credito} onChange={(e) => setForm({ ...form, limite_credito: e.target.value })} /></label>
          </div>
          <div className="fila">
            <label>Descuento automático %<input type="number" min="0" max="100" step="0.5" value={form.descuento_pct}
              onChange={(e) => setForm({ ...form, descuento_pct: e.target.value })} /></label>
            <label>Precio que se le cobra<select value={form.tipo_precio} onChange={(e) => setForm({ ...form, tipo_precio: e.target.value })}>
              <option value="consumidor">Consumidor</option><option value="vendedor">Vendedor (revendedor)</option>
            </select></label>
          </div>
          <small>El descuento se aplica solo a todos los productos cuando se le factura.</small>
          {!form.id && <label>Saldo anterior (lo que ya debe de la aplicación anterior, opcional)
            <input type="number" min="0" step="0.01" value={form.saldo_inicial || ''} placeholder="0.00"
              onChange={(e) => setForm({ ...form, saldo_inicial: e.target.value })} /></label>}
          <label>Notas<textarea value={form.notas || ''} onChange={(e) => setForm({ ...form, notas: e.target.value })} /></label>
          {error && <div className="error">{error}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlg.current.close()}>Cancelar</button><button>Guardar</button></div>
        </form>
      </dialog>

      <dialog ref={dlgImp} style={{ maxWidth: 760 }}>
        {imp && (() => {
          const cuenta = (e) => imp.filas.filter((f) => f.estado === e);
          const validas = [...cuenta('existe'), ...cuenta('nuevo')];
          const nuevos = new Set(cuenta('nuevo').map((f) => normalNombre(f.nombre)));
          const total = validas.reduce((s, f) => s + f.monto, 0);
          const etiqueta = { existe: ['', 'Ya existe'], nuevo: ['aviso', 'Cliente nuevo'], cargado: ['', 'Ya cargada'], error: ['alerta', 'Error'] };
          return (
            <div style={{ display: 'grid', gap: 10 }}>
              <h2>Importar saldos anteriores</h2>
              {!imp.fin ? <small>Se registran <b>{validas.length}</b> saldos por <b>{RD(total)}</b>
                {nuevos.size ? <> y se crean <b>{nuevos.size}</b> clientes nuevos</> : ''}. No cuentan como ventas.
                {cuenta('cargado').length ? ` ${cuenta('cargado').length} ya estaban cargadas y se saltan.` : ''}
                {cuenta('error').length ? ` ${cuenta('error').length} filas tienen errores y no se cargan.` : ''}</small>
                : !imp.error && <p><b>Listo:</b> se cargaron {imp.hechas} saldos anteriores.</p>}
              {imp.error && <div className="error">{imp.error}</div>}
              <div className="tabla" style={{ maxHeight: '50vh', overflow: 'auto' }}><table>
                <thead><tr><th>Fila</th><th>Cliente</th><th>Factura</th><th>Fecha</th><th className="num">Monto</th><th></th></tr></thead>
                <tbody>{imp.filas.map((f) => (
                  <tr key={f.numero}><td>{f.numero}</td><td>{f.nombre || f.cliente}</td><td>{f.factura}</td>
                    <td>{f.fecha ? new Date(f.fecha + 'T12:00').toLocaleDateString('es-DO') : ''}</td>
                    <td className="num">{f.monto > 0 ? RD(f.monto) : ''}</td>
                    <td><span className={'etiqueta ' + etiqueta[f.estado][0]}>{etiqueta[f.estado][1]}</span>
                      {f.errores?.length ? <small> {f.errores.join(', ')}</small> : ''}</td></tr>))}</tbody>
              </table></div>
              <small>Los nombres se comparan sin mayúsculas ni acentos. Si un cliente sale como nuevo pero ya existe con otro nombre,
                corrige el nombre en el Excel y vuelve a subirlo. <button type="button" className="mini sec" onClick={() => descargarPlantillaSaldos()}>Descargar plantilla</button></small>
              <div className="fila">
                <button type="button" className="sec" disabled={imp.cargando} onClick={() => { dlgImp.current.close(); setImp(null); }}>{imp.fin ? 'Cerrar' : 'Cancelar'}</button>
                {!imp.fin && <button type="button" disabled={imp.cargando || !validas.length} onClick={importar}>
                  {imp.cargando ? `Cargando ${imp.hechas} de ${validas.length}…` : `Cargar ${validas.length} saldos`}</button>}
              </div>
            </div>
          );
        })()}
      </dialog>

      <dialog ref={dlgSaldo}>
        <form onSubmit={guardarSaldo} style={{ display: 'grid', gap: 10 }}>
          <h2>Saldo anterior{detalle ? ` · ${detalle.nombre}` : ''}</h2>
          <small>Lo que este cliente ya debía en la aplicación anterior. Se suma a su balance, aparece en Cuentas por cobrar
            y en su estado de cuenta, y se paga con abonos normales. No cuenta como venta en los reportes ni en el cuadre de caja.</small>
          <div className="fila">
            <label>Monto que debe<input type="number" min="0.01" step="0.01" required autoFocus value={saldo.monto}
              onChange={(e) => setSaldo({ ...saldo, monto: e.target.value })} placeholder="0.00" /></label>
            <label>Fecha de la deuda (opcional)<input type="date" max={hoy()} value={saldo.fecha}
              onChange={(e) => setSaldo({ ...saldo, fecha: e.target.value })} /></label>
          </div>
          <label>Nota (opcional)<input value={saldo.notas} onChange={(e) => setSaldo({ ...saldo, notas: e.target.value })}
            placeholder="Saldo traído de la aplicación anterior" /></label>
          {errorSaldo && <div className="error">{errorSaldo}</div>}
          <div className="fila"><button type="button" className="sec" onClick={() => dlgSaldo.current.close()}>Cancelar</button>
            <button disabled={guardandoSaldo}>{guardandoSaldo ? 'Guardando…' : 'Guardar saldo anterior'}</button></div>
        </form>
      </dialog>
    </div>
  );
}
