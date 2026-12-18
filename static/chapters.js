// Testi del tutorial. Ogni capitolo: in breve, come funziona, esperimento sul campo.
'use strict';

const CHAPTERS = [
  {
    id: 'occhi', title: 'Due occhi: la coppia stereo',
    brief: 'Due camere affiancate guardano la stessa scena da due punti distanti 60 mm. Un oggetto vicino cambia posizione tra le due immagini, un oggetto lontano resta quasi fermo. Questo spostamento si chiama parallasse: è tutta l\'informazione di profondità che una stereo camera possiede.',
    how: [
      'I tuoi occhi fanno lo stesso, a circa 65 mm l\'uno dall\'altro. Tieni un dito davanti al naso e chiudi un occhio alla volta: il dito salta, lo sfondo resta fermo.',
      'Le due camere di questo modulo scattano ciascuna con il proprio ritmo, senza un segnale comune. Tra i due scatti passano alcuni millisecondi, indicati qui a fianco. Con una scena ferma il ritardo è irrilevante; con oggetti in movimento produce errori (capitolo 8).',
    ],
    steps: [
      'Scegli «Alterna e anaglifo». Nel riquadro di sinistra le due immagini si alternano: osserva quali oggetti saltano di più.',
      'Avvicina una mano a 30 cm dalle camere, poi allontanala. Il salto si riduce con la distanza.',
      'Torna ad «Affiancate». Fai clic sullo stesso dettaglio prima nell\'immagine sinistra e poi nella destra. L\'app misura lo spostamento in pixel e ne ricava una distanza: hai appena fatto a mano il lavoro di una stereo camera.',
      'Guarda la differenza verticale tra i due clic. Se è lontana da zero, le camere sono disallineate: il capitolo 3 mostra come si corregge.',
    ],
  },
  {
    id: 'calibrazione', title: 'Calibrazione',
    brief: 'Per trasformare pixel in metri servono tre informazioni: come ogni lente proietta e deforma l\'immagine, come è orientata una camera rispetto all\'altra, e quanto distano. La calibrazione le misura osservando un oggetto di geometria nota: una scacchiera.',
    how: [
      'L\'app cerca gli angoli interni della scacchiera nelle due immagini. Conoscendo il lato dei quadrati, ogni vista fornisce decine di punti di posizione nota. Con una ventina di viste da angolazioni diverse il calcolo ricava focale, centro ottico e distorsione di ogni lente, più rotazione e distanza tra le camere.',
      'La qualità si legge dall\'errore di riproiezione: la distanza media, in pixel, tra dove gli angoli sono stati visti e dove il modello calibrato li prevede. Sotto 0,5 px il risultato è buono.',
      'Esiste anche una strada breve, l\'allineamento rapido: usa i dettagli della scena, senza scacchiera, e impiega pochi secondi. Corregge inclinazione e rotazione tra le camere e assume lenti ideali che guardano nella stessa identica direzione. Le forme risultano corrette, le distanze restano indicative. Solo la scacchiera dà distanze affidabili.',
    ],
    steps: [
      'Prepara la scacchiera. Aprila a schermo su un monitor, un tablet o un portatile con il collegamento qui a fianco, oppure stampala e fissala su un supporto rigido e piano.',
      'Se la scacchiera è su uno schermo, scegli «Alte luci protette» alla voce Esposizione. Uno schermo è molto più luminoso della stanza: in automatico risulta bruciato, i quadrati neri si restringono e gli angoli spariscono. Controlla la misura «Zone bruciate».',
      'Punta la camera sulla scacchiera, a 40–80 cm. Deve stare intera, con il suo bordo bianco, in entrambe le immagini: quando l\'app la trova disegna gli angoli a colori.',
      'Misura con un righello il lato di un quadrato e inseriscilo nel campo «Lato del quadrato».',
      'Premi «Avvia raccolta» e cambia punto di vista: scacchiera vicina, lontana, ai bordi, negli angoli, inclinata in avanti e di lato. Con uno schermo fisso muovi la camera. L\'app scatta da sola quando tutto è fermo in una posizione nuova.',
      'Le zone verdi indicano dove hai già raccolto punti. Copri tutta l\'immagine, bordi compresi: è lì che la distorsione della lente si misura meglio.',
      'Con almeno 15 viste premi «Calcola calibrazione». Controlla che la baseline misurata sia vicina a 60 mm: è la verifica più semplice che il risultato sia sensato.',
    ],
  },
  {
    id: 'rettifica', title: 'Rettifica e geometria epipolare', needsCalib: true,
    brief: 'Un punto visto dalla camera sinistra può trovarsi, nell\'immagine destra, soltanto lungo una linea: la linea epipolare. La rettifica deforma le due immagini finché queste linee coincidono con le righe orizzontali. Da quel momento cercare un punto nell\'altra immagine significa scorrere una riga sola.',
    how: [
      'Il raggio che parte dalla camera sinistra e attraversa il pixel scelto contiene tutte le posizioni possibili del punto, da vicinissimo a infinito. Visto dalla camera destra, quel raggio è una linea. Le tacche indicano dove cadrebbe il punto se fosse a 0,3, 0,5, 1, 2 o 5 metri.',
      'La rettifica usa la calibrazione per ruotare virtualmente le due camere fino a renderle parallele. L\'errore verticale residuo dice quanto bene ci è riuscita: sotto 1 px la ricerca per righe funziona.',
    ],
    steps: [
      'Con «Prima» selezionato, segui una riga guida da un\'immagine all\'altra: lo stesso dettaglio sta ad altezze diverse.',
      'Fai clic su un dettaglio nell\'immagine sinistra. A destra compare la sua linea epipolare: il dettaglio sta sulla linea? Leggi la sua distanza sulla tacca più vicina.',
      'Passa a «Dopo». Le linee epipolari sono diventate righe orizzontali e i dettagli stanno alla stessa altezza.',
      'Cambia la calibrazione in alto a destra (dati di targa, allineamento rapido, scacchiera) e premi «Misura l\'allineamento» per confrontare l\'errore verticale.',
    ],
  },
  {
    id: 'disparita', title: 'Disparità', needsCalib: true,
    brief: 'Per ogni pixel dell\'immagine sinistra l\'algoritmo cerca, lungo la stessa riga dell\'immagine destra, il punto più simile. Lo spostamento trovato, in pixel, è la disparità. Colori caldi: disparità grande, oggetto vicino. Grigio scuro: nessuna corrispondenza affidabile.',
    how: [
      'Block matching confronta piccoli riquadri. È veloce e funziona solo dove la superficie ha una trama.',
      'Semi-Global Block Matching (SGBM) aggiunge una regola: pixel vicini hanno disparità simili, salvo ai bordi degli oggetti. Riempie meglio le superfici uniformi e costa più calcolo.',
      'SGM su GPU applica lo stesso principio sul processore grafico della Jetson, con la libreria VPI di NVIDIA. Assegna a ogni pixel anche una confidenza: la soglia decide quali tenere.',
      'La disparità massima fissa la distanza minima misurabile: un oggetto più vicino si sposta più di quanto l\'algoritmo cerchi, e sparisce. La banda scura sul bordo sinistro ha la stessa origine: quella parte di scena è fuori dall\'immagine destra.',
    ],
    steps: [
      'Passa da block matching a SGBM e guarda pareti e superfici uniformi.',
      'Aumenta la finestra: le superfici si riempiono, i bordi si gonfiano, i dettagli sottili spariscono.',
      'Porta la disparità massima a 32 e avvicina una mano: la mano scompare dalla mappa. Leggi la distanza minima misurabile qui a fianco.',
      'Azzera il filtro di unicità: nelle zone difficili compaiono corrispondenze sbagliate.',
      'Confronta il tempo di calcolo dei tre algoritmi.',
      'Fai clic su un punto per leggerne la disparità.',
    ],
  },
  {
    id: 'distanza', title: 'Profondità e misura di distanza', needsCalib: true,
    brief: 'Dalla disparità alla distanza basta una divisione. Un clic misura la distanza di un punto, due clic misurano la lunghezza reale tra due punti.',
    formula: 'Z = f · B / d',
    formulaNote: 'f: focale in pixel. B: baseline. d: disparità in pixel.',
    how: [
      'Ogni clic legge la disparità mediana in un riquadro di 9 × 9 pixel e la converte in metri. La distanza indicata è quella in linea retta tra la camera sinistra e il punto, come la darebbe un metro a nastro. La profondità Z è la sua componente lungo l\'asse della camera.',
      'L\'incertezza teorica assume un errore di corrispondenza di un quarto di pixel. Il rumore misurato è la variazione reale della lettura negli ultimi 20 fotogrammi. Se supera di molto l\'incertezza teorica, il punto sta su una superficie difficile.',
      'Con i dati di targa o con l\'allineamento rapido le distanze sono indicative, perché resta ignota la convergenza tra le due camere. La taratura con una distanza nota, qui a fianco, la determina con una sola misura. La calibrazione con scacchiera misura tutto il resto.',
    ],
    steps: [
      'Fai clic su un oggetto con trama a circa 1,5 m, misura con il metro la sua distanza dalla camera sinistra e confrontala con la lettura.',
      'Se usi l\'allineamento rapido, inserisci la distanza misurata in «Taratura con una distanza nota» e premi «Tara sul punto 1». Poi verifica su un secondo oggetto, a un\'altra distanza.',
      'Fai clic sui due estremi di un oggetto: la larghezza di una porta, il lato di un tavolo. Confronta con il metro.',
      'Fai clic su una parete bianca: l\'app segnala che lì manca la misura. Il capitolo 4 spiega perché.',
      'Misura lo stesso oggetto da 1 m e da 3 m e osserva come crescono incertezza e rumore.',
    ],
  },
  {
    id: 'errore', title: 'La legge dell\'errore', needsCalib: true,
    brief: 'L\'errore di una stereo camera cresce con il quadrato della distanza: a distanza doppia l\'errore è quadruplo. È il limite fisico che decide a cosa serve una data camera, e si misura in dieci minuti con un metro a nastro.',
    formula: 'σZ = Z² · σd / (f · B)',
    formulaNote: 'σZ: incertezza sulla profondità. Z: distanza. σd: errore di corrispondenza in pixel. f: focale in pixel. B: baseline.',
    how: [
      'Un pixel di disparità in più o in meno conta poco per un oggetto vicino, che ha una disparità grande, e moltissimo per un oggetto lontano, che ha una disparità di pochi pixel. Da qui il quadrato.',
      'La curva del grafico è la previsione teorica per questa camera. I punti sono le tue letture. Il rumore è la variazione della lettura su 20 fotogrammi consecutivi. Lo scarto è la differenza tra la distanza letta e quella misurata con il metro.',
      'Il rumore dice quanto la misura è ripetibile. Lo scarto dice quanto è giusta, e dipende dalla calibrazione: con l\'allineamento rapido senza taratura può essere grande anche quando il rumore è piccolo.',
    ],
    steps: [
      'Scegli un bersaglio con trama: una scatola stampata, un libro, un foglio di giornale. Mettilo a 0,5 m dalla camera sinistra, misurando con il metro.',
      'Fai clic sul bersaglio, scrivi la distanza vera e premi «Registra lettura».',
      'Ripeti a 1, 2, 3 e 5 m. Ogni lettura compare sul grafico accanto alla curva teorica.',
      'Guarda il rumore: segue la curva? Il valore «Errore di corrispondenza misurato» dice quanti decimi di pixel sbaglia l\'algoritmo sulla tua scena.',
      'Cambia algoritmo nel capitolo 4 e ripeti due letture: quale è più ripetibile?',
      'Scarica il file CSV per conservare le misure.',
    ],
  },
  {
    id: 'nuvola', title: 'Nuvola di punti 3D', needsCalib: true,
    brief: 'Ogni pixel con una distanza valida diventa un punto nello spazio, colorato come nell\'immagine. Ruotando la nuvola guardi la scena da punti di vista che la camera non ha mai avuto, e vedi subito cosa è stato misurato bene e cosa no.',
    formula: ['X = (u − cx) · Z / f', 'Y = (v − cy) · Z / f'],
    formulaNote: '(u, v): posizione del pixel. (cx, cy): centro ottico. La camera sta nell\'origine e guarda lungo Z.',
    how: [
      'La vista dall\'alto mostra pareti e mobili come linee. Gli archi segnano la distanza dalla camera, un metro ciascuno. I punti lontani si allargano a ventaglio lungo la linea di vista: è l\'errore che cresce con il quadrato della distanza, reso visibile.',
      'Il file PLY (Polygon File Format) si apre con CloudCompare, MeshLab o Blender.',
    ],
    steps: [
      'Inquadra un angolo della stanza. Nella vista dall\'alto le due pareti dovrebbero formare 90°.',
      'Ruota la nuvola trascinando con il mouse; la rotella avvicina e allontana, il trascinamento con Maiusc sposta. Le superfici piane sono piane? Dietro ogni oggetto c\'è un\'ombra vuota: lì la camera non vede.',
      'Metti un oggetto a 1 m e uno a 3 m e confronta lo spessore delle due superfici nella vista dall\'alto.',
      'Premi «Ferma» e scarica il file PLY.',
    ],
  },
  {
    id: 'limiti', title: 'Dove la stereo fallisce', needsCalib: true,
    brief: 'La stereo misura solo dove riconosce lo stesso punto nelle due immagini. Qui ogni pixel senza misura è colorato secondo il motivo: fuori campo, senza trama, oppure scartato perché ambiguo.',
    how: [
      'Blu: la banda sul bordo sinistro. Quella parte di scena è fuori dall\'immagine destra, e la sua larghezza è la disparità massima cercata.',
      'Magenta: superfici senza trama in orizzontale. La ricerca scorre lungo le righe, quindi servono variazioni di luminosità da sinistra a destra. Una parete bianca ne è priva, e anche un motivo a strisce orizzontali.',
      'Giallo: la trama c\'è e la misura è stata scartata. Succede con i motivi ripetuti, dove più posizioni si somigliano; ai bordi degli oggetti, dove lo sfondo è visibile a un occhio solo; su vetri e superfici lucide, dove il riflesso si sposta in modo diverso dall\'oggetto.',
      'C\'è poi un limite che la mappa lascia invisibile: il tempo. Le due camere scattano con alcuni millisecondi di ritardo l\'una dall\'altra. Un oggetto che si muove di lato cambia posizione tra i due scatti, e quello spostamento si somma alla disparità come se fosse profondità.',
    ],
    steps: [
      'Inquadra una parete liscia o un foglio bianco: magenta. Appoggiaci sopra un giornale: la misura compare.',
      'Inquadra una tapparella, una griglia o lo schienale a rete di una sedia: giallo, il motivo si ripete.',
      'Metti una mano a 30 cm dalla camera: attorno alla mano compare un alone giallo, lo sfondo nascosto a uno dei due occhi.',
      'Inquadra una finestra o uno schermo spento: il riflesso ha una profondità diversa dal vetro.',
      'Muovi la mano di lato, lentamente e poi velocemente, e osserva la sua distanza nel capitolo 5. Il calcolo qui a fianco dice quanto errore aspettarti.',
      'Premi «Cerca il ritardo minimo»: l\'app riavvia le camere finché i due scatti cadono quasi insieme.',
    ],
  },
  {
    id: 'applicazioni', title: 'Applicazioni', needsCalib: true,
    brief: 'Tre usi tipici di una stereo camera, da provare dal vivo: fermare un robot davanti a un ostacolo, dare una distanza a ogni oggetto riconosciuto, misurare un oggetto appoggiato su un piano.',
    how: [
      'Prossimità. L\'app guarda un corridoio largo quanto il robot e cerca il punto più vicino. Il pavimento, se visibile, viene riconosciuto come piano e ignorato: conta solo ciò che sporge. Con il sensore inerziale collegato le distanze sono misurate in orizzontale e le quote lungo la verticale, anche a camera inclinata. Due soglie: attenzione e arresto.',
      'L\'allarme vede solo ciò che la stereo misura. Una parete liscia o un vetro restano invisibili: sono i limiti del capitolo 8. Un robot vero affianca alla stereo un secondo sensore.',
      'Oggetti con distanza. Una rete neurale (YOLO) riconosce 80 tipi di oggetto in ogni immagine. La mappa di profondità aggiunge la distanza: disparità mediana nella parte centrale del riquadro.',
      'Piano e misure. L\'app cerca il piano più esteso della scena, per esempio un tavolo o il pavimento, e colora ogni punto secondo l\'altezza sul piano. Un clic su un oggetto ne misura lunghezza, larghezza e altezza.',
    ],
    steps: [
      'Prossimità: cammina verso la camera. Lo stato passa da libero ad attenzione e ad arresto. Regola le due soglie e la larghezza del corridoio.',
      'Prossimità: passa di lato al corridoio, fuori dalle due linee nella vista dall\'alto. L\'allarme resta spento.',
      'Oggetti: metti nella scena una sedia, una bottiglia, una tazza, un libro, e mettiti in posa anche tu. Ogni riquadro porta la sua distanza.',
      'Piano e misure: punta la camera su un tavolo, inclinata verso il basso, con una scatola appoggiata sopra. Fai clic sulla scatola e confronta le tre dimensioni con il metro.',
      'Piano e misure: leggi la distanza tra camera e piano e l\'inclinazione. Coincidono con quelle reali?',
    ],
  },
  {
    id: 'progetto', title: 'Progetta la tua stereo camera',
    brief: 'Baseline, focale, dimensione del pixel e risoluzione fissano tutto: campo visivo, distanza minima, precisione a ogni distanza. Questo calcolatore dimensiona una stereo camera a partire da un requisito.',
    formula: ['f [pixel] = f [mm] / lato del pixel [mm]', 'Zmin = f · B / dmax', 'σZ = Z² · σd / (f · B)'],
    formulaNote: 'B: baseline. dmax: disparità massima cercata. σd: errore di corrispondenza in pixel.',
    how: [
      'Allungare la baseline migliora la precisione in proporzione e allontana la distanza minima: gli oggetti vicini escono dal campo comune e superano la disparità massima.',
      'Allungare la focale migliora la precisione in proporzione e restringe il campo visivo.',
      'Più pixel a parità di sensore significano una focale in pixel più grande, quindi più precisione. Il calcolo cresce con il cubo della risoluzione, perché cresce anche l\'intervallo di disparità da esplorare.',
      'Il requisito tipico ha la forma «errore massimo a una certa distanza». Il calcolatore dice se il progetto lo rispetta e quale baseline servirebbe.',
    ],
    steps: [
      'Parti da «Questa camera» e leggi l\'errore a 2 m: confrontalo con il rumore che hai misurato nel capitolo 6.',
      'Imposta il requisito: 1 cm a 5 m. Quale baseline serve con questa lente? E con una lente da 8 mm?',
      'Scegli «Ispezione in orbita»: baseline di mezzo metro, bersaglio a 20 m. Leggi precisione e distanza minima.',
      'Raddoppia i pixel in orizzontale a parità di sensore e osserva curva e campo visivo.',
      'Trova un progetto che veda da 0,3 m a 10 m con errore sotto il 5 per cento. Quale compromesso serve?',
    ],
  },
  {
    id: 'neurale', title: 'Geometria e reti neurali', needsCalib: true,
    brief: 'Una rete neurale stima la profondità da una sola immagine, come una persona che guarda una fotografia. Vede le forme di tutta la scena, pareti bianche comprese, e ignora i metri. La stereo misura i metri e lascia buchi. Insieme si completano.',
    formula: 'disparità = a · rete + b',
    formulaNote: 'a e b: scala e spostamento, ricalcolati a ogni immagine sui pixel in cui la stereo ha una misura.',
    how: [
      'La rete è Depth Anything V2 Small, 25 milioni di parametri, eseguita sulla GPU della Jetson con TensorRT. La sua uscita è una profondità relativa: ordina i punti dal più vicino al più lontano, senza unità di misura.',
      'La fusione lega l\'uscita della rete alle misure stereo con una retta e ottiene una mappa in metri senza buchi. Lo scarto tra retta e misure dice quanto rete e geometria sono d\'accordo.',
      'La rete sbaglia in modi che la geometria esclude: il poster di un corridoio le sembra un corridoio, uno specchio le sembra una stanza. Su un poster la stereo misura un piano.',
      'Esistono anche reti che ricevono la coppia stereo e cercano le corrispondenze meglio degli algoritmi classici. Questa versione di Stereo Lab ne è priva.',
    ],
    steps: [
      'Confronta le due mappe su una parete liscia: la stereo ha un buco, la rete la riempie.',
      'Passa a «Fusione»: la mappa è completa e in metri. Fai clic su un punto dove la stereo misura e confronta i due valori.',
      'Fai clic su un punto dove la stereo ha un buco: la fusione propone una distanza. Verificala con il metro.',
      'Inquadra una fotografia o uno schermo che mostra una scena profonda. Che cosa vede la rete? Che cosa misura la stereo?',
      'Apri il capitolo 7 e scegli la profondità dalla fusione: la nuvola è densa.',
    ],
  },
  {
    id: 'imu', title: 'Sensore inerziale',
    brief: 'Sulla scheda della camera c\'è un sensore inerziale a 9 assi (Inertial Measurement Unit, IMU): accelerometro, giroscopio e magnetometro. Da fermo l\'accelerometro sente la gravità, quindi sa dov\'è il basso. Con questa sola informazione la nuvola di punti si raddrizza.',
    how: [
      'Da fermo l\'accelerometro misura 1 g diretto verso l\'alto: è la reazione del tavolo alla gravità. La direzione di quel vettore dà inclinazione e rollio della camera.',
      'Durante un movimento l\'accelerometro sente anche le accelerazioni della mano e sbaglia. Il giroscopio misura la velocità di rotazione e segue bene i movimenti rapidi, con una deriva lenta. Un filtro complementare usa il giroscopio nel breve periodo e l\'accelerometro nel lungo.',
      'Conoscere il basso serve a tre cose: disegnare l\'orizzonte nell\'immagine, raddrizzare la nuvola di punti in modo che i pavimenti siano orizzontali e le pareti verticali, distinguere un ostacolo da una rampa.',
      'La rotazione attorno alla verticale resta ignota: la gravità è cieca a quella rotazione. Servirebbe il magnetometro, qui spento, oppure il confronto tra immagini successive.',
    ],
    steps: [
      'Inclina la camera in avanti e di lato: inclinazione e rollio seguono il movimento, e la linea dell\'orizzonte resta ferma sulla scena.',
      'Inquadra una stanza con la camera inclinata. Nella pianta vista dall\'alto, senza allineamento, le pareti sono larghe e storte. Attiva «Allinea la pianta alla gravità»: diventano linee nette.',
      'Scuoti leggermente la camera: l\'accelerazione si allontana da 1 g e lo stato passa a «in movimento». L\'orientamento resta stabile grazie al giroscopio.',
      'Se l\'orizzonte appare storto con la camera in piano, esegui la taratura degli assi qui a fianco: due pose, dieci secondi.',
    ],
  },
  {
    id: 'demo', title: 'Demo completa', tag: 'tutte le funzioni, impostabili',
  },
];
