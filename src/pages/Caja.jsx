import { useEffect, useMemo, useRef, useState } from 'react';
import Busqueda from '../Busqueda.jsx';
import { supabase, RD, q } from '../supabase.js';
import { imprimir, compartir, descargar, compartirCotizacion, descargarCotizacion } from '../comprobante.js';
import { useSesion } from '../App.jsx';
import { ShoppingCart, Search, PencilLine } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

const numPend = (x) => (x.tipo === 'cotizacion' ? 'C-' : 'E-') + String(x.numero).padStart(5, '0');
const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } };

export default function Caja() {
  // La venta en pantalla se guarda en este equipo hasta cobrarla, cotizarla, guardarla o cerrarla.
  const { session, admin } = useSesion();
  const claveBorrador = 'mimol-venta-actual-' + session.user.id;
  const [borrador] = useState(() => leer(claveBorrador) || {});
  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [modoSinExist, setModoSinExist] = useState('confirmar'); // ver Ajustes: confirmar | solo_admin | bloquear
  const [confirmaSinExist, setConfirmaSinExist] = useState(false);
  const [busca, setBusca] = useState('');
  const [cat, setCat] = useState('');
  const [carrito, setCarrito] = useState(borrador.carrito || []);
  const listaVenta = useRef(), cantidadAntes = useRef(0);
  // Al agregar un producto nuevo, la lista de la venta baja hasta él.
  useEffect(() => {
    if (carrito.length > cantidadAntes.current && listaVenta.current) listaVenta.current.scrollTop = listaVenta.current.scrollHeight;
    cantidadAntes.current = carrito.length;
  }, [carrito.length]);
  const [cliente, setCliente] = useState(borrador.cliente || '');
  const [pago, setPago] = useState(borrador.pago || 'efectivo');
  const [tipoPrecio, setTipoPrecio] = useState(borrador.tipoPrecio || 'consumidor');
  const [descPct, setDescPct] = useState(borrador.descPct || '');
  const [recibido, setRecibido] = useState(borrador.recibido || '');
  const [abono, setAbono] = useState(borrador.abono || { monto: '', tipo_pago: 'efectivo' });
  const [pendiente, setPendiente] = useState(borrador.pendiente || null); // cotización o venta en espera retomada
  // Factura ya generada que se está editando: { id, numero, fecha, total, pago, abonado, orig: {producto: cantidad} }
  const [editando, setEditando] = useState(borrador.editando || null);
  const [motivo, setMotivo] = useState('');
  const [turnoCerrado, setTurnoCerrado] = useState(null);
  const ubicacion = useLocation(), ir = useNavigate();
  // Lo que ya estaba en la factura que se edita cuenta como disponible.
  const editandoRef = useRef(editando);
  editandoRef.current = editando;
  const disponible = (p) => Number(p.existencia) + Number(editandoRef.current?.orig?.[p.id] || 0);
  const [pendientes, setPendientes] = useState([]);
  const [aviso, setAviso] = useState(null); // cotización o espera recién guardada
  const [confirmarCerrar, setConfirmarCerrar] = useState(false);
  const [descartando, setDescartando] = useState(null);
  const dlgPend = useRef();
  useEffect(() => {
    try {
      if (carrito.length || pendiente || editando) localStorage.setItem(claveBorrador, JSON.stringify({ carrito, cliente, pago, tipoPrecio, descPct, recibido, abono, pendiente, editando }));
      else localStorage.removeItem(claveBorrador);
    } catch { /* sin almacenamiento local: la venta solo vive en esta pantalla */ }
  }, [carrito, cliente, pago, tipoPrecio, descPct, recibido, abono, pendiente, editando, claveBorrador]);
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
    const [p, c, cl, cfg] = await Promise.all([
      q(supabase.from('productos_precios').select('id, codigo, nombre, precio_vendedor, precio_venta_consumidor, tiene_dos_precios, existencia, categoria_id, lineas(nombre)').eq('activo', true).order('nombre')),
      q(supabase.from('categorias').select('id, nombre, acepta_descuento_cliente').eq('activa', true).order('nombre')),
      q(supabase.from('saldos_clientes').select('cliente_id, nombre, telefono, limite_credito, saldo, descuento_pct, tipo_precio').order('nombre')),
      q(supabase.from('configuracion').select('venta_sin_existencia').single()).catch(() => null),
    ]);
    setProductos(p); setCategorias(c); setClientes(cl);
    if (cfg?.venta_sin_existencia) setModoSinExist(cfg.venta_sin_existencia);
    // Existencia al día para los productos de la venta guardada.
    setCarrito((v) => v.map((x) => { const y = p.find((z) => z.id === x.id); return y ? { ...x, existencia: disponible(y) } : x; }));
  }
  async function cargarPendientes() {
    setPendientes(await q(supabase.from('ventas_pendientes')
      .select('id, numero, tipo, fecha, actualizada, total, items, cliente_id, tipo_precio, descuento, clientes(nombre), perfiles(nombre)')
      .eq('estado', 'abierta').order('actualizada', { ascending: false })));
  }
  useEffect(() => { cargar().catch((e) => setError(e.message)); cargarPendientes().catch(() => {}); }, []);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return productos
      .filter((p) => (!cat || p.categoria_id === cat) && (!t || p.nombre.toLowerCase().includes(t) || (p.codigo || '').toLowerCase() === t))
      .slice(0, 60);
  }, [productos, busca, cat]);

  const precioDe = (p, tipo = tipoPrecio) => Number(tipo === 'vendedor' ? p.precio_vendedor : p.precio_venta_consumidor);

  function agregar(p) {
    setUltima(null); setAviso(null);
    setCarrito((c) => {
      const i = c.findIndex((x) => x.id === p.id);
      if (i >= 0) return c.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x));
      return [...c, { id: p.id, nombre: p.nombre, precio: precioDe(p), cantidad: 1, existencia: disponible(p) }];
    });
  }

  // Cambiar el tipo de precio recalcula los precios del carrito.
  function cambiarTipoPrecio(tipo, idCliente = cliente) {
    // El precio de vendedor solo se usa con un cliente registrado como vendedor.
    if (tipo === 'vendedor' && clientes.find((x) => x.cliente_id === idCliente)?.tipo_precio !== 'vendedor') {
      setError('Para vender a precio de vendedor elige un cliente registrado como vendedor (F3).'); return;
    }
    setError('');
    setTipoPrecio(tipo);
    setCarrito((c) => c.map((x) => { const p = productos.find((y) => y.id === x.id); return p ? { ...x, precio: precioDe(p, tipo) } : x; }));
  }

  // Al elegir cliente se aplica su tipo de precio; su descuento se calcula en cada línea.
  function elegirCliente(id) {
    setCliente(id);
    const c = clientes.find((x) => x.cliente_id === id);
    cambiarTipoPrecio(c ? c.tipo_precio : 'consumidor', id);
  }
  const cambiar = (id, campo, v) => setCarrito((c) => c.map((x) => (x.id === id ? { ...x, [campo]: Number(v) } : x)).filter((x) => x.cantidad > 0));

  const clienteSel = clientes.find((c) => c.cliente_id === cliente);
  const esVendedor = clienteSel?.tipo_precio === 'vendedor';
  const precioNoPermitido = tipoPrecio === 'vendedor' && !esVendedor;
  const pctCliente = Number(clienteSel?.descuento_pct || 0);
  // Las categorías marcadas en Ajustes como "sin descuento de cliente" no llevan el % del cliente.
  const sinDescCliente = new Set(categorias.filter((c) => c.acepta_descuento_cliente === false).map((c) => c.id));
  const pctDe = (x) => (sinDescCliente.has(productos.find((p) => p.id === x.id)?.categoria_id) ? 0 : pctCliente);
  const descLinea = (x) => Math.round(x.cantidad * x.precio * pctDe(x)) / 100;
  const bruto = carrito.reduce((s, x) => s + x.cantidad * x.precio, 0);
  const descClientes = carrito.reduce((s, x) => s + descLinea(x), 0);
  const subtotal = bruto - descClientes;
  // Descuento adicional en porcentaje sobre el subtotal; a la base de datos va el monto.
  const pctAdicional = Math.min(Math.max(Number(descPct) || 0, 0), 100);
  const descuento = Math.round(subtotal * pctAdicional) / 100;
  const total = Math.max(subtotal - descuento, 0);
  const sinStock = carrito.filter((x) => x.cantidad > x.existencia);
  // Vender más de lo que hay: según Ajustes se confirma, solo lo confirma una administradora o se bloquea.
  const sinExistBloqueada = sinStock.length > 0 && (modoSinExist === 'bloquear' || (modoSinExist === 'solo_admin' && !admin));
  const enVenta = Object.fromEntries(carrito.map((x) => [x.id, Number(x.cantidad)]));
  // Un crédito, una categoría: si el carrito mezcla categorías, se crea una factura a crédito por cada una.
  const gruposCredito = useMemo(() => {
    const m = new Map();
    for (const x of carrito) {
      const id = productos.find((p) => p.id === x.id)?.categoria_id || '';
      m.set(id, (m.get(id) || 0) + x.cantidad * x.precio - descLinea(x));
    }
    return [...m].map(([id, base]) => ({ id, nombre: categorias.find((c) => c.id === id)?.nombre || 'Otra', base }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [carrito, productos, categorias, pctCliente]);
  const excedeCredito = pago === 'credito' && clienteSel && Number(clienteSel.limite_credito) > 0 &&
    Number(clienteSel.saldo) + total - Number(abono.monto || 0) > Number(clienteSel.limite_credito);

  function limpiar() {
    setCarrito([]); setDescPct(''); setRecibido(''); setAbono({ monto: '', tipo_pago: 'efectivo' }); setPago('efectivo');
    setCliente(''); setTipoPrecio('consumidor'); setPendiente(null); setConfirmarCerrar(false); setError('');
    setEditando(null); setMotivo('');
  }

  // Editar una factura ya generada (se llega desde Ventas → Editar). Solo administradoras.
  async function cargarParaEditar(idVenta) {
    if (!admin) return setError('Solo una administradora puede editar facturas.');
    if (editando?.id === idVenta) return;
    if (carrito.length || pendiente || editando) return setError('Primero cobra, guarda o cierra la venta que tienes en pantalla; luego vuelve a Ventas → Editar.');
    const [v, ab] = await Promise.all([
      q(supabase.from('ventas').select('id, numero, fecha, total, tipo_pago, tipo_precio, cliente_id, descuento, estado, venta_detalle(producto_id, cantidad, precio, descuento, productos(nombre, existencia))').eq('id', idVenta).single()),
      q(supabase.from('abonos').select('monto').eq('venta_id', idVenta)),
    ]);
    if (v.estado !== 'completada') return setError(`La factura #${v.numero} está anulada y no se puede editar.`);
    const orig = {};
    for (const d of v.venta_detalle) orig[d.producto_id] = (orig[d.producto_id] || 0) + Number(d.cantidad);
    const ed = { id: v.id, numero: v.numero, fecha: v.fecha, total: Number(v.total), pago: v.tipo_pago, orig,
      abonado: ab.reduce((s, a) => s + Number(a.monto), 0) };
    setCarrito(v.venta_detalle.map((d) => ({ id: d.producto_id, nombre: d.productos.nombre, precio: Number(d.precio), cantidad: Number(d.cantidad),
      existencia: Number(d.productos.existencia) + orig[d.producto_id] })));
    const sub = v.venta_detalle.reduce((t, d) => t + Number(d.cantidad) * Number(d.precio) - Number(d.descuento || 0), 0);
    setCliente(v.cliente_id || ''); setTipoPrecio(v.tipo_precio || 'consumidor'); setPago(v.tipo_pago);
    setDescPct(Number(v.descuento) > 0 && sub > 0 ? String(Math.round(Number(v.descuento) / sub * 10000) / 100) : '');
    setRecibido(''); setAbono({ monto: '', tipo_pago: 'efectivo' }); setMotivo('');
    setEditando(ed); setUltima(null); setAviso(null); setError('');
  }
  useEffect(() => {
    const id = ubicacion.state?.editar;
    if (!id) return;
    ir('/', { replace: true, state: null });
    cargarParaEditar(id).catch((e) => setError(e.message));
  }, [ubicacion.state]);

  // Guarda la venta en pantalla como cotización o en espera (no toca inventario).
  async function guardarPendiente(tipo) {
    if (precioNoPermitido) return setError('El precio de vendedor solo se permite con un cliente registrado como vendedor. Elige el cliente (F3) o cambia a Consumidor.');
    setError(''); setGuardando(true);
    try {
      const datos = {
        tipo, cliente_id: cliente || null, tipo_precio: tipoPrecio, descuento, total,
        items: carrito.map((x) => ({ producto_id: x.id, nombre: x.nombre, cantidad: x.cantidad, precio: x.precio, descuento: descLinea(x) })),
        actualizada: new Date().toISOString(),
      };
      const fila = await q(pendiente
        ? supabase.from('ventas_pendientes').update(datos).eq('id', pendiente.id).select().single()
        : supabase.from('ventas_pendientes').insert(datos).select().single());
      setUltima(null); setAviso(fila); limpiar(); cargarPendientes();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  }

  function retomar(pd) {
    if (carrito.length) return setError('Primero guarda, cotiza o cierra la venta que tienes en pantalla.');
    setCarrito(pd.items.map((it) => {
      const p = productos.find((z) => z.id === it.producto_id);
      return { id: it.producto_id, nombre: it.nombre, precio: Number(it.precio), cantidad: Number(it.cantidad), existencia: p ? Number(p.existencia) : 0 };
    }));
    setCliente(pd.cliente_id || ''); setTipoPrecio(pd.tipo_precio); const subPd = pd.items.reduce((t, it) => t + Number(it.cantidad) * Number(it.precio) - Number(it.descuento || 0), 0);
    setDescPct(Number(pd.descuento) > 0 && subPd > 0 ? String(Math.round(Number(pd.descuento) / subPd * 10000) / 100) : '');
    setPago('efectivo'); setRecibido(''); setPendiente({ id: pd.id, tipo: pd.tipo, numero: pd.numero });
    setUltima(null); setAviso(null); setError(''); dlgPend.current.close();
  }

  async function descartar(pd) {
    try {
      await q(supabase.from('ventas_pendientes').update({ estado: 'descartada' }).eq('id', pd.id));
      if (pendiente?.id === pd.id) setPendiente(null);
      setDescartando(null); cargarPendientes();
    } catch (e) { setError(e.message); }
  }

  // Ventana de cobro: muestra el total y pide lo recibido (efectivo) o el abono inicial (crédito).
  const dlgCobro = useRef();
  const [errorCobro, setErrorCobro] = useState('');
  const faltaEfectivo = pago === 'efectivo' && recibido !== '' && Number(recibido) < total;
  function abrirCobro() {
    setError(''); setErrorCobro(''); setConfirmarCerrar(false); setConfirmaSinExist(false);
    if (!carrito.length || guardando) return;
    if (pago === 'credito' && !cliente) return setError('Para vender a crédito elige un cliente (F3).');
    if (precioNoPermitido) return setError('El precio de vendedor solo se permite con un cliente registrado como vendedor. Elige el cliente (F3) o cambia a Consumidor.');
    if (editando && pago === 'credito' && gruposCredito.length > 1) return setError('Un crédito solo puede tener productos de una categoría. Quita los de otra categoría o cambia la forma de pago.');
    dlgCobro.current.showModal();
    if (editando) {
      setTurnoCerrado(null);
      q(supabase.from('turnos_caja').select('numero').lte('abierto_en', editando.fecha).gt('cerrado_en', editando.fecha).limit(1))
        .then((t) => setTurnoCerrado(t[0] || null)).catch(() => {});
      setTimeout(() => enfocar('cobro-motivo'), 0);
      return;
    }
    setTimeout(() => enfocar(pago === 'credito' ? 'cobro-abono' : 'cobro-recibido'), 0);
  }

  async function cobrar() {
    setErrorCobro('');
    if (precioNoPermitido) return setErrorCobro('El precio de vendedor solo se permite con un cliente registrado como vendedor. Cierra esta ventana y elige el cliente o cambia a Consumidor.');
    if (pago === 'credito' && !cliente) return setErrorCobro('Para vender a crédito elige un cliente.');
    if (faltaEfectivo) return setErrorCobro(`Faltan ${RD(total - Number(recibido))} para completar el pago.`);
    if (pago === 'credito' && Number(abono.monto) > total) return setErrorCobro('El abono inicial no puede ser mayor que el total.');
    if (sinExistBloqueada) return setErrorCobro(modoSinExist === 'bloquear'
      ? 'Hay productos sin existencia suficiente. Ajusta el inventario o registra la compra antes de facturar.'
      : 'Hay productos sin existencia suficiente. Guarda la venta en espera (F9) para que una administradora la facture.');
    if (sinStock.length && !confirmaSinExist) return setErrorCobro('Marca la casilla para confirmar que vendes productos sin existencia.');
    if (editando) return guardarEdicion();
    const devuelta = pago === 'efectivo' && recibido !== '' ? Number(recibido) - total : null;
    setGuardando(true);
    try {
      const comun = {
        p_items: carrito.map((x) => ({ producto_id: x.id, cantidad: x.cantidad, precio: x.precio, descuento: descLinea(x) })),
        p_cliente: cliente || null, p_descuento: descuento, p_tipo_precio: tipoPrecio,
        p_confirmar_sin_existencia: sinStock.length > 0 && confirmaSinExist,
      };
      // A crédito: una factura por categoría, con el abono inicial repartido entre ellas (todo en la base de datos).
      const ventas = pago === 'credito'
        ? await q(supabase.rpc('registrar_venta_credito', { ...comun, p_abono: Number(abono.monto) || 0, p_abono_tipo: abono.tipo_pago }))
        : [await q(supabase.rpc('registrar_venta', { ...comun, p_tipo_pago: pago }))];
      if (pendiente) {
        await q(supabase.from('ventas_pendientes').update({ estado: 'facturada', venta_id: ventas[0].id, actualizada: new Date().toISOString() }).eq('id', pendiente.id));
      }
      setUltima({ ventas, devuelta }); setAviso(null);
      dlgCobro.current.close();
      limpiar();
      cargar(); cargarPendientes();
      window.dispatchEvent(new Event('mimol:venta'));
    } catch (e) { setErrorCobro(e.message); }
    setGuardando(false);
  }

  async function guardarEdicion() {
    if (!motivo.trim()) { setErrorCobro('Escribe el motivo del cambio.'); return enfocar('cobro-motivo'); }
    if (editando.abonado > 0 && total < editando.abonado) return setErrorCobro(`El nuevo total no puede quedar por debajo de lo ya abonado (${RD(editando.abonado)}).`);
    setGuardando(true);
    try {
      const v = await q(supabase.rpc('editar_venta', {
        p_venta: editando.id,
        p_items: carrito.map((x) => ({ producto_id: x.id, cantidad: x.cantidad, precio: x.precio, descuento: descLinea(x) })),
        p_tipo_pago: pago, p_cliente: cliente || null, p_descuento: descuento, p_tipo_precio: tipoPrecio,
        p_motivo: motivo.trim(), p_confirmar_sin_existencia: sinStock.length > 0 && confirmaSinExist,
      }));
      setUltima({ ventas: [v], editada: { antes: editando.total } }); setAviso(null);
      dlgCobro.current.close();
      limpiar();
      cargar();
      window.dispatchEvent(new Event('mimol:venta'));
    } catch (e) { setErrorCobro(e.message); }
    setGuardando(false);
  }

  const accion = (fn) => fn().catch((e) => e.name !== 'AbortError' && setError(e.message));

  // Atajos de teclado (computadora). Se guardan en una referencia para usar siempre el estado actual.
  const dlgAyuda = useRef();
  const abrirPendientes = () => { setError(''); setDescartando(null); cargarPendientes().catch((e) => setError(e.message)); dlgPend.current.showModal(); };
  const enfocar = (id) => { const el = document.getElementById(id); if (el) { el.focus(); if (el.select) el.select(); } };
  const atajos = useRef();
  atajos.current = {
    F1: () => dlgAyuda.current.showModal(),
    F2: () => enfocar('caja-buscar'),
    F3: () => enfocar('caja-cliente'),
    F4: () => carrito.length && enfocar('caja-pago'),
    F6: () => carrito.length && enfocar('caja-descuento'),
    F7: abrirPendientes,
    F8: () => carrito.length && !guardando && !editando && guardarPendiente('cotizacion'),
    F9: () => carrito.length && !guardando && !editando && guardarPendiente('espera'),
    F10: abrirCobro,
    Escape: () => (carrito.length || editando) && setConfirmarCerrar((v) => !v),
    imprimir: () => ultima && accion(() => imprimir(ultima.ventas[0].id, 'ticket')),
    confirmar: () => confirmarCerrar && limpiar(),
  };
  useEffect(() => {
    function tecla(e) {
      if (document.querySelector('dialog[open]')) return; // los diálogos manejan sus propias teclas
      const a = atajos.current;
      let fn = a[e.key];
      if (e.key === 'Enter' && e.ctrlKey) fn = a.F10;
      else if ((e.key === 'p' || e.key === 'P') && e.ctrlKey) fn = a.imprimir;
      else if (e.key === 'Enter' && !e.ctrlKey) fn = a.confirmar;
      if (!fn || (e.key === 'Enter' && !e.ctrlKey && !confirmarRef.current)) return;
      e.preventDefault(); fn();
    }
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);
  const confirmarRef = useRef(false);
  confirmarRef.current = confirmarCerrar;

  return (
    <div className="caja">
      <section>
        <div className="tarjeta fila" style={{ marginBottom: 12, alignItems: 'center', justifyContent: 'flex-end' }}>
          <h1 className="titulo caja-titulo"><ShoppingCart size={24} aria-hidden="true" />Caja</h1>
          <span className={'etiqueta' + (tipoPrecio === 'vendedor' ? ' aviso' : '')} style={{ flex: '0 0 auto', minWidth: 0, whiteSpace: 'nowrap', fontSize: '.85rem', padding: '6px 10px' }}>
            Precios de {tipoPrecio === 'vendedor' ? 'vendedor' : 'consumidor'}{pctCliente > 0 ? ` · ${pctCliente}% desc.` : ''}
          </span>
          <button type="button" className="sec" style={{ flex: '0 0 auto', minWidth: 0, whiteSpace: 'nowrap' }}
            onClick={abrirPendientes}>
            Pendientes{pendientes.length ? ` (${pendientes.length})` : ''}<kbd className="tecla">F7</kbd></button>
          <button type="button" className="sec ayuda-teclas" title="Atajos de teclado (F1)" onClick={() => dlgAyuda.current.showModal()}>⌨<kbd className="tecla">F1</kbd></button>
        </div>
        <div className="fila caja-buscador" style={{ marginBottom: 12 }}>
          <Busqueda id="caja-buscar" placeholder="Buscar producto o escanear código… (F2)" value={busca} autoFocus
            onChange={(v) => { setBusca(v); if (window.scrollY > 0 && window.matchMedia('(max-width: 860px)').matches) window.scrollTo({ top: 0 }); }}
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
              <span>{p.nombre}<small>{p.lineas?.nombre || ''} · <span className={Number(p.existencia) <= 0 ? 'exist-baja' : ''}>Exist. {Number(p.existencia)}</span>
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
            <button type="button" className={tipoPrecio === 'vendedor' ? '' : 'sec'} onClick={() => cambiarTipoPrecio('vendedor')}
              disabled={!esVendedor && tipoPrecio !== 'vendedor'} title={esVendedor ? '' : 'Solo con un cliente registrado como vendedor'}>Vendedor</button>
          </div>
        </div>
        <label className="venta-cliente"><span>Cliente de esta venta<kbd className="tecla">F3</kbd></span>
          <select id="caja-cliente" value={cliente} onChange={(e) => elegirCliente(e.target.value)}>
            <option value="">Consumidor final</option>
            {clientes.map((c) => <option key={c.cliente_id} value={c.cliente_id}>{c.nombre}{c.tipo_precio === 'vendedor' ? ' · vendedor' : ''}{Number(c.descuento_pct) > 0 ? ` · ${Number(c.descuento_pct)}% desc.` : ''}{Number(c.saldo) > 0 ? ` (debe ${RD(c.saldo)})` : ''}</option>)}
          </select>
        </label>
        {ultima && (
          <div className="tarjeta" style={{ background: '#e5f4e4' }}>
            {ultima.ventas.length > 1 && <b className="ok">Se crearon {ultima.ventas.length} facturas a crédito, una por categoría</b>}
            {ultima.ventas.map((v, i) => <div key={v.id} style={{ marginTop: i || ultima.ventas.length > 1 ? 8 : 0 }}>
              <b className="ok">{ultima.editada ? `Factura #${v.numero} actualizada · ${RD(v.total)}` : `Venta #${v.numero} registrada · ${RD(v.total)}`}</b>
              {ultima.editada && <div><small>Antes: {RD(ultima.editada.antes)} · inventario, saldo y reportes ajustados.</small></div>}
              <div className="fila" style={{ marginTop: 6 }}>
                <button className="mini" onClick={() => accion(() => imprimir(v.id, 'ticket'))}>Imprimir ticket{i === 0 && <kbd className="tecla">Ctrl+P</kbd>}</button>
                <button className="mini sec" onClick={() => accion(() => descargar(v.id, 'factura'))}>Factura PDF</button>
                <button className="mini sec" onClick={() => accion(() => compartir(v.id, 'ticket'))}>Compartir</button>
              </div>
            </div>)}
            {ultima.devuelta > 0 && <div style={{ marginTop: 4 }}>Devuelta: <b>{RD(ultima.devuelta)}</b></div>}
          </div>
        )}
        {aviso && (
          <div className="tarjeta" style={{ background: aviso.tipo === 'cotizacion' ? '#eef3fb' : '#f9eeda' }}>
            <b>{aviso.tipo === 'cotizacion' ? 'Cotización' : 'Venta en espera'} {numPend(aviso)} guardada · {RD(aviso.total)}</b>
            {aviso.tipo === 'cotizacion'
              ? <div className="fila" style={{ marginTop: 8 }}>
                  <button className="mini" onClick={() => accion(() => compartirCotizacion(aviso.id))}>Compartir</button>
                  <button className="mini sec" onClick={() => accion(() => descargarCotizacion(aviso.id))}>Cotización PDF</button>
                </div>
              : <p style={{ margin: '6px 0 0' }}>La encuentras en <b>Pendientes</b> para retomarla y cobrarla.</p>}
          </div>
        )}
        {editando && (
          <div className="editando-factura">
            <PencilLine size={18} aria-hidden="true" />
            <span>Editando la <b>factura #{editando.numero}</b> del {new Date(editando.fecha).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })} ({RD(editando.total)}).
              Quita o agrega productos, cambia cantidades, cliente o pago, y toca <b>Guardar cambios</b>.
              {editando.abonado > 0 && <> Tiene abonos por {RD(editando.abonado)}: sigue a crédito con el mismo cliente.</>}</span>
          </div>
        )}
        {pendiente && (
          <div className="etiqueta aviso" style={{ borderRadius: 8, padding: '6px 10px' }}>
            Retomaste {pendiente.tipo === 'cotizacion' ? 'la cotización' : 'la venta en espera'} {numPend(pendiente)}. Al cobrar quedará facturada.
          </div>
        )}
        {!carrito.length && !ultima && !aviso && <p style={{ color: 'var(--gris)' }}>Toca un producto para agregarlo.</p>}
        {!carrito.length && editando && <div className="fila"><span className="error" style={{ flex: 1 }}>La factura quedó sin productos. Agrega alguno o, si se devolvió todo, anúlala en Ventas.</span><button className="mini sec" onClick={limpiar}>Cancelar edición</button></div>}
        {!!carrito.length && <div className="venta-lista" ref={listaVenta}>
          {carrito.map((x) => (
            <div key={x.id} className="venta-item">
              <span className="venta-nombre" title={x.nombre}>{x.nombre}
                {x.cantidad > x.existencia && <small className="venta-aviso">{x.existencia > 0 ? `Solo hay ${x.existencia}` : x.existencia < 0 ? `Sin existencia (inventario en ${x.existencia})` : 'Sin existencia'}</small>}</span>
              <input type="number" min="0" step="1" aria-label="Cantidad" title="Cantidad" value={x.cantidad}
                className={x.cantidad > x.existencia ? 'sin-stock' : ''} onChange={(e) => cambiar(x.id, 'cantidad', e.target.value)} />
              <input type="number" min="0" step="0.01" aria-label="Precio" title="Precio unitario" value={x.precio} onChange={(e) => cambiar(x.id, 'precio', e.target.value)} />
              <b className="venta-importe" title={pctDe(x) > 0 ? `Incluye descuento de ${pctDe(x)}%: -${RD(descLinea(x))}` : ''}>{RD(x.cantidad * x.precio - descLinea(x))}</b>
              <button className="mini sec venta-quitar" title="Quitar" aria-label={'Quitar ' + x.nombre} onClick={() => cambiar(x.id, 'cantidad', 0)}>✕</button>
            </div>
          ))}
        </div>}
        {!!carrito.length && (
          <button type="button" className="sec icono seguir-agregando" onClick={() => {
            const el = document.getElementById('caja-buscar');
            window.scrollTo({ top: 0 }); el.focus(); el.select();
          }}><Search size={18} aria-hidden="true" />Seguir agregando productos</button>
        )}
        {!!carrito.length && (
          <div className="venta-pie">
            <div className="venta-campos dos">
              <label><span>Forma de pago<kbd className="tecla">F4</kbd></span>
                <select id="caja-pago" value={pago} onChange={(e) => setPago(e.target.value)}>
                  <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option>
                  <option value="transferencia">Transferencia</option><option value="credito">Crédito</option>
                </select>
              </label>
              <label><span>Descuento %<kbd className="tecla">F6</kbd></span><input id="caja-descuento" type="number" min="0" max="100" step="0.5" value={descPct} placeholder="0"
                onChange={(e) => setDescPct(e.target.value === '' ? '' : String(Math.min(Math.max(Number(e.target.value), 0), 100)))} /></label>
            </div>
            {descClientes > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Desc. cliente ({pctCliente}%)</span><b style={{ whiteSpace: 'nowrap' }}>-{RD(descClientes)}</b></div>}
            {descuento > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Descuento adicional ({pctAdicional}%)</span><b style={{ whiteSpace: 'nowrap' }}>-{RD(descuento)}</b></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Total <small style={{ color: 'var(--gris)' }}>· {carrito.length} prod. · {carrito.reduce((s, x) => s + Number(x.cantidad), 0)} u.</small></span><span className="total">{RD(total)}</span>
            </div>
            {error && <div className="error">{error}</div>}
            {confirmarCerrar
              ? <div className="fila venta-acciones" style={{ alignItems: 'center' }}>
                  <span>{editando ? `¿Salir sin guardar? La factura #${editando.numero} queda como estaba.` : <>¿Cerrar esta venta sin guardarla?{pendiente ? ` ${numPend(pendiente)} seguirá en Pendientes.` : ''}</>}</span>
                  <button className="mini peligro" onClick={limpiar}>Sí, cerrar<kbd className="tecla">Enter</kbd></button>
                  <button className="mini sec" onClick={() => setConfirmarCerrar(false)}>No<kbd className="tecla">Esc</kbd></button>
                </div>
              : editando ? <div className="venta-acciones">
                  <button className="sec" disabled={guardando} onClick={() => setConfirmarCerrar(true)} title="Deja la factura como estaba">Cancelar edición<kbd className="tecla">Esc</kbd></button>
                </div>
              : <div className="venta-acciones">
                  <button className="sec" disabled={guardando} onClick={() => guardarPendiente('cotizacion')} title="Guarda la venta como cotización para compartirla o facturarla después">Cotizar<kbd className="tecla">F8</kbd></button>
                  <button className="sec" disabled={guardando} onClick={() => guardarPendiente('espera')} title="Guarda la venta para atender a otro cliente y retomarla después">Guardar<kbd className="tecla">F9</kbd></button>
                  <button className="sec" disabled={guardando} onClick={() => setConfirmarCerrar(true)} title="Cierra la venta sin guardarla">Cerrar<kbd className="tecla">Esc</kbd></button>
                </div>}
            <button onClick={abrirCobro} disabled={guardando}>{guardando ? 'Guardando…' : <>{editando ? 'Guardar cambios' : 'Cobrar'}<kbd className="tecla">F10</kbd></>}</button>
          </div>
        )}
        {error && !carrito.length && <div className="error">{error}</div>}
      </aside>

      <dialog ref={dlgAyuda}>
        <div style={{ display: 'grid', gap: 10 }}>
          <h2>Atajos de teclado</h2>
          <table><tbody>
            {[['F1', 'Ver esta ayuda'], ['F2', 'Buscar producto o escanear'], ['Enter (en la búsqueda)', 'Agregar el producto si hay uno solo'],
              ['F3', 'Elegir cliente'], ['F4', 'Forma de pago'], ['F6', 'Descuento adicional (%)'], ['F7', 'Pendientes'],
              ['F8', 'Cotizar'], ['F9', 'Guardar en espera'], ['F10 o Ctrl+Enter', 'Cobrar (abre la ventana de cobro)'], ['Enter (en la ventana de cobro)', 'Facturar'], ['Esc (en la ventana de cobro)', 'Volver a la venta'], ['Esc', 'Cerrar la venta (pide confirmación)'],
              ['Ctrl+P', 'Imprimir el ticket de la última venta']].map(([k, t]) => (
              <tr key={k}><td><kbd className="tecla" style={{ display: 'inline-block', marginLeft: 0 }}>{k}</kbd></td><td>{t}</td></tr>))}
          </tbody></table>
          <button onClick={() => dlgAyuda.current.close()}>Entendido</button>
        </div>
      </dialog>

      <dialog ref={dlgCobro} className="cobro" onClose={() => setErrorCobro('')}>
        <form method="dialog" style={{ display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (!guardando) cobrar(); }}>
          <h2 style={{ margin: 0 }}>{editando ? `Guardar cambios · Factura #${editando.numero}` : 'Cobrar'}</h2>
          <div className="cobro-cliente"><span>Cliente</span><b>{clienteSel ? clienteSel.nombre : 'Consumidor final'}</b></div>
          {editando && <div className="cobro-cliente"><span>Total antes</span><b>{RD(editando.total)}</b></div>}
          <div className="cobro-total"><span>{editando ? 'Total nuevo' : 'Total a pagar'}</span><b>{RD(total)}</b></div>
          <label>Forma de pago
            <select value={pago} onChange={(e) => { setPago(e.target.value); setErrorCobro(''); }}>
              <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option>
              <option value="transferencia">Transferencia</option><option value="credito" disabled={!cliente}>Crédito{!cliente ? ' (elige un cliente)' : ''}</option>
            </select>
          </label>
          {editando && <EdicionResumen editando={editando} total={total} pago={pago} turnoCerrado={turnoCerrado} />}
          {editando && <label>Motivo del cambio<input id="cobro-motivo" value={motivo} placeholder="Ej.: el cliente devolvió un producto"
            onChange={(e) => { setMotivo(e.target.value); setErrorCobro(''); }} /></label>}
          {!editando && pago === 'efectivo' && <>
            <label>Recibido<input id="cobro-recibido" className="cobro-monto" type="number" min="0" step="0.01" inputMode="decimal"
              value={recibido} placeholder={String(total)} onChange={(e) => { setRecibido(e.target.value); setErrorCobro(''); }} /></label>
            {recibido !== '' && (Number(recibido) >= total
              ? <div className="cobro-resultado ok">Devuelta: <b>{RD(Number(recibido) - total)}</b></div>
              : <div className="cobro-resultado error">Faltan: <b>{RD(total - Number(recibido))}</b></div>)}
          </>}
          {!editando && pago === 'credito' && <>
            <label>Abono inicial (opcional)<input id="cobro-abono" className="cobro-monto" type="number" min="0" step="0.01" inputMode="decimal"
              value={abono.monto} placeholder="0" onChange={(e) => { setAbono({ ...abono, monto: e.target.value }); setErrorCobro(''); }} /></label>
            <label>Abona con<select value={abono.tipo_pago} onChange={(e) => setAbono({ ...abono, tipo_pago: e.target.value })}>
              <option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option>
            </select></label>
            <div className="cobro-resultado">Queda pendiente: <b>{RD(Math.max(total - Number(abono.monto || 0), 0))}</b></div>
            {gruposCredito.length > 1 && <div className="cobro-sin-exist" style={{ background: '#eef3fb', color: '#1f3f6b' }}>
              <b>Se crearán {gruposCredito.length} facturas a crédito, una por categoría</b>
              <ul>{gruposCredito.map((g) => <li key={g.id}>{g.nombre}: {RD(subtotal > 0 ? g.base - descuento * g.base / subtotal : g.base)}</li>)}</ul>
              {Number(abono.monto) > 0 && <small>El abono inicial se reparte entre ellas según el monto de cada una.</small>}
            </div>}
            {excedeCredito && <span className="etiqueta alerta">Supera el límite de crédito de {RD(clienteSel.limite_credito)}</span>}
          </>}
          {!!sinStock.length && <div className="cobro-sin-exist">
            <b>{sinStock.length === 1 ? 'Un producto no tiene' : `${sinStock.length} productos no tienen`} existencia suficiente</b>
            <ul>{sinStock.map((x) => <li key={x.id}>{x.nombre}: hay {x.existencia}, vendes {x.cantidad}</li>)}</ul>
            {sinExistBloqueada
              ? <small>{modoSinExist === 'bloquear'
                  ? 'No se permite vender sin existencia. Ajusta el inventario o registra la compra primero.'
                  : 'Solo una administradora puede facturar esta venta. Guárdala en espera (F9).'}</small>
              : <label className="check"><input type="checkbox" checked={confirmaSinExist} onChange={(e) => { setConfirmaSinExist(e.target.checked); setErrorCobro(''); }} />
                  Vender de todos modos (queda registrado quién lo vendió)</label>}
          </div>}
          {errorCobro && <div className="error">{errorCobro}</div>}
          <div className="fila cobro-botones">
            <button type="button" className="sec" onClick={() => dlgCobro.current.close()}>Cerrar<kbd className="tecla">Esc</kbd></button>
            <button type="submit" disabled={guardando || faltaEfectivo || sinExistBloqueada}>{guardando ? (editando ? 'Guardando…' : 'Facturando…') : <>{editando ? 'Guardar cambios' : 'Facturar'}<kbd className="tecla">Enter</kbd></>}</button>
          </div>
        </form>
      </dialog>

      <dialog ref={dlgPend} className="ancho">
        <div style={{ display: 'grid', gap: 10 }}>
          <div className="fila" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>Pendientes</h2>
            <button className="mini sec" style={{ flex: 0 }} onClick={() => dlgPend.current.close()}>Cerrar</button>
          </div>
          <small>Cotizaciones y ventas guardadas. No afectan el inventario hasta que se cobran.</small>
          {error && <div className="error">{error}</div>}
          <div className="tabla" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
            <table>
              <thead><tr><th>No.</th><th>Fecha</th><th>Cliente</th><th>Productos</th><th className="num">Total</th><th></th></tr></thead>
              <tbody>{pendientes.map((pd) => (
                <tr key={pd.id}>
                  <td><span className={'etiqueta' + (pd.tipo === 'espera' ? ' aviso' : '')}>{pd.tipo === 'cotizacion' ? 'Cotización' : 'En espera'}</span><br /><small>{numPend(pd)}</small></td>
                  <td><small>{new Date(pd.actualizada).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })}<br />{pd.perfiles?.nombre}</small></td>
                  <td>{pd.clientes?.nombre || 'Consumidor final'}</td>
                  <td><small>{pd.items.map((it) => `${Number(it.cantidad)} ${it.nombre}`).join(', ')}</small></td>
                  <td className="num">{RD(pd.total)}</td>
                  <td>{descartando === pd.id
                    ? <div style={{ display: 'grid', gap: 4 }}><small>¿Descartar?</small>
                        <button className="mini peligro" onClick={() => descartar(pd)}>Sí</button>
                        <button className="mini sec" onClick={() => setDescartando(null)}>No</button></div>
                    : <div style={{ display: 'grid', gap: 4 }}>
                        <button className="mini" onClick={() => retomar(pd)}>{pd.tipo === 'cotizacion' ? 'Facturar' : 'Retomar'}</button>
                        {pd.tipo === 'cotizacion' && <button className="mini sec" onClick={() => accion(() => compartirCotizacion(pd.id))}>Compartir</button>}
                        {pd.tipo === 'cotizacion' && <button className="mini sec" onClick={() => accion(() => descargarCotizacion(pd.id))}>PDF</button>}
                        <button className="mini sec" onClick={() => setDescartando(pd.id)}>Descartar</button>
                      </div>}</td>
                </tr>))}
                {!pendientes.length && <tr><td colSpan="6">No hay cotizaciones ni ventas guardadas.</td></tr>}</tbody>
            </table>
          </div>
        </div>
      </dialog>
    </div>
  );
}

// Qué pasa con el dinero al editar: diferencia con el total anterior.
function EdicionResumen({ editando, total, pago, turnoCerrado }) {
  const dif = Math.round((total - editando.total) * 100) / 100;
  const contadoAntes = editando.pago !== 'credito', contadoAhora = pago !== 'credito';
  let texto;
  if (contadoAntes && contadoAhora) {
    texto = dif < 0 ? <>Devuélvele al cliente <b>{RD(-dif)}</b>.</> : dif > 0 ? <>Cobra al cliente <b>{RD(dif)}</b> más.</> : <>El total no cambia.</>;
  } else if (!contadoAntes && !contadoAhora) {
    texto = dif < 0 ? <>La deuda del cliente baja <b>{RD(-dif)}</b>.</> : dif > 0 ? <>La deuda del cliente sube <b>{RD(dif)}</b>.</> : <>La deuda del cliente no cambia.</>;
    if (editando.abonado > 0) texto = <>{texto} Ya abonó {RD(editando.abonado)}; queda pendiente <b>{RD(Math.max(total - editando.abonado, 0))}</b>.</>;
  } else if (contadoAntes) {
    texto = <>Pasa de contado a crédito: devuélvele al cliente los <b>{RD(editando.total)}</b> que pagó; quedará debiendo <b>{RD(total)}</b>.</>;
  } else {
    texto = <>Pasa de crédito a contado: sale de la deuda del cliente y cobra <b>{RD(total)}</b> ahora.</>;
  }
  return (
    <div className="cobro-sin-exist" style={{ background: '#eef3fb', color: '#1f3f6b' }}>
      <span>{texto}</span>
      <small>El inventario, los reportes por socia y categoría{pago === 'credito' || editando.pago === 'credito' ? ', el saldo del cliente' : ''} y el cuadre de caja se ajustan solos.</small>
      {turnoCerrado && <small><b>Esta factura está en el cuadre #{turnoCerrado.numero}, que ya se cerró;</b> ese cuadre no cambia. Si hoy devuelves o cobras dinero, regístralo como salida o entrada en el cuadre de hoy.</small>}
    </div>
  );
}
