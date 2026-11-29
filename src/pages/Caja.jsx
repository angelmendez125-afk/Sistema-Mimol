import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, RD, q } from '../supabase.js';
import { imprimir, compartir, descargar } from '../comprobante.js';

export default function Caja() {
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [cat, setCat] = useState('');
  const [carrito, setCarrito] = useState([]);
  const listaVenta = useRef(), cantidadAntes = useRef(0);
  // Al agregar un producto nuevo, la lista de la venta baja hasta él.
  useEffect(() => {
    if (carrito.length > cantidadAntes.current && listaVenta.current) listaVenta.current.scrollTop = listaVenta.current.scrollHeight;
    cantidadAntes.current = carrito.length;
  }, [carrito.length]);
  const [cliente, setCliente] = useState('');
  const [pago, setPago] = useState('efectivo');
  const [tipoPrecio, setTipoPrecio] = useState('consumidor');
  const [descuento, setDescuento] = useState(0);
  const [recibido, setRecibido] = useState('');
  const [abono, setAbono] = useState({ monto: '', tipo_pago: 'efectivo' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [ultima, setUltima] = useState(null);
  const [ventaVisible, setVentaVisible] = useState(false);
  useEffect(() => {
    const el = document.getElementById('venta-actual');
    if (!el || !window.IntersectionObserver) return;
    const io = new IntersectionObserver(([e]) => setVentaVisible(e.isIntersecting), { threshold: 0.15 });
    io.observe(el); return () => io.disconnect();
  }, []);

  async function cargar() {
    const [p, c, cl] = await Promise.all([
      q(supabase.from('productos_precios').select('id, codigo, nombre, precio_vendedor, precio_venta_consumidor, tiene_dos_precios, existencia, categoria_id, lineas(nombre)').eq('activo', true).order('nombre')),
      q(supabase.from('categorias').select('id, nombre').eq('activa', true).order('nombre')),
      q(supabase.from('saldos_clientes').select('cliente_id, nombre, telefono, limite_credito, saldo, descuento_pct, tipo_precio').order('nombre')),
    ]);
    setProductos(p); setCategorias(c); setClientes(cl);
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return productos
      .filter((p) => (!cat || p.categoria_id === cat) && (!t || p.nombre.toLowerCase().includes(t) || (p.codigo || '').toLowerCase() === t))
      .slice(0, 60);
  }, [productos, busca, cat]);

  const precioDe = (p, tipo = tipoPrecio) => Number(tipo === 'vendedor' ? p.precio_vendedor : p.precio_venta_consumidor);

  function agregar(p) {
    setUltima(null);
    setCarrito((c) => {
      const i = c.findIndex((x) => x.id === p.id);
      if (i >= 0) return c.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x));
      return [...c, { id: p.id, nombre: p.nombre, precio: precioDe(p), cantidad: 1, existencia: Number(p.existencia) }];
    });
  }

  // Cambiar el tipo de precio recalcula los precios del carrito.
  function cambiarTipoPrecio(tipo) {
    setTipoPrecio(tipo);
    setCarrito((c) => c.map((x) => { const p = productos.find((y) => y.id === x.id); return p ? { ...x, precio: precioDe(p, tipo) } : x; }));
  }

  // Al elegir cliente se aplica su tipo de precio; su descuento se calcula en cada línea.
  function elegirCliente(id) {
    setCliente(id);
    const c = clientes.find((x) => x.cliente_id === id);
    cambiarTipoPrecio(c ? c.tipo_precio : 'consumidor');
  }
  const cambiar = (id, campo, v) => setCarrito((c) => c.map((x) => (x.id === id ? { ...x, [campo]: Number(v) } : x)).filter((x) => x.cantidad > 0));

  const clienteSel = clientes.find((c) => c.cliente_id === cliente);
  const pctCliente = Number(clienteSel?.descuento_pct || 0);
  const descLinea = (x) => Math.round(x.cantidad * x.precio * pctCliente) / 100;
  const bruto = carrito.reduce((s, x) => s + x.cantidad * x.precio, 0);
  const descClientes = carrito.reduce((s, x) => s + descLinea(x), 0);
  const subtotal = bruto - descClientes;
  const total = Math.max(subtotal - Number(descuento || 0), 0);
  const sinStock = carrito.filter((x) => x.cantidad > x.existencia);
  const enVenta = Object.fromEntries(carrito.map((x) => [x.id, Number(x.cantidad)]));
  const excedeCredito = pago === 'credito' && clienteSel && Number(clienteSel.limite_credito) > 0 &&
    Number(clienteSel.saldo) + total - Number(abono.monto || 0) > Number(clienteSel.limite_credito);

  async function cobrar() {
    setError('');
    if (pago === 'credito' && !cliente) return setError('Para vender a crédito elige un cliente.');
    setGuardando(true);
    try {
      const venta = await q(supabase.rpc('registrar_venta', {
        p_items: carrito.map((x) => ({ producto_id: x.id, cantidad: x.cantidad, precio: x.precio, descuento: descLinea(x) })),
        p_tipo_pago: pago, p_cliente: cliente || null, p_descuento: Number(descuento || 0), p_tipo_precio: tipoPrecio,
      }));
      // Abono inicial en una venta a crédito: queda ligado a esta factura.
      if (pago === 'credito' && Number(abono.monto) > 0) {
        await q(supabase.from('abonos').insert({ cliente_id: cliente, venta_id: venta.id, monto: Math.min(Number(abono.monto), Number(venta.total)), tipo_pago: abono.tipo_pago, notas: 'Abono inicial' }));
      }
      setUltima(venta);
      setCarrito([]); setDescuento(0); setRecibido(''); setAbono({ monto: '', tipo_pago: 'efectivo' }); setPago('efectivo'); setCliente(''); setTipoPrecio('consumidor');
      cargar();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  }

  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));

  return (
    <div className="caja">
      <section>
        <div className="tarjeta fila" style={{ marginBottom: 12, alignItems: 'center' }}>
          <label style={{ flex: 2 }}>1. Cliente de esta venta
            <select value={cliente} onChange={(e) => elegirCliente(e.target.value)}>
              <option value="">Consumidor final</option>
              {clientes.map((c) => <option key={c.cliente_id} value={c.cliente_id}>{c.nombre}{c.tipo_precio === 'vendedor' ? ' · vendedor' : ''}{Number(c.descuento_pct) > 0 ? ` · ${Number(c.descuento_pct)}% desc.` : ''}{Number(c.saldo) > 0 ? ` (debe ${RD(c.saldo)})` : ''}</option>)}
            </select>
          </label>
          <span className={'etiqueta' + (tipoPrecio === 'vendedor' ? ' aviso' : '')} style={{ flex: 0, whiteSpace: 'nowrap', fontSize: '.85rem', padding: '6px 10px' }}>
            Precios de {tipoPrecio === 'vendedor' ? 'vendedor' : 'consumidor'}{pctCliente > 0 ? ` · ${pctCliente}% desc.` : ''}
          </span>
        </div>
        <div className="fila" style={{ marginBottom: 12 }}>
          <input placeholder="Buscar producto o escanear código…" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter' && lista.length === 1) { agregar(lista[0]); setBusca(''); } }} />
          <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 220 }}>
            <option value="">Todas las categorías</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div className="rejilla">
          {lista.map((p) => (
            <button key={p.id} className={'producto' + (enVenta[p.id] ? ' en-venta' : '')} onClick={() => agregar(p)}>
              {!!enVenta[p.id] && <span className="cant-venta" aria-label={`${enVenta[p.id]} en la venta`}>{enVenta[p.id]}</span>}
              <span>{p.nombre}<small>{p.lineas?.nombre || ''} · Exist. {Number(p.existencia)}
                {p.tiene_dos_precios && <> · {tipoPrecio === 'vendedor' ? 'Consumidor' : 'Vendedor'} {RD(precioDe(p, tipoPrecio === 'vendedor' ? 'consumidor' : 'vendedor'))}</>}</small></span>
              <b>{RD(precioDe(p))}</b>
            </button>
          ))}
          {!lista.length && <p>No hay productos que coincidan.</p>}
        </div>
      </section>

      {!!carrito.length && !ventaVisible && (
        <a href="#venta-actual" className="ir-venta" onClick={(e) => { e.preventDefault(); document.getElementById('venta-actual').scrollIntoView({ behavior: 'smooth' }); }}>
          Ver venta · {carrito.reduce((s, x) => s + x.cantidad, 0)} art. · {RD(total)}
        </a>
      )}
      <aside id="venta-actual" className="tarjeta venta">
        <div className="fila" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0 }}>Venta actual</h2>
          <div className="selector" role="group" aria-label="Tipo de precio">
            <button type="button" className={tipoPrecio === 'consumidor' ? '' : 'sec'} onClick={() => cambiarTipoPrecio('consumidor')}>Consumidor</button>
            <button type="button" className={tipoPrecio === 'vendedor' ? '' : 'sec'} onClick={() => cambiarTipoPrecio('vendedor')}>Vendedor</button>
          </div>
        </div>
        {ultima && (
          <div className="tarjeta" style={{ background: '#e5f4e4' }}>
            <b className="ok">Venta #{ultima.numero} registrada · {RD(ultima.total)}</b>
            <div className="fila" style={{ marginTop: 8 }}>
              <button className="mini" onClick={() => accion(() => imprimir(ultima.id, 'ticket'))}>Imprimir ticket</button>
              <button className="mini sec" onClick={() => accion(() => descargar(ultima.id, 'factura'))}>Factura PDF</button>
              <button className="mini sec" onClick={() => accion(() => compartir(ultima.id, 'ticket'))}>Compartir</button>
            </div>
          </div>
        )}
        {!carrito.length && !ultima && <p style={{ color: 'var(--gris)' }}>Toca un producto para agregarlo.</p>}
        {!!carrito.length && <div className="venta-lista" ref={listaVenta}>
          {carrito.map((x) => (
            <div key={x.id} className="venta-item">
              <span className="venta-nombre" title={x.nombre}>{x.nombre}
                {x.cantidad > x.existencia && <small className="venta-aviso">Solo hay {x.existencia}</small>}</span>
              <input type="number" min="0" step="1" aria-label="Cantidad" title="Cantidad" value={x.cantidad}
                className={x.cantidad > x.existencia ? 'sin-stock' : ''} onChange={(e) => cambiar(x.id, 'cantidad', e.target.value)} />
              <input type="number" min="0" step="0.01" aria-label="Precio" title="Precio unitario" value={x.precio} onChange={(e) => cambiar(x.id, 'precio', e.target.value)} />
              <b className="venta-importe" title={pctCliente > 0 ? `Incluye descuento de ${pctCliente}%: -${RD(descLinea(x))}` : ''}>{RD(x.cantidad * x.precio - descLinea(x))}</b>
              <button className="mini sec venta-quitar" title="Quitar" aria-label={'Quitar ' + x.nombre} onClick={() => cambiar(x.id, 'cantidad', 0)}>✕</button>
            </div>
          ))}
        </div>}
        {!!carrito.length && (
          <div className="venta-pie">
            <div className="venta-campos">
              <label>Forma de pago
                <select value={pago} onChange={(e) => setPago(e.target.value)}>
                  <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option>
                  <option value="transferencia">Transferencia</option><option value="credito">Crédito</option>
                </select>
              </label>
              <label>Descuento<input type="number" min="0" value={descuento} placeholder="0" onChange={(e) => setDescuento(e.target.value)} /></label>
              {pago === 'efectivo' && (
                <label>Recibido<input type="number" min="0" value={recibido} onChange={(e) => setRecibido(e.target.value)} /></label>
              )}
            </div>
            {pago === 'efectivo' && recibido !== '' && (Number(recibido) >= total
              ? <span className="ok">Devuelta: <b>{RD(Number(recibido) - total)}</b></span>
              : <span className="error">Faltan: <b>{RD(total - Number(recibido))}</b></span>)}
            {pago === 'credito' && (
              <div className="fila">
                <label>Abono inicial (opcional)<input type="number" min="0" step="0.01" value={abono.monto} placeholder="0"
                  onChange={(e) => setAbono({ ...abono, monto: e.target.value })} />
                  {Number(abono.monto) > 0 && <span>Queda pendiente: <b>{RD(Math.max(total - Number(abono.monto), 0))}</b></span>}
                </label>
                <label>Abona con<select value={abono.tipo_pago} onChange={(e) => setAbono({ ...abono, tipo_pago: e.target.value })}>
                  <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option>
                </select></label>
              </div>
            )}
            {excedeCredito && <span className="etiqueta alerta">Supera el límite de crédito de {RD(clienteSel.limite_credito)}</span>}
            {descClientes > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Desc. cliente ({pctCliente}%)</span><b style={{ whiteSpace: 'nowrap' }}>-{RD(descClientes)}</b></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Total <small style={{ color: 'var(--gris)' }}>· {carrito.length} prod. · {carrito.reduce((s, x) => s + Number(x.cantidad), 0)} u.</small></span><span className="total">{RD(total)}</span>
            </div>
            {error && <div className="error">{error}</div>}
            <button onClick={cobrar} disabled={guardando}>{guardando ? 'Guardando…' : 'Cobrar'}</button>
          </div>
        )}
        {error && !carrito.length && <div className="error">{error}</div>}
      </aside>
    </div>
  );
}
