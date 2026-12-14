# Primordial Planet

Visualizzatore 3D contemplativo per il tuo **Second Brain**, esterno ad esso ma collegato in tempo reale in **sola lettura**.
Trasforma il grafo dei concetti in un piccolo pianeta primordiale notturno abitato da dinosauri e rettili preistorici in stile **Elden Beast** (*Elden Ring*), differenziati con le **7 variabili visive di Jacques Bertin**.

## Caratteristiche principali

- **Genesi autonoma (Louvain deterministico):** i gruppi di `>= 3` concetti collegati generano un dinosauro; le note isolate o coppie (`1–2` concetti) restano *lucciole / plancton stellare* attorno al pianeta.
- **Equilibrio costante dei 3 regni (`~1/3` ciascuno):** sempre lo stesso numero (scarto massimo `1`) di creature che volano (*Cielo*), camminano (*Terraferma*) e nuotano (*Oceano*).
- **Carnivori famosi sempre presenti in convivenza pacifica:** **T-Rex**, **Spinosauro** (lungo le coste), **Velociraptor**, **Mosasauro**, **Pteranodonte / Quetzalcoatlus**, insieme agli erbivori **Brachiosauro**, **Triceratopo** e **Stegosauro**. Negli incontri pacifici i carnivori emettono un'onda anulare dorata silenziosa e tra le stelle-ponte condivise si accendono archi luminosi temporanei.
- **Le 7 variabili visive di Bertin:**
  1. **Posizione:** regno/quota (*Cielo / Terra / Oceano*) dalla trasversalità + attrazione morbida verso gruppi collegati.
  2. **Dimensione:** stazza 3D proporzionale al numero di concetti.
  3. **Forma:** specie anatomica dal ruolo topologico interno.
  4. **Colore:** tinta della nebulosa dall'area tematica prevalente (oro puro per ibridi multidisciplinari).
  5. **Valore:** luminosità e radianza dalla padronanza SRS / consolidamento medio.
  6. **Grana:** densità e finezza della materia cosmica interna dalla densità di connessione.
  7. **Orientamento:** inclinazione delle creste/filamenti dorsali di luce (`15°–85°`) dalla vitalità recente.

## Build & Installazione macOS

```bash
chmod +x macos-app/build_app.sh
./macos-app/build_app.sh
```

Per installare `Primordial Planet.app` direttamente sulla Scrivania:

```bash
./macos-app/build_app.sh --install-desktop
```

## Controlli Contemplativi

- **Orbita Planetaria (Livello 1):** trascina per orbitare, scroll/pinch per zoom, hover su un dinosauro o una lucciola per l'anteprima.
- **Compagno di Viaggio (Livello 2):** click su un dinosauro per agganciare la camera e viaggiare al suo fianco.
- **Immersione nella Costellazione (Livello 3):** zoom ravvicinato (o pulsante *"Immergiti nella Costellazione"*), click su una stella per illuminare i suoi filamenti intra- e inter-creatura, leggere l'estratto e aprire la nota con **"Apri in Obsidian"**.
- **`Esc` o doppio click:** risale di un livello (`Stella → Dinosauro → Orbita`).
- **Menu barra macOS → `Scegli cartella Second Brain…`:** permette di puntare l'app a qualsiasi vault Markdown (default: `~/Desktop/Second Brain`, porta locale dedicata `127.0.0.1:4325`).

## Test Automatici

```bash
python3 -m unittest discover -s server/tests -v
node --test web/tests/*.mjs
```
