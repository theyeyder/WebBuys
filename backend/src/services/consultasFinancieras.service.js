import { puede } from "../utils/permisos.js";

const campos = s => Object.fromEntries(s.split(" ").map(k => [k, true]));
const ids = campos("id legacyMongoId");
const persona = campos("nombres apellidos");
const relacion = select => ({ select });
const items = select => ({ select, orderBy: { orden: "asc" } });
const comunes = campos("subtotal descuento total estado");
const pedido = { ...ids, ...comunes, ...campos("codigo clienteNombre clienteTelefono clienteDireccion clienteCiudad zonaDespachoNombre rutaNombre rutaDiasAtencion"), empleado: relacion(persona), items: items(campos("codigoProducto nombre marca presentacionNombre cantidad precioAplicado subtotal")) };
const entregaBase = { ...ids, ...campos("pedidoId pedidoCodigo clienteNombre clienteTelefono clienteDireccion clienteCiudad zonaDespachoNombre rutaNombre rutaDiasAtencion fechaProgramada estado metodoPago total observaciones motivoCancelacion fechaConfirmacion fechaEntregaReal"), repartidor: relacion(persona), empacador: relacion(persona) };
const entregaItems = campos("codigoProducto nombre presentacionNombre tipoVenta unidad cantidadSolicitada cantidadReal pesoReal");
const entrega = valores => ({ ...entregaBase, ...(valores ? campos("subtotal descuento") : {}), items: items({ ...entregaItems, ...(valores ? campos("precioUnitario subtotal") : {}) }) });
const factura = { ...ids, ...comunes, ...campos("codigo pedidoCodigo clienteNombre clienteDocumento clienteTelefono empleadoNombre repartidorNombre empacadorNombre iva metodoPago motivoAnulacion fechaAnulacion createdAt observaciones"), items: items(campos("nombre presentacionNombre unidad tipoVenta cantidadSolicitada pesoReal cantidad precioAplicado subtotal")) };
const empresa = campos("razonSocial nombreComercial nit");
const numericos = new Set("subtotal descuento total iva precioAplicado precioUnitario cantidad cantidadReal cantidadSolicitada pesoReal".split(" "));
function proyectar(row, select) {
  if (row == null) return null;
  const out = {};
  for (const [k, regla] of Object.entries(select)) {
    if (regla === true) out[k] = numericos.has(k) && row[k] != null ? Number(row[k]) : row[k];
    else out[k] = Array.isArray(row[k]) ? row[k].map(x => proyectar(x, regla.select)) : proyectar(row[k], regla.select);
  }
  if (row.id && select.id) { out._id = row.legacyMongoId || row.id; out.id = out._id; out.postgresId = row.id; }
  delete out.legacyMongoId;
  delete out.pedidoId;
  return out;
}
function identificador(id) {
  if (typeof id !== "string") return null;
  if (/^[a-f0-9]{24}$/i.test(id)) return { legacyMongoId: id };
  if (/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) return { id };
  return null;
}
const rutas = {
  "/caja/movimientos/:id/comprobante": { modulo: "caja", accion: "imprimir", id: true, async consultar(db, where) {
    const m = await db.movimientoCaja.findUnique({ where, select: { entrega: relacion(entrega(true)), pedido: relacion(pedido) } });
    if (m?.entrega) return m.entrega.estado === "Entregado" ? { tipo: "entrega", documento: proyectar(m.entrega, entrega(true)) } : null;
    return m?.pedido ? { tipo: "pedido", documento: proyectar(m.pedido, pedido) } : null;
  } },
  "/caja/movimientos/:id/factura": { modulo: "caja", accion: "imprimir", id: true, async consultar(db, where) {
    const m = await db.movimientoCaja.findUnique({ where, select: { factura: relacion(factura) } });
    return proyectar(m?.factura, factura);
  } },
  "/cartera/cuentas/:id/entrega": { modulo: "cartera", accion: "imprimir", id: true, async consultar(db, where, usuario) {
    const select = entrega(usuario.rol === "Administrador");
    const c = await db.cartera.findUnique({ where, select: { estado: true, pedidoId: true, entrega: relacion(select) } });
    if (!c || c.estado === "Revertida" || !c.entrega || c.entrega.estado !== "Entregado" || c.pedidoId !== c.entrega.pedidoId) return null;
    return proyectar(c.entrega, select);
  } },
  "/cartera/empresa": { modulo: "cartera", async consultar(db) {
    return proyectar(await db.configuracion.findUnique({ where: { clave: "principal" }, select: empresa }), empresa) || {};
  } },
  "/caja/logo": { modulo: "caja", accion: "imprimir", async consultar(db) {
    const c = await db.configuracion.findUnique({ where: { clave: "principal" }, select: { logo: true } });
    const logo = typeof c?.logo === "string" && /^\/uploads\/[a-zA-Z0-9_.-]+\.(png|jpe?g|webp)$/i.test(c.logo) ? c.logo : "";
    return { logo };
  } },
};
export const RUTAS_FINANCIERAS = Object.freeze(Object.keys(rutas));
export function crearConsultaFinanciera(ruta, db) {
  if (!Object.hasOwn(rutas, ruta)) throw new Error("Ruta financiera desconocida.");
  const regla = rutas[ruta];
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!req.usuario) return res.status(401).json({ mensaje: "No autenticado." });
    if (!puede(req.usuario, regla.modulo, "ver") || (regla.accion && !puede(req.usuario, regla.modulo, regla.accion))) return res.status(403).json({ mensaje: "No tienes permiso para esta consulta." });
    const where = regla.id ? identificador(req.params?.id) : null;
    if (regla.id && !where) return res.status(400).json({ mensaje: "Identificador invalido." });
    try {
      const resultado = await regla.consultar(db, where, req.usuario);
      if (resultado == null) return res.status(404).json({ mensaje: "No existe un documento vinculado disponible." });
      return res.json(resultado);
    } catch (e) {
      console.error("Consulta financiera", ruta, e?.code || "ERROR");
      return res.status(500).json({ mensaje: "No fue posible consultar el documento." });
    }
  };
}