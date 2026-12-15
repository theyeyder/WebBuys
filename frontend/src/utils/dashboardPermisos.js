import { tienePermisoUsuario } from "./permisosUsuario.js";

// El orden corresponde a los once resultados que consume Dashboard.jsx.
export const CONSULTAS_DASHBOARD = Object.freeze([
  "pedidos", "clientes", "productos", "categorias", "entregas",
  "caja", "caja", "cartera", "cartera", "facturacion", "rutas",
]);

export function planConsultasDashboard(usuario) {
  const acceso = tienePermisoUsuario(usuario, "dashboard", "ver");
  return CONSULTAS_DASHBOARD.map(modulo => acceso &&
    (modulo === "rutas" ? usuario?.rol === "Administrador" :
      tienePermisoUsuario(usuario, modulo, "ver")));
}

export async function consultarDashboard(usuario, servicios) {
  if (servicios.length !== CONSULTAS_DASHBOARD.length) {
    throw new Error("Inventario de consultas del Dashboard incorrecto.");
  }
  const plan = planConsultasDashboard(usuario);
  return Promise.all(servicios.map(async (servicio, i) => {
    if (!plan[i]) return { status: "omitida" };
    try {
      return { status: "fulfilled", value: await servicio() };
    } catch (reason) {
      return { status: "rejected", reason };
    }
  }));
}

export function disponibilidadDashboard(usuario, estados = []) {
  const plan = planConsultasDashboard(usuario);
  const ok = i => plan[i] && estados[i] === "fulfilled";
  const pedidos = ok(0), clientes = ok(1), productos = ok(2),
    categorias = ok(3), entregas = ok(4), caja = ok(5),
    movimientosCaja = ok(6), cartera = ok(7) && ok(8),
    facturacion = ok(9), rutas = ok(10) && clientes && pedidos && entregas;
  const ventas = entregas && caja;
  const stock = productos && tienePermisoUsuario(usuario, "inventario", "ver");
  return {
    pedidos, clientes, productos, categorias, entregas, caja, movimientosCaja,
    cartera, facturacion, rutas, ventas, stock,
    alertaCaja: caja && entregas,
    alertas: pedidos || entregas || cartera || facturacion || stock || (caja && entregas),
    metricas: ventas || entregas || cartera || caja,
    catalogos: productos || categorias || clientes,
    paneles: pedidos || entregas || cartera || caja || productos || categorias || clientes,
    alguno: plan.some((permitida, i) => permitida && estados[i] === "fulfilled"),
    error: plan.some((permitida, i) => permitida && estados[i] === "rejected"),
  };
}
