/* ===========================================================
   PROXY DE FRANKFURTER
   Tipo de cambio de dolares a euros, del Banco Central Europeo.

   Ruta:
     /api/cambio
   =========================================================== */

const { permitir } = require("./_seguridad");

module.exports = async function handler(peticion, respuesta) {
  // No admite parametros: la URL de Frankfurter es fija
  if (!permitir(peticion, respuesta)) return;

  try {
    const salida = await fetch("https://api.frankfurter.app/latest?base=USD&symbols=EUR", {
      signal: AbortSignal.timeout(7000)
    });

    // El detalle se queda en los registros de Vercel, no en la respuesta
    if (!salida.ok) {
      console.error("Frankfurter respondió", salida.status);
      respuesta.status(502).json({ error: "Servicio de cambio no disponible" });
      return;
    }

    const datos = await salida.json();

    // El BCE publica los tipos una vez al dia laborable,
    // sobre las 16:00 CET. Cache de seis horas.
    respuesta.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=86400");
    respuesta.status(200).json(datos);

  } catch (error) {
    console.error("Error al llamar a Frankfurter", error);
    respuesta.status(502).json({ error: "No se pudo contactar con Frankfurter" });
  }
};