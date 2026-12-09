import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { prisma } from "../config/postgresql.js";
import { construirPermisosEfectivos } from "../utils/permisos.js";

function serializarPerfil(perfil) {
  if (!perfil) return null;

  return {
    id: perfil.id,
    codigo: perfil.codigo,
    nombre: perfil.nombre,
    descripcion: perfil.descripcion,
    estado: perfil.estado,
    esSistema: perfil.esSistema,
  };
}

function perfilesUsuario(user) {
  const asignados = Array.isArray(user?.perfiles)
    ? user.perfiles
        .map((item) => serializarPerfil(item?.perfil))
        .filter(Boolean)
    : [];

  if (asignados.length > 0) return asignados;

  const legado = serializarPerfil(user?.perfil);
  return legado ? [legado] : [];
}

const incluirAccesos = {
  perfil: {
    include: { permisos: true },
  },
  perfiles: {
    include: {
      perfil: {
        include: { permisos: true },
      },
    },
    orderBy: { asignadoAt: "asc" },
  },
  permisosPersonalizados: true,
};

// Bloqueo temporal en memoria, por nombre de usuario normalizado.
// Se conserva entre solicitudes y recargas, no entre reinicios del proceso.
const LIMITE_FALLOS = 5;
const DURACION_MS = 5 * 60 * 1000;
const MAX_REGISTROS = 10000;
const intentos = new Map();

function limpiarIntentos(ahora) {
  for (const [clave, registro] of intentos) {
    if (!registro.enCurso && Math.max(registro.vence, registro.bloqueadoHasta) <= ahora) {
      intentos.delete(clave);
    }
  }
}
const limpieza = setInterval(() => limpiarIntentos(Date.now()), 60000);
limpieza.unref();

function responderBloqueo(res, registro) {
  const reintentarEn = Math.max(1, Math.ceil((registro.bloqueadoHasta - Date.now()) / 1000));
  res.set("Retry-After", String(reintentarEn));
  return res.status(429).json({
    codigo: "LOGIN_BLOQUEADO",
    message: "Acceso bloqueado temporalmente por intentos fallidos.",
    reintentarEn,
  });
}

function registrarFallo(res, registro, mensaje = "Usuario o contraseña incorrectos") {
  const ahora = Date.now();
  registro.fallos += 1;
  registro.vence = ahora + DURACION_MS;
  if (registro.fallos >= LIMITE_FALLOS) {
    registro.bloqueadoHasta = ahora + DURACION_MS;
    return responderBloqueo(res, registro);
  }
  return res.status(401).json({
    message: `${mensaje} Intentos restantes: ${LIMITE_FALLOS - registro.fallos}.`,
    intentosRestantes: LIMITE_FALLOS - registro.fallos,
  });
}

export async function estadoServidor(_req, res) {
  res.set("Cache-Control", "no-store");
  try {
    if (!process.env.JWT_SECRET) return res.status(503).json({ status: "NO_DISPONIBLE" });
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ status: "OK" });
  } catch {
    return res.status(503).json({ status: "NO_DISPONIBLE" });
  }
}

export async function login(req, res) {
  let registro = null;
  let clave = null;
  let adquirido = false;
  try {
    res.set("Cache-Control", "no-store");
    const { usuario, password } = req.body || {};

    if (typeof usuario !== "string" || !usuario.trim() || usuario.length > 256
        || typeof password !== "string" || !password || password.length > 4096) {
      return res.status(400).json({
        message: "Usuario y contraseña son obligatorios.",
      });
    }

    const usuarioNormalizado = usuario.trim();
    clave = usuarioNormalizado.toLowerCase();
    const ahora = Date.now();
    registro = intentos.get(clave);
    if (registro?.bloqueadoHasta > ahora) return responderBloqueo(res, registro);
    // Una validacion simultanea por usuario evita carreras en el contador.
    if (registro?.enCurso) {
      return res.status(429).json({ codigo: "LOGIN_EN_PROCESO", message: "Ya hay una validación en curso. Intenta nuevamente." });
    }
    if (!registro || Math.max(registro.vence, registro.bloqueadoHasta) <= ahora) {
      if (intentos.size >= MAX_REGISTROS) limpiarIntentos(ahora);
      if (!intentos.has(clave) && intentos.size >= MAX_REGISTROS) {
        return res.status(503).json({ message: "Servicio temporalmente ocupado. Intenta nuevamente." });
      }
      registro = { fallos: 0, vence: ahora + DURACION_MS, bloqueadoHasta: 0, enCurso: false };
      intentos.set(clave, registro);
    }
    registro.enCurso = true;
    adquirido = true;

    const user = await prisma.usuario.findFirst({
      where: {
        usuario: {
          equals: usuarioNormalizado,
          mode: "insensitive",
        },
      },
      include: incluirAccesos,
    });

    if (!user) return registrarFallo(res, registro);

    if (user.estado !== "Activo") {
      return registrarFallo(res, registro, "El usuario se encuentra bloqueado.");
    }

    const valido = await bcrypt.compare(password, user.password);

    if (!valido) return registrarFallo(res, registro);

    const ultimoIngreso = new Date();

    await prisma.usuario.update({
      where: { id: user.id },
      data: { ultimoIngreso },
    });

    const token = jwt.sign(
      {
        id: user.id,
        rol: user.rol,
      },
      process.env.JWT_SECRET,
      { expiresIn: "8h" }
    );

    const perfiles = perfilesUsuario(user);
    const permisos = construirPermisosEfectivos(user);

    intentos.delete(clave);
    return res.json({
      token,
      user: {
        id: user.id,
        _id: user.id,
        codigo: user.codigo,
        nombres: user.nombres,
        apellidos: user.apellidos,
        usuario: user.usuario,
        rol: user.rol,
        perfilId: perfiles[0]?.id || user.perfilId || null,
        perfil: perfiles[0] || null,
        perfilIds: perfiles.map((perfil) => perfil.id),
        perfiles,
        permisos,
        estado: user.estado,
        debeCambiarPassword: user.debeCambiarPassword,
        ultimoIngreso,
      },
    });
  } catch (error) {
    console.error("Error login PostgreSQL:", error);

    return res.status(500).json({
      message: "No fue posible iniciar sesión. Intenta nuevamente.",
    });
  } finally {
    if (adquirido && registro) registro.enCurso = false;
  }
}
