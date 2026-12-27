# w planet

Visualizzatore 3D contemplativo per il tuo **Second Brain / Vault Obsidian**, esterno ad esso ma collegato in tempo reale in **sola lettura**.
Trasforma il grafo dei concetti in un piccolo pianeta primordiale abitato da dinosauri e rettili preistorici in stile **Elden Beast** (*Elden Ring*), differenziati con le **7 variabili visive di Jacques Bertin**.

> **Privacy & Nessun dato personale:** questa repository non contiene alcuna nota personale o file del Second Brain dell'autore. All'avvio senza un vault collegato mostra automaticamente un ecosistema dimostrativo.

## Come collegare il tuo Vault Obsidian

### 1. App macOS (`w planet.app`)
1. Apri `w planet.app` (se è il primo avvio su un nuovo Mac, fai tasto destro → *Apri* se richiesto da Gatekeeper).
2. Clicca sul pulsante **"Collega Vault"** nel banner (oppure dal menu in alto **`w planet` → `Collega Vault Obsidian…`**, o dalla barra macOS **`w planet` → `Collega Vault Obsidian…`** / `⌘O`).
3. Seleziona la cartella del tuo vault Obsidian nel Finder. La scelta viene salvata automaticamente.

### 2. Da Browser / Terminale (macOS, Windows, Linux)
```bash
python3 -m server.app --vault "/percorso/del/tuo/vault-obsidian"
```
Poi apri `http://127.0.0.1:4325` nel browser. Puoi anche avviare `python3 -m server.app` senza argomenti e collegare o cambiare vault in qualsiasi momento dal menu **`w planet` → `Collega Vault Obsidian…`**.

Per una guida illustrata passo-passo consulta **[docs/Guida_Collegamento_Obsidian.pdf](docs/Guida_Collegamento_Obsidian.pdf)**.

## Caratteristiche principali

- **Genesi autonoma (Louvain deterministico):** i gruppi di `>= 3` concetti collegati generano un dinosauro; le note isolate o coppie (`1–2` concetti) restano *organismi / plancton stellare* nel brodo primordiale o attorno al pianeta.
- **Equilibrio costante dei 3 regni (`~1/3` ciascuno):** sempre lo stesso numero (scarto massimo `1`) di creature che volano (*Cielo*), camminano (*Terraferma*) e nuotano (*Oceano*).
- **Carnivori ed erbivori in convivenza pacifica:** **T-Rex**, **Spinosauro** (lungo le coste), **Velociraptor**, **Mosasauro**, **Pteranodonte / Quetzalcoatlus**, insieme a **Brachiosauro**, **Triceratopo** e **Stegosauro**, con animazioni di schiusa, ciclo giorno/notte, meteo e paesaggio sonoro spaziale.
- **Le 7 variabili visive di Bertin:** Posizione, Dimensione, Forma, Colore, Valore, Grana e Orientamento.

## Build & Installazione macOS

```bash
chmod +x macos-app/build_app.sh
./macos-app/build_app.sh
```

Per installare `w planet.app` direttamente sulla Scrivania:

```bash
./macos-app/build_app.sh --install-desktop
```

## Controlli Contemplativi

- **Orbita Planetaria (Livello 1):** trascina per orbitare, scroll/pinch per zoom, hover su un dinosauro o organismo per l'anteprima.
- **Compagno di Viaggio (Livello 2):** click su un dinosauro per agganciare la camera e viaggiare al suo fianco.
- **Immersione nella Costellazione (Livello 3):** zoom ravvicinato o click su una stella per illuminare i suoi filamenti e aprire la nota con **"Apri in Obsidian"**.
- **`⌘K`:** ricerca istantanea di note, dinosauri e organismi.
- **`H`:** modalità contemplativa (nasconde l'HUD).
- **`M`:** attiva/silenzia audio.
- **`Esc` o doppio click:** risale di un livello (`Stella → Dinosauro → Orbita`).

## Test Automatici

```bash
python3 -m unittest discover -s server/tests -v
node --test web/tests/*.mjs
```
