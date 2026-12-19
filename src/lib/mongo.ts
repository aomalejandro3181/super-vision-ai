import { MongoClient, type Collection, type Db, type ObjectId } from 'mongodb';
import { getServerEnv, requireServerEnv } from './env';

export type ConfianzaConteo = 'alta' | 'media' | 'baja';

export interface AreaMejora {
  tipo: string;
  descripcion: string;
  box_2d: [number, number, number, number];
}

export interface MetricasAuditoria {
  target_facings: number;
  competitor_facings: number;
  stock_breaks: number;
  analisis_paso_a_paso: string;
  observation: string;
  areas_mejora: AreaMejora[];
  imagen_valida?: boolean;
  confianza_conteo?: ConfianzaConteo;
}

export interface AuditoriaDocument {
  _id?: ObjectId;
  created_at: Date;
  categoria: string;
  marca_objetivo: string;
  competidores: string[];
  descripcion_empaque: string;
  foto_url: string;
  foto_pathname?: string;
  metricas: MetricasAuditoria;
}

export const AUDITORIAS_COLLECTION = 'auditorias';

type MongoGlobal = typeof globalThis & {
  __supervisionMongoClientPromise?: Promise<MongoClient>;
  __supervisionAuditoriasIndexPromise?: Promise<string>;
};

const globalForMongo = globalThis as MongoGlobal;

export function getMongoClient(): Promise<MongoClient> {
  if (!globalForMongo.__supervisionMongoClientPromise) {
    const uri = requireServerEnv('MONGODB_URI');
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 10_000,
    });

    globalForMongo.__supervisionMongoClientPromise = client.connect().catch((error) => {
      globalForMongo.__supervisionMongoClientPromise = undefined;
      throw error;
    });
  }

  return globalForMongo.__supervisionMongoClientPromise;
}

export function getDbName(): string {
  return getServerEnv('MONGODB_DB') ?? 'supervision';
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(getDbName());
}

/**
 * Returns the `auditorias` collection, creating the `created_at` index once
 * per process on first use.
 */
export async function getAuditoriasCollection(): Promise<Collection<AuditoriaDocument>> {
  const db = await getDb();
  const collection = db.collection<AuditoriaDocument>(AUDITORIAS_COLLECTION);

  if (!globalForMongo.__supervisionAuditoriasIndexPromise) {
    globalForMongo.__supervisionAuditoriasIndexPromise = collection
      .createIndex({ created_at: -1 })
      .catch((error) => {
        globalForMongo.__supervisionAuditoriasIndexPromise = undefined;
        throw error;
      });
  }

  await globalForMongo.__supervisionAuditoriasIndexPromise;

  return collection;
}

export async function closeMongoClient(): Promise<void> {
  const clientPromise = globalForMongo.__supervisionMongoClientPromise;
  if (!clientPromise) return;

  globalForMongo.__supervisionMongoClientPromise = undefined;
  globalForMongo.__supervisionAuditoriasIndexPromise = undefined;

  try {
    const client = await clientPromise;
    await client.close();
  } catch {
    // The connection never succeeded; nothing to close.
  }
}
