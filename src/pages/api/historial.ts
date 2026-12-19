import type { APIRoute } from 'astro';
import { getAuditoriasCollection } from '../../lib/mongo';

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const collection = await getAuditoriasCollection();
    const auditorias = await collection
      .find({}, { projection: { foto_pathname: 0, descripcion_empaque: 0 } })
      .sort({ created_at: -1 })
      .toArray();

    const data = auditorias.map((auditoria) => ({
      id: auditoria._id?.toString() ?? '',
      created_at: auditoria.created_at,
      categoria: auditoria.categoria,
      marca_objetivo: auditoria.marca_objetivo,
      competidores: auditoria.competidores,
      foto_url: auditoria.foto_url,
      metricas: auditoria.metricas,
    }));

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
