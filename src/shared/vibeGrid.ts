/** Siatka ulic: nazwane punkty (np. skrzyżowania) i nazwane linie (ulice) przez te punkty. x, y w jednostkach kafli. */
export interface GridPoint { id: string; x: number; y: number; name: string }
export interface GridLine { id: string; name: string; points: string[] }
export interface VibeGridData { points: GridPoint[]; lines: GridLine[] }
