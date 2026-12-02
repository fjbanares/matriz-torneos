# Mapas de cada cruce de disposiciones

Fuente: **Warhammer Event Companion, v1.3** (Games Workshop), sección *Terrain Layouts*, páginas 9 a 53.
Cada cruce entre dos disposiciones tiene tres layouts: **A, B y C**.

## Qué contiene esta carpeta

- `index.json`: para cada par de disposiciones (ordenadas alfabéticamente, separadas por `|`), el nombre del fichero de cada layout.
- Un fichero `.jpg` por layout, recortado de su página del PDF a 150 DPI.

Los nombres siguen el patrón `<disposición1>__<disposición2>_<layout>.jpg`, por ejemplo `disruption__priority-assets_A.jpg`.

## Claves de disposición

`disruption`, `priority-assets`, `take-and-hold`, `reconnaissance`, `purge-the-foe`.

## Añadir o corregir un cruce

Copia la imagen en esta carpeta y añade su entrada en `index.json`:

```json
"disruption|take-and-hold": {
  "A": "disruption__take-and-hold_A.jpg",
  "B": "disruption__take-and-hold_B.jpg",
  "C": "disruption__take-and-hold_C.jpg"
}
```

Un cruce sin entrada muestra el aviso "Todavía no hay mapas cargados para este cruce".

## Derechos

Los mapas pertenecen a Games Workshop. Este material es para uso privado de la aplicación en torneos; no lo redistribuyas.
