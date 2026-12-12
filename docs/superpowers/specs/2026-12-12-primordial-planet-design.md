---
title: Primordial Planet — Design Document
date: 2026-12-12
status: draft-for-approval
author: wasdelo + Antigravity
project_dir: /Users/luigisorace/.gemini/antigravity/scratch/primordial-planet
vault_source: ~/Desktop/Second Brain
---

# Primordial Planet — Design Document

## 1. Intento e Perché (*Intent & Why*)

**Primordial Planet** è un'applicazione desktop nativa per macOS, esterna al Second Brain ma collegata ad esso in tempo reale in sola lettura, nata con uno scopo **visivo, contemplativo ed esplorativo**.

Anziché mostrare la rete di note come un classico grafo piatto 2D di nodi e linee, l'app trasforma l'intero vault in un **piccolo pianeta primordiale notturno/crepuscolare in 3D**, abitato da dinosauri e rettili preistorici realizzati in stile **Elden Beast** (*Elden Ring*): creature eteree dal corpo semitrasparente vetro-cosmico, percorse da nebulose e filamenti nervosi dorati, al cui interno brillano costellazioni di stelle.

* Ogni **stella** incastonata nel corpo di una creatura rappresenta un **concetto reale** del Second Brain.
* I **filamenti luminosi interni** ed esterni rappresentano i collegamenti (`[[wikilink]]`) tra concetti.
* I gruppi di concetti emergono autonomamente dalla struttura del grafo e prendono vita come creature di stazza proporzionale al numero di concetti, che si muovono e interagiscono pacificamente tra cielo, terraferma e oceano, differenziate con rigore tramite le **7 variabili visive di Jacques Bertin**.

---

## 2. Obiettivi, Non-Obiettivi e Anti-Obiettivi

### Goals (Obiettivi)
1. **Genesi 100% autonoma delle creature:** nessun mapping rigido manuale ("1 cartella = 1 dinosauro"); i gruppi di concetti emergono automaticamente dalla topologia del grafo tramite community detection.
2. **Equilibrio costante dei tre regni (`~1/3 · ~1/3 · ~1/3`):** sul pianeta è sempre mantenuto un numero quasi identico di creature che volano (Cielo), che camminano (Terraferma) e che nuotano (Oceano), con scarto massimo garantito di `1` creatura.
3. **Carnivori famosi sempre presenti in convivenza pacifica:** specie predatorie iconiche (**T-Rex**, **Spinosauro**, **Velociraptor**, **Mosasauro**, **Pteranodonte / Quetzalcoatlus**) popolano sempre il pianeta insieme agli erbivori (**Brachiosauro**, **Triceratopo**, **Stegosauro**, **Plesiosauro**, **Ittiosauro / Manta**), muovendosi e comunicando pacificamente.
4. **Grammatica di Bertin completa:** tutte e **7 le variabili visive di Bertin** (Posizione, Dimensione, Forma, Colore, Valore, Grana, Orientamento) sono mappate in modo leggibile, coerente e ispezionabile alle proprietà strutturali e semantiche del grafo.
5. **Regia contemplativa a 3 livelli:** passaggio fluido da *Orbita Planetaria* → *Compagno di Viaggio* (seguendo un dinosauro) → *Immersione nella Costellazione* per esplorare le singole stelle, leggerne l'estratto e aprirle in Obsidian.
6. **Collegamento live e zero attrito:** apertura istantanea tramite app `.app` dedicata su Mac e aggiornamento reattivo quando cambiano i file Markdown del vault.

### Non-Goals (Non-Obiettivi)
* Non è un editor di note Markdown, né un sostituto di Obsidian o di `wasdelo brain OS` (niente form di editing, gestione mail, task management o pipeline AI di ingestion).
* Non modifica, sposta o cancella mai file all'interno di `~/Desktop/Second Brain`.

### Anti-Goals (Cosa renderebbe il progetto un fallimento anche se funzionasse)
* Silhouette informi o "blob" generici in cui non si riconosce a colpo d'occhio un T-Rex da un Brachiosauro o da un Mosasauro.
* Un pianeta e un'illuminazione troppo chiari o saturi che "bruciano" il contrasto delle stelle interne e distruggono l'atmosfera mistica *Elden Beast*.
* Comportamenti aggressivi, combattimenti o predazione tra carnivori ed erbivori.
* Interfaccia invadente stile dashboard analitica piena di pannelli fissi che rovina la contemplazione.
* Dipendenza dall'avere `wasdelo brain OS` avviato in background (che va in auto-stop dopo 15 minuti di inattività).

---

## 3. Vincoli (*Constraints*)

* **Piattaforma & Hardware:** macOS 14+ su Apple Silicon (`arm64`), progetto indipendente ospitato in `/Users/luigisorace/.gemini/antigravity/scratch/primordial-planet` con bundle nativo `Primordial Planet.app`.
* **Sorgente dati read-only:** il vault Markdown è letto in **modalità strictly read-only** da `~/Desktop/Second Brain` (sovrascrivibile tramite variabile d'ambiente `WASDELO_VAULT_PATH`).
* **Filtro conoscenza pura (coerente col Grafo 2.0):** esclusione automatica di `99 - Sistema/Template/` e filtraggio predefinito delle note di rumore (`mail` e `system`), attivabili solo tramite un toggle discreto opzionale nell'HUD.
* **Isolamento di rete locale:** il sidecar locale dell'applicazione usa una porta dedicata (`http://127.0.0.1:4325`), evitando qualsiasi conflitto con la porta `4321` di `wasdelo brain OS`.

---

## 4. Approcci Valutati e Scelta (*Approaches*)

| Approccio | Descrizione | Pro | Contro | Esito |
|---|---|---|---|---|
| **1. App Mac nativa leggera (`Cocoa / WKWebView` + sidecar Python read-only) + Three.js + GLSL Custom Shaders + Creature Procedurali Scolpite** | Finestra macOS nativa con `WKWebView` accelerata Metal, sidecar Python stdlib per parsing/Louvain/Bertin, scheletri cinematici procedurali su sfera con shader Fresnel/volumetrico e `UnrealBloomPass`. | Controllo artistico totale sull'effetto *Elden Beast*; zero poligoni interni sporchi nelle trasparenze; stazza scalabile da 3 a 60+ stelle; camminata/nuoto adattati alla curvatura sferica; bundle leggero. | Richiede cura matematica nella definizione dei profili anatomici procedurali per mantenere silhouette iconiche e riconoscibili. | **SCELTO** |
| **2. App Mac + Three.js con modelli `.glb` pre-modellati e shader traslucido** | Stesso backend e wrapper macOS, ma usando mesh `.glb` statiche/pre-animate scaricate o importate. | Anatomia dei dinosauri già pronta. | Difficile trovare modelli coerenti per tutte le specie; geometrie interne sovrapposte creano artefatti quando rese traslucide; animazioni piatte inadatte a un piccolo pianeta curvo. | Scartato |
| **3. Motore di gioco Godot 4 esportato per macOS** | Intero progetto costruito in Godot 4 con gravità sferica nativa e visual shader. | Motore 3D potente per logiche di gioco complesse. | Richiede editor esterno pesante sul Mac; iterazione più lenta su algoritmi di grafo, UI tipografica minimale e integrazione col resto dell'ecosistema. | Scartato |

---

## 5. Specifiche di Design

*(Nota di tracciabilità: dove una decisione non era esplicitata nella conversazione, è contrassegnata come **Scelta progettuale proposta**).*

### 5.1 Pipeline del Grafo, Genesi Autonoma e Regola dei Tre Regni (`1/3 · 1/3 · 1/3`)

1. **Estrazione del grafo e regole di categorizzazione (Allineato a `wasdelo brain OS` + scelte progettuali proposte):**
   * Il sidecar Python scansiona ricorsivamente i file `.md` del vault (escludendo directory nascoste e `99 - Sistema/Template/`).
   * **Categorizzazione file:** segue esattamente le stesse regole di `wasdelo brain OS`:
     * *Conoscenza attiva:* `courses` (`03 - Risorse/Fonti/Corso - *`), `handwritten` (`Appunti a mano - *`), `lessons` (`Lezione *`), `sources` (altre fonti in `03 - Risorse/Fonti/`), `atomic` (`03 - Risorse/Note Atomiche/`), `projects` (`01 - Progetti/`, escluso `Indice Progetti.md`), `inbox` (`00 - Inbox/`), `daily` (`05 - Daily/`), `areas` (`02 - Aree/`).
     * *Rumore filtrato di default:* `mail` (`03 - Risorse/Mail IED/`) e `system` (tutto il resto, incluso `99 - Sistema/`).
   * **Estrazione `[[wikilink]]` e gestione link irrisolti (Scelta progettuale proposta):** vengono ignorati gli embed multimediali (`![[...]]` verso immagini/audio/PDF) e i `[[wikilink]]` irrisolti (*dangling links* senza file `.md` esistente nel vault, così ogni stella in Livello 3 ha sempre un estratto reale e un link `obsidian://open` funzionante). Non vengono creati nodi virtuali per testi/tag privi di nota.
   * **Grafo semplice non orientato:** gli archi tra note esistenti sono unici/binari (non multi-grafo) così che tutte le metriche normalizzate (`Grana` e `T(c)`) restino strettamente nell'intervallo `[0.0, 1.0]`.
   * **Separazione tra Hub strutturali (`MOC`/`Corsi`) e Clustering (Scelta progettuale proposta):** per garantire che i dinosauri emergano autonomamente dalle reali affinità tra concetti (Goal 1) anziché collassare in macro-blocchi rigidi attorno alle MOC/Corsi, i nodi `areas` (`MOC - *`) e `courses` (`Corso - *`) fungono da metadato semantico (per dedurre l'Area tematica e il Colore di Bertin), mentre l'algoritmo di community detection agisce sul sottografo concettuale (`atomic`, `lessons`, `handwritten`, `sources`, `projects`, `inbox`, `daily`) o assegna peso ridotto (`0.2`) ai collegamenti verso hub strutturali solo se necessario a connettere note isolate. *(In questa versione iniziale di riferimento: esclusione degli hub `areas`/`courses` da Louvain e loro uso come attributo semantico).*
2. **Community Detection autonoma e scala attesa (Richiesta di wasdelo + calibrazione proposta):**
   * *Scala del vault:* il vault attuale conta ~23 Note Atomiche e alcune decine di lezioni/fonti/progetti (~60–150 nodi di conoscenza oggi, in crescita prevista fino a 300–600 nodi nel corso del Master).
   * *Algoritmo:* Louvain deterministico in pure Python (ordinamento stabile dei nodi per path prima dell'esecuzione, seed fisso) per garantire che le creature mantengano specie e identità stabili tra un avvio e l'altro.
   * *Risoluzione adattiva e post-processing `6–18` creature (Scelta progettuale proposta):* il parametro `resolution` viene auto-calibrato nel range `0.6 – 2.0`. Se il numero di comunità valide (`>= 3` concetti) resta comunque `> 18`, si esegue un **merge deterministico** delle comunità più piccole verso il vicino con più archi condivisi; se `< 6` (e i nodi collegati sono `>= 18`), si esegue uno **split deterministico** (sotto-Louvain locale) della comunità più grande, così da mantenere sempre un ecosistema equilibrato e leggibile sul piccolo pianeta.
   * *Soglia di condensazione (Scelta progettuale proposta):*
     * Comunità con **`>= 3` concetti** → generano un **Dinosauro** vero e proprio.
     * Nodi isolati (`1` concetto) o coppie (`2` concetti) → diventano **Plancton / Lucciole Stellari** libere che orbitano a pelo d'acqua e nell'atmosfera bassa, pronte a condensarsi in una nuova creatura non appena acquisiscono un terzo concetto collegato.
3. **Partizione Equilibrata Cielo / Terraferma / Oceano (Richiesta di wasdelo + formula proposta):**
   * Per ogni cluster `c` (con `|V_c| >= 3`), viene calcolato l'**Indice di Trasversalità `T(c)`** in `[0.0, 1.0]`:
     `T(c) = 0.65 * (archi_uscenti(c) / max(1, archi_totali(c))) + 0.35 * (num_aree_tematiche_distinte(c) / max(1, num_aree_totali_vault))`
     *(tie-breaker deterministico: grado medio decrescente, poi path lessicografico dell'hub principale)*.
   * I `K` dinosauri vengono ordinati per `T(c)` decrescente e ripartiti in **3 terzili bilanciati**:
     * **Primo terzo (`~33%`) → CIELO (Volanti):** i cluster più trasversali che connettono aree diverse sorvolando il pianeta.
     * **Secondo terzo (`~33%`) → TERRAFERMA (Terrestri):** i cluster intermedi, radicati nei continenti.
     * **Ultimo terzo (`~33%`) → OCEANO (Marini):** i cluster più raccolti, specializzati e profondi.
   * *Regola dei resti (Scelta progettuale proposta):* sia `q = floor(K / 3)` e `r = K mod 3`.
     * Se `r == 0`: `(q, q, q)`.
     * Se `r == 1`: `(Cielo: q, Terra: q+1, Oceano: q)`.
     * Se `r == 2`: `(Cielo: q+1, Terra: q+1, Oceano: q)`.
     * In ogni configurazione (`K >= 3`), la differenza tra i tre regni non supera mai `1` creatura. (In caso estremo di vault quasi vuoto con `K < 3`, l'ordine di popolamento è Terraferma → Cielo → Oceano senza errori).

---

### 5.2 Le 7 Variabili Visive di Jacques Bertin in 3D Dinamico

| # | Variabile di Bertin | Codifica Visiva sul Pianeta 3D | Dato del Grafo e Normalizzazione |
|---|---|---|---|
| **1** | **Posizione** | **Regno / Quota sul pianeta** (fascia orbitale aerea vs continenti/coste vs profondità oceanica) + **attrazione morbida** verso le creature collegate da `wikilink` inter-cluster | **Indice di Trasversalità `T(c)`** (terzile Cielo/Terra/Oceano) + forza dei legami inter-cluster |
| **2** | **Dimensione** | **Stazza 3D della creatura** (lunghezza spina dorsale e volume corporeo proporzionali a `N^(1/3)` normalizzati) | **Numero di concetti (`N`)** contenuti nel cluster |
| **3** | **Forma** | **Specie / Silhouette anatomica** (con carnivori famosi garantiti) | **Ruolo topologico interno** (dominanza dell'hub, legami verso il mare, compattezza/diametro) |
| **4** | **Colore** | **Tinta della nebulosa interna e del bordo Fresnel** (palette tematica distinta; **oro astrale puro** per cluster multi-area bilanciati senza area dominante > 50%) | **Area / Dominio tematico prevalente** (dedotta da frontmatter `area`, `corso`, `tags` `area/...`; fallback `"Trasversale"`) |
| **5** | **Valore** | **Luminosità e radianza** del nucleo toracico e della pelle semitrasparente (da vetro fumé embrionale a luce eterea intensa) | **Padronanza / Maturità media `[0..1]`:** su note atomiche `padronanza / 5.0` (scala SRS `0–5`); sulle altre note mappatura da `stato` (`consolidata`/`attivo` = `0.8`, `in-corso` = `0.5`, `bozza` = `0.2`, assente = `0.4`) |
| **6** | **Grana (Texture)** | **Densità e granularità della materia cosmica interna** (nebulosa finissima e compatta vs particolato cristallino rado) | **Densità di connessione interna** (`2 * E_int / (N * (N - 1))`, rigorosamente in `[0..1]`) |
| **7** | **Orientamento** | **Inclinazione e apertura delle creste / filamenti dorsali di luce** (stile "ali nervose" dell'Elden Beast: spiegate verso l'alto a `75°–85°` vs distese lungo il dorso a `15°–25°`) | **Vitalità / Attività recente `[0..1]`:** frazione di note del cluster create/modificate negli ultimi `14 giorni` o con `prossimo_ripasso <= today` |

---

### 5.3 Catalogo delle Specie e Regola "Carnivori Famosi Sempre Presenti"

All'interno di ciascun regno, l'assegnazione delle specie avviene per ranking deterministico affinché i carnivori più riconoscibili siano sempre presenti finché c'è almeno 1 creatura (o 2/3 per i ranghi successivi) in quel regno:

#### Regno Terrestre (`Terraferma`)
1. **T-Rex** *(sempre assegnato al cluster terrestre #1 per Dominanza Hub `max_degree / avg_degree`)*:
   * Bipede massiccio, cranio squadrato profondo, fauci accennate da luce, zampe anteriori corte, passo pesante e solenne.
2. **Spinosauro** *(assegnato al cluster terrestre #1 per numero di archi verso cluster Oceanici, se presenti `>= 2` dinosauri terrestri)*:
   * Muso allungato e **grande vela dorsale luminosa a ventaglio**; il suo steering privilegia le **fasce costiere** tra terra e mare.
3. **Velociraptor** *(assegnato al cluster terrestre rimanente con maggiore vitalità/compattezza, se presenti `>= 3` dinosauri terrestri)*:
   * Agile, postura orizzontale bilanciata da lunga coda tesa, falcata rapida e curiosa.
4. **Erbivori iconici** *(per eventuali altri cluster terrestri, dal 4° in poi, in base alla forma interna del sottografo)*:
   * **Brachiosauro:** collo lungo eretto (per reti ad alto diametro / a catena).
   * **Triceratopo:** collare osseo luminescente e 3 corna (per reti molto dense).
   * **Stegosauro:** doppie placche dorsali luminose alternate e coda uncinata (per reti distribuite/equilibrate).

#### Regno Oceanico (`Oceano`)
1. **Mosasauro** *(sempre assegnato al cluster marino #1 per stazza / dominanza)*:
   * Grande rettile marino serpentiforme, testa potente e lunga coda propulsiva a movimento ondulatorio laterale.
2. **Plesiosauro** *(assegnato ai cluster marini a più alto diametro)*:
   * Corpo a goccia, 4 pinne ampie e lungo collo sinuoso.
3. **Ittiosauro / Manta Cosmica** *(assegnato ai cluster marini più compatti/densi)*:
   * Profilo idrodinamico veloce con scia di particelle bioluminescenti.

#### Regno Aereo (`Cielo`)
1. **Pteranodonte** *(sempre assegnato al cluster volante #1 per compattezza / vitalità)*:
   * Cresta cranica affusolata verso il retro e ampie ali a membrana traslucida con venature stellari.
2. **Quetzalcoatlus** *(assegnato al cluster volante di stazza maggiore se presenti `>= 2` creature volanti)*:
   * Colosso dei cieli dal collo lungo e apertura alare maestosa che plana nelle correnti alte.

---

### 5.4 Estetica "Elden Beast", Costellazione Interna e Pianeta

1. **Anatomia Procedurale + Materiale GLSL Elden Beast (Scelta progettuale proposta):**
   * Ogni specie è definita da un **rig cinematico procedurale** (spina dorsale multi-segmento con moto sinusoidale di camminata/nuoto/battito d'ali + arti con Inverse Kinematics ancorati alla normale sferica locale del terreno).
   * La superficie corporea è generata proceduralmente attorno alla spina dorsale tramite profili radiali/ellittici scolpiti per ciascuna specie (cranio T-Rex, vela Spinosauro, collare Triceratopo, ali Pteranodonte, ecc.) così da ottenere una **pelle singola continua e pulita** priva di geometrie interne sovrapposte.
   * **Shader GLSL custom + Post-processing:**
     * Base semitrasparente profonda (`depthWrite: false`, blending calibrato) con **bordo Fresnel iridescente** (varia col *Colore* e *Valore* di Bertin).
     * Volume interno animato con **Simplex/FBM 3D noise** che simula la polvere di nebulosa cosmica (scala e densità guidate dalla *Grana* di Bertin).
     * **Filamenti nervosi/ali dorsali:** appendici di luce che emergono dal dorso inclinate secondo l'*Orientamento* di Bertin.
     * `UnrealBloomPass` selettivo (soglia luminanza calibrata perché brillino le stelle, i filamenti e i bordi Fresnel senza impastare l'immagine).
2. **Distribuzione delle Stelle-Concetto dentro il Corpo:**
   * Il concetto con `degree` massimo nel cluster occupa il **Nucleo Toracico** (la "cicatrice/cuore dorato" brillante, più grande e pulsante).
   * Tutte le altre stelle-concetto vengono ancorate in **coordinate locali relative ai segmenti vertebrali** (collo, dorso, fianchi, coda, cresta/ali) così da deformarsi e respirare in perfetta sincronia col corpo della creatura senza mai uscirne.
   * I `[[wikilink]]` interni al cluster sono resi come **curve di Bézier luminose** tra le coordinate dinamiche delle rispettive stelle.
3. **Il Piccolo Pianeta Primordiale:**
   * Sfera compatta generata con noise procedurale coerente (continenti basaltici/ossidiana scuri con venature discrete di flora bioluminescente a bassa luminosità, montagne morbide e fascia costiera ben leggibile).
   * **Oceani semitrasparenti** con shader d'acqua notturna riflettente che permettono di vedere nitidamente Mosasauri e Plesiosauri nuotare sotto la superficie.
   * Cielo stellato profondo attorno al pianeta e atmosfera sottile con alone crepuscolare al limbo.

---

### 5.5 Comportamento Pacifico e Incontri tra Creature

* **Locomozione sferica autonoma:** ogni dinosauro percorre la sfera secondo *steering behaviors* morbidi (wandering su geodetiche, evitamento pendenze estreme, permanenza nel proprio bioma: terraferma, costa per Spinosauro, acqua profonda per marini, fascia orbitale per volanti).
* **Attrazione pacifica per affinità:** i dinosauri che condividono link-ponte tendono dolcemente a gravitare in zone vicine del pianeta.
* **Incontro / Saluto Pacifico:** quando due dinosauri con `wikilink` in comune (o anche di specie diverse) passano entro un raggio di incontro, rallentano, inclinano leggermente il capo l'uno verso l'altro in segno di riconoscimento:
  * Eventuali carnivori emettono un **"ruggito silenzioso"** puramente visivo (un'onda anulare dorata di luce che si propaga nell'aria/acqua).
  * Se condividono `wikilink` trasversali, tra le rispettive **stelle-ponte** si accendono per alcuni secondi dei **filamenti dorati inter-creatura** che attraversano lo spazio mostrando la connessione concettuale viva tra i due gruppi.

---

### 5.6 Regia Contemplativa e Interazione Utente

1. **Livello 1 — Orbita Planetaria (Avvio):**
   * Camera orbitale con inerzia/damping attorno al pianeta; rotazione libera con drag mouse/trackpad e zoom con rotella/pinch.
   * Hover leggero su una creatura mostra un tooltip minimale fluttuante (Specie + Tema dominante + numero di concetti).
   * **Micro-HUD a scomparsa** in un angolo discreto:
     * Pulsante/pannello **Legenda delle 7 Variabili di Bertin** (con possibilità di evidenziare o ispezionare la mappatura di una variabile).
     * Toggle opzionale discreto `Mostra Sistema/Mail` (spento di default).
     * Pulsante rapido `Reset Orbita`.
2. **Livello 2 — Compagno di Viaggio (Click su un dinosauro):**
   * Transizione cinematografica fluida della camera che si aggancia al frame locale del dinosauro scelto, viaggiando al suo fianco mentre cammina, nuota o plana sul pianeta.
   * Appare una card laterale minimale traslucida (stile vetro scuro) con: **Specie & Regno**, titolo tematico del cluster, conteggio stelle, e il **profilo sintetico delle sue 7 variabili di Bertin**.
3. **Livello 3 — Immersione nella Costellazione (Zoom ravvicinato o click su una stella):**
   * Avvicinando ulteriormente lo zoom (o cliccando il pulsante/stella interna), l'opacità del manto esterno della creatura si attenua dolcemente lasciando in primo piano le **stelle-concetto** con i loro titoli leggibili e i filamenti interni.
   * Cliccando una **stella**:
     * Si illuminano tutti i suoi `[[wikilink]]` (sia interni al dinosauro che eventuali archi luminosi verso stelle ospitate dentro *altri* dinosauri del pianeta).
     * La card mostra titolo, tag, stato SRS/padronanza, un **estratto della nota Markdown** e il pulsante **"Apri in Obsidian"** (`obsidian://open?vault=Second%20Brain&file=...`).
   * Tasto `Esc` o doppio click nello spazio vuoto risale gradualmente di livello (`Stella → Compagno di Viaggio → Orbita Planetaria`).

---

## 6. Architettura Tecnica macOS

```text
/Users/luigisorace/.gemini/antigravity/scratch/primordial-planet/
├── docs/
│   └── superpowers/specs/
│       └── 2026-12-12-primordial-planet-design.md
├── server/
│   ├── app.py                  # Server HTTP/SSE su 127.0.0.1:4325 + file watcher vault
│   ├── vault_parser.py         # Scansione read-only Markdown/YAML + wikilinks
│   ├── graph_ecosystem.py      # Louvain deterministico + terzili + specie + 7 variabili Bertin
│   └── tests/                  # Unit test su clustering, regola 1/3, specie garantite, Bertin
├── web/
│   ├── index.html
│   ├── styles.css              # Stile notturno traslucido minimale
│   ├── vendor/                 # Three.js + EffectComposer/UnrealBloomPass in locale (zero CDN runtime)
│   └── src/
│       ├── main.js             # Scena, loop, SSE live reload, post-processing
│       ├── planet.js           # Sfera primordiale, biomi, oceano traslucido, lucciole
│       ├── shaders/            # Vertex/Fragment GLSL (Elden Beast Fresnel, nebula, stelle, onde)
│       ├── creatures/          # Rig cinematico, IK sferica, profili anatomici specie, steering
│       ├── constellation.js    # Stelle interne, cuore hub, filamenti Bézier interni & inter-creatura
│       └── camera_hud.js       # Regia 3 livelli, raycasting stelle/dinosauri, legenda Bertin
└── macos-app/
    ├── main.m                  # Cocoa + WKWebView wrapper nativo (gestisce ciclo vita sidecar :4325)
    ├── Info.plist
    ├── make_icon.m             # Generatore icona .icns
    └── build_app.sh            # Compilazione arm64-apple-macosx14.0 + codesign -> Primordial Planet.app
```

### Dettagli operativi importanti (Scelte progettuali proposte)
* **Destinatario & Runtime Python locale:** `Primordial Planet.app` è costruita per il **Mac locale di wasdelo** (`arm64` macOS 14+, uso personale). In `main.m`, come già collaudato in `wasdelo brain OS.app`, l'app individua automaticamente l'interprete Python 3 locale (`~/.local/bin/python3`, `/opt/homebrew/bin/python3`, `/usr/local/bin/python3`, `/usr/bin/python3`). Il sidecar usa **esclusivamente la standard library Python 3** (zero pacchetti esterni da installare; Louvain in pure Python). In assenza di un interprete eseguibile, mostra un messaggio chiaro in UI.
* **Dipendenze zero a runtime (Frontend 3D):** Three.js e gli shader/post-processing saranno inclusi localmente dentro `web/vendor/` (nessuna dipendenza da internet/CDN per aprire l'app).
* **Scalabilità grafica a 60fps:** uso di `InstancedMesh` per il plancton stellare/particelle di nebulosa e curve batched per i filamenti; in *Livello 3 (Immersione)* le etichette testuali vengono mostrate in modo pulito solo sulle stelle vicine al focus / hover per mantenere leggibilità e fluidità anche se un cluster cresce oltre 50–100 note.
* **Live sync senza polling pesante:** il sidecar controlla i timestamp `mtime` dei `.md` ogni `2.5s`; solo se cambia un file ricalcola il payload e invia un evento su SSE `/api/events`, così il client aggiorna le stelle con animazione morbida senza resettare la camera.
* **Gestione lifecycle:** a differenza di `wasdelo brain OS` (che è un servizio persistente da 15 min di timeout), `Primordial Planet.app` avvia il proprio sidecar dedicato all'apertura della finestra e lo **termina pulitamente alla chiusura della finestra**, senza lasciare processi appesi.

---

## 7. Cosa Resta al Builder (*What's Left to the Builder*)

I seguenti aspetti di dettaglio ingegneristico ed estetico sono lasciati alla discrezionalità del builder nella fase di pianificazione e sviluppo:
1. Calibrazione precisa delle curve matematiche e dei raggi trasversali dei profili anatomici delle 9–10 specie (T-Rex, Spinosauro, Velociraptor, Brachiosauro, Triceratopo, Stegosauro, Mosasauro, Plesiosauro, Ittiosauro, Pteranodonte, Quetzalcoatlus).
2. Parametri numerici di illuminazione, soglia/intensità `UnrealBloomPass`, scala del Pianeta (es. raggio sfera, altitudine montagne e quota volo) e velocità di locomozione.
3. Palette cromatica esatta per le aree del Second Brain in armonia con l'estetica *Elden Beast* notturna.
4. Struttura interna dei moduli Python/JS, strategia di bundling locale di Three.js e suite di test automatici per la pipeline di clustering/terzili/specie.
