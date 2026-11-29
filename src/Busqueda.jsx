import { useRef } from 'react';

/** Casilla de búsqueda con una ✕ para borrar lo escrito de una vez. */
export default function Busqueda({ value, onChange, className = '', style, ...props }) {
  const ref = useRef();
  return (
    <span className={'busqueda ' + className} style={style}>
      <input ref={ref} type="search" value={value} onChange={(e) => onChange(e.target.value)} {...props} />
      {!!value && (
        <button type="button" className="borrar-busqueda" aria-label="Borrar búsqueda" title="Borrar"
          onClick={() => { onChange(''); ref.current.focus(); }}>✕</button>
      )}
    </span>
  );
}
