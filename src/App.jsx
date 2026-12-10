import { useEffect, useRef, useState, createContext, useContext } from 'react';
import { NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { supabase } from './supabase.js';
import Login from './pages/Login.jsx';
import Caja from './pages/Caja.jsx';
import Productos from './pages/Productos.jsx';
import Compras from './pages/Compras.jsx';
import Clientes from './pages/Clientes.jsx';
import Ventas from './pages/Ventas.jsx';
import Reportes from './pages/Reportes.jsx';
import Ajustes from './pages/Ajustes.jsx';
import CuentasPorCobrar from './pages/CuentasPorCobrar.jsx';
import CuadreCaja from './pages/CuadreCaja.jsx';
import BarraEstado from './BarraEstado.jsx';
import CompartirListo from './CompartirListo.jsx';
import { ShoppingCart, Receipt, Users, Package, Truck, BarChart3, Settings, Menu, KeyRound, LogOut, HandCoins, Calculator } from 'lucide-react';

const Sesion = createContext(null);
export const useSesion = () => useContext(Sesion);

export default function App() {
  const [session, setSession] = useState(undefined);
  const [perfil, setPerfil] = useState(null);
  const [masAbierto, setMasAbierto] = useState(false);
  const dlgClave = useRef();
  const ubicacion = useLocation();
  useEffect(() => setMasAbierto(false), [ubicacion.pathname]);
  // Alto de la barra superior (fija), para que otros elementos fijos se acomoden debajo.
  const barra = useRef();
  useEffect(() => {
    const el = barra.current; if (!el || !window.ResizeObserver) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--alto-barra', el.offsetHeight + 'px'));
    ro.observe(el); return () => ro.disconnect();
  });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return setPerfil(null);
    supabase.from('perfiles').select('*').eq('id', session.user.id).single()
      .then(({ data }) => setPerfil(data));
  }, [session]);

  if (session === undefined) return <div className="centro">Cargando…</div>;
  if (!session) return <Login />;
  if (!perfil) return <div className="centro">Tu usuario no tiene perfil activo. Pide a una administradora que te dé acceso.</div>;

  const admin = perfil.rol === 'administradora';
  const principales = [['/', 'Caja', ShoppingCart], ['/ventas', 'Ventas', Receipt], ['/clientes', 'Clientes', Users], ['/productos', 'Inventario', Package]];
  const cobros = ['/cobros', 'Por cobrar', HandCoins];
  const cuadre = ['/cuadre', 'Cuadre de caja', Calculator, 'Cuadre'];
  const extras = [cobros, cuadre, ...(admin ? [['/compras', 'Compras', Truck], ['/reportes', 'Reportes', BarChart3], ['/ajustes', 'Ajustes', Settings]] : [])];
  const inicial = (perfil.nombre || '?').trim().charAt(0).toUpperCase();
  // En la computadora, Por cobrar y Cuadre van junto a Clientes; en el celular quedan en el menú Más.
  const links = [...principales.slice(0, 3), cobros, cuadre, ...principales.slice(3), ...extras.slice(2)];

  return (
    <Sesion.Provider value={{ session, perfil, admin }}>
      <header className="barra" ref={barra}>
        <img src={import.meta.env.BASE_URL + "logo-marca.jpg"} alt="Mimol" className="logo" />
        <nav>{links.map(([to, t, Icono, corto]) => <NavLink key={to} to={to} end title={t}><Icono size={18} strokeWidth={2} aria-hidden="true" />{corto || t}</NavLink>)}</nav>
        <div className="quien">
          <button type="button" className="usuario" onClick={() => dlgClave.current.showModal()} title="Mi cuenta: cambiar mi contraseña">
            <span className="avatar" aria-hidden="true">{inicial}</span>
            <span><b>{perfil.nombre}</b><small>{admin ? 'Administradora' : 'Cajera'}</small></span>
          </button>
          <button className="sec mini icono" onClick={() => supabase.auth.signOut()} title="Cierra esta sesión para que entre otra persona"><LogOut size={15} aria-hidden="true" />Cambiar usuario · Salir</button>
        </div>
      </header>
      {/* Menú flotante inferior (solo celular) */}
      <nav className="menu-movil">
        {principales.map(([to, t, Icono]) => (
          <NavLink key={to} to={to} end><Icono size={22} aria-hidden="true" />{t}</NavLink>
        ))}
        <button type="button" className={masAbierto ? 'active' : ''} onClick={() => setMasAbierto(!masAbierto)}>
          <Menu size={22} aria-hidden="true" />Más
        </button>
      </nav>
      {masAbierto && (
        <div className="menu-mas" onClick={() => setMasAbierto(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <div className="quien-movil"><span className="avatar" aria-hidden="true">{inicial}</span><span><b>{perfil.nombre}</b><small>{admin ? 'Administradora' : 'Cajera'}</small></span></div>
            {extras.map(([to, t, Icono]) => <NavLink key={to} to={to}><Icono size={18} aria-hidden="true" />{t}</NavLink>)}
            <button type="button" className="sec icono" onClick={() => { setMasAbierto(false); dlgClave.current.showModal(); }}><KeyRound size={16} aria-hidden="true" />Cambiar mi contraseña</button>
            <button type="button" className="sec icono" onClick={() => supabase.auth.signOut()}><LogOut size={16} aria-hidden="true" />Cambiar usuario · Salir</button>
          </div>
        </div>
      )}
      <dialog ref={dlgClave}><MiClave correo={session.user.email} onCerrar={() => dlgClave.current.close()} /></dialog>
      <main>
        <Routes>
          <Route path="/" element={<Caja />} />
          <Route path="/ventas" element={<Ventas />} />
          <Route path="/clientes" element={<Clientes />} />
          <Route path="/cobros" element={<CuentasPorCobrar />} />
          <Route path="/cuadre" element={<CuadreCaja />} />
          <Route path="/productos" element={<Productos />} />
          {admin && <Route path="/compras" element={<Compras />} />}
          {admin && <Route path="/reportes" element={<Reportes />} />}
          {admin && <Route path="/ajustes" element={<Ajustes />} />}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      <CompartirListo />
      <BarraEstado perfil={perfil} admin={admin} />
    </Sesion.Provider>
  );
}

/** Cualquier usuario cambia su propia contraseña (confirma primero la actual). */
function MiClave({ correo, onCerrar }) {
  const vacio = { actual: '', nueva: '', repetir: '' };
  const [f, setF] = useState(vacio);
  const [estado, setEstado] = useState({ error: '', ok: '', guardando: false });
  const cerrar = () => { setF(vacio); setEstado({ error: '', ok: '', guardando: false }); onCerrar(); };
  async function guardar(e) {
    e.preventDefault();
    if (f.nueva !== f.repetir) return setEstado({ error: 'La contraseña nueva no coincide en los dos campos.', ok: '' });
    if (f.nueva === f.actual) return setEstado({ error: 'La contraseña nueva debe ser distinta de la actual.', ok: '' });
    setEstado({ error: '', ok: '', guardando: true });
    const r1 = await supabase.auth.signInWithPassword({ email: correo, password: f.actual });
    if (r1.error) return setEstado({ error: 'La contraseña actual no es correcta.', ok: '' });
    const r2 = await supabase.auth.updateUser({ password: f.nueva });
    if (r2.error) return setEstado({ error: r2.error.message, ok: '' });
    setF(vacio); setEstado({ error: '', ok: 'Contraseña cambiada. Úsala la próxima vez que entres.' });
  }
  return (
    <form onSubmit={guardar} style={{ display: 'grid', gap: 10 }}>
      <h2>Cambiar mi contraseña</h2>
      <label>Contraseña actual<input type="password" required autoComplete="current-password" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} /></label>
      <label>Contraseña nueva<input type="password" required minLength="8" autoComplete="new-password" value={f.nueva} onChange={(e) => setF({ ...f, nueva: e.target.value })} placeholder="Mínimo 8 caracteres" /></label>
      <label>Repite la contraseña nueva<input type="password" required minLength="8" autoComplete="new-password" value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value })} /></label>
      {estado.error && <div className="error">{estado.error}</div>}
      {estado.ok && <div className="ok">{estado.ok}</div>}
      <div className="fila"><button type="button" className="sec" onClick={cerrar}>{estado.ok ? 'Cerrar' : 'Cancelar'}</button>
        {!estado.ok && <button disabled={estado.guardando}>{estado.guardando ? 'Guardando…' : 'Cambiar contraseña'}</button>}</div>
    </form>
  );
}
