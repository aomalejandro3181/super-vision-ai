import type { APIRoute } from 'astro';
import { Buffer } from 'node:buffer';
import { deleteFoto, uploadFoto } from '../../lib/blob';
import { getServerEnv } from '../../lib/env';
import {
  getAuditoriasCollection,
  type AreaMejora,
  type ConfianzaConteo,
  type MetricasAuditoria,
} from '../../lib/mongo';

export const prerender = false;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_AI_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_AI_MODEL = 'google/gemini-3.8-flash';
const RETRYABLE_AI_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 529]);
const AI_ATTEMPTS_PER_MODEL = 2;
const AI_RETRY_DELAY_MS = 1500;
const AI_REQUEST_TIMEOUT_MS = 45_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function parseImageDataUrl(imageBase64: unknown): { buffer: Buffer; base64Data: string } {
  if (typeof imageBase64 !== 'string' || !imageBase64.startsWith('data:image/')) {
    throw new Error('La imagen debe enviarse como data URL base64 válida');
  }

  const separatorIndex = imageBase64.indexOf(';base64,');
  if (separatorIndex === -1) {
    throw new Error('La imagen debe estar codificada en base64');
  }

  const base64Data = imageBase64.slice(separatorIndex + ';base64,'.length);
  if (!base64Data) {
    throw new Error('La imagen está vacía');
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0) {
    throw new Error('No se pudo decodificar la imagen');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('La imagen supera el tamaño máximo permitido (8 MB)');
  }

  return { buffer, base64Data };
}

function validateAuditInput(payload: Record<string, unknown>) {
  const categoria = typeof payload.categoria === 'string' ? payload.categoria.trim() : '';
  const marcaObjetivo = typeof payload.marcaObjetivo === 'string' ? payload.marcaObjetivo.trim() : '';
  const descripcionEmpaque =
    typeof payload.descripcionEmpaque === 'string' ? payload.descripcionEmpaque.trim() : '';
  const competidores = Array.isArray(payload.competidores)
    ? payload.competidores
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  if (!categoria) throw new Error('Falta la categoría a auditar');
  if (!marcaObjetivo) throw new Error('Falta la marca objetivo');
  if (!descripcionEmpaque) throw new Error('Falta la descripción del empaque');
  if (competidores.length === 0) throw new Error('Falta al menos un competidor');

  return { categoria, marcaObjetivo, competidores, descripcionEmpaque };
}

function parseAiJson(rawContent: string): Record<string, unknown> {
  let text = rawContent.trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

  if (!text.startsWith('{')) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      text = text.slice(start, end + 1);
    }
  }

  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('La respuesta del modelo no es un objeto JSON válido');
  }
  return parsed as Record<string, unknown>;
}

function normalizeMejoras(value: unknown): AreaMejora[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const area = item as Record<string, unknown>;
    const box = area.box_2d;
    if (!Array.isArray(box) || box.length !== 4) return [];

    const boxNumbers = box.map(Number);
    if (boxNumbers.some((n) => !Number.isFinite(n))) return [];

    return [
      {
        tipo: typeof area.tipo === 'string' ? area.tipo : 'otro',
        descripcion: typeof area.descripcion === 'string' ? area.descripcion : '',
        box_2d: boxNumbers as [number, number, number, number],
      },
    ];
  });
}

function normalizeAuditResult(result: Record<string, unknown>) {
  const confianza = result.confianza_conteo;
  const confianzaValida: ConfianzaConteo | undefined =
    confianza === 'alta' || confianza === 'media' || confianza === 'baja' ? confianza : undefined;

  return {
    imagen_valida: typeof result.imagen_valida === 'boolean' ? result.imagen_valida : undefined,
    confianza_conteo: confianzaValida,
    target_facings: Number(result.target_facings) || 0,
    competitor_facings: Number(result.competitor_facings) || 0,
    stock_breaks: Number(result.stock_breaks) || 0,
    analisis_paso_a_paso:
      typeof result.analisis_paso_a_paso === 'string' ? result.analisis_paso_a_paso : '',
    observation: typeof result.observation === 'string' ? result.observation : '',
    areas_mejora: normalizeMejoras(result.areas_mejora),
  };
}

function buildPrompt(params: {
  categoria: string;
  marcaObjetivo: string;
  competidores: string[];
  descripcionEmpaque: string;
}) {
  return `
Eres un auditor experto de Trade Marketing. Tu objetivo es analizar con precisión la foto de la góndola/nevera provista.

CATEGORÍA A EVALUAR: "${params.categoria}"
MARCA OBJETIVO: "${params.marcaObjetivo}" (${params.descripcionEmpaque})
COMPETIDORES DIRECTOS: ${params.competidores.join(", ")}

REGLAS DE ORO Y RECORRIDO DE EVALUACIÓN:
1. CONTROL DE CALIDAD: Verifica si la imagen es lo suficientemente clara para auditar. Si está excesivamente borrosa o no se distinguen los productos, marca "imagen_valida": false.
2. DELIMITACIÓN DE CATEGORÍA: Revisa las repisas de arriba a abajo. Analiza ÚNICAMENTE las filas donde se exponga la categoría "${params.categoria}". Ignora productos de otros rubros (harinas, pastas, papel, etc.).
3. MATERIAL POP: Ignora carteles de precios en papel, chispapas o publicidad colgada. Concéntrate en los envases.
4. DEFINICIÓN DE FACING: Cuenta únicamente los frentes visibles de la cara FRONTAL (primera fila expuesta). No cuentes productos apilados detrás en profundidad.
5. BORDES: Solo cuenta un producto si se observa al menos el 50% de su empaque en la foto.
6. HUECOS/QUIEBRES ESTRICTOS: Un quiebre de stock es EXCLUSIVAMENTE la ausencia total de producto en la repisa.
    - Para marcar un quiebre, debes poder ver visualmente el fondo del anaquel, el metal/madera de la repisa vacía, o una sombra profunda.
    - REGLA DE ORO: NUNCA dibujes una caja de quiebre (box_2d) sobre productos existentes. Si hay frascos, cajas o empaques (incluso si son de una variante, tamaño o color de tapa diferente al estándar), NO es un quiebre.
    - El área de las coordenadas [ymin, xmin, ymax, xmax] debe estar 100% vacía de envases. Si tienes dudas o el área no está totalmente vacía, no reportes el quiebre.

Devuelve ÚNICAMENTE un JSON plano con este esquema exacto:
{
  "imagen_valida": true,
  "confianza_conteo": "alta", // "alta", "media" o "baja"
  "analisis_paso_a_paso": "Resumen por repisa especificando filas analizadas e ignoradas.",
  "target_facings": number,
  "competitor_facings": number,
  "stock_breaks": number,
  "areas_mejora": [
    {
      "tipo": "quiebre_de_stock",
      "descripcion": "Descripción corta del problema",
      "box_2d": [ymin, xmin, ymax, xmax] // Coordenadas en % (0 a 100)
    }
  ],
  "observation": "Resumen ejecutivo del Share of Shelf y recomendaciones."
}
`;
}

export const POST: APIRoute = async ({ request }) => {
  let uploadedBlob: { url: string; pathname: string } | null = null;

  try {
    const payload = (await request.json()) as Record<string, unknown>;
    const { categoria, marcaObjetivo, competidores, descripcionEmpaque } = validateAuditInput(payload);
    const { buffer } = parseImageDataUrl(payload.imageBase64);

    const aiBaseUrl = (getServerEnv('AI_BASE_URL') ?? DEFAULT_AI_BASE_URL).replace(/\/+$/, '');
    const aiModel = getServerEnv('AI_MODEL') ?? DEFAULT_AI_MODEL;
    const aiApiKey = getServerEnv('AI_API_KEY') ?? getServerEnv('OPENROUTER_API_KEY');

    if (!aiApiKey) {
      return jsonResponse({ error: 'Falta configurar AI_API_KEY u OPENROUTER_API_KEY' }, 500);
    }

    // 1. Subir la foto a Vercel Blob
    const foto = await uploadFoto(buffer, `auditoria_${Date.now()}.jpg`);
    uploadedBlob = foto;

    // 2. Analizar la imagen con el proveedor de IA configurado
    const prompt = buildPrompt({ categoria, marcaObjetivo, competidores, descripcionEmpaque });
    const fallbackModels = (getServerEnv('AI_FALLBACK_MODELS') ?? '')
      .split(',')
      .map((model) => model.trim())
      .filter(Boolean);
    const modelos = [...new Set([aiModel, ...fallbackModels])];

    let parsedResult: Record<string, unknown> | null = null;
    let lastError = 'El proveedor de IA no devolvió una respuesta válida';

    for (const modelo of modelos) {
      for (let attempt = 1; attempt <= AI_ATTEMPTS_PER_MODEL; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);
        let response: Response;
        let rawResponseText = '';

        try {
          response = await fetch(`${aiBaseUrl}/chat/completions`, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${aiApiKey}`,
              'Content-Type': 'application/json',
              'User-Agent': 'super-vision-ai/1.0',
            },
            body: JSON.stringify({
              model: modelo,
              temperature: 0,
              messages: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: prompt },
                    { type: 'image_url', image_url: { url: foto.url } },
                  ],
                },
              ],
            }),
          });
          rawResponseText = await response.text();
        } catch (error: any) {
          const isTimeout = error?.name === 'AbortError';
          lastError = isTimeout
            ? `El proveedor de IA tardó demasiado en responder (${modelo}). Inténtalo de nuevo.`
            : `No se pudo conectar con el proveedor de IA: ${error instanceof Error ? error.message : String(error)}`;
          console.warn(
            `[IA] ${modelo} intento ${attempt}/${AI_ATTEMPTS_PER_MODEL}: ${isTimeout ? 'timeout' : 'error de red'}`,
          );
          // Si un modelo se cuelga, pasar directo al siguiente en lugar de esperar otro timeout.
          if (!isTimeout && attempt < AI_ATTEMPTS_PER_MODEL) {
            await sleep(AI_RETRY_DELAY_MS * attempt);
            continue;
          }
          break;
        } finally {
          clearTimeout(timeoutId);
        }

        let data: any;
        try {
          data = rawResponseText ? JSON.parse(rawResponseText) : null;
        } catch {
          data = null;
        }

        if (!response.ok || data?.error) {
          const rawMessage =
            data?.error?.message ??
            data?.error ??
            rawResponseText.slice(0, 300) ??
            `Error HTTP ${response.status} del proveedor de IA`;
          const providerMessage =
            typeof rawMessage === 'string' ? rawMessage : JSON.stringify(rawMessage);
          lastError = `Error del proveedor de IA: ${providerMessage}`;

          const canRetry = RETRYABLE_AI_STATUSES.has(response.status);
          const canFallback = canRetry || response.status === 404;
          console.warn(
            `[IA] ${modelo} intento ${attempt}/${AI_ATTEMPTS_PER_MODEL}: HTTP ${response.status}${canFallback ? ' (reintentando/respaldo)' : ''}`,
          );

          // Errores de autenticación o petición inválida: no tiene sentido reintentar.
          if (!canFallback) throw new Error(lastError);

          if (canRetry && attempt < AI_ATTEMPTS_PER_MODEL) {
            await sleep(AI_RETRY_DELAY_MS * attempt);
            continue;
          }
          break;
        }

        const responseContent = data?.choices?.[0]?.message?.content;
        if (typeof responseContent !== 'string' || !responseContent.trim()) {
          lastError = 'El proveedor de IA no devolvió contenido';
          console.warn(
            `[IA] ${modelo} intento ${attempt}/${AI_ATTEMPTS_PER_MODEL}: respuesta sin contenido`,
          );
          if (attempt < AI_ATTEMPTS_PER_MODEL) {
            await sleep(AI_RETRY_DELAY_MS * attempt);
            continue;
          }
          break;
        }

        try {
          parsedResult = parseAiJson(responseContent);
          break;
        } catch (error: any) {
          lastError =
            error instanceof Error
              ? error.message
              : 'La respuesta del modelo no es un JSON válido';
          console.warn(
            `[IA] ${modelo} intento ${attempt}/${AI_ATTEMPTS_PER_MODEL}: respuesta JSON inválida`,
          );
          if (attempt < AI_ATTEMPTS_PER_MODEL) {
            await sleep(AI_RETRY_DELAY_MS * attempt);
            continue;
          }
          break;
        }
      }

      if (parsedResult) break;
    }

    if (!parsedResult) {
      throw new Error(lastError);
    }

    const metricas: MetricasAuditoria = normalizeAuditResult(parsedResult);

    // 3. Guardar la auditoría con las métricas embebidas en MongoDB
    const collection = await getAuditoriasCollection();
    const insertResult = await collection.insertOne({
      created_at: new Date(),
      categoria,
      marca_objetivo: marcaObjetivo,
      competidores,
      descripcion_empaque: descripcionEmpaque,
      foto_url: foto.url,
      foto_pathname: foto.pathname,
      metricas,
    });

    // La auditoría ya está guardada: no borrar el blob si algo falla al serializar la respuesta.
    uploadedBlob = null;

    const areasMejora = metricas.areas_mejora;
    return jsonResponse({
      id: insertResult.insertedId.toString(),
      imagen_valida: metricas.imagen_valida,
      confianza_conteo: metricas.confianza_conteo,
      target_facings: metricas.target_facings,
      competitor_facings: metricas.competitor_facings,
      stock_breaks: metricas.stock_breaks,
      analisis_paso_a_paso: metricas.analisis_paso_a_paso,
      observation: metricas.observation,
      areas_mejora: areasMejora,
      fotoUrl: foto.url,
    });
  } catch (error: any) {
    // Si se subió una foto pero no se llegó a guardar la auditoría, limpiar el blob huérfano.
    if (uploadedBlob) {
      await deleteFoto(uploadedBlob.url).catch((cleanupError) => {
        console.error('No se pudo eliminar el blob huérfano:', cleanupError);
      });
    }

    const message = error instanceof Error ? error.message : String(error);
    const status =
      message.includes('La imagen') ||
      message.includes('Falta') ||
      message.includes('No se pudo decodificar') ||
      message.includes('imagen está vacía')
        ? 400
        : message.includes('tardó demasiado')
          ? 504
          : message.startsWith('Error del proveedor') ||
              message.startsWith('No se pudo conectar')
            ? 503
            : 500;

    return jsonResponse({ error: message }, status);
  }
};
