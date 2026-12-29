# Surtidor

Web para encontrar la gasolinera más barata cerca de ti, con los precios oficiales del Ministerio.

- **Precios en directo:** cada móvil pide los precios de su provincia directamente al Ministerio. `data.json`, publicado por la GitHub Action, es la base de estaciones y la copia de reserva.
- **De camino:** busca cualquier destino (calle, local, municipio) y compara las gasolineras por el desvío real.
- **Servicios que usa:** OSRM para las rutas; Photon, CartoCiudad y Nominatim para el buscador; OpenStreetMap para el mapa. Ninguno necesita clave.
- **Privacidad:** Casa, Trabajo, favoritas y descuentos se guardan solo en el dispositivo.
- **Alojamiento:** GitHub Pages. Es gratis y funciona en móvil y ordenador sin servidor propio.

## Ficheros

| Fichero | Qué hace |
|---|---|
| `index.html`, `app-*.js` | La web completa: buscador, mapa (Leaflet + OpenStreetMap) y lista |
| (dentro de `app-*.js`) Ruta | Gasolineras de camino y paradas necesarias según la autonomía, con 50 km de margen |
| (dentro de `app-*.js`) Repostajes | Al volver de «Cómo llegar» pregunta si has repostado y suma el ahorro frente a la media de la búsqueda, contando el viaje. Se guarda solo en el móvil |
| `leaflet-1.9.4.*` | El mapa, guardado aquí para no cargar código de otros servidores (licencia BSD-2) |
| `build.py` | Descarga la API, genera `data.json` y actualiza `historial.json` (solo librería estándar) |
| `historial.json` | Precio medio diario por provincia y combustible (lo actualiza la Action) |
| `sw.js`, `manifest.webmanifest`, `icono-*.png` | Instalación como app en el móvil y funcionamiento con mala cobertura |
| `.github/workflows/actualizar.yml` | Ejecuta `build.py` cada 30 min y publica en GitHub Pages |

## Publicarla (unos 5 minutos)

1. Crea un repositorio **público** en GitHub, por ejemplo `gasolineras`.
2. Sube estos ficheros, incluida la carpeta oculta `.github`. La forma más fácil:
   ```bash
   cd gasolineras-web
   git init && git add . && git commit -m "Web de gasolineras"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/gasolineras.git
   git push -u origin main
   ```
3. En el repositorio, ve a **Settings → Pages → Build and deployment → Source** y elige **GitHub Actions**.
4. Ve a **Actions → "Actualizar precios y publicar" → Run workflow** para la primera publicación (tarda 1–2 min).
5. Tu web estará en `https://TU_USUARIO.github.io/gasolineras/`. En el móvil, ábrela y elige **Añadir a pantalla de inicio**: se abrirá como una app.

## Mantenimiento

- La Action guarda el historial una vez al día con un commit, lo que también mantiene el repositorio activo (GitHub pausa los workflows programados tras 60 días sin actividad).
- Si una ejecución falla (la API del Ministerio a veces tarda o se cae), la web sigue mostrando los últimos datos publicados. Arriba se ve siempre de cuándo son los precios.
- Probar en local: `python build.py && cp index.html *.js *.css *.png *.webmanifest _site/ && python -m http.server -d _site`. Después abre `http://localhost:8000`.

## Autor

Eliot Torres ([@DataEliot](https://github.com/DataEliot))
