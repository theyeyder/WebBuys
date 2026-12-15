import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/global.css';
import './styles/login.css';
import './styles/layout.css';
import './styles/dashboard.css';
import "./styles/toast.css";
import "./styles/responsive.css";

// Normalizar enlaces de BrowserRouter antes de montar HashRouter.
// Asi la ruta del modulo nunca queda antes del # en la URL.
function normalizarRutaInicial() {
  const { pathname, search, hash } = window.location;
  let ruta;

  if (hash.startsWith("#/")) {
    // Si ya existe una ruta hash, esta es la ruta activa de React.
    ruta = hash.slice(1);
    if (search) {
      const indiceAncla = ruta.indexOf("#");
      const ancla = indiceAncla < 0 ? "" : ruta.slice(indiceAncla);
      const sinAncla = indiceAncla < 0 ? ruta : ruta.slice(0, indiceAncla);
      const indiceConsulta = sinAncla.indexOf("?");
      const modulo = indiceConsulta < 0 ? sinAncla : sinAncla.slice(0, indiceConsulta);
      const consulta = indiceConsulta < 0 ? "" : sinAncla.slice(indiceConsulta + 1);
      if (!consulta) {
        ruta = modulo + search + ancla;
      } else {
        // Mantener los parametros de la ruta activa; recuperar los externos
        // solo cuando no existen ya en ella.
        const parametros = new URLSearchParams(consulta);
        const clavesActivas = new Set(parametros.keys());
        for (const [clave, valor] of new URLSearchParams(search)) {
          if (!clavesActivas.has(clave)) parametros.append(clave, valor);
        }
        ruta = modulo + "?" + parametros.toString() + ancla;
      }
    }
  } else {
    // Convertir enlaces antiguos que el servidor local haya podido servir.
    ruta = pathname + search + hash;
  }

  const destino = "/#" + ruta;
  if (pathname + search + hash !== destino) {
    window.history.replaceState(window.history.state, "", destino);
  }
}

normalizarRutaInicial();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
