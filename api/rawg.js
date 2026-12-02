/* ===========================================================
   PROXY DE RAWG
   Funcion serverless de Vercel.

   Ademas de resolver el CORS, esto esconde la clave: vive en
   una variable de entorno del servidor y nunca llega al
   navegador. Antes estaba escrita en js/api.js, donde
   cualquiera podia leerla abriendo el archivo.

   La clave se configura en Vercel:
     Project Settings > Environment Variables > RAWG_KEY

   Ruta:
     /api/rawg?search=doom&page_size=1
     /api/rawg?genres=shooter&ordering=-added&page_size=14
   =========================================================== */

const BASE = "https://api.rawg.io/api/games";

/* RAWG devuelve en next y previous el enlace a la pagina
   siguiente con la clave dentro. Hay que quitarla antes de
   responder, o el navegador la veria igualmente. */
function sinClave(enlace) {
  if (!enlace) return enlace;
  const url = new URL(enlace);
  url.searchParams.delete("key");
  return url.toString();
}

const { permitir, filtrarParametros } = require("./_seguridad");

// Parametros permitidos y su formato. Con la lista blanca nadie
// puede colar otro "key" ni usar el proxy para otras consultas.
const NUMERO = /^\d{1,2}$/;
const SLUG   = /^[a-z0-9-]{1,40}$/;
const PARAMETROS = {
  search:    /^[^\x00-\x1f]{1,100}$/,   // sin caracteres de control
  page_size: NUMERO,
  genres:    SLUG,
  tags:      SLUG,
  ordering:  /^-?[a-z_]{1,20}$/
};

module.exports = async function handler(peticion, respuesta) {
  if (!permitir(peticion, respuesta)) return;

  const clave = process.env.RAWG_KEY;

  // Sin detalles de configuracion en la respuesta: van al registro
  if (!clave) {
    console.error("Falta la variable de entorno RAWG_KEY");
    respuesta.status(503).json({ error: "Servicio no disponible" });
    return;
  }

  const parametros = filtrarParametros(peticion.query, PARAMETROS);
  if (!parametros) {
    respuesta.status(400).json({ error: "Parámetros no válidos" });
    return;
  }

  const url = new URL(BASE);
  for (const [k, v] of Object.entries(parametros)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set("key", clave);   // al final: no se puede pisar

  try {
    const salida = await fetch(url, { signal: AbortSignal.timeout(7000) });

    if (!salida.ok) {
      console.error("RAWG respondió", salida.status);
      respuesta.status(502).json({ error: "Servicio de juegos no disponible" });
      return;
    }

    const datos = await salida.json();
    datos.next = sinClave(datos.next);
    datos.previous = sinClave(datos.previous);

    // Los generos de un juego no cambian: cache de una hora
    respuesta.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
    respuesta.status(200).json(datos);

  } catch (error) {
    console.error("Error al llamar a RAWG", error);
    respuesta.status(502).json({ error: "No se pudo contactar con RAWG" });
  }
};