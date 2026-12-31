/** [backgroundimage]: plik względem folderu mapy; rozmiar i przesunięcie w metrach od lewego dolnego rogu kafla 0,0. */
export interface Background { enabled: boolean; file: string; w: number; h: number; x: number; y: number }
export interface BackgroundInfo { dir: string; bg: Background; path: string; tiles: [number, number][] }
