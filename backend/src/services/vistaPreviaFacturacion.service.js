import { puede } from "../utils/permisos.js";
import { esEntregaFacturable } from "./facturacionElegibilidad.service.js";

const campos = s => Object.fromEntries(s.split(" ").map(k => [k, true]));
const persona = { select: campos("nombres apellidos") };
const select = {
  ...campos("id legacyMongoId pedidoId clienteId pedidoCodigo clienteNombre estado metodoPago fechaEntregaReal updatedAt fechaProgramada subtotal descuento total"),
  cliente: { select: campos("nombre documento") },
  pedido: { select: { empleado: persona, facturas: { select: campos("estado fechaReversion entregaId"), orderBy: [{ createdAt: "desc" }, { consecutivo: "desc" }] } } },
  repartidor: persona, empacador: persona,
  items: { select: campos("id nombre presentacionNombre tipoVenta unidad cantidadSolicitada cantidadReal pesoReal precioUnitario subtotal"), orderBy: { orden: "asc" } },
  cartera: { select: {
    ...campos("id estado metodoPagoOriginal entregaId pedidoId clienteId valorOriginal totalAbonado saldoPendiente"),
    pagos: { where: { estado: "Activo" }, select: {
      ...campos("estado carteraId entregaId pedidoId cajaId valor metodoPago movimientoCajaId"),
      movimientoCaja: { select: campos("id estado tipo origen carteraId cajaId pedidoId entregaId metodoPago valor afectaEfectivo") },
    } },
  } },
};
function personal(p) { return p ? { nombres: p.nombres, apellidos: p.apellidos } : null; }
function salida(e) {
  return {
    _id: e.legacyMongoId || e.id,
    pedidoCodigo: e.pedidoCodigo, clienteNombre: e.clienteNombre,
    cliente: e.cliente ? { nombre: e.cliente.nombre, documento: e.cliente.documento } : null,
    pedido: { empleado: personal(e.pedido?.empleado) },
    repartidor: personal(e.repartidor), empacador: personal(e.empacador),
    estado: e.estado, metodoPago: e.metodoPago,
    fechaEntregaReal: e.fechaEntregaReal, updatedAt: e.updatedAt, fechaProgramada: e.fechaProgramada,
    subtotal: Number(e.subtotal), descuento: Number(e.descuento), total: Number(e.total),
    items: e.items.map(i => ({ _id: i.id, nombre: i.nombre, presentacionNombre: i.presentacionNombre,
      tipoVenta: i.tipoVenta, unidad: i.unidad, cantidadSolicitada: i.cantidadSolicitada,
      cantidadReal: i.cantidadReal == null ? null : Number(i.cantidadReal), pesoReal: i.pesoReal == null ? null : Number(i.pesoReal),
      precioUnitario: Number(i.precioUnitario), subtotal: Number(i.subtotal) })),
  };
}
export function crearVistaPreviaFacturacion(db) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!req.usuario) return res.status(401).json({ mensaje: "No autenticado." });
    if (!puede(req.usuario, "facturacion", "ver")) return res.status(403).json({ mensaje: "No tienes permiso para esta consulta." });
    const id = req.params?.id;
    const where = typeof id !== "string" ? null : /^[a-f0-9]{24}$/i.test(id) ? { legacyMongoId: id } : /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id) ? { id } : null;
    if (!where) return res.status(400).json({ mensaje: "Identificador invalido." });
    try {
      const e = await db.entrega.findUnique({ where, select });
      if (!esEntregaFacturable(e)) return res.status(404).json({ mensaje: "Entrega facturable no disponible." });
      return res.json(salida(e));
    } catch (error) {
      console.error("Vista previa de facturacion", error?.code || "ERROR");
      return res.status(500).json({ mensaje: "No fue posible consultar la entrega facturable." });
    }
  };
}