# Stereo Lab

Tutorial pratico sulle camere stereo, servito come pagina web da una Jetson Orin Nano con la camera stereo Waveshare
IMX219-83. Ogni capitolo unisce una spiegazione breve, le immagini dal vivo delle due camere e un esperimento da fare
sul banco o sul campo. L'interfaccia è disponibile in italiano e in inglese.

English version of this document: [README.md](README.md).

## Capitoli

| N. | Capitolo | Che cosa si prova |
|----|----------|-------------------|
| 1 | Due occhi: la coppia stereo | le due immagini, la disparità misurata a mano, l'anaglifo |
| 2 | Calibrazione | dati di targa, allineamento rapido, scacchiera |
| 3 | Rettifica e geometria epipolare | linee epipolari prima e dopo la rettifica |
| 4 | Disparità | block matching, SGBM, SGM su GPU, con i loro parametri |
| 5 | Profondità e misura di distanza | distanza di un punto, lunghezza tra due punti, taratura con una distanza nota |
| 6 | La legge dell'errore | esperimento con il metro a nastro: rumore e scarto contro la curva teorica, file CSV |
| 7 | Nuvola di punti 3D | nuvola dal vivo, pianta dall'alto, allineamento alla gravità, file PLY |
| 8 | Dove la stereo fallisce | mappa delle cause di mancata misura, ritardo tra gli scatti, errore da movimento |
| 9 | Applicazioni | allarme di prossimità con vista dall'alto, oggetti con distanza, piano d'appoggio e misura di un oggetto |
| 10 | Progetta la tua stereo camera | calcolatore: baseline, focale, pixel, requisito di errore a una distanza |
| 11 | Geometria e reti neurali | profondità da una sola immagine e fusione con la stereo in una mappa densa in metri |
| 12 | Sensore inerziale | inclinazione e rollio dal vivo, orizzonte nell'immagine, pianta raddrizzata, taratura degli assi |
| ▸ | Demo completa | due o quattro riquadri a scelta, sovrapposizioni, tutti i parametri, presentazione a schermo intero |

## Requisiti

- Jetson Orin Nano con JetPack 7. Sviluppato su una Jetson Orin Nano Super developer kit con JetPack 7.2.2,
  Python 3.12, OpenCV 4.8, VPI 4.1 e TensorRT 11.4.
- Camera stereo Waveshare IMX219-83 sui due connettori CSI, con l'overlay `imx219-dual` attivo.
- Moduli Python: GStreamer (PyGObject), OpenCV, numpy, scipy, VPI, TensorRT e smbus2. La Jetson usata per lo sviluppo
  li aveva tutti; su un sistema nuovo vanno controllati numpy, scipy e smbus2.
- Il visualizzatore 3D e i grafici sono scritti senza librerie esterne, quindi la pagina funziona anche senza Internet.
- Per il capitolo 11 serve una sola volta `tools/install-neural.sh`: scarica la rete Depth Anything V2 Small e
  costruisce il motore TensorRT in `models/`.
- Per il capitolo 12 il sensore inerziale della scheda va collegato al connettore a 40 pin: SDA al pin 3, SCL al pin 5.

## Avvio

    ./stereo-lab.sh start      # poi apri l'indirizzo che stampa, porta 8090
    ./stereo-lab.sh stop | restart | status | log

I sensori si accendono quando una pagina è aperta e tornano in standby 25 secondi dopo che l'ultima è stata chiusa.
Le due camere possono essere usate da un solo programma alla volta.

## Lingue

La pagina parte nella lingua del browser, italiano o inglese. Il selettore è in fondo all'indice dei capitoli e la
scelta resta memorizzata nel browser. `?lang=en` oppure `?lang=it` nell'indirizzo forza una lingua.

L'italiano è la lingua dei sorgenti: i testi dell'interfaccia passano da `T('testo in italiano')` e la versione inglese
sta in `static/lang-en.js`, con il testo italiano come chiave. I testi delle lezioni sono in `static/chapters.js`
(italiano) e `static/chapters.en.js` (inglese). I messaggi prodotti dal server portano entrambe le lingue, così due
persone possono usare la stessa Jetson in lingue diverse. Le poche scritte disegnate dentro le immagini seguono la
lingua dell'ultima pagina aperta.

## Le tre calibrazioni

Il menu «Calibrazione in uso» sceglie tra tre livelli. I file stanno in `data/`.

1. **Dati di targa.** Focale 2,6 mm, pixel da 1,12 µm, baseline 60 mm, lenti ideali e camere parallele. Serve a mostrare
   cosa succede senza calibrazione: sull'esemplare usato per lo sviluppo lo stesso dettaglio sta 26 pixel più in basso
   in una delle due immagini.
2. **Allineamento rapido** (`calib_quick.json`). Usa i dettagli della scena, senza scacchiera. Stima quattro grandezze della
   camera destra rispetto alla sinistra: inclinazione, rotazione attorno all'asse ottico, rapporto tra le focali e spostamento
   verticale del centro ottico. Porta l'errore verticale sotto il mezzo pixel. Lascia ignota la convergenza tra le due
   camere, quindi le distanze sono indicative finché non si esegue la **taratura con una distanza nota** del capitolo 5:
   una sola distanza misurata con il metro.
3. **Scacchiera** (`calib_chess.json`). Calibrazione completa di lenti e geometria: l'unica che dà distanze affidabili su
   tutto il campo. La pagina `/target` mostra la scacchiera a schermo o da stampare.
   Con la scacchiera su uno schermo va scelta l'esposizione «Alte luci protette»: uno schermo è molto più luminoso
   della stanza, in automatico risulta bruciato e gli angoli spariscono. Finché la raccolta è accesa e la scacchiera
   non viene trovata, l'ultima coppia di immagini resta in `data/diag_left.jpg` e `data/diag_right.jpg`.

## Demo completa

L'ultima voce dell'indice riunisce tutte le funzioni in una pagina sola, pensata per la dimostrazione.

- Ogni riquadro ha un menu: camera, anaglifo, disparità, profondità, profondità con la rete, cause di mancata misura,
  ostacoli, vista dall'alto, altezze sul piano, nuvola 3D, pianta 3D.
- Quattro scenari pronti: Robot, Misura, 3D, Reti. Ogni scelta resta memorizzata nel browser.
- Sovrapposizioni: oggetti con distanza, misura con uno o due clic, allarme di prossimità, orizzonte, nuvola raddrizzata.
- «Mostra o nascondi i comandi» lascia solo i riquadri, «Schermo intero» toglie anche la cornice del browser.
- Con tutto acceso la Jetson elabora circa 5 immagini al secondo. Per una dimostrazione fluida conviene accendere
  solo ciò che serve allo scenario.

## Reti neurali

- **Oggetti** (capitolo 9). Stereo Lab carica un motore YOLO per TensorRT da `models/yolo26n_fp32.engine`, oppure dal
  percorso indicato in `STEREOLAB_YOLO_ENGINE`. Si aspetta un ingresso con l'immagine e un'uscita di 84 × 8400 valori:
  4 valori del riquadro e 80 punteggi delle classi COCO per ciascuno di 8400 candidati. La soppressione dei doppioni la
  fa Stereo Lab. Il repository non contiene modelli: va usato un motore costruito sulla propria Jetson. Tempo misurato
  con YOLO26n: circa 16 ms per immagine.
- **Profondità da una sola immagine** (capitolo 11). Depth Anything V2 Small, licenza Apache-2.0, scaricata da
  `tools/install-neural.sh` da `huggingface.co/onnx-community/depth-anything-v2-small` (99 MB). Motore TensorRT a
  32 bit, ingresso 518 × 392. Tempo misurato: circa 75 ms per immagine.
- **Fusione.** La disparità stereo viene legata all'uscita della rete con una retta, `disparità = a · rete + b`,
  ricalcolata a ogni immagine. Il risultato è una mappa senza buchi, in metri.
- Una rete che cerca le corrispondenze tra le due immagini (stereo neurale) non è inclusa.
- Il primo uso di una rete ferma le immagini per alcuni secondi: è il caricamento del motore sulla GPU.

## Sensore inerziale

Il sensore ICM20948 della scheda risponde sul bus I2C 7 all'indirizzo 0x68. Stereo Lab usa accelerometro e giroscopio
e ricava la direzione della verticale nel sistema della camera.

- Il sensore viene letto solo mentre una pagina lo usa, circa 50 volte al secondo: capitolo 12, allarme di prossimità,
  opzioni di orizzonte e di allineamento alla gravità. Senza pagine che lo usano, sul bus non passa nulla.
- Con il sensore attivo, allarme di prossimità e vista dall'alto lavorano in un sistema raddrizzato: le distanze sono
  orizzontali e le quote verticali anche a camera inclinata. L'interruttore è «Raddrizza con il sensore inerziale».
- Orientamento del chip rispetto alla camera: assi x e y opposti a quelli dell'immagine, asse z lungo l'asse ottico.
  Verifica: `python3 tools/vertical_check.py`, a Stereo Lab acceso, con il capitolo 12 aperto in un browser e con la
  camera ferma davanti a porte, armadi o spigoli di pareti. Lo script ricava la verticale dagli spigoli della scena e la confronta con quella del sensore.
- Se le due verticali differiscono, il capitolo 12 offre una taratura a due pose, salvata in `data/imu_axes.json`.
- Per escludere del tutto il sensore: `STEREOLAB_IMU=off ./stereo-lab.sh restart`.
- `tools/imu_bus_test.py` legge il sensore di continuo e registra errori e tempi di lettura, per controllare i fili.

## Tempi misurati sulla Jetson di sviluppo (820 × 616 pixel)

| Algoritmo | Tempo di calcolo | Immagini al secondo nella pagina |
|-----------|------------------|----------------------------------|
| Block matching (CPU) | circa 40 ms | 12 |
| SGBM (CPU) | circa 80–90 ms | 9 |
| SGBM a mezza risoluzione (CPU) | circa 15 ms | 15 |
| SGM su GPU (VPI, CUDA) | circa 30–35 ms | 12 |

| Funzione aggiuntiva | Tempo per immagine |
|---------------------|--------------------|
| Riconoscimento oggetti (YOLO26n, GPU) | circa 16 ms |
| Profondità da una sola immagine (Depth Anything V2 Small, GPU) | circa 75 ms |
| Tutte le funzioni insieme, sei viste aperte | circa 240 ms, cioè 4–5 immagini al secondo |

## Rete e accesso

La pagina non ha password: chi raggiunge la porta vede le immagini delle camere. Per questo `stereo-lab.sh` ascolta
solo sull'indirizzo Tailscale della Jetson, se Tailscale è installato, e su 127.0.0.1. Senza Tailscale ascolta su tutte
le interfacce. Per una dimostrazione su una rete locale:

    HOST=0.0.0.0 ./stereo-lab.sh restart

## Impostazioni locali

`data/local.env`, se presente, viene letto da `stereo-lab.sh` e resta fuori dal repository. I valori dati sulla riga di
comando hanno la precedenza.

    HOST=0.0.0.0                                  # indirizzi di ascolto, separati da virgola
    PORT=8090
    STEREOLAB_IMU=off                             # esclude il sensore inerziale
    STEREOLAB_YOLO_ENGINE=/percorso/yolo.engine   # motore YOLO tenuto altrove
    BUSY_PROCESS='altro-server-delle-camere.py'   # non parte finché questo programma usa le camere
    BUSY_HINT='come fermarlo'

## Prove senza camere

    python3 run.py --host 127.0.0.1 --port 8091 --data /tmp/prova --replay CARTELLA

`CARTELLA` contiene `left.jpg` e `right.jpg`: la coppia viene ripetuta al posto delle camere. Serve a provare la pagina
su un altro computer o a camere occupate. In questa modalità GStreamer non serve.

## File

- `stereolab/camera.py`: cattura delle due camere nella stessa pipeline GStreamer e accoppiamento delle immagini per istante di scatto.
- `stereolab/calib.py`: dati di targa, allineamento rapido, calibrazione con scacchiera, rettifica, linee epipolari.
- `stereolab/depth.py`: block matching, SGBM, SGM su GPU, misura di punti, nuvola di punti, file PLY.
- `stereolab/server.py`: server web, flussi delle viste, stato dal vivo, comandi.
- `stereolab/apps.py`: cause di mancata misura, allarme di prossimità, vista dall'alto, piano d'appoggio, altezze, misura di un oggetto.
- `stereolab/neural.py`: motori TensorRT, riconoscimento oggetti, profondità da una sola immagine, fusione con la stereo.
- `stereolab/imu.py`: lettura del sensore inerziale, filtro complementare, taratura degli assi.
- `stereolab/extra.py`: collega le funzioni dei capitoli 6, 8, 9, 11 e 12 al server; ognuna lavora solo mentre una pagina la usa.
- `stereolab/i18n.py`: messaggi del server nelle due lingue.
- `static/`: pagina (`app.js` per i capitoli 1–5 e 7, `extra.js` per gli altri e per la demo), lingua (`i18n.js`,
  `lang-en.js`), testi delle lezioni (`chapters.js`, `chapters.en.js`), visualizzatore 3D (`cloud.js`), scacchiera (`target.html`).
- `tools/`: `install-neural.sh`, `vertical_check.py`, `imu_bus_test.py`.
- `models/`: reti neurali. `data/`: configurazione, calibrazioni, letture del capitolo 6. Restano fuori dal repository.
  Cancellare `data/` riporta tutto ai dati di targa.

## Stato e limiti noti

- Sviluppato e provato su un solo esemplare nel dicembre 2026. I capitoli 6 e 8–12 e la demo completa sono stati
  verificati soprattutto su coppie stereo registrate, con le reti e il sensore inerziale in funzione sulla Jetson.
- La calibrazione con scacchiera è stata verificata su viste sintetiche (errore di riproiezione 0,22 px). La misura di
  un oggetto è stata verificata su una scena sintetica.
- I due sensori non hanno un segnale di sincronismo comune. Il ritardo tra i due scatti si fissa a ogni accensione,
  tra 0 e 17 ms, ed è indicato in alto nella pagina. Con oggetti in movimento produce errori di profondità.
- Con 60 mm di baseline e questa risoluzione l'incertezza teorica è di circa 3 cm a 2 m e 17 cm a 5 m.
- Risoluzione di lavoro fissa: 820 × 616 pixel, dal modo 1640 × 1232 del sensore (campo visivo intero).
- L'allarme di prossimità vede solo ciò che la stereo misura: pareti lisce, vetri e superfici lucide restano invisibili.
  È una dimostrazione, e un robot vero affianca alla stereo un secondo sensore.
- La misura di un oggetto funziona con un piano d'appoggio ben visibile, almeno il 15 per cento dei punti della scena.
- I browser tengono aperti pochi collegamenti verso lo stesso sito: la demo usa al massimo quattro flussi di immagini.
- I commenti nel codice sono in italiano.

## Come è stato fatto

Codice e testi sono stati generati con Claude (Fable 5.2) nel dicembre 2026, in una conversazione diretta da
Alessandro Golkar, che ha fissato gli obiettivi, collegato e usato l'hardware e provato il risultato sul suo banco.
