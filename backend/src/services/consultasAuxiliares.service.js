import { puedeVerValoresPedido, catalogoProductoVisible } from "../utils/pedidoVisibilidad.js";
import { puede } from "../utils/permisos.js";

// Selects fijos: no se aceptan campos, filtros ni modulos enviados por el cliente.
const ids = { id: true, legacyMongoId: true };
const etiqueta = { ...ids, nombre: true, estado: true };
const reglas = { select: { desde: true, precio: true }, orderBy: [{ orden: "asc" }, { desde: "asc" }] };
const venta = { ...etiqueta, tipoVenta: true, unidad: true, precioVenta: true, reglasPrecio: reglas };
const id = (r) => r.legacyMongoId || r.id;
const base = (r) => ({ _id: id(r), id: id(r) });
const nombre = (r) => r ? { ...base(r), nombre: r.nombre, estado: r.estado } : null;
const precio = (r) => ({
  ...nombre(r), tipoVenta: r.tipoVenta, unidad: r.unidad,
  precioVenta: Number(r.precioVenta),
  reglasPrecio: (r.reglasPrecio || []).map(x => ({ desde: Number(x.desde), precio: Number(x.precio) })),
});
const personal = {
  modelo: "empleado",
  args: { where: { estado: "Activo" }, select: { ...ids, codigo: true, nombres: true, apellidos: true, cargo: true, estado: true }, orderBy: [{ nombres: "asc" }, { apellidos: "asc" }] },
  salida: r => ({ ...base(r), codigo: r.codigo, nombres: r.nombres, apellidos: r.apellidos, nombreCompleto: [r.nombres, r.apellidos].filter(Boolean).join(" ").trim(), cargo: r.cargo, estado: r.estado }),
};
const listaEtiquetas = (modelo) => ({ modelo, args: { select: etiqueta, orderBy: [{ nombre: "asc" }] }, salida: nombre });
const consultas = {
  "/pedidos/clientes": {
    modulo: "pedidos", modelo: "cliente",
    args: { where: { estado: true }, select: { ...etiqueta, codigo: true, razonSocial: true, telefono: true, direccion: true, ciudad: true, tipoCliente: true, zonaDespacho: { select: etiqueta } }, orderBy: [{ nombre: "asc" }] },
    salida: r => ({ ...nombre(r), codigo: r.codigo, razonSocial: r.razonSocial, telefono: r.telefono, direccion: r.direccion, ciudad: r.ciudad, tipoCliente: r.tipoCliente, zonaDespacho: nombre(r.zonaDespacho) }),
  },
  "/pedidos/productos": {
    modulo: "pedidos", modelo: "producto",
    args: { where: { estado: { not: "Inactivo" } }, select: { ...venta, codigo: true, marca: true, descripcion: true, categoria: { select: etiqueta }, presentaciones: { select: venta, orderBy: [{ orden: "asc" }] } }, orderBy: [{ nombre: "asc" }] },
    salida: r => ({ ...precio(r), codigo: r.codigo, marca: r.marca, descripcion: r.descripcion, categoria: nombre(r.categoria), presentacionesAdicionales: (r.presentaciones || []).map(precio) }),
  },
  "/pedidos/personal": { ...personal, modulo: "pedidos" },
  "/entregas/personal": { ...personal, modulo: "entregas" },
  "/clientes/zonas": { ...listaEtiquetas("zonaDespacho"), modulo: "clientes" },
  "/productos/categorias": { ...listaEtiquetas("categoria"), modulo: "productos" },
};
export const RUTAS_AUXILIARES = Object.freeze(Object.keys(consultas));

export function crearConsultaAuxiliar(ruta, prisma) {
  if (!Object.hasOwn(consultas, ruta)) throw new Error("Consulta auxiliar no registrada.");
  const { modulo, modelo, args, salida } = consultas[ruta];
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!req.usuario) return res.status(401).json({ mensaje: "No autenticado." });
    if (!puede(req.usuario, modulo, "ver")) return res.status(403).json({ mensaje: "No tienes permiso para esta consulta.", modulo, accion: "ver" });
    try {
      const restringido = ruta === "/pedidos/productos" && !puedeVerValoresPedido(req.usuario);
      let consulta = args;
      if (restringido) {
        const { precioVenta, reglasPrecio, presentaciones, ...producto } = args.select;
        const { precioVenta: pv, reglasPrecio: rp, ...presentacion } = presentaciones.select;
        consulta = { ...args, select: { ...producto, presentaciones: { ...presentaciones, select: presentacion } } };
      }
      const filas = await prisma[modelo].findMany(consulta);
      return res.json(filas.map(r => restringido ? catalogoProductoVisible(salida(r), req.usuario) : salida(r)));
    } catch (error) {
      console.error("Error en consulta auxiliar", ruta, error?.code || "ERROR");
      return res.status(500).json({ mensaje: "No fue posible cargar la consulta auxiliar." });
    }
  };
}