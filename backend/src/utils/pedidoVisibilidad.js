import { puede } from "./permisos.js";
export const puedeVerValoresPedido = usuario => puede(usuario, "pedidos", "ver") && puede(usuario, "pedidos", "descontar");
const sin = (obj, claves) => obj == null ? obj : Object.fromEntries(Object.entries(obj).filter(([k]) => !claves.includes(k)));
export function pedidoVisible(pedido, usuario) {
  if (!pedido || puedeVerValoresPedido(usuario)) return pedido;
  const salida = sin(pedido, ["subtotal", "descuento", "total"]);
  salida.items = (pedido.items || []).map(i => ({
    ...sin(i, ["precioNormal", "precioAplicado", "subtotal", "aplicoPrecioCantidad", "reglaAplicadaDesde"]),
    producto: sin(i.producto, ["precioVenta"]), presentacion: sin(i.presentacion, ["precioVenta"]),
  }));
  return salida;
}
export function catalogoProductoVisible(p, usuario) {
  if (puedeVerValoresPedido(usuario)) return p;
  return { ...sin(p, ["precioVenta", "reglasPrecio"]), presentacionesAdicionales: (p.presentacionesAdicionales || []).map(x => sin(x, ["precioVenta", "reglasPrecio"])) };
}
// No comparar valores enviados con un descuento oculto: evita un oraculo de adivinacion.
export function descuentoSinPermiso(body, actual) {
  if (Object.hasOwn(body, "descuento") && (actual || Number(body.descuento) !== 0)) {
    const error = new Error("No tienes autorizacion para enviar o modificar descuentos."); error.status = 403; throw error;
  }
  return actual ? Number(actual.descuento) : 0;
}
