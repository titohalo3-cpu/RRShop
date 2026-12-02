/* ===========================================================
   SEGURIDAD COMUN DE LOS PROXYS
   Vercel no convierte en ruta los archivos de api/ que empiezan
   por guion bajo: esto es solo un modulo compartido.

   - Solo GET.
   - Origen: si la peticion trae cabecera Origin (llamadas desde
     otra web), solo se aceptan los dominios propios. Las llamadas
     de la propia pagina son del mismo origen y no la traen.
   - Limite de peticiones sencillo por IP, en memoria.
   - Lista blanca de parametros con tamano maximo.
   =========================================================== */

// Dominios propios. Se pueden cambiar sin tocar el codigo con la
// variable de entorno ORIGENES_PERMITIDOS (separados por comas).
const ORIGENES = (process.env.ORIGENES_PERMITIDOS || "https://rrshop.vercel.app")
  .split(",")
  .map(o => o.trim())
  .filter(Boolean);

// En desarrollo local (vercel dev) tambien vale localhost
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/* Limite de peticiones: VENTANA ms y como mucho MAXIMO peticiones
   por IP. Es en memoria, asi que cuenta por instancia de la
   funcion: frena el abuso basico, no un ataque distribuido.
   Las respuestas que sirve la cache del borde no llegan aqui. */
const VENTANA = 60 * 1000;
const MAXIMO  = 120;
const contador = new Map();

function ipDe(peticion) {
  const reenviada = String(peticion.headers["x-forwarded-for"] || "");
  return reenviada.split(",")[0].trim() || peticion.headers["x-real-ip"] || "desconocida";
}

function superaLimite(ip) {
  const ahora = Date.now();
  const registro = contador.get(ip);

  if (!registro || ahora - registro.inicio > VENTANA) {
    contador.set(ip, { inicio: ahora, total: 1 });

    // Limpieza para que el mapa no crezca sin fin
    if (contador.size > 5000) {
      for (const [clave, valor] of contador) {
        if (ahora - valor.inicio > VENTANA) contador.delete(clave);
      }
    }
    return false;
  }

  registro.total++;
  return registro.total > MAXIMO;
}

/* Comprueba metodo, origen y limite. Devuelve true si la
   peticion puede seguir; si no, ya ha respondido con el error. */
function permitir(peticion, respuesta) {
  if (peticion.method !== "GET") {
    respuesta.setHeader("Allow", "GET");
    respuesta.status(405).json({ error: "Método no permitido" });
    return false;
  }

  const origen = peticion.headers.origin;
  if (origen) {
    if (!ORIGENES.includes(origen) && !LOCAL.test(origen)) {
      respuesta.status(403).json({ error: "Origen no permitido" });
      return false;
    }
    respuesta.setHeader("Access-Control-Allow-Origin", origen);
    respuesta.setHeader("Vary", "Origin");
  }

  if (superaLimite(ipDe(peticion))) {
    respuesta.setHeader("Retry-After", "60");
    respuesta.status(429).json({ error: "Demasiadas peticiones" });
    return false;
  }

  return true;
}

/* Filtra los parametros de la consulta contra una lista blanca.
   reglas = { nombre: /expresion/ }. Devuelve un objeto limpio o
   null si algo no cumple (parametro desconocido, repetido o con
   un valor que no encaja). */
function filtrarParametros(consulta, reglas) {
  const limpio = {};

  for (const [clave, valor] of Object.entries(consulta)) {
    const regla = reglas[clave];
    if (!regla) return null;
    if (typeof valor !== "string" || valor.length > 100) return null;
    if (!regla.test(valor)) return null;
    limpio[clave] = valor;
  }
  return limpio;
}

module.exports = { permitir, filtrarParametros };
