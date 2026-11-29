import { useEffect, useState, createContext, useContext } from 'react';
import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { supabase } from './supabase.js';
import Login from './pages/Login.jsx';
import Caja from './pages/Caja.jsx';
import Productos from './pages/Productos.jsx';
import Compras from './pages/Compras.jsx';
import Clientes from './pages/Clientes.jsx';
import Ventas from './pages/Ventas.jsx';
import Reportes from './pages/Reportes.jsx';
import Ajustes from './pages/Ajustes.jsx';

const Sesion = createContext(null);
export const useSesion = () => useContext(Sesion);

export default function App() {
  const [session, setSession] = useState(undefined);
  const [perfil, setPerfil] = useState(null);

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
  const links = [
    ['/', 'Caja'], ['/ventas', 'Ventas'], ['/clientes', 'Clientes'], ['/productos', 'Inventario'],
    ...(admin ? [['/compras', 'Compras'], ['/reportes', 'Reportes'], ['/ajustes', 'Ajustes']] : []),
  ];

  return (
    <Sesion.Provider value={{ session, perfil, admin }}>
      <header className="barra">
        <img src={import.meta.env.BASE_URL + "logo-marca.jpg"} alt="Mimol" className="logo" />
        <nav>{links.map(([to, t]) => <NavLink key={to} to={to} end>{t}</NavLink>)}</nav>
        <button className="sec" onClick={() => supabase.auth.signOut()}>Salir</button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Caja />} />
          <Route path="/ventas" element={<Ventas />} />
          <Route path="/clientes" element={<Clientes />} />
          <Route path="/productos" element={<Productos />} />
          {admin && <Route path="/compras" element={<Compras />} />}
          {admin && <Route path="/reportes" element={<Reportes />} />}
          {admin && <Route path="/ajustes" element={<Ajustes />} />}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </Sesion.Provider>
  );
}
