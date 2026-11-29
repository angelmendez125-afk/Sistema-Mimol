import { useState } from 'react';
import { supabase } from '../supabase.js';

export default function Login() {
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  async function entrar(e) {
    e.preventDefault();
    setCargando(true); setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: correo, password: clave });
    if (error) setError('Correo o contraseña incorrectos.');
    setCargando(false);
  }

  return (
    <div className="centro">
      <form className="tarjeta" onSubmit={entrar} style={{ width: 'min(380px, 100%)', display: 'grid', gap: 12 }}>
        <img src={import.meta.env.BASE_URL + "logo-marca.jpg"} alt="Mimol" style={{ width: '100%' }} />
        <label>Correo<input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} required autoComplete="username" /></label>
        <label>Contraseña<input type="password" value={clave} onChange={(e) => setClave(e.target.value)} required autoComplete="current-password" /></label>
        {error && <div className="error">{error}</div>}
        <button disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
