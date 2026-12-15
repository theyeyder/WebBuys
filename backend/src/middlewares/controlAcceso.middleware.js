import { puede } from "../utils/permisos.js";

// Las reglas describen las operaciones reales del router, no palabras en IDs.
const crud = [
  ["POST", "/", "crear"],
  ["PUT", "/:id", "editar"],
  ["DELETE", "/:id", "eliminar"],
];
const crudEstado = [...crud, ["PATCH", "/:id/estado", "cambiarEstado"]];
export const REGLAS_ESCRITURA = {
  clientes: crud,
  categorias: crudEstado,
  productos: crudEstado,
  pedidos: crudEstado,
  empleados: crudEstado,
  rutas: crudEstado,
  zonas_despacho: crudEstado,
  inventario: [
    ["POST", "/entrada", "registrarMovimientos"],
    ["POST", "/salida", "registrarMovimientos"],
    ["POST", "/ajuste", "registrarMovimientos"],
    ["POST", "/cierres/:anio/:mes/cerrar", "cambiarEstado"],
  ],
  entregas: [
    ["PUT", "/:id/preparacion", "editar"],
    ["PATCH", "/:id/metodo-pago", "registrarMovimientos"],
    ["PATCH", "/:id/reabrir-preparacion", "cambiarEstado"],
    ["PATCH", "/:id/confirmar", "editar"],
    ["PATCH", "/:id/estado", "cambiarEstado"],
    ["PATCH", "/:id/revertir", "anular"],
  ],
  facturacion: [...crud,
    ["PATCH", "/:id/anular", "anular"],
    ["PATCH", "/:id/revertir", "anular"],
  ],
  caja: [
    ["POST", "/movimientos", "registrarMovimientos"],
    ["POST", "/abrir", "cambiarEstado"],
    ["POST", "/cerrar", "cambiarEstado"],
    ["POST", "/historial/:id/revertir", "anular"],
  ],
  cartera: [
    ["PUT", "/:id", "editar"],
    ["POST", "/:id/pagos", "registrarMovimientos"],
    ["POST", "/:id/pagos/:pagoId/revertir", "anular"],
  ],
  usuarios: [
    ["POST", "/", "crear"],
    ["PUT", "/:id", "editar"],
    ["PATCH", "/:id/reset-password", "editar"],
    ["PATCH", "/:id/cambiar-password", "editar"],
    ["PATCH", "/:id/estado", "cambiarEstado"],
  ],
  empresa: [
    ["PUT", "/", "editar"],
    ["POST", "/logo", "crear"],
    ["DELETE", "/logo", "eliminar"],
  ],
  preferencias: [["PUT", "/", "editar"]],
  numeracion: [],
  auditoria: [],
  dashboard: [],
};

function patronRuta(ruta) {
  if (ruta === "/") return /^\/$/;
  const partes = ruta.split("/").map((s) => s.startsWith(":")
    ? "[^/]+"
    : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp("^" + partes.join("/") + "/?$", "i");
}

const reglas = new Map(Object.entries(REGLAS_ESCRITURA).map(([modulo, filas]) => [
  modulo, filas.map(([metodo, ruta, accion]) => ({ metodo, patron: patronRuta(ruta), accion }))
]));

export function controlarAccesoModulo(modulo) {
  return (req, res, next) => {
    if (!req.usuario) return res.status(401).json({ mensaje: "No autenticado." });
    if (req.usuario.rol === "Administrador") return next();
    const metodo = String(req.method || "").toUpperCase();
    if (metodo === "OPTIONS") return next();
    const accion = metodo === "GET" || metodo === "HEAD"
      ? "ver"
      : reglas.get(modulo)?.find((r) => r.metodo === metodo && r.patron.test(req.path || ""))?.accion;
    if (!accion || !puede(req.usuario, modulo, accion)) {
      return res.status(403).json({ mensaje: "No tienes permiso para realizar esta accion.", modulo, accion: accion || "noAutorizada" });
    }
    if ((metodo === "GET" || metodo === "HEAD") && modulo === "inventario" &&
        /^\/cierres\/[^/]+\/[^/]+\/excel\/?$/i.test(req.path || "") && !puede(req.usuario, modulo, "imprimir")) {
      return res.status(403).json({ mensaje: "No tienes permiso para exportar inventario.", modulo, accion: "imprimir" });
    }
    return next();
  };
}