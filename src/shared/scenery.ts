/** Obiekt scenerii na mapie: path = ścieżka .sco względem folderu OMSI; x, y w jednostkach kafli; rot w °. */
export interface SceneryItem { path: string; x: number; y: number; rot: number }
/**
 * Widok z góry obiektu: trójkąty (po 6 liczb: x, y trzech wierzchołków w metrach) w kolejności od najniższych,
 * pogrupowane w przebiegi o tym samym odcieniu. radius = największa odległość od środka obiektu.
 */
export interface SceneryDef { runs: { shade: number; tris: Float32Array }[]; top: number; radius: number }
