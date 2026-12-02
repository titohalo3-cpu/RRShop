/* ===========================================================
   PROXY DE CHEAPSHARK
   Funcion serverless de Vercel.

   El navegador llama a /api/cheapshark, que esta en nuestro
   mismo dominio, asi que no hay CORS. Esta funcion, que corre
   en el servidor, llama a CheapShark y devuelve la respuesta.

   Desde servidor a servidor no existe la politica del mismo
   origen: CORS es una norma que aplica el navegador, no la API.

   Rutas:
     /api/cheapshark?ruta=deals&pageSize=60&sortBy=Reviews
     /api/cheapshark?ruta=games&title=doom&limit=8
   =========================================================== */

const BASE = "https://www.cheapshark.com/api/1.0";

// Solo dejamos pasar las rutas que usamos, para que nadie pueda
// convertir nuestro proxy en un reenviador de cualquier cosa.
const RUTAS = ["deals", "games"];

// CheapShark responde 400 si el User-Agent es generico (el de Node
// lo es): pide que cada cliente se identifique con uno propio.
const AGENTE = "RRShop/1.0 (+https://rrshop.vercel.app)";

const { permitir, filtrarParametros } = require("./_seguridad");

// Parametros que acepta cada ruta, con el formato de su valor.
// Si la tienda empieza a usar otro, hay que anadirlo aqui.
const NUMERO = /^\d{1,3}$/;
const TEXTO  = /^[^\x00-\x1f]{1,100}$/;   // sin caracteres de control
const PARAMETROS = {
  deals: { title: TEXTO, pageSize: NUMERO, onSale: /^[01]$/, sortBy: /^[A-Za-z ]{1,20}$/,
           upperPrice: NUMERO, metacritic: NUMERO, steamRating: NUMERO },
  games: { title: TEXTO, limit: NUMERO }
};

module.exports = async function handler(peticion, respuesta) {
  if (!permitir(peticion, respuesta)) return;

  const { ruta, ...resto } = peticion.query;

  if (!RUTAS.includes(ruta)) {
    respuesta.status(400).json({ error: "Ruta no permitida" });
    return;
  }

  const parametros = filtrarParametros(resto, PARAMETROS[ruta]);
  if (!parametros) {
    respuesta.status(400).json({ error: "Parámetros no válidos" });
    return;
  }

  const url = new URL(`${BASE}/${ruta}`);
  for (const [clave, valor] of Object.entries(parametros)) {
    url.searchParams.set(clave, valor);
  }

  try {
    // Tope de tiempo para no agotar la funcion esperando a CheapShark
    const salida = await fetch(url, {
      headers: { "User-Agent": AGENTE },
      signal: AbortSignal.timeout(7000)
    });

    // El detalle se queda en los registros de Vercel, no en la respuesta
    if (!salida.ok) {
      console.error("CheapShark respondió", salida.status);
      respuesta.status(502).json({ error: "Servicio de precios no disponible" });
      return;
    }

    const datos = await salida.json();

    // Cache en el borde de Vercel: 5 minutos.
    // Los precios no cambian cada segundo y asi evitamos
    // machacar la API en cada recarga.
    respuesta.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    respuesta.status(200).json(datos);

  } catch (error) {
    console.error("Error al llamar a CheapShark", error);
    respuesta.status(502).json({ error: "No se pudo contactar con CheapShark" });
  }
};