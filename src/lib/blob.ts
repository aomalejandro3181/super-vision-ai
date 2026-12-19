import { del, put } from '@vercel/blob';
import { requireServerEnv } from './env';

export interface FotoSubida {
  url: string;
  pathname: string;
  contentType: string;
}

export async function uploadFoto(
  contenido: Buffer | Uint8Array,
  nombreArchivo: string,
): Promise<FotoSubida> {
  const token = requireServerEnv('BLOB_READ_WRITE_TOKEN');

  const blob = await put(`auditorias/${nombreArchivo}`, contenido, {
    access: 'public',
    token,
    contentType: 'image/jpeg',
    addRandomSuffix: true,
  });

  return {
    url: blob.url,
    pathname: blob.pathname,
    contentType: blob.contentType,
  };
}

export async function deleteFoto(urlOrPathname: string): Promise<void> {
  const token = requireServerEnv('BLOB_READ_WRITE_TOKEN');
  await del(urlOrPathname, { token });
}
