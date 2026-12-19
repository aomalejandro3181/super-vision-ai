import { useState } from 'react';

// 1. DICCIONARIO DE CONFIGURACIONES (PRESETS)
const PRESETS = {
    Harinas: {
        marcaObjetivo: "KALY",
        competidores: ["Mary", "P.A.N."],
        descripcionEmpaque: "empaques verde/blanco y naranja/amarillo"
    },
    Mayonesas: {
        marcaObjetivo: "Mavesa",
        competidores: ["Kraft"],
        descripcionEmpaque: "tapa roja, frasco con etiqueta azul/amarilla/blanca"
    },
    Margarinas: {
        marcaObjetivo: "Mavesa",
        competidores: ["Nelly", "Miramar"],
        descripcionEmpaque: "tina plástica amarilla con tapa y logo azul"
    }
};

export default function AuditorScanner() {
    const [imagePreview, setImagePreview] = useState(null);
    const [processingImage, setProcessingImage] = useState(false);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);
    const [showOverlays, setShowOverlays] = useState(true);
    const [error, setError] = useState(null);

    // Estados sincronizados con el Preset por defecto (Harinas)
    const [categoria, setCategoria] = useState("Harinas");
    const [marcaObjetivo, setMarcaObjetivo] = useState(PRESETS.Harinas.marcaObjetivo);
    const [competidores, setCompetidores] = useState(PRESETS.Harinas.competidores);
    const [descripcionEmpaque, setDescripcionEmpaque] = useState(PRESETS.Harinas.descripcionEmpaque);

    // Manejador del cambio de categoría (Actualiza todo el preset)
    const handleCategoryChange = (e) => {
        const selectedCat = e.target.value;
        setCategoria(selectedCat);
        setResult(null);
        setError(null);

        if (PRESETS[selectedCat]) {
            setMarcaObjetivo(PRESETS[selectedCat].marcaObjetivo);
            setCompetidores(PRESETS[selectedCat].competidores);
            setDescripcionEmpaque(PRESETS[selectedCat].descripcionEmpaque);
        }
    };

    const handleImageCapture = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setError(null);
        try {
            setProcessingImage(true);
            // Comprimir y convertir la imagen a base64
            const compressedImage = await compressAndConvertToBase64(file);

            // Guardar en el estado para mostrar la previsualización.
            setImagePreview(compressedImage);
            setResult(null);
        } catch (err) {
            console.error("Error al procesar la imagen:", err);
            setError("Hubo un problema al procesar la imagen seleccionada. Prueba con otra foto.");
        } finally {
            setProcessingImage(false);
            e.target.value = '';
        }
    };

    const processAudit = async () => {
        if (!imagePreview || loading) return;

        setLoading(true);
        setError(null);
        setResult(null);

        try {
            const response = await fetch('/api/auditar', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    imageBase64: imagePreview,
                    categoria,
                    marcaObjetivo,
                    competidores,
                    descripcionEmpaque
                })
            });

            const raw = await response.text();
            let data = null;
            try {
                data = raw ? JSON.parse(raw) : null;
            } catch {
                data = null;
            }

            if (!response.ok || data?.error) {
                const message =
                    typeof data?.error === 'string'
                        ? data.error
                        : response.status === 413
                            ? 'La imagen es demasiado grande para enviarla.'
                            : `El servidor respondió con un error (HTTP ${response.status}).`;
                throw new Error(message);
            }

            if (!data) {
                throw new Error('El servidor devolvió una respuesta vacía.');
            }

            setResult(data);
            setShowOverlays(true);
        } catch (err) {
            console.error("Error en la auditoría:", err);
            const message =
                err instanceof Error && err.message
                    ? err.message
                    : 'No se pudo completar la auditoría. Inténtalo de nuevo.';
            setError(
                message === 'Failed to fetch'
                    ? 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.'
                    : message
            );
        } finally {
            setLoading(false);
        }
    };

    const isBusy = loading || processingImage;
    const imagenInvalida = result?.imagen_valida === false;

    return (
        <div className="max-w-md mx-auto p-4 space-y-6 pb-20">
            {/* Selector de Categoría */}
            <div className="bg-white border-2 border-black p-4 rounded-xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
                <label htmlFor="categoria-auditoria" className="block text-xs font-black uppercase text-gray-700 mb-1">Categoría a Auditar</label>
                <select
                    id="categoria-auditoria"
                    value={categoria}
                    onChange={handleCategoryChange}
                    disabled={isBusy}
                    className="w-full font-bold p-2 border-2 border-black rounded-lg bg-yellow-200 focus:outline-none cursor-pointer disabled:opacity-60"
                >
                    <option value="Harinas">Harinas (KALY vs Mary/PAN)</option>
                    <option value="Mayonesas">Mayonesas (Mavesa vs Kraft)</option>
                    <option value="Margarinas">Margarinas (Mavesa vs Nelly)</option>
                </select>
            </div>

            {/* Mensaje de error */}
            {error && (
                <div role="alert" className="bg-red-50 border-2 border-red-700 p-3 rounded-xl shadow-[4px_4px_0px_0px_rgba(153,27,27,1)] space-y-2">
                    <div className="flex justify-between items-start gap-2">
                        <p className="font-black text-red-800 text-sm">⚠️ No se pudo completar la solicitud</p>
                        <button
                            type="button"
                            onClick={() => setError(null)}
                            aria-label="Cerrar mensaje de error"
                            className="text-[10px] bg-white border border-red-700 font-bold px-2 py-0.5 rounded hover:bg-red-100 flex-shrink-0"
                        >
                            ✖
                        </button>
                    </div>
                    <p className="text-xs text-red-700 break-words">{error}</p>
                </div>
            )}

            {/* Visor de Foto con Overlays */}
            <div className="relative bg-gray-100 border-2 border-black rounded-xl overflow-hidden min-h-[250px] flex items-center justify-center shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
                {imagePreview ? (
                    <div className="relative w-full inline-block">
                        <img src={imagePreview} alt="Vista previa" className="w-full h-auto block" />

                        {/* Cajas de Error/Mejora Estilizadas */}
                        {!imagenInvalida && result && showOverlays && Array.isArray(result.areas_mejora) && result.areas_mejora.map((area, idx) => {
                            const box = area.box_2d;
                            if (!Array.isArray(box) || box.length !== 4) return null;

                            const [rawYmin, rawXmin, rawYmax, rawXmax] = box.map(Number);
                            if (![rawYmin, rawXmin, rawYmax, rawXmax].every(Number.isFinite)) return null;

                            const top = Math.max(0, Math.min(100, Math.min(rawYmin, rawYmax)));
                            const left = Math.max(0, Math.min(100, Math.min(rawXmin, rawXmax)));
                            const bottom = Math.max(0, Math.min(100, Math.max(rawYmin, rawYmax)));
                            const right = Math.max(0, Math.min(100, Math.max(rawXmin, rawXmax)));
                            const width = right - left;
                            const height = bottom - top;
                            if (width <= 0 || height <= 0) return null;

                            return (
                                <div
                                    key={idx}
                                    className="absolute border-2 border-red-600 bg-red-500/30 animate-pulse group cursor-pointer"
                                    style={{
                                        top: `${top}%`,
                                        left: `${left}%`,
                                        width: `${width}%`,
                                        height: `${height}%`
                                    }}
                                >
                                    <span className="absolute -top-6 left-0 bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow whitespace-nowrap z-10 max-w-[220px] truncate">
                                        ⚠️ {area.descripcion}
                                    </span>
                                </div>
                            );
                        })}

                        {/* Overlay de análisis en curso */}
                        {loading && (
                            <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center text-white gap-2">
                                <span className="text-3xl animate-bounce">🔎</span>
                                <span className="text-xs font-black uppercase tracking-wide">Analizando góndola...</span>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="text-center p-6">
                        <span className="text-5xl block mb-2">📸</span>
                        <p className="font-bold text-gray-500 text-sm">No has seleccionado ninguna foto</p>
                    </div>
                )}
            </div>

            {/* Botones */}
            <div className="flex gap-3">
                <label
                    className={`flex-1 bg-cyan-300 text-black font-black text-center p-3 rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-1 active:translate-y-1 active:shadow-none cursor-pointer text-sm ${isBusy ? 'opacity-50 pointer-events-none' : ''}`}
                >
                    {processingImage ? "⏳ Procesando..." : imagePreview ? "📷 Cambiar Foto" : "📷 Tomar Foto"}
                    <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageCapture}
                        disabled={isBusy}
                        className="hidden"
                    />
                </label>

                {imagePreview && (
                    <button
                        type="button"
                        onClick={processAudit}
                        disabled={isBusy}
                        className="flex-1 bg-green-400 text-black font-black p-3 rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-1 active:translate-y-1 active:shadow-none disabled:opacity-50 text-sm"
                    >
                        {loading ? "⚡ Analizando..." : error ? "🔁 Reintentar" : "🚀 Analizar"}
                    </button>
                )}
            </div>

            {/* Tarjeta de Resultados */}
            {result && (imagenInvalida ? (
                <div className="bg-red-50 border-2 border-black p-4 rounded-xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] space-y-3">
                    <div className="border-b-2 border-black pb-2">
                        <h3 className="font-black text-base">⚠️ Imagen no válida para auditoría</h3>
                    </div>
                    <p className="text-xs text-gray-700">
                        {result.observation || "El modelo no pudo identificar una góndola o anaquel que se pueda auditar en esta foto."}
                    </p>
                    {result.analisis_paso_a_paso && (
                        <div className="bg-white/70 p-3 rounded-lg border border-black text-xs space-y-1">
                            <p className="font-bold text-gray-800">🔍 Detalle del análisis:</p>
                            <p className="text-gray-700">{result.analisis_paso_a_paso}</p>
                        </div>
                    )}
                    <p className="text-[11px] text-gray-600">
                        No se muestran facings ni quiebres porque la imagen no permite una auditoría confiable. Prueba con una foto más nítida y completa del anaquel.
                    </p>
                </div>
            ) : (
                <div className="bg-white border-2 border-black p-4 rounded-xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] space-y-4">
                    <div className="flex justify-between items-center border-b-2 border-black pb-2 gap-2">
                        <h3 className="font-black text-base">📊 Resultado Auditoría</h3>
                        {Array.isArray(result.areas_mejora) && result.areas_mejora.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowOverlays(!showOverlays)}
                                className="text-[10px] bg-gray-200 border border-black font-bold px-2 py-1 rounded hover:bg-gray-300"
                            >
                                {showOverlays ? "👁️ Ocultar Marcas" : "👁️ Mostrar Marcas"}
                            </button>
                        )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="bg-green-100 p-2 rounded-lg border border-black">
                            <span className="block text-2xl font-black">{result.target_facings ?? 0}</span>
                            <span className="text-[10px] font-bold uppercase truncate block">{marcaObjetivo}</span>
                        </div>
                        <div className="bg-blue-100 p-2 rounded-lg border border-black">
                            <span className="block text-2xl font-black">{result.competitor_facings ?? 0}</span>
                            <span className="text-[10px] font-bold uppercase block">Competencia</span>
                        </div>
                        <div className="bg-red-100 p-2 rounded-lg border border-black">
                            <span className="block text-2xl font-black">{result.stock_breaks ?? 0}</span>
                            <span className="text-[10px] font-bold uppercase block">Quiebres</span>
                        </div>
                    </div>

                    {result.confianza_conteo && (
                        <p className="text-[10px] text-gray-600 text-right font-bold uppercase">
                            Confianza del conteo: {result.confianza_conteo}
                        </p>
                    )}

                    <div className="bg-amber-50 p-3 rounded-lg border border-black text-xs space-y-1">
                        <p className="font-bold text-amber-900">🔍 Análisis por Repisas:</p>
                        <p className="text-gray-700">{result.analisis_paso_a_paso}</p>
                    </div>

                    <div className="bg-blue-50 p-3 rounded-lg border border-black text-xs space-y-1">
                        <p className="font-bold text-blue-900">💡 Observación Ejecutiva:</p>
                        <p className="text-gray-700">{result.observation}</p>
                    </div>
                </div>
            ))}
        </div>
    );
}

// Función para redimensionar y comprimir la imagen antes de enviar a la API
const compressAndConvertToBase64 = (file, maxWidth = 1280, maxHeight = 1280, quality = 0.8) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file)

        reader.onload = (event) => {
            const image = new Image()
            image.src = event.target.result;

            image.onload = () => {
                let width = image.naturalWidth;
                let height = image.naturalHeight;

                // Escalar si es más grande que el máximo
                // Calcular nuevas dimensiones manteniendo la relación de aspecto
                if (width > maxWidth || height > maxHeight) {
                    if (width > height) {
                        height = (height / width) * maxWidth;
                        width = maxWidth;
                    } else {
                        width = (width / height) * maxHeight;
                        height = maxHeight;
                    }
                }

                // Crear canvas para redimensionar
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('No se pudo procesar la imagen en este navegador.'));
                    return;
                }
                // Dibujar imagen escalada en el canvas
                ctx.drawImage(image, 0, 0, width, height);

                // Convertir a base64 comprimido
                const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
                resolve(compressedBase64);
            };

            image.onerror = (err) => reject(err);
        };

        reader.onerror = (err) => reject(err);
    })
}
