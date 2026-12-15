import axios from "axios";

import {
  notificarCambioDatos,
} from "../utils/dataSync.js";

// HashRouter: la ruta de React no se envia al servidor de hosting.
// Mantener el reinicio de la aplicacion al cerrar o expirar una sesion.
export function redirigirAlLogin() {
  const mismaPagina = window.location.pathname === "/" &&
    window.location.search === "";

  // Evitar un ciclo de recargas si una peticion falla en la pantalla de login.
  if (mismaPagina && window.location.hash === "#/login") return;

  window.location.replace("/#/login");
  // Un cambio de fragmento no recarga el documento por si solo.
  // Reiniciar tambien el estado de React y los datos en memoria.
  if (mismaPagina) window.location.reload();
}

const api = axios.create({
  baseURL:
    import.meta.env.VITE_API_URL ||
    "http://127.0.0.1:5000/api",
  timeout: 10000,
});

/* ===========================
   TOKEN JWT
=========================== */

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

/* ===========================
   RESPUESTAS
=========================== */

api.interceptors.response.use(
  (response) => {
    const metodo =
      String(
        response?.config?.method ||
        ""
      ).toLowerCase();

    if (
      [
        "post",
        "put",
        "patch",
        "delete",
      ].includes(
        metodo
      )
    ) {
      notificarCambioDatos({
        metodo,
        url:
          response?.config?.url ||
          "",
      });
    }

    return response;
  },

  (error) => {
    if (
      error.response?.status === 401 &&
      !error.config?.url?.includes("/auth/login")
    ) {
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      redirigirAlLogin();
    }

    return Promise.reject(error);
  }
);

export default api;