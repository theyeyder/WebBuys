import api from "./api.js";

async function consultar(ruta) {
  const { data } = await api.get(`/auxiliares${ruta}`);
  return data;
}
export const listarClientesPedido = () => consultar("/pedidos/clientes");
export const listarProductosPedido = () => consultar("/pedidos/productos");
export const listarPersonalPedido = () => consultar("/pedidos/personal");
export const listarPersonalEntrega = () => consultar("/entregas/personal");
export const listarZonasCliente = () => consultar("/clientes/zonas");
export const listarCategoriasProducto = () => consultar("/productos/categorias");
export const obtenerComprobanteCaja = id => consultar(`/caja/movimientos/${encodeURIComponent(id)}/comprobante`);
export const obtenerFacturaCaja = id => consultar(`/caja/movimientos/${encodeURIComponent(id)}/factura`);
export const obtenerEntregaCartera = id => consultar(`/cartera/cuentas/${encodeURIComponent(id)}/entrega`);
export const obtenerEmpresaCartera = () => consultar("/cartera/empresa");
export const obtenerVistaPreviaFacturacion = id => consultar(`/facturacion/entregas/${encodeURIComponent(id)}`);
