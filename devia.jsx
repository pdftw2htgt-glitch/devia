import { useState, useRef, useEffect } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
// ===== MOTEUR EC5 (deplace avant buildScene3D pour init) =====

// ============================================================
// MOTEUR DE DIMENSIONNEMENT EC5 (cours TCB Gojon)
// !!! Valeurs de descente de charge A VALIDER PAR LE PROF !!!
// ============================================================
const EC5_BOIS = { C18:{fmk:18,E:9000}, C24:{fmk:24,E:11000}, C30:{fmk:30,E:12000} };
const EC5_GAMMA_M = 1.3; // bois massif
const EC5_KMOD = {
  1:{permanent:0.6,long:0.7,moyen:0.8,court:0.9,instant:1.1},
  2:{permanent:0.6,long:0.7,moyen:0.8,court:0.9,instant:0.9},
  3:{permanent:0.5,long:0.55,moyen:0.65,court:0.7,instant:0.9},
};
const EC5_KDEF = {1:0.6,2:0.8,3:2.0};
const EC5_FLECHE_ADM = { courant:{winst:300,wnetfin:200}, agricole:{winst:200,wnetfin:150}, plancher:{winst:300,wnetfin:250} };

// Sections standard FR (b x h mm)
const EC5_SECTIONS = [
  // Sections SCIERIE FRANCAISE - gamme continue (sans trous, toutes commerciales)
  // Chevrons / petites pieces
  [60,80],[80,80],[60,100],[80,100],[100,120],[100,140],[63,150],[75,150],
  // Intermediaires (le trou 100->200 comble)
  [63,175],[75,175],[63,200],[75,200],
  // Pannes / madriers
  [80,200],[100,200],[80,220],[100,220],[75,225],[100,225],
  // Fortes pannes
  [100,240],[120,240],[100,250],[120,260],
  // Arbaletriers / grosses portees
  [140,280],[150,300],[160,320],[200,300],
  // Carrees (poteaux, poincons, contrefiches) - gamme continue
  [80,80],[100,100],[120,120],[140,140],[150,150],[160,160],[175,175],[200,200],
];
// Sections HABITUELLES MONTAGNE (Haute-Savoie, table Mathis) - activees quand dS > 0.
// Regle : la regionale est testee a l'EC5 ; si elle passe -> conseillee ; sinon le calcul gagne.
const SECTIONS_REGIONALES_MONTAGNE = {
  Chevron: [80, 100],
  Panne: [120, 240], "Panne faitiere": [120, 240], Sabliere: [120, 240], Muraillere: [120, 240],
  Arbaletrier: [160, 160], Entrait: [160, 160], Contrefiche: [160, 160],
  Poincon: [180, 180], Poteau: [150, 150],
};
// ============================================================
// PLANCHER METIER - LA TABLE A AJUSTER POUR L ALLURE DE LA CHARPENTE
// ============================================================
// L EC5 valide des sections que personne ne pose (il sortait des chevrons de 60x80).
// Cette table est le MINIMUM impose a chaque piece : le calcul peut toujours aller
// AU-DESSUS si la portee l exige, jamais en dessous. Format [largeur, hauteur] en mm.
// Pour changer l allure d une piece dans la 3D, c est ICI et nulle part ailleurs :
// le devis, les fiches techniques, la 3D et l export IFC suivent tous automatiquement.
// Rester sur des sections de scierie (voir EC5_SECTIONS plus haut), sinon le devis
// annonce un bois qui ne se commande pas.
const PLANCHER_METIER = {
  Chevron: [100, 140], Empannon: [100, 140], "Empannon de croupe": [100, 140],
  Panne: [120, 240], "Panne faitiere": [120, 240], Sabliere: [120, 240],
  Muraillere: [120, 240], Aretier: [120, 240],
  Arbaletrier: [160, 160], Entrait: [160, 160], Contrefiche: [160, 160],
  Poincon: [180, 180], Poteau: [150, 150],
};
// ====== FINITIONS DE MUR (maconnerie) ======
// Aspect des murs maconnes dans la 3D. RIEN N EST CHIFFRE : la maconnerie reste de
// l existant, la finition ne change que le rendu. Le beton apparent est le defaut.
// "taille"  = cote en metres d une tuile de motif (le dessin se repete tous les X metres).
// "texture" = nom de fichier COMPLET dans public/textures/ (jpg ou png). Si elle est
//             renseignee elle REMPLACE le motif dessine ; le motif sert alors de repli
//             si l image manque. Une photo doit etre REPETABLE bord a bord.
const FINITIONS_MUR = {
  "":      { label: "Beton apparent",   couleur: 0xb4b4b8, rugosite: 0.95, texture: "beton_mur.jpg", motif: null,    taille: 2.5 },
  crepi:   { label: "Crepi",            couleur: 0xe9e3d7, rugosite: 1.00, texture: "crepi.jpg",     motif: "grain", taille: 0.6 },
  enduit:  { label: "Enduit lisse",     couleur: 0xdbd7d4, rugosite: 0.75, texture: "enduit.jpg",    motif: null,    taille: 1.0 },
  brique:  { label: "Brique",           couleur: 0x8f8b87, rugosite: 0.90, texture: "brique.jpg",    motif: "brique", taille: 1.25 },
  pierre:  { label: "Pierre apparente", couleur: 0xb0a590, rugosite: 1.00, texture: "pierre.jpg",    motif: "pierre", taille: 2.0 },
};

// ====== COUVERTURE DANS L EXPORT IFC ======
// Nom du materiau dans la liste cadwork, et epaisseur apparente de la dalle de toiture (m).
// Meme regle que pour le bois et le beton : cadwork rapproche PAR LE NOM, en francais accentue.
// Si un nom ne tombe pas juste, cadwork cree simplement un materiau de plus - rien ne casse,
// il suffit de corriger la ligne ici.
const COUVERTURE_CW = {
  tuile_terre: { nom: "Tuile terre cuite", ep: 0.040 },
  tuile_beton: { nom: "Tuile b\u00e9ton", ep: 0.040 },
  ardoise: { nom: "Ardoise", ep: 0.010 },
  bac_acier: { nom: "Bac acier", ep: 0.008 },
  zinc: { nom: "Zinc", ep: 0.007 },
  shingle: { nom: "Bardeau bitum\u00e9", ep: 0.005 },
  fibrociment: { nom: "Fibrociment", ep: 0.008 },
};

// Dessine le motif d une finition sur un canvas carre, repetable bord a bord.
// Garde en cache : la scene est reconstruite plusieurs fois par devis (pre-calcul EC5,
// rendu, PDF) et un crepi, c est vingt mille grains a poser.
const CACHE_MOTIF_MUR = {};
function motifMurCanvas(motif, couleur) {
  const cle = motif + "_" + couleur;
  if (CACHE_MOTIF_MUR[cle]) return CACHE_MOTIF_MUR[cle];
  if (typeof document === "undefined") return null;
  const N = 512;
  const cv = document.createElement("canvas");
  cv.width = N; cv.height = N;
  const c = cv.getContext("2d");
  if (c === null) return null;
  const r0 = (couleur >> 16) & 255, v0 = (couleur >> 8) & 255, b0 = couleur & 255;
  const borne = (x) => Math.max(0, Math.min(255, Math.round(x)));
  const teinte = (k) => "rgb(" + borne(r0 * k) + "," + borne(v0 * k) + "," + borne(b0 * k) + ")";
  c.fillStyle = teinte(1); c.fillRect(0, 0, N, N);

  if (motif === "grain") {
    // Crepi projete : des milliers de grains clairs et sombres, aucun motif lisible.
    for (let i = 0; i < 18000; i++) {
      c.fillStyle = teinte(0.82 + Math.random() * 0.34);
      c.beginPath();
      c.arc(Math.random() * N, Math.random() * N, 0.8 + Math.random() * 1.7, 0, 6.2832);
      c.fill();
    }
  } else if (motif === "brique") {
    // 4 briques par metre en largeur, 16 rangs : les demi-briques des bords se recollent
    // d une tuile a l autre, donc la teinte doit dependre du rang et de la colonne,
    // jamais du hasard, sinon la couture se voit.
    const cols = 4, rangs = 16;
    const lb = N / cols, hb = N / rangs, joint = Math.max(2, Math.round(hb * 0.18));
    c.fillStyle = teinte(1.5); c.fillRect(0, 0, N, N);
    for (let r = 0; r < rangs; r++) {
      const dec = (r % 2 === 0) ? 0 : lb / 2;
      for (let k = -1; k <= cols; k++) {
        const kk = ((k % cols) + cols) % cols;
        const h = ((r * 7 + kk * 13) % 11) / 11;
        c.fillStyle = teinte(0.82 + h * 0.3);
        c.fillRect(k * lb + dec + joint / 2, r * hb + joint / 2, lb - joint, hb - joint);
      }
    }
  } else if (motif === "pierre") {
    // Moellons : rangs reguliers, largeurs irregulieres. Chaque rang demarre a gauche,
    // le dernier moellon est coupe au bord : le joint vertical tombe juste a la couture.
    const rangs = 7, hp = N / rangs;
    c.fillStyle = teinte(1.18); c.fillRect(0, 0, N, N);
    for (let r = 0; r < rangs; r++) {
      const j = Math.max(2, hp * 0.1);
      let x = 0;
      while (x < N) {
        const w = hp * (0.9 + Math.random() * 1.5);
        c.fillStyle = teinte(0.78 + Math.random() * 0.36);
        c.fillRect(x + j / 2, r * hp + j / 2, w - j, hp - j);
        x += w;
      }
    }
  }
  CACHE_MOTIF_MUR[cle] = cv;
  return cv;
}

const EC5_LARGEUR_MINI = {
  Chevron:100, Panne:75, Sabliere:75, Arbaletrier:75, "Panne faitiere":75,
  Ferme:75, Poteau:100, Entrait:60, Aretier:75, Empannon:100, "Empannon de croupe":100,
  Solive:60, "Solive balcon":60, "Lisse de rive":0, "Sommier balcon":0, "Poutre de rive":0, "Garde-corps":0, Porteuse:80, "Poutre porteuse":100, Muraillere:100, "Panneau plancher":0, "Lame de terrasse":0, Plot:0, Lambourde:0, "Planche de rive":0,
  "Lisse MOB":0, "Montant MOB":0, "Entretoise MOB":0, "Panneau OSB":0, Sabot:0,
  "Potelet MOB":0, "Linteau MOB":0, "Traverse allege MOB":0, "Poteau MOB":0,
  "Montant garde-corps":0, "Main courante":0, "Lisse basse":0, "Lisse haute":0, Barreaudage:0,
  "Lien de faitage":0, Lien:0, Liteau:0, Echantignole:0, "Console balcon":0, Defaut:60,
};
const EC5_RATIO_MAX = 3;

// Poids couvertures (kg/m2) -> recuperes du registre COUVERTURES
const EC5_COUV_POIDS = {
  tuile_terre:45, tuile_beton:48, ardoise:30, bac_acier:10, zinc:12, shingle:12, fibrociment:18,
};
// --- CONSTANTES DESCENTE DE CHARGE (A VALIDER PROF) ---
const EC5_POIDS_CHARPENTE = 0.15; // kN/m2 (A VALIDER)
const SOLAIRE_POIDS = 25 * 0.0098;  // 25 kg/m2 (panneau + structure, cours) -> kN/m2
// Panneau standard ~500 Wc, 1.95 x 1.13 m
const SOLAIRE_KWC = { "3": { nb: 6, surface: 13.2 }, "6": { nb: 12, surface: 26.4 }, "9": { nb: 18, surface: 39.7 } };
const EC5_MU_NEIGE = 0.8;         // coef forme toiture (A VALIDER, depend pente)
const EC5_Q_TOITURE = 0.0;        // kN/m2 exploitation toiture (A VALIDER)
const EC5_G_TO_KN = 0.0098;       // kg/m2 -> kN/m2
// --- CHARGES DE PLANCHER (decisions Mathis, a valider prof) ---
const EC5_PLANCHER_REV = 60 * 0.0098;   // 60 kg/m2 : panneau 22, parquet, isolant, plafond
const EC5_PLANCHER_Q = 150 * 0.0098;    // 150 kg/m2 : exploitation habitation, categorie A
// BALCON : EN 1991-1-1 tableau 6.2, cat. A -> 3.5 kN/m2 en France, pas les 1.5 d un plancher
// courant. G = le seul platelage. Ce sont les charges que le bloc console utilise depuis
// le 24/07/2026 ; les solives, elles, recevaient encore les charges de TOITURE, neige comprise.
const EC5_BALCON_G = 0.5;               // kN/m2 : lames + lambourdes
const EC5_BALCON_Q = 3.5;               // kN/m2 : exploitation balcon, categorie A

// ============================================================
// GEOCODAGE : LA BAN A DEMENAGE
// ============================================================
// api-adresse.data.gouv.fr est DEPRECIE. Ses propres en-tetes HTTP portent un
// "sunset" a fin janvier 2026 : le service peut s arreter sans preavis, et c est ce
// qui a fini par arriver - le champ Localisation ne renvoyait plus rien, sans que
// rien n ait change dans DEVIA.
// Le geocodage de la Base Adresse Nationale est repris par la GEOPLATEFORME de l IGN
// (data.geopf.fr/geocodage). Meme moteur, memes parametres, meme reponse GeoJSON :
// seule la racine de l URL change.
// On interroge donc la nouvelle adresse EN PREMIER, et on garde l ancienne en secours
// tant qu elle repond. Le premier hote qui a repondu devient celui qu on essaie en
// premier la fois suivante, pour ne pas payer un aller-retour inutile a chaque frappe.
const BAN_HOTES = [
  "https://data.geopf.fr/geocodage/search",
  "https://api-adresse.data.gouv.fr/search/",
];
let banHote = 0;
// Pendant une panne du service national, chaque requete met 2 a 4 secondes avant de
// rendre son 504. A deux hotes et deux variantes, une frappe coutait une dizaine de
// secondes de formulaire fige pour rien. On note donc l heure de la panne et on rend
// la main tout de suite pendant 30 secondes, puis on retente. Le premier succes efface
// la marque, donc la recherche repart d elle-meme des que le service revient.
let banPanneJusqua = 0;
const BAN_REPOS_PANNE = 30000;
async function fetchBAN(params) {
  if (Date.now() < banPanneJusqua) return null;
  // type=municipality n est pas documente sur la Geoplateforme. S il est refuse, on
  // relance la MEME requete sans lui : le tri cote DEVIA remet les communes devant.
  const variantes = (params.indexOf("type=") >= 0)
    ? [params, params.replace(/&?type=[^&]*/g, "")]
    : [params];
  for (let k = 0; k < BAN_HOTES.length; k++) {
    const i = (banHote + k) % BAN_HOTES.length;
    for (const pr of variantes) {
      try {
        const r = await fetch(BAN_HOTES[i] + "?" + pr);
        if (r.ok === true) {
          banPanneJusqua = 0;
          if ((i === banHote) === false) {
            banHote = i;
            console.log("[DEVIA] Geocodage bascule sur " + BAN_HOTES[i]);
          }
          return r;
        }
        console.warn("[DEVIA] Geocodage " + BAN_HOTES[i] + " repond " + r.status);
        if ((r.status === 400) === false) break;   // autre erreur : hote suivant
      } catch (e) {
        console.warn("[DEVIA] Geocodage injoignable : " + BAN_HOTES[i]);
        break;
      }
    }
  }
  banPanneJusqua = Date.now() + BAN_REPOS_PANNE;
  console.warn("[DEVIA] Aucun service d adresse ne repond, nouvelle tentative dans 30 s");
  return null;
}

// Coefficient d EXPOSITION de la neige, EN 1991-1-3 par. 5.2. Il etait fige a 1.
// Un site balaye par le vent garde moins de neige, un site abrite en garde plus.
function ceNeige(expo) {
  if (expo === "balaye") return 0.8;
  if (expo === "abrite") return 1.2;
  return 1.0;
}

// Coefficient de forme mu1 selon la pente (formulaire RDM TCB p8)
function ec5Mu1(pente) {
  const a = pente || 35;
  if (a <= 30) return 0.8;
  if (a < 60) return 0.8 * (60 - a) / 30;
  return 0; // neige glisse
}

// Descente de charge G/Q/S (kN/m2). Neige conforme cours : s = mu1*(sk+dS)*cos(pente)
function ec5DescenteCharge(couverture, sk, pente, dS, solaireArg, expoSite) {
  const poidsCouv = (EC5_COUV_POIDS[couverture] || 45) * EC5_G_TO_KN;
  let G = poidsCouv + EC5_POIDS_CHARPENTE;
  // Panneaux solaires en surimposition : +25 kg/m2 sur la zone equipee.
  // Prudence structurelle : la charge est appliquee pleinement (les pieces sous panneaux la subissent en entier).
  if (arguments.length > 4 && arguments[4]) {
    G += SOLAIRE_POIDS;
  }
  const mu1 = ec5Mu1(pente);
  const skTot = (sk || 0.45) + (dS || 0); // sk brut + correction altitude (cours)
  const sHoriz = mu1 * skTot * ceNeige(expoSite);   // Ct = 1, Ce selon le site
  const S = sHoriz * Math.cos((pente || 35) * Math.PI / 180); // selon rampant
  const Q = EC5_Q_TOITURE;
  return { G, Q, S };
}

function ec5VerifierFlexion(o) {
  const mat = EC5_BOIS[o.classe];
  const L = o.portee * 1000;
  const IGz = (o.b * Math.pow(o.h, 3)) / 12;
  let qELU = 1.35*o.G + 1.5*o.Q; if (o.S>0) qELU += 0.5*o.S;
  // Console (porte-a-faux, ex balcon) : M = qL2/2 ; sinon poutre 2 appuis : M = qL2/8
  const Mfz = o.console ? (qELU*o.entraxe*L*L)/2 : (qELU*o.entraxe*L*L)/8;
  const sigmaMax = Mfz/(IGz/(0.5*o.h));
  const kmod = EC5_KMOD[o.classeService][o.dureeVariable] || EC5_KMOD[o.classeService].moyen;
  const Fmd = mat.fmk*kmod/EC5_GAMMA_M;
  const tauxELU = (sigmaMax/Fmd)*100;
  const qInst = Math.max(o.Q, o.S||0);
  const Winst = o.console
    ? (qInst*o.entraxe*Math.pow(L,4))/(8*mat.E*IGz)
    : (5*qInst*o.entraxe*Math.pow(L,4))/(384*mat.E*IGz);
  const tauxWinst = (Winst/(L/EC5_FLECHE_ADM[o.typeBatiment].winst))*100;
  const kdef = EC5_KDEF[o.classeService];
  // psi2 neige selon altitude (cours : <=1000m -> 0, >1000m -> 0.2)
  const psi2S = (o.altitude || 0) > 1000 ? 0.2 : 0;
  const qNetFin = o.G*(1+1*kdef) + o.Q*(1+0.3*kdef) + (o.S||0)*(1+psi2S*kdef);
  const WnetFin = o.console
    ? (qNetFin*o.entraxe*Math.pow(L,4))/(8*mat.E*IGz)
    : (5*qNetFin*o.entraxe*Math.pow(L,4))/(384*mat.E*IGz);
  const tauxWnetFin = (WnetFin/(L/EC5_FLECHE_ADM[o.typeBatiment].wnetfin))*100;
  return { tauxELU, tauxWinst, tauxWnetFin, tauxMax: Math.max(tauxELU,tauxWinst,tauxWnetFin) };
}

// Dimensionne UNE piece -> { mini, conseillee } ou null
function dimensionnerPiece(typePiece, charge) {
  const wMini = EC5_LARGEUR_MINI[typePiece] != null ? EC5_LARGEUR_MINI[typePiece] : EC5_LARGEUR_MINI.Defaut;
  if (wMini === 0) return null; // pieces non structurelles (liteau, echantignole)
  const ordreClasse = { C18:0, C24:1, C30:2 };
  const candidats = [];
  // Les sections carrees sont reservees aux pieces en compression (poincon, contrefiche)
  const carreOK = (typePiece === "Poincon" || typePiece === "Contrefiche" || typePiece === "Poteau");
  for (const classe of ["C18","C24","C30"]) {
    for (const [b,h] of EC5_SECTIONS) {
      if (b < wMini) continue;
      if (h/b > EC5_RATIO_MAX) continue;
      if (!carreOK && h <= b) continue; // flexion : h > b obligatoire
      const r = ec5VerifierFlexion({ ...charge, b, h, classe });
      if (r.tauxMax <= 100) candidats.push({ b,h,classe,...r, aire:b*h });
    }
  }
  if (!candidats.length) return null;
  const mini = [...candidats].sort((a,b)=> a.aire-b.aire || ordreClasse[a.classe]-ordreClasse[b.classe])[0];
  let conseillee = [...candidats].sort((a,b)=> Math.abs(a.tauxMax-70)-Math.abs(b.tauxMax-70))[0];
  // SECTION REGIONALE (3e argument) : si l'habitude locale passe le calcul, elle devient la conseillee
  const regionale = arguments.length > 2 ? arguments[2] : null;
  if (regionale) {
    const [rb, rh] = regionale;
    for (const classe of ["C18","C24","C30"]) {
      const rTest = ec5VerifierFlexion({ ...charge, b: rb, h: rh, classe });
      if (rTest.tauxMax <= 100) {
        // jamais plus petite que le mini calcule (securite conservee par construction du test)
        conseillee = { b: rb, h: rh, classe, ...rTest, aire: rb * rh, regionale: true };
        break;
      }
    }
  }
  return { mini, conseillee };
}

// ============================================================
// CALCUL CENTRAL DES SECTIONS PAR TYPE DE PIECE (reutilisable 3D + tableau)
// Retourne { "Panne": {mini:{b,h,classe,tauxMax}, conseillee:{...}}, ... }
// !!! Hypotheses portee/entraxe/charge A VALIDER PROF !!!
// ============================================================
// Harmonise les sections des designations du devis avec le tableau Calcul.
// Construit la 3D en silence (groupe temporaire, jamais affiche), calcule les
// sections via le moteur EC5 (memes sk/dS que le viewer -> resultat identique
// au tableau), puis reecrit les sections dans les designations par mot-cle.
// Best effort : en cas d erreur, le devis sort inchange.
// ================================================================
// METRE MOTEUR -> TEXTE : quantites reelles issues de la 3D, imposees a la generation
// ================================================================
function metreTexteDepuisParams(p) {
  try {
    const MAP_TYPE = { traditionnelle: "charpente_trad", fermette: "charpente_trad", monopente: "monopente", carport: "carport", hangar: "hangar", appentis: "appentis", "4_pans": "4_pans", terrasse: "terrasse", etage: "etage", balcon: "balcon", garde_corps: "garde_corps", sas: "sas_liaison" };
    const paramsCalc = {
      type_projet: p.type_projet || MAP_TYPE[p.type] || "charpente_trad",
      longueur: Number(p.longueur) || 8,
      largeur: Number(p.largeur) || 6,
      hauteur: Number(p.hauteur) || 3,
      pente: Number(p.pente) || 35,
      couverture: p.couverture || "tuile_terre",
      debord: p.debord || 0,
      carport_pans: p.carport_pans || undefined,
      carport_faitage: p.carport_faitage || undefined,
      carport_croupe: p.carport_croupe || undefined,
      debord_cotes: p.debord_cotes || undefined,
      murs: p.murs,
      pignon: p.pignon,
      appuis: p.appuis,
      remede: p.remede,
      site_expo: p.site_expo,
      surface_dispo: p.surface_dispo,
      orientation: p.orientation,
      sk: (p.sk === undefined || p.sk === null) ? undefined : Number(p.sk),
      dS: (p.dS === undefined || p.dS === null) ? undefined : Number(p.dS),
      solaire: p.solaire,
      altitude: p.altitude,
    };
    const tmp = new THREE.Group();
    const pre = buildScene3D(tmp, paramsCalc, { couverture: paramsCalc.couverture, mode: "technique" });
    tmp.traverse((obj) => { if (obj.isMesh && obj.geometry) obj.geometry.dispose(); });
    const agg = agregerMetre(pre.metre, pre.densiteBois || 450);
    if (agg === null || agg === undefined || (agg.groupes || []).length === 0) return "";
    const lignes = agg.groupes.map((g) => {
      const refs = refsStockPourSection(g.section[0], g.section[1]);
      const refTxt = refs.length > 0 ? " | ref stock : " + refs.map((r) => r.ref + " (" + r.fam + (r.ess ? " " + r.ess : "") + ", " + r.lg.join("/") + " m)").join(", ") : "";
      return "- " + g.nom + " " + g.section[0] + "x" + g.section[1] + " mm : " + g.nombre + " piece(s), " + g.longueurTotale.toFixed(1) + " ml au total" + refTxt;
    });
    const piecesTxt = (agg.aLaPiece || []).map((a) => "- " + a.nom + (a.matiere === "beton" ? " beton" : " (acier)") +
      " : " + a.nombre + " piece(s)" + (a.matiere === "beton" ? ", " + a.volume.toFixed(3) + " m3" : ""));
    const blocPieces = piecesTxt.length > 0
      ? "\n\nQUINCAILLERIE ET PLOTS COMPTES PAR LE MOTEUR 3D (un poste chacun, quantite EXACTE a la piece) :\n" + piecesTxt.join("\n")
      : "";
    return "METRE EXACT DU MOTEUR 3D (source de verite : utilise EXACTEMENT ces quantites pour les postes bois, n'en invente aucune) :\n" + lignes.join("\n") + blocPieces;
  } catch (eMet) {
    return "";
  }
}

// ================================================================
// RECALAGE DES QUANTITES : les postes bois du devis prennent les
// quantites EXACTES du metre moteur 3D (l'IA ne fait plus que
// l'habillage et les prix). Devis, PDF et 3D disent la meme chose.
// ================================================================
const MAP_TYPE_DEVIA = { traditionnelle: "charpente_trad", fermette: "charpente_trad", monopente: "monopente", carport: "carport", hangar: "hangar", appentis: "appentis", "4_pans": "4_pans", terrasse: "terrasse", etage: "etage", balcon: "balcon", garde_corps: "garde_corps", sas: "sas_liaison" };

function recalerQuantitesDevis(parsed, agg) {
  try {
    if (parsed === null || parsed === undefined) return 0;
    if (agg === null || agg === undefined) return 0;
    const groupes = agg.groupes || [];
    if (groupes.length === 0) return 0;
    const parNom = {};
    groupes.forEach((g) => {
      if (parNom[g.nom] === undefined) parNom[g.nom] = { nombre: 0, longueurTotale: 0, volume: 0 };
      parNom[g.nom].nombre += g.nombre;
      parNom[g.nom].longueurTotale += g.longueurTotale;
      parNom[g.nom].volume += g.volume;
    });
    const stripQ = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const MAPQ = [
      ["panne faitiere", ["Panne faitiere"]], ["faitiere", ["Panne faitiere"]],
      ["poutre porteuse", ["Poutre porteuse"]], ["porteuse", ["Porteuse", "Poutre porteuse"]],
      ["sabliere", ["Sabliere"]], ["muraillere", ["Muraillere"]],
      ["arbaletrier", ["Arbaletrier"]], ["entrait", ["Entrait"]],
      ["contrefiche", ["Contrefiche"]], ["poincon", ["Poincon"]],
      ["lien de faitage", ["Lien de faitage"]], ["echantignole", ["Echantignole"]],
      ["lien", ["Lien"]],
      ["empannon", ["Empannon", "Empannon de croupe"]], ["chevron", ["Chevron"]],
      ["aretier", ["Aretier"]], ["panne", ["Panne"]],
      ["lambourde", ["Lambourde"]], ["moise", ["Porteuse"]],
      ["tablette", ["Main courante"]], ["lisse haute", ["Lisse haute"]],
      ["solive", ["Solive", "Solive balcon"]],
      ["sommier", ["Sommier balcon"]], ["poutre de rive", ["Poutre de rive"]],
      ["poteau mob", ["Poteau MOB"]], ["poteau", ["Poteau"]],
    ];
    let nbRecales = 0;
    const parPiece = {};
    (agg.aLaPiece || []).forEach((a) => { parPiece[a.nom] = a; });
    const unitePiece = (u) => u === "" || ["u", "u.", "pce", "pc", "pcs", "nb", "piece", "pieces", "unite", "unites"].indexOf(u) >= 0;
    (parsed.postes || []).forEach((po) => {
      const cat = stripQ(po.categorie);
      // Sabots et plots comptes par le moteur : a la piece (au m3 pour un plot chiffre au volume).
      // "Poteau sur sabot" reste un poste bois : un libelle qui nomme une piece de bois n est
      // pas un poste de quincaillerie, sauf s il est range en quincaillerie.
      const dP = stripQ(po.designation);
      const uP = stripQ(po.unite).trim();
      const boisDansLibelle = ["poteau", "solive", "lambourde", "panne", "chevron", "poutre", "moise"].some((m) => dP.includes(m));
      let aP = undefined;
      if (dP.trim().startsWith("poteau") === false && (dP.includes("pied de poteau") || dP.includes("pieds de poteau") || dP.includes("platine"))) aP = parPiece["Pied de poteau"];
      else if (dP.includes("sabot") && (cat.includes("quincaillerie") || boisDansLibelle === false)) aP = parPiece["Sabot"];
      else if (dP.includes("plot") && boisDansLibelle === false) aP = parPiece["Plot"];
      if ((aP === undefined) === false) {
        const auVolume = uP.includes("m3") || uP.includes("cube");
        if (auVolume || unitePiece(uP)) {
          const qP = auVolume ? Math.round(aP.volume * 1000) / 1000 : aP.nombre;
          if (qP > 0) {
            po.quantite = qP;
            po.totalHT = Math.round(qP * (Number(po.prixUnitaireHT) || 0) * 100) / 100;
            nbRecales += 1;
          }
          return;
        }
      }
      if (cat.includes("pose") || cat.includes("etude") || cat.includes("quincaillerie")) return;
      const d = stripQ(po.designation);
      for (const paire of MAPQ) {
        if (d.includes(paire[0]) === false) continue;
        let g = null;
        for (const cand of paire[1]) {
          if (parNom[cand] !== undefined) { g = parNom[cand]; break; }
        }
        if (g === null) break;
        po.nbPieces = g.nombre;
        po.mlTotal = Math.round(g.longueurTotale * 10) / 10;
        const u = stripQ(po.unite);
        let q = 0;
        if (u.includes("m3") || u.includes("cube")) q = Math.round(g.volume * 1000) / 1000;
        else if (u.includes("ml") || u.includes("metre") || u === "m") q = Math.round(g.longueurTotale * 10) / 10;
        else q = g.nombre;
        if (q > 0) {
          const pu = Number(po.prixUnitaireHT) || 0;
          po.quantite = q;
          po.totalHT = Math.round(q * pu * 100) / 100;
          nbRecales += 1;
        }
        break;
      }
    });
    if (nbRecales > 0) {
      const ht = (parsed.postes || []).reduce((s, po) => s + (Number(po.totalHT) || 0), 0);
      const ancienHT = (parsed.totaux && Number(parsed.totaux.totalHT)) || 0;
      const ancienneTVA = (parsed.totaux && Number(parsed.totaux.tva)) || 0;
      const taux = ancienHT > 0 ? (ancienneTVA / ancienHT) : 0.2;
      const tva = Math.round(ht * taux * 100) / 100;
      parsed.totaux = { totalHT: Math.round(ht * 100) / 100, tva: tva, totalTTC: Math.round((ht + tva) * 100) / 100 };
      console.log("[DEVIA] Quantites recalees sur le metre moteur : " + nbRecales + " poste(s)");
    }
    return nbRecales;
  } catch (eRec) {
    console.warn("[DEVIA] Recalage quantites:", eRec);
    return 0;
  }
}

function harmoniserSectionsDevis(parsed, sk, dS, src) {
  try {
    const pj = (parsed && parsed.projet) || {};
    const paramsCalc = {
      type_projet: pj.type_projet || "charpente_trad",
      longueur: Number(pj.longueur) || 8,
      largeur: Number(pj.largeur) || 6,
      hauteur: Number(pj.hauteur) || 3,
      pente: Number(pj.pente) || 35,
      couverture: pj.couverture || "tuile_terre",
      dS: dS || 0,
      solaire: Boolean(parsed && parsed._solaire),
      sk: sk || 0.45,
      carport_pans: (src && src.carport_pans) || (parsed && parsed._carportPans) || undefined,
      carport_faitage: (src && src.carport_faitage) || (parsed && parsed._carportFaitage) || undefined,
      carport_croupe: (src && src.carport_croupe) || (parsed && parsed._carportCroupe) || undefined,
      debord_cotes: (src && src.debord_cotes) || (parsed && parsed._debordCotes) || undefined,
      murs: (src && src.murs) || (parsed && parsed._murs) || undefined,
      pignon: (src && src.pignon) || (parsed && parsed._pignon) || undefined,
      appuis: (src && src.appuis) || (parsed && parsed._appuis) || undefined,
      site_expo: (src && src.site_expo) || undefined,
      surface_dispo: (src && src.surface_dispo) || undefined,
      orientation: (src && src.orientation) || undefined,
      remede: (src && src.remede) || (parsed && parsed._remede) || undefined,
      debord: (src && src.debord !== undefined && src.debord !== null) ? src.debord : ((parsed && parsed._debord) || 0),
      altitude: (src && src.altitude) || undefined,
    };
    const tmp = new THREE.Group();
    const pre = buildScene3D(tmp, paramsCalc, { couverture: paramsCalc.couverture, mode: "technique" });
    const agg = agregerMetre(pre.metre, pre.densiteBois || 450);
    recalerQuantitesDevis(parsed, agg);
    const secs = calculerSectionsCharpente(agg, paramsCalc, sk);
    tmp.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    // Mots-cles -> nom de piece du moteur (les plus specifiques d abord)
    const MAP = [
      ["panne faitiere", ["Panne faitiere"]], ["faitiere", ["Panne faitiere"]],
      ["poutre porteuse", ["Poutre porteuse"]], ["porteuse", ["Porteuse", "Poutre porteuse"]],
      ["sabliere", ["Sabliere"]], ["muraillere", ["Muraillere"]],
      ["arbaletrier", ["Arbaletrier"]], ["entrait", ["Entrait"]],
      ["contrefiche", ["Contrefiche"]], ["poincon", ["Poincon"]],
      ["chevron", ["Chevron"]], ["empannon", ["Empannon", "Empannon de croupe"]],
      ["aretier", ["Aretier"]], ["panne", ["Panne"]],
      ["lambourde", ["Lambourde"]], ["moise", ["Porteuse"]],
      ["tablette", ["Main courante"]], ["lisse haute", ["Lisse haute"]],
      ["solive", ["Solive", "Solive balcon"]],
      ["sommier", ["Sommier balcon"]], ["poutre de rive", ["Poutre de rive"]],
      ["poteau mob", ["Poteau MOB"]], ["poteau", ["Poteau"]],
    ];
    const strip = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    (parsed.postes || []).forEach((p) => {
      const d = strip(p.designation);
      for (const paire of MAP) {
        const kw = paire[0];
        if (d.includes(kw) === false) continue;
        let nom = null;
        for (const cand of paire[1]) {
          if (secs[cand] && secs[cand].conseillee) { nom = cand; break; }
        }
        if (nom) {
          const c = secs[nom].conseillee;
          const lib = c.b + "x" + c.h + " mm";
          const reTest = /\d{2,3}\s*[xX\u00d7]\s*\d{2,3}(\s*mm)?/;
          if (reTest.test(p.designation || "")) {
            p.designation = (p.designation || "").replace(/\d{2,3}\s*[xX\u00d7]\s*\d{2,3}(\s*mm)?/g, lib);
          } else {
            p.designation = (p.designation || "") + " - section " + lib;
          }
          break;
        }
      }
    });
  } catch (e) { console.warn("[DEVIA] Harmonisation sections:", e); }
  return parsed;
}

// REGLE METIER (Mathis 25/08) : le MOINS de fermes possible tant que la panne
// tient le calcul EC5 sur la portee entre fermes. Une panne est d'une seule
// piece jusqu'a 13 m (reference stock fournisseur). Repli : 3,5 m historique.
function entraxeFermesOptimal(L, couverture, sk, pente, dS, solaire, altitude) {
  try {
    const ch = ec5DescenteCharge(couverture || "tuile_terre", sk || 0.45, pente || 35, dS || 0, solaire ? true : false, arguments.length > 7 ? arguments[7] : undefined);
    for (let nInt = 1; nInt <= 10; nInt++) {
      const entraxe = L / nInt;
      if (entraxe > 13) continue;
      const dim = dimensionnerPiece("Panne", {
        portee: entraxe, entraxe: 1.5,
        G: ch.G, Q: ch.Q, S: ch.S,
        classeService: 2, typeBatiment: "courant", dureeVariable: "court",
        altitude: altitude || 0, console: false,
      });
      if (dim) return entraxe;
    }
  } catch (e) { console.warn("[DEVIA] entraxeFermesOptimal:", e); }
  return 3.5;
}

function calculerSectionsCharpente(metreAgrege, params, sk) {
  if (!metreAgrege || !metreAgrege.groupes) return {};
  const ch = ec5DescenteCharge((params && params.couverture) || "tuile_terre", sk || 0.45, (params && params.pente) || 35, (params && params.dS) || 0, !!(params && params.solaire), (params && params.site_expo) || undefined);
  // entraxeFermesOptimal part de L/1 et retourne le PREMIER entraxe qui passe, donc le plus
  // grand : pour un batiment de 10 m elle repond 10 m. En hangar, les fermes sont dessinees
  // sur le rythme des poteaux, et les pannes doivent etre taillees pour CETTE portee-la,
  // pas pour la longueur du batiment (1,6 m3 de bois en trop, mesure au banc le 04/11).
  const L_BAT_SEC = ((params && params.longueur) || 8);
  const LG_BAT_SEC = ((params && params.largeur) || 6);
  const TYPE_SEC = (params && params.type_projet) || "";
  // 4 PANS : la portee qui gouverne n est pas la longueur du batiment. Les pannes vont
  // d un aretier a l autre en passant sur les fermes ; la plus grande travee est donc le
  // max entre l entraxe des fermes et la distance du dernier bout de faitage au coin.
  // Faitage le long de la plus GRANDE dimension (le dessin tourne le toit quand la largeur
  // depasse la longueur, 03/12) : le calcul lit les memes dimensions que le dessin.
  const L4Sec = Math.max(L_BAT_SEC, LG_BAT_SEC), lg4Sec = Math.min(L_BAT_SEC, LG_BAT_SEC);
  const reculSec = Math.min(lg4Sec / 2, (L4Sec - 0.6) / 2);
  const LfaitSec = Math.max(0.4, L4Sec - 2 * reculSec);
  const entraxe4Pans = Math.max(
    LfaitSec / Math.max(1, Math.round(LfaitSec / 3.0)),
    (L4Sec - LfaitSec) / 2
  );
  // Carport 2 et 4 pans : ses portiques sont au meme rythme que ceux du hangar.
  // Le carport 1 PAN garde son ancien dimensionnement, sinon les devis deja chiffres
  // changeraient de sections - Mathis a demande qu on ajoute sans rien retirer.
  const pansCarportSec = String((params && params.carport_pans) || "1");
  const carportCharpente = ((TYPE_SEC === "carport") && (pansCarportSec === "4"));
  // Carport 1 et 2 pans : une ferme tous les 5 m au plus (Mathis, 18/11 : 10 m de long =
  // 3 fermes). Meme regle que celle dessinee en 3D, sinon les pannes seraient
  // dimensionnees sur une portee fausse.
  const carport1Pan = ((TYPE_SEC === "carport") && ((pansCarportSec === "1") || (pansCarportSec === "2")));
  const ENTRAXE_FERMES = carport1Pan
    ? (L_BAT_SEC / Math.max(1, Math.ceil(L_BAT_SEC / 5)))
    : ((TYPE_SEC === "hangar") || carportCharpente)
    ? (L_BAT_SEC / Math.max(2, Math.ceil(L_BAT_SEC / 4)))
    : ((TYPE_SEC === "4_pans")
      ? entraxe4Pans
      : entraxeFermesOptimal(L_BAT_SEC, (params && params.couverture), sk, (params && params.pente), (params && params.dS), (params && params.solaire), (params && Number(params.altitude)) || 0));
  const PORTEE_MAX = 8;
  const typeOuvrage0 = (params && (params.type_projet || params.type)) || "";
  const result = {};
  // Hypotheses du calcul, remontees a l ecran : sans elles on ne sait pas sur quelle
  // portee la panne a ete dimensionnee, donc on ne peut pas relire le resultat.
  const nbAppuis = Math.max(2, Math.round(L_BAT_SEC / Math.max(0.5, ENTRAXE_FERMES)) + 1);
  result._hyp = {
    type: TYPE_SEC,
    longueur: L_BAT_SEC,
    largeur: LG_BAT_SEC,
    entraxe: ENTRAXE_FERMES,
    nbAppuis: nbAppuis,
    porteeMax: PORTEE_MAX,
    G: ch.G, Q: ch.Q, S: ch.S, sk: sk || 0.45,
  };
  // Portees declarees par le dessin : elles remplacent les regles forfaitaires.
  const declarees = (metreAgrege && metreAgrege.portees) || null;
  const dPanneDecl = declarees ? declarees["Panne"] : null;
  if (dPanneDecl && dPanneDecl.portee > 0) {
    result._hyp.entraxe = dPanneDecl.portee;
    result._hyp.nbAppuis = Math.max(2, Math.round(L_BAT_SEC / Math.max(0.5, dPanneDecl.portee)) + 1);
    result._hyp.largeurChargee = dPanneDecl.entraxe;
    result._hyp.declaree = true;
  }

  // dimensions batiment (pour la descente de charge poteaux)
  const Lbat = (params && params.longueur) || 8;
  const lgBat = (params && params.largeur) || 6;
  const Hbat = (params && params.hauteur) || 3;

  const traiterGroupe = (g) => {
    if (result[g.nom]) return; // un seul calcul par type (le 1er groupe du type)

    // --- CAS SPECIAL POTEAU : compression + flambement (pas flexion) ---
    if (g.nom === "Poteau") {
      const nbPot = g.nb || 4;
      const N = ec5ChargePoteau(Lbat, lgBat, ch.G, ch.S, nbPot);
      // on teste C18 puis C24 puis C30 (la 1ere classe qui passe)
      let dimPot = null;
      for (const cl of ["C18","C24","C30"]) {
        dimPot = dimensionnerPoteau(N, Hbat, cl);
        if (dimPot) break;
      }
      if (dimPot) {
        // format compatible affichage : mini = conseillee = section carree trouvee
        const sec = { b: dimPot.cote, h: dimPot.cote, classe: dimPot.classe, tauxMax: dimPot.taux };
        result[g.nom] = { mini: sec, conseillee: sec, flambement: { lambda: dimPot.lambda, kc: dimPot.kc, N: Math.round(N) } };
      }
      return;
    }

    // --- CAS SPECIAL POINCON : compression + flambement (hypotheses validees Mathis 26/07) ---
    // N = charge faitiere (qELU x entraxe fermes x bande 1.5m) + demi poids propre entrait suspendu
    // Flambement : k = 1.0 (articule-articule), longueur = hauteur reelle du poincon
    // Combinaison ELU identique au moteur flexion : 1.35G + 1.5Q + 0.5S
    if (g.nom === "Poincon") {
      const qELUp = 1.35*ch.G + 1.5*ch.Q + (ch.S > 0 ? 0.5*ch.S : 0);
      const gEntrait = metreAgrege.groupes.find((gr) => gr.nom === "Entrait");
      const demiEntraitKN = gEntrait ? ((gEntrait.poids / Math.max(1, gEntrait.nombre)) / 2) * 0.00981 : 0;
      const Np = (qELUp * ENTRAXE_FERMES * 1.5 + demiEntraitKN) * 1000;
      const lFlamb = Math.max(0.5, g.longueurUnitMax);
      let dimPoinc = null;
      for (const cl of ["C18","C24","C30"]) {
        dimPoinc = dimensionnerPoteau(Np, lFlamb, cl);
        if (dimPoinc) break;
      }
      if (dimPoinc) {
        const secMini = { b: dimPoinc.cote, h: dimPoinc.cote, classe: dimPoinc.classe, tauxMax: dimPoinc.taux };
        let secCons = secMini;
        const regP = (Number(params && params.dS) > 0) ? (SECTIONS_REGIONALES_MONTAGNE[g.nom] || null) : null;
        if (regP) {
          const vr = ec5VerifCompressionCarre(Np, lFlamb, regP[0]);
          if (vr) secCons = { b: vr.cote, h: vr.cote, classe: vr.classe, tauxMax: vr.taux, regionale: true };
        }
        result[g.nom] = { mini: secMini, conseillee: secCons, flambement: { lambda: dimPoinc.lambda, kc: dimPoinc.kc, N: Math.round(Np) } };
      }
      return;
    }

    // --- CAS SPECIAL CONTREFICHE : compression + flambement (hypotheses validees Mathis 26/07) ---
    // Appui intermediaire de l arbaletrier : modele poutre continue 2 travees -> 5/8 de W
    // W = qELU x entraxe fermes x lg/2 ; contrefiche a 45 deg : N = (5/8 W) x rac(2)
    // Flambement : k = 1.0, longueur reelle de la contrefiche
    if (g.nom === "Contrefiche") {
      const qELUc2 = 1.35*ch.G + 1.5*ch.Q + (ch.S > 0 ? 0.5*ch.S : 0);
      const Wc = qELUc2 * ENTRAXE_FERMES * (lgBat / 2);
      const Ncf = ((5/8) * Wc * Math.SQRT2) * 1000;
      const lFlambC = Math.max(0.5, g.longueurUnitMax);
      let dimCf = null;
      for (const cl of ["C18","C24","C30"]) {
        dimCf = dimensionnerPoteau(Ncf, lFlambC, cl);
        if (dimCf) break;
      }
      if (dimCf) {
        const secMiniC = { b: dimCf.cote, h: dimCf.cote, classe: dimCf.classe, tauxMax: dimCf.taux };
        let secConsC = secMiniC;
        const regC = (Number(params && params.dS) > 0) ? (SECTIONS_REGIONALES_MONTAGNE[g.nom] || null) : null;
        if (regC) {
          const vr2 = ec5VerifCompressionCarre(Ncf, lFlambC, regC[0]);
          if (vr2) secConsC = { b: vr2.cote, h: vr2.cote, classe: vr2.classe, tauxMax: vr2.taux, regionale: true };
        }
        result[g.nom] = { mini: secMiniC, conseillee: secConsC, flambement: { lambda: dimCf.lambda, kc: dimCf.kc, N: Math.round(Ncf) } };
      }
      return;
    }

    // portee realiste selon type
    let porteeCalc;
    if (g.nom === "Panne" || g.nom === "Panne faitiere" || g.nom === "Sabliere") {
      porteeCalc = ENTRAXE_FERMES;
    } else if (g.nom === "Chevron" || g.nom === "Empannon" || g.nom === "Empannon de croupe") {
      porteeCalc = 1.8; // un chevron porte de panne en panne (~1.8m), pas sur sa longueur totale
    } else {
      porteeCalc = g.longueurUnitMax;
    }
    const clampable = (g.nom === "Panne" || g.nom === "Panne faitiere" || g.nom === "Sabliere") === false;
    if (clampable) { porteeCalc = Math.min(porteeCalc, PORTEE_MAX); }
    // Le sommier reprend la solive a MI porte-a-faux : le moment maxi n est plus celui
    // d une console de lg mais celui de l about, soit une console de lg/2. M divise par 4.
    if (typeOuvrage0 === "balcon" && g.nom === "Solive balcon") { porteeCalc = porteeCalc / 2; }
    let entraxe = (g.nom === "Chevron" || g.nom === "Empannon" || g.nom === "Empannon de croupe") ? 0.6
                  : (g.nom === "Panne" || g.nom === "Panne faitiere") ? 1.5
                  : (g.nom === "Entrait" || g.nom === "Arbaletrier") ? ENTRAXE_FERMES
                  : (g.nom === "Solive" || g.nom === "Solive balcon") ? 0.5
                  : (g.nom === "Porteuse") ? 2.0
                  : (g.nom === "Poutre porteuse" || g.nom === "Muraillere") ? 2.5
                  : (g.nom === "Sabliere" || g.nom === "Aretier") ? 1.0
                  : 1.0;
    // Ce que le dessin a declare l emporte sur les valeurs forfaitaires ci-dessus.
    const reelle = declarees ? declarees[g.nom] : null;
    if (reelle && reelle.portee > 0) porteeCalc = reelle.portee;
    if (reelle && reelle.entraxe > 0) entraxe = reelle.entraxe;
    // PLANCHER : un solivage d etage porte des meubles et des gens, pas de la neige
    const typeOuvrage = (params && (params.type_projet || params.type)) || "";
    const piecesPlancher = ["Solive", "Poutre porteuse", "Muraillere"];
    const estPlancher = typeOuvrage === "etage" && piecesPlancher.indexOf(g.nom) >= 0;
    // Un balcon porte des gens, pas de la neige : sans ca une solive de balcon etait
    // dimensionnee a Chamonix pour 3.85 de sk (mesure : 220x80 -> 220x100).
    const piecesBalcon = ["Solive balcon", "Muraillere", "Lisse de rive"];
    const estBalcon = typeOuvrage === "balcon" && piecesBalcon.indexOf(g.nom) >= 0;
    const charge = {
      portee: porteeCalc, entraxe,
      G: estBalcon ? EC5_BALCON_G : (estPlancher ? (EC5_PLANCHER_REV + EC5_POIDS_CHARPENTE) : ch.G),
      Q: estBalcon ? EC5_BALCON_Q : (estPlancher ? EC5_PLANCHER_Q : ch.Q),
      S: (estPlancher || estBalcon) ? 0 : ch.S,
      classeService: 2,
      typeBatiment: (estPlancher || estBalcon) ? "plancher" : (((params && params.type_projet) === "hangar") ? "agricole" : "courant"),
      dureeVariable: (estPlancher || estBalcon) ? "moyen" : "court",
      altitude: (params && Number(params.altitude)) || 0,
      // Sur trois appuis la solive de balcon n est plus un porte-a-faux : deux travees
      // egales de lg/2, moment d appui q a2/8, soit exactement le modele 2 appuis.
      console: g.nom === "Solive balcon" && (typeOuvrage0 === "balcon") === false,
    };
    const enMontagne = !!(params && Number(params.dS) > 0);
    const sectionRegionale = enMontagne ? (SECTIONS_REGIONALES_MONTAGNE[g.nom] || null) : null;
    const dim = dimensionnerPiece(g.nom, charge, sectionRegionale);
    if (dim) result[g.nom] = dim;
  };
  metreAgrege.groupes.forEach(traiterGroupe);
  if (declarees) {
    // Une piece declaree mais absente du metre (pas de panne intermediaire sur un petit
    // rampant) doit quand meme etre calculee : sabliere et muraillere s alignent dessus.
    Object.keys(declarees).forEach((nom) => {
      const d = declarees[nom];
      if (result[nom] || d.aligneSur || ((d.portee > 0) === false)) return;
      traiterGroupe({ nom: nom, longueurUnitMax: d.portee, nombre: 1, nb: 1, poids: 0, volume: 0 });
    });
    Object.keys(declarees).forEach((nom) => {
      const cible = declarees[nom].aligneSur;
      if (cible && result[cible]) result[nom] = JSON.parse(JSON.stringify(result[cible]));
    });
  }
  // TRAD (Mathis, 18/11) : l entrait n est jamais plus petit que l arbaletrier, en
  // largeur comme en hauteur. Le dessin applique la meme regle, y compris quand l EC5
  // ne trouve aucune section d entrait (il garde alors son avertissement).
  const TYPES_SANS_FERME_TRAD = ["carport", "monopente", "hangar", "appentis", "4_pans", "terrasse",
    "sas_liaison", "etage", "balcon", "garde_corps"];
  if (TYPES_SANS_FERME_TRAD.indexOf(TYPE_SEC) < 0 && result["Entrait"] && result["Arbaletrier"]) {
    ["mini", "conseillee"].forEach((mode) => {
      const en = result["Entrait"][mode], ar = result["Arbaletrier"][mode];
      if (en && ar && (en.b < ar.b || en.h < ar.h)) {
        en.b = Math.max(en.b, ar.b);
        en.h = Math.max(en.h, ar.h);
        en.aligneArbaletrier = true;
      }
    });
  }
  // HARMONISATION : le poteau s'aligne sur la largeur de la sabliere (lignes continues)
  if (result["Poteau"] && result["Sabliere"]) {
    const wSab = result["Sabliere"].conseillee.b;
    ["mini", "conseillee"].forEach(mode => {
      const pot = result["Poteau"][mode];
      if (pot && pot.b < wSab) { pot.b = wSab; pot.h = wSab; }
    });
  }
  // PLANCHER METIER : l EC5 valide des sections que personne ne pose. Un poincon et une
  // contrefiche de ferme traditionnelle ne descendent pas sous 150 mm de cote, meme quand le
  // calcul passe a 100x100 - sinon la piece maitresse parait sous-dimensionnee au milieu
  // d arbaletriers de 140x280. Applique en SORTIE, donc valable pour tous les chemins de calcul
  // et pour tout l aval : devis, fiches techniques, 3D et export IFC disent la meme chose.
  // Plancher metier : voir la table PLANCHER_METIER en tete de fichier.
  Object.keys(PLANCHER_METIER).forEach((nomP) => {
    const bMin = PLANCHER_METIER[nomP][0];
    const hMin = PLANCHER_METIER[nomP][1];
    const rP = result[nomP];
    if (rP === undefined || rP === null) return;
    let releve = false;
    ["mini", "conseillee"].forEach((mode) => {
      const s = rP[mode];
      if (s === undefined || s === null) return;
      if (s.b < bMin) { s.b = bMin; releve = true; }
      if (s.h < hMin) { s.h = hMin; releve = true; }
    });
    if (releve) console.log("[DEVIA] EC5 : " + nomP + " releve au plancher metier " + bMin + "x" + hMin);
  });
  return result;
}

// ============================================================
// MOTEUR FLAMBEMENT POTEAUX (methode bois - ressource validee prof)
// lambda = Lf/i ; si <=30 pas de reduction ; si >30 lire kc
// sigma_c0 = N/S <= kc * fc0d
// Hypotheses A VALIDER : kmod 0.6 (permanent), poteau bi-articule (Lf=L),
// section mini esthetique 100, marge charge 1.2
// ============================================================
const EC5_FC0K = { C18:18, C22:20, C24:21, C27:22, C30:23 };
const EC5_KMOD_PERM = 0.6; // permanent, classe service 2 (formulaire Gojon)
const EC5_POTEAU_MINI = 100; // section mini esthetique (mm)
const EC5_POTEAU_MARGE = 1.2; // marge charge (poteaux centraux charges +)

// Tableau kc : [elancement][classe] -> coef reduction (transcrit ressource prof)
const EC5_LAMBDA_ROWS = [30,40,50,60,70,80,90,100,110,120,130,140,150,160,170,180,190,200,210,220,230,240,250];
const EC5_KC_TABLE = {
  C18: [0.994,0.933,0.832,0.691,0.552,0.441,0.350,0.295,0.247,0.209,0.180,0.156,0.136,0.120,0.107,0.096,0.086,0.078,0.071,0.065,0.059,0.055,0.050],
  C22: [0.904,0.933,0.833,0.693,0.554,0.443,0.359,0.298,0.249,0.210,0.180,0.157,0.137,0.121,0.108,0.097,0.087,0.078,0.071,0.065,0.060,0.055,0.051],
  C24: [0.998,0.941,0.849,0.715,0.577,0.463,0.376,0.310,0.260,0.221,0.189,0.164,0.144,0.127,0.113,0.101,0.091,0.082,0.075,0.068,0.063,0.058,0.053],
  C27: [1.000,0.945,0.857,0.720,0.591,0.476,0.387,0.319,0.268,0.227,0.195,0.169,0.148,0.131,0.117,0.104,0.094,0.085,0.077,0.071,0.065,0.060,0.055],
  C30: [0.997,0.939,0.845,0.700,0.571,0.458,0.372,0.307,0.257,0.218,0.187,0.162,0.142,0.126,0.112,0.100,0.090,0.081,0.074,0.068,0.062,0.057,0.053],
};

function ec5GetKc(classe, lambda) {
  const col = EC5_KC_TABLE[classe] || EC5_KC_TABLE.C18;
  if (lambda <= 30) return 1.0;
  if (lambda >= 250) return col[col.length-1];
  for (let i=0;i<EC5_LAMBDA_ROWS.length-1;i++){
    const l1=EC5_LAMBDA_ROWS[i],l2=EC5_LAMBDA_ROWS[i+1];
    if(lambda>=l1&&lambda<=l2){const k1=col[i],k2=col[i+1];return k1+(k2-k1)*(lambda-l1)/(l2-l1);}
  }
  return col[0];
}

// Charge verticale N (en N) sur un poteau
function ec5ChargePoteau(L, largeur, G, S, nbPoteaux) {
  const surfaceToit = L * largeur;
  const chargeELU = 1.35 * (G||0) + 1.5 * (S||0);
  const chargeTotale = surfaceToit * chargeELU; // kN
  const N = (chargeTotale / Math.max(1, nbPoteaux)) * EC5_POTEAU_MARGE;
  return N * 1000; // -> Newtons
}

// Dimensionne un poteau carre : retourne {cote, lambda, kc, taux, classe} ou null
function dimensionnerPoteau(N, hauteur, classe) {
  const cl = classe || "C18";
  const sections = [100,120,140,150,160,180,200,225,250];
  for (const cote of sections) {
    if (cote < EC5_POTEAU_MINI) continue;
    const S = cote*cote;
    const Imin = cote*Math.pow(cote,3)/12;
    const iGyr = Math.sqrt(Imin/S);
    const lambda = (hauteur*1000) / iGyr;
    const kc = ec5GetKc(cl, lambda);
    const fc0d = EC5_FC0K[cl]*EC5_KMOD_PERM/EC5_GAMMA_M;
    const sigmaAdm = kc*fc0d;
    const sigma = N/S;
    const taux = sigma/sigmaAdm*100;
    if (taux <= 100) return { cote, lambda, kc, taux, classe: cl };
  }
  return null;
}

// Verification compression + flambement d une section carree donnee (cote en mm, N en Newtons)
function ec5VerifCompressionCarre(N, longueurM, cote) {
  for (const cl of ["C18","C24","C30"]) {
    const S = cote*cote;
    const Imin = cote*Math.pow(cote,3)/12;
    const iGyr = Math.sqrt(Imin/S);
    const lambda = (longueurM*1000) / iGyr;
    const kc = ec5GetKc(cl, lambda);
    const fc0d = EC5_FC0K[cl]*EC5_KMOD_PERM/EC5_GAMMA_M;
    const taux = (N/S)/(kc*fc0d)*100;
    if (taux <= 100) return { cote, lambda, kc, taux, classe: cl };
  }
  return null;
}



// ================================================================
// BUILD SCENE 3D - Construit la geometrie selon type de projet
// Utilisee par Viewer3D (interactif) et capture3DViews (PDF)
// ================================================================
// ================================================================
// STOCK FOURNISSEUR : sections structure sur stock (autres sur demande)
// fam / classe / section b-h mm / essence / reference / longueurs (m)
// ================================================================
const REFERENCES_STOCK = [
  { fam: "contrecolle", cl: "C24", sec: "A_CONFIRMER/165", ess: "meleze", ref: "30713", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "80/200", ess: "meleze", ref: "14042", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "80/220", ess: "epicea", ref: "42634", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "100/100", ess: "epicea", ref: "14061", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "100/100", ess: "meleze", ref: "20782", lg: [6.5] },
  { fam: "contrecolle", cl: "C24", sec: "100/100", ess: "douglas", ref: "20781", lg: [6.5] },
  { fam: "contrecolle", cl: "C24", sec: "100/160", ess: "epicea", ref: "14062", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "100/200", ess: "epicea", ref: "14063", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "100/200", ess: "douglas", ref: "14028", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "100/210", ess: "meleze", ref: "14043", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/120", ess: "epicea", ref: "14064", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/120", ess: "meleze", ref: "14050", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/120", ess: "douglas", ref: "20641", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/160", ess: "epicea", ref: "14065", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/180", ess: "epicea", ref: "42633", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/200", ess: "epicea", ref: "14066", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/200", ess: "meleze", ref: "21623", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/220", ess: "epicea", ref: "14067", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/240", ess: "epicea", ref: "14068", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/240", ess: "meleze", ref: "21624", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "120/240", ess: "douglas", ref: "14029", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/140", ess: "epicea", ref: "14069", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/140", ess: "meleze", ref: "14056", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/140", ess: "douglas", ref: "20642", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/200", ess: "epicea", ref: "14070", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/210", ess: "meleze", ref: "20602", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/240", ess: "epicea", ref: "14071", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/240", ess: "douglas", ref: "20643", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "140/280", ess: "epicea", ref: "20567", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "160/160", ess: "epicea", ref: "14072", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "160/160", ess: "douglas", ref: "20644", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "160/240", ess: "epicea", ref: "14073", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "160/240", ess: "douglas", ref: "20645", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "180/180", ess: "epicea", ref: "14074", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "180/180", ess: "meleze", ref: "14057", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "180/180", ess: "douglas", ref: "20646", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "180/260", ess: "epicea", ref: "20568", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/200", ess: "epicea", ref: "14075", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/200", ess: "meleze", ref: "14058", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/200", ess: "douglas", ref: "14030", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/240", ess: "epicea", ref: "14076", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/240", ess: "meleze", ref: "22236", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/240", ess: "douglas", ref: "20647", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/280", ess: "epicea", ref: "14077", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "200/280", ess: "meleze", ref: "20569", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "240/240", ess: "epicea", ref: "14079", lg: [13] },
  { fam: "contrecolle", cl: "C24", sec: "240/240", ess: "douglas", ref: "20648", lg: [13] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "120/280", ess: "epicea", ref: "39188", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "120/320", ess: "epicea", ref: "11371", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "120/360", ess: "epicea", ref: "11372", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "140/280", ess: "epicea", ref: "11373", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "140/280", ess: "meleze", ref: "14160", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "140/320", ess: "epicea", ref: "11374", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "140/360", ess: "epicea", ref: "11375", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "140/360", ess: "meleze", ref: "14162", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "160/400", ess: "epicea", ref: "11376", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "160/400", ess: "meleze", ref: "14163", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "180/440", ess: "epicea", ref: "39189", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "180/520", ess: "epicea", ref: "39190", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "200/320", ess: "epicea", ref: "16710", lg: [10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "200/360", ess: "epicea", ref: "12325", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "200/440", ess: "epicea", ref: "11377", lg: [8, 10, 12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "200/440", ess: "meleze", ref: "14164", lg: [12.5] },
  { fam: "lamelle_colle", cl: "GL24H", sec: "200/520", ess: "epicea", ref: "14095", lg: [10, 12.5] },
  { fam: "kvh", cl: "C24", sec: "A_CONFIRMER", ess: "epicea", ref: "14194", lg: [6.5] },
  { fam: "kvh", cl: "C24", sec: "A_CONFIRMER", ess: "epicea", ref: "14191", lg: [6.5] },
  { fam: "kvh", cl: "C24", sec: "60/80", ess: "epicea", ref: "42642", lg: [6] },
  { fam: "kvh", cl: "C24", sec: "60/100", ess: "epicea", ref: "43008", lg: [6] },
  { fam: "kvh", cl: "C24", sec: "60/120", ess: "epicea", ref: "15263", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "60/140", ess: "epicea", ref: "21010", lg: [6.5] },
  { fam: "kvh", cl: "C24", sec: "60/140", ess: "epicea", ref: "10239", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "60/160", ess: "epicea", ref: "14087", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "60/200", ess: "epicea", ref: "14340", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "60/220", ess: "epicea", ref: "14088", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "80/100", ess: "epicea", ref: "10244", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "80/120", ess: "epicea", ref: "10246", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "80/140", ess: "epicea", ref: "39191", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "80/200", ess: "epicea", ref: "14090", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "100/120", ess: "epicea", ref: "14084", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "100/140", ess: "epicea", ref: "14085", lg: [13] },
  { fam: "kvh", cl: "C24", sec: "100/200", ess: "epicea", ref: "14086", lg: [13] },
  { fam: "ossature", cl: "C24", sec: "36/97", ess: "epicea", ref: "10210", lg: [5.1] },
  { fam: "ossature", cl: "LC", sec: "45/60", ess: "pin", ref: "18289", lg: [6] },
  { fam: "ossature", cl: "LC", sec: "45/95", ess: "pin", ref: "17177", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/95", ess: "epicea", ref: "10211", lg: [5.1] },
  { fam: "ossature", cl: "C24", sec: "45/95", ess: "epicea", ref: "43006", lg: [6] },
  { fam: "ossature", cl: "LC", sec: "45/120", ess: "pin", ref: "16269", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/120", ess: "epicea", ref: "10217", lg: [5.1] },
  { fam: "ossature", cl: "C24", sec: "45/120", ess: "epicea", ref: "43005", lg: [6] },
  { fam: "ossature", cl: "LC", sec: "45/145", ess: "pin", ref: "16279", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/145", ess: "epicea", ref: "10212", lg: [5.1] },
  { fam: "ossature", cl: "C24", sec: "45/145", ess: "epicea", ref: "43007", lg: [6] },
  { fam: "ossature", cl: "LC", sec: "45/160", ess: "pin", ref: "18039", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/160", ess: "epicea", ref: "13422", lg: [5.1] },
  { fam: "ossature", cl: "LC", sec: "45/197", ess: "pin", ref: "17176", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/200", ess: "epicea", ref: "15274", lg: [5.1] },
  { fam: "ossature", cl: "LC", sec: "45/220", ess: "pin", ref: "18274", lg: [6] },
  { fam: "ossature", cl: "C24", sec: "45/220", ess: "epicea", ref: "10213", lg: [5.1] },
  { fam: "ossature", cl: "C24", sec: "45/240", ess: "epicea", ref: "13425", lg: [5.1] },
  { fam: "poutre_i", cl: "", sec: "47/300", ess: "", ref: "37640", lg: [13] },
  { fam: "poutre_i", cl: "", sec: "70/240", ess: "", ref: "37642", lg: [4.5, 8.5, 13] },
  { fam: "poutre_i", cl: "", sec: "70/300", ess: "", ref: "37643", lg: [4.5, 8.5, 13] },
  { fam: "poutre_i", cl: "", sec: "97/250", ess: "", ref: "37644", lg: [4.5, 8.5, 13] },
  { fam: "poutre_i", cl: "", sec: "97/300", ess: "", ref: "37645", lg: [4.5, 8.5, 13] },
  { fam: "poutre_i", cl: "", sec: "97/350", ess: "", ref: "37646", lg: [4.5, 8.5, 13] },
  { fam: "meleze_etuve", cl: "C20", sec: "100/140", ess: "meleze", ref: "18373", lg: [1.1, 6] },
  { fam: "meleze_etuve", cl: "C20", sec: "120/120", ess: "meleze", ref: "18374", lg: [1.1, 6] },
  { fam: "meleze_etuve", cl: "C20", sec: "120/200", ess: "meleze", ref: "19382", lg: [6] },
  { fam: "meleze_etuve", cl: "C20", sec: "150/150", ess: "meleze", ref: "18375", lg: [1.1, 6, 8] },
  { fam: "meleze_etuve", cl: "C20", sec: "200/200", ess: "meleze", ref: "18441", lg: [6, 8, 10] },
  { fam: "meleze_etuve", cl: "C20", sec: "200/250", ess: "meleze", ref: "18372", lg: [8, 10] },
  { fam: "meleze_etuve", cl: "C20", sec: "200/300", ess: "meleze", ref: "19383", lg: [8, 10] },
  { fam: "meleze_etuve", cl: "C20", sec: "250/250", ess: "meleze", ref: "18187", lg: [8, 10] },
  { fam: "meleze_etuve", cl: "C20", sec: "250/350", ess: "meleze", ref: "18188", lg: [8, 10] },
  { fam: "massif_brut", cl: "VAHC", sec: "100/140", ess: "epicea", ref: "10929", lg: [4, 5, 6] },
  { fam: "massif_brut", cl: "VAHC", sec: "120/120", ess: "epicea", ref: "10931", lg: [4, 5, 6] },
  { fam: "massif_brut", cl: "VAHC", sec: "130/210", ess: "epicea", ref: "10932", lg: [4, 5, 6] },
  { fam: "massif_brut", cl: "VAHC", sec: "140/180", ess: "epicea", ref: "10933", lg: [4, 5, 6] },
  { fam: "massif_brut", cl: "VAHC", sec: "150/150", ess: "epicea", ref: "10934", lg: [4, 5, 6] },
  { fam: "massif_brut", cl: "VAHC", sec: "200/200", ess: "epicea", ref: "10935", lg: [4, 5, 6] },
  { fam: "lvl", cl: "S", sec: "39/240", ess: "", ref: "37967", lg: [4.5, 9, 13.5] },
  { fam: "lvl", cl: "S", sec: "39/300", ess: "", ref: "37968", lg: [4.5, 9, 13.5] },
  { fam: "lvl", cl: "S", sec: "39/350", ess: "", ref: "37969", lg: [4.5, 9, 13.5] },
  { fam: "lvl", cl: "S", sec: "45/360", ess: "", ref: "37966", lg: [13.5] },
  { fam: "lvl", cl: "S", sec: "75/300", ess: "", ref: "20681", lg: [13.5] },
  { fam: "lvl", cl: "S", sec: "75/350", ess: "", ref: "37647", lg: [13.5] },
  { fam: "lvl", cl: "S", sec: "75/400", ess: "", ref: "37648", lg: [13.5] },
  { fam: "lvl", cl: "S", sec: "75/450", ess: "", ref: "37649", lg: [13.5] },
];

// References stock correspondant a une section (b x h en mm, dans les deux sens)
function refsStockPourSection(bMm, hMm) {
  const cle = bMm + "/" + hMm;
  const cle2 = hMm + "/" + bMm;
  return REFERENCES_STOCK.filter((r) => r.sec === cle || r.sec === cle2);
}

function buildScene3D(scene, params, opts) {
  // ===== 4 PANS PLUS LARGE QUE LONG : LE FAITAGE TOURNE (03/12) =====
  // draw4Pans pose son faitage le long de X, la longueur. Quand la largeur est plus grande,
  // on construit le meme toit longueur et largeur echangees, puis on le tourne d un quart de
  // tour autour de la verticale : l emprise reste celle saisie, le faitage suit la grande
  // dimension. Rotation de +90 degres : x devient z, z devient -x.
  const tourne4Pans = (params.type_projet === "4_pans")
    && (Number(params.largeur || 6) > Number(params.longueur || 8) + 0.001)
    && (((opts && opts._faitageTourne) === true) === false);
  if (tourne4Pans) {
    const grpT = new THREE.Group();
    // Depasse : masque avant (x+) / arriere (x-) / gauche (z+) / droite (z-), relu dans le
    // repere tourne : avant <- droite, arriere <- gauche, gauche <- avant, droite <- arriere.
    const mT = String(params.debord_cotes || "1111");
    const mskT = mT.charAt(3) + mT.charAt(2) + mT.charAt(0) + mT.charAt(1);
    // Mur de jonction retire (assemblage) : la face du monde devient la suivante dans l ordre
    // pignon droit (x+), gouttereau avant (z+), pignon gauche (x-), gouttereau arriere (z-).
    const FACES_T = ["pignon_droit", "gouttereau_avant", "pignon_gauche", "gouttereau_arriere"];
    const optsT = { ...(opts || {}), _faitageTourne: true };
    const iFace = FACES_T.indexOf((opts && opts.sansMurFace) || "");
    if (iFace >= 0) optsT.sansMurFace = FACES_T[(iFace + 1) % 4];
    const resT = buildScene3D(grpT, { ...params, longueur: params.largeur, largeur: params.longueur, debord_cotes: mskT }, optsT);
    grpT.rotation.y = Math.PI / 2;
    grpT.updateMatrixWorld(true);
    scene.add(grpT);
    const qT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    (resT.metre || []).forEach((pT) => {
      if (Array.isArray(pT.pos) === false) return;
      const vT = new THREE.Vector3(pT.pos[0], pT.pos[1], pT.pos[2]).applyQuaternion(qT);
      pT.pos = [vT.x, vT.y, vT.z];
      const qP = new THREE.Quaternion();
      if (pT.quat) qP.set(pT.quat[0], pT.quat[1], pT.quat[2], pT.quat[3]);
      else if (pT.rot) qP.setFromEuler(new THREE.Euler(pT.rot[0] || 0, pT.rot[1] || 0, pT.rot[2] || 0, "XYZ"));
      qP.premultiply(qT);
      pT.quat = [qP.x, qP.y, qP.z, qP.w];
      pT.rot = null;
    });
    console.log("[DEVIA] 4 pans plus large que long : faitage tourne de 90 degres");
    return resT;
  }
  const L = params.longueur || 8;
  const lg = params.largeur || 6;
  const Ht = params.hauteur || 3;
  // ===== DESSUS DE DALLE =====
  // drawDalleBeton coule 140 mm de beton dont le DESSUS est a +0,14 : elle est posee au
  // dessus du plan de terrain, sinon elle serait invisible. Les MURS maconnes la
  // traversent, c est normal - ils sont fondes dessous et la dalle est coulee entre
  // eux. Mais le BOIS d un ouvrage sur poteaux se pose DESSUS : un pied de poteau noye
  // dans le beton pourrit. Pour ces ouvrages-la, la hauteur saisie devient la hauteur
  // LIBRE sous la structure, mesuree depuis le sol fini.
  const Y0_DALLE = 0.14;
  const HT_SUR_DALLE = Ht + Y0_DALLE;
  const pente = params.pente || 35;
  const debord = Math.max(0, parseFloat(params.debord) || 0); // depasse de toiture (m), egouts + rives
  // COTES DE LA DEPASSE : masque de 4 caracteres, avant / arriere / gauche / droite.
  // avant = cote des z negatifs, arriere = z positifs, gauche = x negatifs, droite = x positifs.
  const mskDeb = String((params && params.debord_cotes) || "1111");
  const okDeb = (i) => (mskDeb.charAt(i) === "1");
  // ORIENTATION : la FACADE est le pignon qui porte la porte, soit x positif.
  // On se place dehors face a elle : la gauche est alors le gouttereau z positif.
  const depAv = okDeb(0) ? debord : 0;   // facade, pignon x positif (la porte)
  const depAr = okDeb(1) ? debord : 0;   // pignon oppose, x negatif
  const depGa = okDeb(2) ? debord : 0;   // gouttereau de gauche, z positif
  const depDr = okDeb(3) ? debord : 0;   // gouttereau de droite, z negatif
  if (debord > 0) console.log("[DEVIA] Depasse de toiture " + Math.round(debord * 100) +
    " cm, masque " + mskDeb + " -> facade x+ " + Math.round(depAv * 100) +
    " / arriere x- " + Math.round(depAr * 100) + " / gauche z+ " + Math.round(depGa * 100) +
    " / droite z- " + Math.round(depDr * 100) + " cm");
  // DELARDEMENT DES PANNES (m). Une panne d aplomb ne touche le chevron que par l arete AVAL
  // de son dessus : on y coupe un plat parallele au rampant pour que le chevron porte a plat.
  // Saisi en MILLIMETRES dans le formulaire, 15 par defaut (usinage courant de charpentier).
  const delardement = Math.max(0, (params.delardement === undefined || params.delardement === null || params.delardement === "")
    ? 15 : (parseFloat(params.delardement) || 0)) / 1000;
  // DEBORD DE PANNE (m) : la queue de panne qui ressort au pignon pour porter le chevron
  // de rive. Saisi en CENTIMETRES dans le formulaire, 50 par defaut.
  const debordPanne = Math.max(0, (params.debord_panne === undefined || params.debord_panne === null || params.debord_panne === "")
    ? 60 : (parseFloat(params.debord_panne) || 0)) / 100;
  const typeProjet = params.type_projet || "charpente_trad";

  // Helper sections EC5 : si opts.sections[nom] existe, l'utilise (mm->m), sinon fallback
  // sectionMode choisit mini ou conseillee
  const secMode = (opts && opts.sectionMode) || "conseillee";
  const sec = (nom, wDef, hDef) => {
    const dim = opts && opts.sections && opts.sections[nom];
    if (dim && dim[secMode]) {
      // max(section EC5, defaut visuel) : l'EC5 reste exact dans les calculs,
      // mais la 3D n'affiche jamais plus fin que les sections metier par defaut
      const bEC5 = dim[secMode].b / 1000;
      const hEC5 = dim[secMode].h / 1000;
      return [Math.max(bEC5, wDef), Math.max(hEC5, hDef)];
    }
    return [wDef, hDef];
  };

  // Options : couleurs (peuvent varier pour le PDF vs interactif)
  const woodColor = opts && opts.woodColor ? opts.woodColor : 0xc4894a;
  const roofColor = opts && opts.roofColor ? opts.roofColor : 0x8b6355;
  const wallColor = opts && opts.wallColor ? opts.wallColor : 0xf0ece0;
  const wallOpacity = opts && opts.wallOpacity !== undefined ? opts.wallOpacity : 0.2;

  // ===== METRE : capture des pieces dessinees =====
  const DENSITES_BOIS = { sapin: 450, epicea: 450, douglas: 520, chene: 700, pin: 510 };
  const essence = (params && params.essence) ? params.essence : "sapin";
  const densiteBois = DENSITES_BOIS[essence] || 450;
  const metre = [];
  // ===== PORTEES REELLES, DECLAREES PAR LE DESSIN =====
  // calculerSectionsCharpente ne voit que le metre : il dimensionnait les pannes sur un
  // entraxe de fermes recalcule de son cote, et sur une largeur chargee forfaitaire de
  // 1,50 m, les chevrons sur 1,80 m. Un ouvrage qui SAIT sur quoi portent ses pieces le
  // declare ici, le calcul le lit ; les autres gardent les regles d avant.
  // aligneSur : piece dessinee avec la section d une autre (sabliere et muraillere
  // taillees comme les pannes pour rester dans leur plan) - le devis doit annoncer
  // cette section-la, pas une section calculee a part qu on ne voit nulle part.
  const porteesReelles = {};
  const declarePortee = (nom, portee, entraxe, aligneSur) => {
    porteesReelles[nom] = { portee: portee, entraxe: entraxe, aligneSur: aligneSur || null };
  };
  let currentPiece = "Divers";
  const setPiece = (nom) => { currentPiece = nom; };
  // longueur estimee = plus grande dimension de la piece
  const logPiece = (a, b, c, place, nomForce, matiere) => {
    const dims = [a, b, c].sort((u, v) => v - u);
    const longueur = dims[0];
    const sx = dims[1], sy = dims[2];
    const volume = a * b * c;
    metre.push({
      matiere: matiere || "bois",
      nom: nomForce || currentPiece,
      section: [Math.round(sx*1000), Math.round(sy*1000)], // mm
      longueur: longueur,                                   // m
      volume: volume,                                       // m3
      // placement 3D pour export IFC (optionnel)
      dimsBrutes: [a, b, c],          // sx, sy, sz d'origine (m)
      pos: place ? place.pos : null,  // [x, y, z] centre (m)
      rot: place ? place.rot : null,  // [rx, ry, rz] euler (rad) ou null
      quat: place ? place.quat : null,// [x, y, z, w] quaternion ou null
    });
  };

  // ============================================================
  // TEXTURES BOIS par essence (extensible : ajoute des fichiers public/textures/bois_XXX.png)
  // ============================================================
  const TEXTURES_BOIS = {
    epicea: "bois_epicea",
    sapin: "bois_sapin",
    douglas: "bois_douglas",
    pin: "bois_pin",
    chene: "bois_chene",
    meleze: "bois_meleze",
  };
  // detecte l'essence depuis les params (fallback epicea)
  const essenceRaw = ((opts && opts.essence) || (params && params.essence) || "epicea").toString().toLowerCase();
  let essenceKey = "epicea";
  for (const k of Object.keys(TEXTURES_BOIS)) {
    if (essenceRaw.includes(k)) { essenceKey = k; break; }
  }
  // Materiau bois : couleur unie par defaut, puis on tente la texture (async)
  const woodMat = new THREE.MeshStandardMaterial({ color: woodColor, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide });
  (function loadWoodTexture() {
    const mode = (opts && opts.mode) ? opts.mode : "technique";
    if (mode !== "realiste") return;
    const code = TEXTURES_BOIS[essenceKey];
    if (!code) return;
    const loader = new THREE.TextureLoader();
    const finRaw = ((opts && opts.finition) || (params && params.finition) || "").toString().toLowerCase();
    const codeFin = finRaw.length > 0 ? code + "_" + finRaw : "";
    const tryLoad = (base, ext, onFail) => {
      loader.load(
        "/textures/" + base + "." + ext,
        (img) => {
          img.colorSpace = THREE.SRGBColorSpace;
          img.wrapS = THREE.RepeatWrapping;
          img.wrapT = THREE.RepeatWrapping;
          img.repeat.set(1, 2.5); // motif plus gros : veines visibles a distance de vue normale
          woodMat.map = img;
          woodMat.color.set(0xffffff); // texture pleine intensite
          woodMat.needsUpdate = true;
        },
        undefined,
        () => { if (onFail) onFail(); }
      );
    };
    // jpg -> png -> repli epicea (les textures sont en JPEG, le PNG reste accepte)
    const chargeEssence = () => tryLoad(code, "jpg", () => tryLoad(code, "png", () => {
      if (code !== "bois_epicea") {
        loader.load("/textures/bois_epicea.jpg", (img) => {
          img.colorSpace = THREE.SRGBColorSpace;
          img.wrapS = THREE.RepeatWrapping;
          img.wrapT = THREE.RepeatWrapping;
          img.repeat.set(1, 2.5);
          woodMat.map = img;
          woodMat.color.set(0xffffff);
          woodMat.needsUpdate = true;
        });
      }
    }));
    if (codeFin.length > 0) {
      tryLoad(codeFin, "jpg", () => tryLoad(codeFin, "png", chargeEssence));
    } else {
      chargeEssence();
    }
  })();
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide });
  roofMat.userData.estCouverture = true;
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.9, metalness: 0.0, transparent: true, opacity: wallOpacity, side: THREE.DoubleSide });
  // Materiau BETON : son aspect suit la FINITION DE MUR choisie au formulaire
  // (voir FINITIONS_MUR en tete de fichier). Sans finition : beton apparent, comme avant.
  const finMur = FINITIONS_MUR[String((params && params.finition_mur) || "")] || FINITIONS_MUR[""];
  const betonMat = new THREE.MeshStandardMaterial({ color: finMur.couleur, roughness: finMur.rugosite, metalness: 0.0 });
  (function chargeBeton() {
    const modeB = (opts && opts.mode) ? opts.mode : "technique";
    const poser = (img) => {
      img.colorSpace = THREE.SRGBColorSpace;
      img.wrapS = THREE.RepeatWrapping;
      img.wrapT = THREE.RepeatWrapping;
      // Les UV des murs sont en METRES (voir uvEnMetres) : le motif garde donc la meme
      // taille sur un mur de 3 m et sur un mur de 12 m.
      img.repeat.set(1 / finMur.taille, 1 / finMur.taille);
      betonMat.map = img;
      betonMat.color.set(0xffffff);
      betonMat.needsUpdate = true;
    };
    // Hors navigateur (banc d essai, rendu serveur) il n y a ni canvas ni chargeur
    // d image : le mur garde sa couleur unie, rien ne plante.
    if (typeof document === "undefined") return;
    const dessiner = () => {
      if (finMur.motif === null) return;
      const cv = motifMurCanvas(finMur.motif, finMur.couleur);
      if (cv === null) return;
      const tex = new THREE.CanvasTexture(cv);
      poser(tex);
      betonMat.bumpMap = tex;          // un crepi, une brique et une pierre ont du relief
      betonMat.bumpScale = 0.02;
    };
    // Le beton apparent garde son comportement d origine : photo en mode realiste seulement.
    // Une finition CHOISIE s affiche dans les DEUX modes, c est tout l interet du reglage.
    const choisie = (finMur === FINITIONS_MUR[""]) ? false : true;
    if (finMur.texture && (choisie || modeB === "realiste")) {
      new THREE.TextureLoader().load("/textures/" + finMur.texture, (img) => {
        poser(img);
        if (choisie === false) return;  // pas de relief ajoute sur le rendu beton d origine
        betonMat.bumpMap = img;
        betonMat.bumpScale = 0.015;
      }, undefined, dessiner);          // image absente : on retombe sur le motif dessine
      return;
    }
    dessiner();
  })();
  // Beton lisse (dalles, plus clair que les murs)
  const dalleMat = new THREE.MeshStandardMaterial({ color: 0xc8c8cc, roughness: 0.85, metalness: 0.0 });

  // ===== HELPER DALLE BETON =====
  // debord = 0 pour dalle interieure (entre murs), >0 pour dalle apparente (carport, hangar)
  const drawDalleBeton = (Lb, lgb, debord) => {
    setPiece("Divers");
    const ep = 0.14;
    addBox(Lb + 2 * (debord || 0), ep, lgb + 2 * (debord || 0), 0, 0.07, 0, dalleMat);
  };

  // ===== HELPER MURS BETON PERCES (porte en pignon avant + fenetres reparties) =====
  // Lb = longueur batiment (sens X), lgb = largeur (sens Z), Hb = hauteur murs
  // ===== MURS A OSSATURE BOIS v2 (45x145 e0.6, coins joints, baies : montants doubles + linteau + allege) =====
  const drawMursOssature = (Lb, lgb, Hb) => {
    const mB = 0.045, mH = 0.145;
    const ENTRAXE_MOB = 0.6;
    const modeReal = (opts && opts.mode) === "realiste";
    const osbMat = new THREE.MeshStandardMaterial({
      color: modeReal ? 0xd9c48f : 0xc8b070,
      roughness: 0.9, metalness: 0.0,
      transparent: !modeReal, opacity: modeReal ? 1.0 : 0.12,
      side: THREE.DoubleSide
    });
    if (modeReal) {
      const essB = ((opts && opts.essence) || (params && params.essence) || "sapin").toString().toLowerCase();
      let codeB = "bardage_sapin";
      if (essB.includes("chene")) codeB = "bardage_chene";
      else if (essB.includes("douglas")) codeB = "bardage_douglas";
      else if (essB.includes("sapin") || essB.includes("epicea")) codeB = "bardage_sapin";
      else if (essB.includes("pin")) codeB = "bardage_pin";
      const loaderB = new THREE.TextureLoader();
      const chargeB = (base, onFail) => {
        loaderB.load("/textures/" + base + ".jpg", (img) => {
          img.colorSpace = THREE.SRGBColorSpace;
          img.wrapS = THREE.RepeatWrapping;
          img.wrapT = THREE.RepeatWrapping;
          osbMat.map = img;
          osbMat.color.set(0xffffff);
          osbMat.needsUpdate = true;
        }, undefined, () => { if (onFail) onFail(); });
      };
      if (codeB === "bardage_sapin") { chargeB("bardage_sapin"); }
      else { chargeB(codeB, () => chargeB("bardage_sapin")); }
    }

    // Un pan : longueur len le long de "x" ou "z", position fixe posFixe, ouvertures [{c,w,y0,y1}]
    // Un PANNEAU : longueur len, assis a yBas sur hPan de haut, centre a cOff le long
    // de l axe. rives = false quand un poteau d angle remplace les montants de rive.
    const panOssature = (len, axe, posFixe, ouvertures, cOff0, yBas0, hPan0, sansRive0) => {
      const cOff = cOff0 || 0, yBas = yBas0 || 0;
      const hPan = (hPan0 === undefined) ? Hb : hPan0;
      const sansR = sansRive0 || 0;   // 0 aucun, 1 about debut, 2 about fin, 3 les deux
      const ouv = (ouvertures || []).filter(o => o.c - o.w/2 > -len/2 + 0.2 && o.c + o.w/2 < len/2 - 0.2).sort((a,b) => a.c - b.c);

      const montant = (cx, y0, y1, piece) => {
        const h = y1 - y0; if (h < 0.03) return;
        setPiece(piece || "Montant MOB");
        if (axe === "x") addBox(mB, h, mH, cx + cOff, yBas + y0 + h/2, posFixe, woodMat);
        else addBox(mH, h, mB, posFixe, yBas + y0 + h/2, cx + cOff, woodMat);
      };
      const traverse = (c0, c1, y, piece) => {
        const lT = c1 - c0; if (lT < 0.03) return;
        setPiece(piece);
        const cm = (c0 + c1) / 2;
        if (axe === "x") addBox(lT, mB, mH, cm + cOff, yBas + y + mB/2, posFixe, woodMat);
        else addBox(mH, mB, lT, posFixe, yBas + y + mB/2, cm + cOff, woodMat);
      };

      // Lisses basse et haute (toute la longueur)
      traverse(-len/2, len/2, 0, "Lisse MOB");
      traverse(-len/2, len/2, hPan - mB, "Lisse MOB");

      const inBaie = (cx) => ouv.find(o => cx > o.c - o.w/2 - mB && cx < o.c + o.w/2 + mB);

      // Montants calepines (rive a rive, entraxe <= 0.6) - interrompus par les baies (potelets haut/bas)
      const nbTravees = Math.max(1, Math.ceil(len / ENTRAXE_MOB));
      const montantXs = [];
      for (let i = 0; i <= nbTravees; i++) {
        const cx = -len/2 + mB/2 + (i / nbTravees) * (len - mB);
        montantXs.push(cx);
        // Le poteau d angle remplace le montant d about : sans quoi le meme bois compterait deux fois.
        if ((i === 0) && ((sansR === 1) || (sansR === 3))) continue;
        if ((i === nbTravees) && ((sansR === 2) || (sansR === 3))) continue;
        const b = inBaie(cx);
        if (!b) {
          montant(cx, mB, hPan - mB);
        } else {
          if (b.y0 > mB + 0.08) montant(cx, mB, b.y0 - mB, "Potelet MOB");
          if (b.y1 < hPan - mB - 0.08) montant(cx, b.y1 + mB, hPan - mB, "Potelet MOB");
        }
      }

      // Entretoises a mi-hauteur (hors baies)
      for (let i = 0; i < montantXs.length - 1; i++) {
        const c0 = montantXs[i] + mB/2, c1 = montantXs[i + 1] - mB/2;
        const cMid = (c0 + c1) / 2;
        if (c1 - c0 > 0.08 && !inBaie(cMid)) {
          traverse(c0, c1, hPan/2, "Entretoise MOB");
        }
      }

      // Encadrement des baies : montants DOUBLES + linteau + traverse d'allege
      ouv.forEach(o => {
        const bG = o.c - o.w/2, bD = o.c + o.w/2;
        montant(bG - mB/2, mB, hPan - mB);
        montant(bG - mB * 1.5, mB, hPan - mB);
        montant(bD + mB/2, mB, hPan - mB);
        montant(bD + mB * 1.5, mB, hPan - mB);
        traverse(bG - mB, bD + mB, o.y1, "Linteau MOB");
        if (o.y0 > mB + 0.08) traverse(bG - mB, bD + mB, o.y0 - mB, "Traverse allege MOB");
      });

      // OSB decoupe autour des baies (segments pleins + allege + imposte)
      setPiece("Panneau OSB");
      const ep = 0.012;
      const dOsb = (mH/2 + 0.006) * Math.sign(posFixe || 1);
      const osbSeg = (c0, c1, yB, yH) => {
        const lS = c1 - c0, hS = yH - yB;
        if (lS < 0.03 || hS < 0.03) return;
        const cm = (c0 + c1) / 2, ym = (yB + yH) / 2;
        const g = axe === "x" ? new THREE.BoxGeometry(lS, hS, ep) : new THREE.BoxGeometry(ep, hS, lS);
        if (modeReal) {
          const posA = g.attributes.position;
          const uvA = g.attributes.uv;
          for (let vi = 0; vi < posA.count; vi++) {
            const la = (axe === "x") ? posA.getX(vi) : posA.getZ(vi);
            uvA.setXY(vi, (cm + la) / 2.4, (ym + posA.getY(vi)) / 1.6);
          }
          uvA.needsUpdate = true;
        }
        const m = new THREE.Mesh(g, osbMat);
        if (axe === "x") m.position.set(cm + cOff, yBas + ym, posFixe + dOsb);
        else m.position.set(posFixe + dOsb, yBas + ym, cm + cOff);
        m.castShadow = modeReal;
        scene.add(m);
      };
      let cursor = -len/2;
      ouv.forEach(o => {
        const x0 = o.c - o.w/2, x1 = o.c + o.w/2;
        if (x0 > cursor) osbSeg(cursor, x0, 0, hPan);
        if (o.y0 > 0.05) osbSeg(x0, x1, 0, o.y0);
        if (o.y1 < hPan - 0.05) osbSeg(x0, x1, o.y1, hPan);
        cursor = x1;
      });
      if (cursor < len/2) osbSeg(cursor, len/2, 0, hPan);
    };

    // ===== DECOUPE EN PANNEAUX PREFABRIQUES =====
    // Un panneau d ossature se fabrique a plat en atelier puis se transporte : au dela de
    // 3 m de haut par 10 m de long il ne passe plus (gabarit routier, table de montage,
    // levage). Un mur plus grand se livre donc en PLUSIEURS panneaux, juxtaposes en
    // longueur et SUPERPOSES en hauteur, chacun avec ses propres lisses basse et haute.
    // C est ce qui ferme le contreventement : la lisse haute d un panneau sert d assise
    // a la lisse basse du panneau du dessus.
    const MOB_L_MAX = 10.0, MOB_H_MAX = 3.0;
    // Place les joints de panneaux : decoupe reguliere, puis chaque joint qui tomberait
    // DANS une baie est pousse sur le bord de cette baie. Un joint au milieu d une fenetre
    // la couperait en deux demi-baies impossibles a fabriquer. Si l ecart pousse un
    // panneau au dela du gabarit, on ajoute un panneau et on recommence.
    const joints = (total, maxi, interdits) => {
      let n = Math.max(1, Math.ceil((total - 0.001) / maxi));
      for (let essai = 0; essai < 8; essai++) {
        const c = [0];
        for (let k = 1; k < n; k++) {
          let x = total * k / n;
          (interdits || []).forEach(z => {
            if (x > z[0] && x < z[1]) {
              const vise = ((x - z[0]) < (z[1] - x)) ? z[0] : z[1];
              if (vise > 0.3 && vise < (total - 0.3)) x = vise;
            }
          });
          c.push(x);
        }
        c.push(total);
        c.sort((u, v) => u - v);
        let bon = true;
        for (let k = 0; k < c.length - 1; k++) {
          if ((c[k+1] - c[k]) > (maxi + 0.001)) bon = false;
          if ((c[k+1] - c[k]) < 0.25) bon = false;
        }
        if (bon === true) return c;
        n = n + 1;
      }
      const reg = [];
      const nf = Math.max(1, Math.ceil((total - 0.001) / maxi));
      for (let k = 0; k <= nf; k++) reg.push(total * k / nf);
      return reg;
    };
    const murPanneaux = (lenTot, axe, posFixe, ouvertures, rives) => {
      const ouv = ouvertures || [];
      // Joints verticaux (le long du mur) et horizontaux (superposition), baies evitees.
      const cL = joints(lenTot, MOB_L_MAX, ouv.map(o =>
        [o.c + lenTot/2 - o.w/2 - 0.30, o.c + lenTot/2 + o.w/2 + 0.30]));
      const cH = joints(Hb, MOB_H_MAX, ouv.map(o => [o.y0 + 0.05, o.y1 + 0.10]));
      const nbL = cL.length - 1, nbH = cH.length - 1;
      for (let i = 0; i < nbL; i++) {
        const lSeg = cL[i+1] - cL[i];
        const cOff = cL[i] + lSeg/2 - lenTot/2;
        for (let j = 0; j < nbH; j++) {
          const yB = cH[j], hSeg = cH[j+1] - cH[j];
          // On ne garde dans ce panneau que les baies qui y tombent, en coordonnees locales.
          const ouvLoc = [];
          ouv.forEach(o => {
            const cx = o.c - cOff;
            if ((cx - o.w/2) < (-lSeg/2 - 0.001)) return;
            if ((cx + o.w/2) > (lSeg/2 + 0.001)) return;
            const d0 = o.y0 - yB, d1 = o.y1 - yB;
            if (d1 <= 0.08 || d0 >= (hSeg - 0.08)) return;
            ouvLoc.push({ c: cx, w: o.w, y0: Math.max(0, d0), y1: Math.min(hSeg, d1) });
          });
          // Seul l about qui touche un angle disparait : les joints entre panneaux gardent
          // leurs deux montants, un par panneau, comme sur une fabrication reelle.
          let sansR = 0;
          if (rives === false) {
            if (nbL === 1) sansR = 3;
            else if (i === 0) sansR = 1;
            else if (i === (nbL - 1)) sansR = 2;
          }
          panOssature(lSeg, axe, posFixe, ouvLoc, cOff, yB, hSeg, sansR);
        }
      }
      if (nbL > 1 || nbH > 1) console.log("[DEVIA] Mur MOB " + axe + " de " +
        Math.round(lenTot*100)/100 + " m x " + Math.round(Hb*100)/100 + " m -> " +
        (nbL*nbH) + " panneaux (" + nbL + " en longueur x " + nbH + " superposes), joints a " +
        cL.map(v => Math.round(v*100)/100).join("/") + " et " +
        cH.map(v => Math.round(v*100)/100).join("/"));
    };

    // Positions des baies : identiques aux murs beton
    const y0F = 1.0, y1F = Math.min(2.0, Hb - 0.3);
    const hPorte = Math.min(2.1, Hb - 0.2);
    // Gouttereaux (pleine longueur) : avant 2 fenetres, arriere 1
    murPanneaux(Lb, "x", lgb/2, [{ c: -Lb/4, w: 1.2, y0: y0F, y1: y1F }, { c: Lb/4, w: 1.2, y0: y0F, y1: y1F }], false);
    murPanneaux(Lb, "x", -lgb/2, [{ c: 0, w: 1.2, y0: y0F, y1: y1F }], false);
    // Pignons : jusqu'a la face interieure des gouttereaux (coins joints), porte au pignon avant
    murPanneaux(lgb - mH, "z", Lb/2 - mH/2, [{ c: 0, w: 0.9, y0: 0, y1: hPorte }], true);
    murPanneaux(lgb - mH, "z", -(Lb/2 - mH/2), [], true);

    // ===== POTEAUX D ANGLE =====
    // Les quatre angles reprennent la descente de charge et bloquent les deux murs entre
    // eux. Un poteau pleine hauteur y remplace les montants de rive des gouttereaux (sans
    // quoi le meme bois serait compte deux fois) et donne au pignon sa butee de clouage.
    setPiece("Poteau MOB");
    [1, -1].forEach(sx => {
      [1, -1].forEach(sz => {
        addBox(mH, Hb, mH, sx * (Lb/2 - mH/2), Hb/2, sz * (lgb/2), woodMat);
      });
    });
  };

  // Pignon maconne : le triangle entre le haut des murs et les rampants.
  // Sans lui, un trou reste ouvert sous la toiture aux deux pignons.
  // ===== MUR BETON D UNE SEULE PIECE =====
  // Un mur n est pas une pile de trumeaux, d alleges et d impostes : c est UNE piece percee.
  // Le decouper en boites le livrait en six a huit morceaux dans le logiciel du charpentier.
  // axe "z" : mur gouttereau (contour dans le plan XY, epaisseur selon Z)
  // axe "x" : mur de pignon (contour tourne d un quart de tour, epaisseur selon X)
  // ATTENTION : pos enregistre l ORIGINE du contour (son point 0,0), pas le centre de la
  // piece - c est ce que le placement IFC attend pour poser le profil au bon endroit.
  // ===== COUPE D ONGLET AUX ANGLES =====
  // Deux murs qui se croisent a un angle se recouvrent sur une demi-epaisseur et laissent
  // le quart exterieur VIDE : d ou l angle qui ne se ferme pas. L onglet corrige les deux :
  // a l extremite concernee, la face EXTERIEURE s allonge d une demi-epaisseur et la face
  // INTERIEURE se raccourcit d autant. Les deux murs se rejoignent alors exactement, sur un
  // joint a 45 degres, sans vide ni recouvrement - et le volume ne change pas d un litre,
  // ce que l un perd, l autre le gagne.
  // sensEp : +1 si la face exterieure du mur est du cote des coordonnees croissantes.
  const couperOnglet = (geo, ep, sensEp, uMin, uMax, ongMin, ongMax) => {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i), w = pos.getZ(i);
      // w va de 0 a ep (sens de l extrusion) : dehors vaut +0,5 sur la face exterieure
      // et -0,5 sur l interieure.
      const dehors = (sensEp > 0) ? (w / ep - 0.5) : (0.5 - w / ep);
      if (ongMax === true && Math.abs(u - uMax) < 0.000001) pos.setX(i, u + ep * dehors);
      else if (ongMin === true && Math.abs(u - uMin) < 0.000001) pos.setX(i, u - ep * dehors);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };

  const drawMurPerce = (axe, posFixe, contour, trous, ep, nom, onglets) => {
    const shp = new THREE.Shape();
    shp.moveTo(contour[0][0], contour[0][1]);
    for (let i = 1; i < contour.length; i++) shp.lineTo(contour[i][0], contour[i][1]);
    shp.closePath();
    const trousOk = [];
    (trous || []).forEach((t) => {
      if (Array.isArray(t) === false || t.length < 3) return;
      const h = new THREE.Path();
      h.moveTo(t[0][0], t[0][1]);
      for (let i = 1; i < t.length; i++) h.lineTo(t[i][0], t[i][1]);
      h.closePath();
      shp.holes.push(h);
      trousOk.push(t);
    });
    const geo = new THREE.ExtrudeGeometry(shp, { depth: ep, bevelEnabled: false });
    if (onglets && (onglets.min === true || onglets.max === true)) {
      let uMin = contour[0][0], uMax = contour[0][0];
      contour.forEach((q) => { if (q[0] < uMin) uMin = q[0]; if (q[0] > uMax) uMax = q[0]; });
      couperOnglet(geo, ep, posFixe >= 0 ? 1 : -1, uMin, uMax, onglets.min, onglets.max);
    }
    const m = new THREE.Mesh(geo, betonMat);
    if (axe === "x") { m.rotation.y = Math.PI / 2; m.position.set(posFixe - ep / 2, 0, 0); }
    else { m.position.set(0, 0, posFixe - ep / 2); }
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    // Volume NET : aire du contour moins celle des baies (formule du lacet)
    const aire = (pts) => {
      let s = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      return Math.abs(s) / 2;
    };
    let surf = aire(contour);
    trousOk.forEach((t) => { surf -= aire(t); });
    let xm = contour[0][0], xM = contour[0][0], ym = contour[0][1], yM = contour[0][1];
    contour.forEach((q) => {
      if (q[0] < xm) xm = q[0];
      if (q[0] > xM) xM = q[0];
      if (q[1] < ym) ym = q[1];
      if (q[1] > yM) yM = q[1];
    });
    const lgC = xM - xm, htC = yM - ym;
    metre.push({
      matiere: "beton",
      nom: nom || "Mur beton",
      section: [Math.round(ep * 1000), Math.round(htC * 1000)],
      longueur: lgC,
      volume: Math.max(0, surf) * ep,
      dimsBrutes: (axe === "x") ? [ep, htC, lgC] : [lgC, htC, ep],
      murP: { contour: contour, trous: trousOk, ep: ep, axe: axe },
      pos: (axe === "x") ? [posFixe, 0, 0] : [0, 0, posFixe],
      rot: null,
      quat: null,
    });
    console.log("[DEVIA] " + (nom || "Mur beton") + " en UNE piece : " + lgC.toFixed(2) + " x " + htC.toFixed(2) + " m, " + trousOk.length + " baie(s), " + (Math.max(0, surf) * ep).toFixed(2) + " m3 net");
  };

  // ===== MUR DE PIGNON : UNE piece, du sol jusqu au rampant =====
  // htTri a 0 (toit sans rampant de pignon, comme un 4 pans) arrete le mur a l horizontale.
  const drawPignonBeton = (xPos, lgb, Hb, htTri, ep, reservations, avecPorte, onglets) => {
    // Le macon ne laisse pas un trou ferme autour d une panne : il descend le mur sous elle.
    // Chaque panne donne donc une ENCOCHE ouverte par le haut, ou la panne vient se poser.
    const res = (reservations || [])
      .map((r) => ({
        x0: r.z - (r.b / 2 + 0.035),        // 3,5 cm de part et d autre : la reservation se voit
        x1: r.z + (r.b / 2 + 0.035),
        yb: r.y - r.h / 2 - 0.035,          // et elle descend sous la panne
        yhNet: r.y + r.h / 2,               // dessus exact : c est la sous-face des chevrons
      }))
      .filter((e) => e.x1 > -lgb / 2 + 0.02 && e.x0 < lgb / 2 - 0.02)
      .sort((a, b) => a.x0 - b.x0);
    // Le pignon monte jusqu au dessus des pannes, JAMAIS plus haut : au-dela il entrerait
    // dans les chevrons (le dessus de la panne la plus haute EST leur sous-face).
    let ySommet = Hb + htTri;
    res.forEach((e) => { if (e.yhNet > ySommet) ySommet = e.yhNet; });
    const JEU_CHEVRON = (htTri > 0.01) ? 0.004 : 0;  // au ras du bois entre deux reservations
    // Le haut du mur suit le rampant : meme PENTE que le toit (htTri sur la demi-largeur).
    // Une droite partant de zero au bord se rapprocherait du rampant en montant et viendrait
    // se coller a l arbaletrier au faitage.
    const hMur = (x) => Math.max(Hb * 0.5, ySommet - (Math.abs(x) / (lgb / 2)) * htTri - JEU_CHEVRON);
    const haut = [[-lgb / 2, hMur(-lgb / 2)]];
    let dernierX = -lgb / 2;
    let sommetPose = false;
    let bordDroitPris = false;    // une encoche mange-t-elle deja le coin droit ?
    let nbEnc = 0;
    res.forEach((e) => {
      // Jusqu au BORD : une encoche de sabliere sort par le coin du pignon, la brider
      // 20 mm avant laisserait une aile de beton debout a cote de la panne.
      const a = Math.max(e.x0, -lgb / 2);
      const b = Math.min(e.x1, lgb / 2);
      if (b <= a || a < dernierX) return;               // encoches jointives : on garde la premiere
      if (a > 0 && dernierX < 0 && sommetPose === false) { haut.push([0, hMur(0)]); sommetPose = true; }
      if (a < 0 && b > 0) sommetPose = true;            // l encoche emporte le faitage
      const fond = Math.max(Hb * 0.5, Math.min(e.yb, Math.min(hMur(a), hMur(b)) - 0.01));
      // AU RAS DU BORD, on ne remonte pas au nu du mur : l aller-retour sur la meme
      // verticale ferait un eperon d aire nulle, que l onglet transformerait en lame
      // de beton debout devant la panne.
      if (a > -lgb / 2 + 0.0005) haut.push([a, hMur(a)]);
      else haut[0] = [a, fond];
      haut.push([a, fond]);
      haut.push([b, fond]);
      if (b < lgb / 2 - 0.0005) haut.push([b, hMur(b)]);
      else bordDroitPris = true;
      dernierX = b;
      nbEnc += 1;
    });
    if (sommetPose === false) haut.push([0, hMur(0)]);
    if (bordDroitPris === false) haut.push([lgb / 2, hMur(lgb / 2)]);
    // Contour complet : la base au sol, puis le haut parcouru de droite a gauche
    const cont = [[-lgb / 2, 0], [lgb / 2, 0]];
    for (let i = haut.length - 1; i >= 0; i--) {
      const px = haut[i][0], py = haut[i][1];
      const prec = cont[cont.length - 1];
      if (Math.abs(px - prec[0]) > 0.0002 || Math.abs(py - prec[1]) > 0.0002) cont.push([px, py]);
    }
    // Porte du pignon avant : un VRAI percement dans la piece, avec un seuil de 5 cm
    // (un trou qui touche le bord bas ne serait plus un trou mais une echancrure).
    const trous = [];
    const phP = Math.min(2.1, Hb - 0.2);
    if (avecPorte === true && lgb > 1.6 && phP > 0.5) {
      const pw = 0.9;
      trous.push([[-pw / 2, 0.05], [pw / 2, 0.05], [pw / 2, phP], [-pw / 2, phP]]);
    }
    console.log("[DEVIA] Pignon : " + nbEnc + " encoche(s) de panne, sommet a " + ySommet.toFixed(2) + " m");
    drawMurPerce("x", xPos, cont, trous, ep, "Mur pignon beton", onglets);
  };

  const drawMursBeton = (Lb, lgb, Hb, reservations, encochesHaut) => {
    const ep = 0.2;
    const sansFace = (opts && opts.sansMurFace) || "";
    setPiece("Divers");
    // ===== MULTI-NIVEAUX : murs > ~4m -> etages avec planchers et fenetres par niveau =====
    const nbNiveaux = Math.max(1, Math.round(Hb / 2.8));
    const hEtage = Hb / nbNiveaux;
    const pfB = opts && opts.pfBalcon; // { cx, w, yPlancher } : porte-fenetre balcon sur le gouttereau Z+

    // --- GOUTTEREAUX : un mur = UNE piece, les baies de TOUS les niveaux en percements ---
    const baiesAv = [];
    const baiesAr = [];
    for (let k = 0; k < nbNiveaux; k++) {
      const yBase = k * hEtage;
      const y0F = yBase + 1.0, y1F = yBase + Math.min(2.0, hEtage - 0.3);
      baiesAv.push({ cx: -Lb / 4, w: 1.2, y0: y0F, y1: y1F });
      baiesAv.push({ cx: Lb / 4, w: 1.2, y0: y0F, y1: y1F });
      baiesAr.push({ cx: 0, w: 1.2, y0: y0F, y1: y1F });
    }
    if (pfB) {
      // Porte-fenetre de balcon : elle remplace les fenetres qu elle recouvre
      const pf = { cx: pfB.cx || 0, w: pfB.w || 1.4, y0: pfB.yPlancher + 0.05, y1: pfB.yPlancher + 2.1 };
      const gardees = baiesAv.filter((f) => Math.abs(f.cx - pf.cx) > (f.w + pf.w) / 2 + 0.2 || f.y1 < pf.y0 || f.y0 > pf.y1);
      baiesAv.length = 0;
      gardees.forEach((f) => baiesAv.push(f));
      baiesAv.push(pf);
    }
    // Le dessus du gouttereau descend au droit de chaque ferme pour recevoir le bout
    // d entrait. L arete du haut se parcourt de +Lb/2 vers -Lb/2 : les encoches s y
    // inserent dans CET ordre, sinon le contour se croise.
    const hautMur = [[Lb / 2, Hb]];
    (encochesHaut || []).slice().sort((a, b) => b.cx - a.cx).forEach((e) => {
      const xa = e.cx + e.w / 2, xb = e.cx - e.w / 2;
      if (xb < -Lb / 2 + 0.05 || xa > Lb / 2 - 0.05) return;   // au ras du pignon, rien a creuser
      hautMur.push([xa, Hb], [xa, Hb - e.h], [xb, Hb - e.h], [xb, Hb]);
    });
    hautMur.push([-Lb / 2, Hb]);
    const rectMur = [[-Lb / 2, 0], [Lb / 2, 0]].concat(hautMur);
    // Un bout de mur ne se coupe en onglet que s il a vraiment un voisin a rencontrer :
    // au droit d un volume accole, il n y a pas de mur en face et le biseau resterait en l air.
    const pignonsLa = ((params && params.pignon) || "plein") !== "aucun";
    const aPignonG = pignonsLa && (sansFace === "pignon_gauche") === false;
    const aPignonD = pignonsLa && (sansFace === "pignon_droit") === false;
    const aGouttAv = (sansFace === "gouttereau_avant") === false;
    const aGouttAr = (sansFace === "gouttereau_arriere") === false;
    // Gouttereau : son contour va de -Lb/2 (pignon gauche) a +Lb/2 (pignon droit).
    const ongGout = { min: aPignonG, max: aPignonD };
    // Pignon : son contour va de -lgb/2 a +lgb/2, et le quart de tour envoie le MIN sur le
    // gouttereau avant (z positif) et le MAX sur l arriere.
    const ongPign = { min: aGouttAv, max: aGouttAr };
    const baiesEnTrous = (baies) => baies
      .filter((f) => f.cx - f.w / 2 > -Lb / 2 + 0.3 && f.cx + f.w / 2 < Lb / 2 - 0.3
        && f.y1 - f.y0 > 0.1 && f.y1 < Hb - 0.05 && f.y0 > 0.04)
      .map((f) => [[f.cx - f.w / 2, f.y0], [f.cx + f.w / 2, f.y0], [f.cx + f.w / 2, f.y1], [f.cx - f.w / 2, f.y1]]);
    if (aGouttAv) drawMurPerce("z", lgb / 2, rectMur, baiesEnTrous(baiesAv), ep, "Mur beton", ongGout);
    if (aGouttAr) drawMurPerce("z", -lgb / 2, rectMur, baiesEnTrous(baiesAr), ep, "Mur beton", ongGout);

    // --- PIGNONS : UNE piece chacun, du sol au rampant, porte percee au pignon avant ---
    const modePignon = (params && params.pignon) || "plein";
    if (modePignon === "aucun") {
      console.log("[DEVIA] Pignons : aucun mur, la ferme reste apparente");
    } else {
      // Un rampant de pignon ne se justifie que sur un toit A DEUX PANS, qui declare ou
      // passent ses pannes. Un toit 4 pans n a pas de pignon du tout : ses quatre cotes
      // descendent en croupe et les murs s arretent a l horizontale.
      const aDesPannes = Array.isArray(reservations) && reservations.length > 0;
      const htTriangle = (lgb / 2) * Math.tan((pente * Math.PI) / 180);
      const triActif = (modePignon === "plein" && aDesPannes && htTriangle > 0.05);
      if (aDesPannes === false) console.log("[DEVIA] Pas de rampant de pignon sur ce toit : murs arretes a l horizontale");
      else if (triActif) console.log("[DEVIA] Pignons maconnes jusqu aux rampants (triangle " + htTriangle.toFixed(2) + " m)");
      else console.log("[DEVIA] Pignons arretes a la sabliere");
      if (aPignonD) {
        drawPignonBeton(Lb / 2, lgb, Hb, triActif ? htTriangle : 0, ep, triActif ? reservations : [], true, ongPign);
      }
      if (aPignonG) {
        drawPignonBeton(-Lb / 2, lgb, Hb, triActif ? htTriangle : 0, ep, triActif ? reservations : [], false, ongPign);
      }
    }

    // --- PLANCHERS INTERMEDIAIRES (un par etage) ---
    for (let k = 1; k < nbNiveaux; k++) {
      addBox(Lb - 2 * ep, 0.18, lgb - 2 * ep, 0, k * hEtage, 0, dalleMat);
    }
  };

  // Une BoxGeometry porte des UV de 0 a 1 par face : une texture s y etire a la taille du
  // mur, donc une brique serait trois fois plus large sur un pignon que sur un refend.
  // On repasse ces UV en METRES, comme celles des murs percus (ExtrudeGeometry).
  const uvEnMetres = (geo, sx, sy, sz) => {
    const uv = geo.attributes.uv;
    if (uv === undefined) return;
    const cotes = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, uv.getX(i) * cotes[f][0], uv.getY(i) * cotes[f][1]);
      }
    }
    uv.needsUpdate = true;
  };

  const addBox = (sx, sy, sz, px, py, pz, mat, rot) => {
    const geoB = new THREE.BoxGeometry(sx, sy, sz);
    if (mat === betonMat) uvEnMetres(geoB, sx, sy, sz);
    const m = new THREE.Mesh(geoB, mat || woodMat);
    m.position.set(px, py, pz);
    if (rot) m.rotation.set(...rot);
    m.castShadow = true;
    scene.add(m);
    if (!mat || mat === woodMat) logPiece(sx, sy, sz, { pos: [px, py, pz], rot: rot || null, quat: null }); // bois
    else if (mat === betonMat) logPiece(sx, sy, sz, { pos: [px, py, pz], rot: rot || null, quat: null }, "Mur beton", "beton");
    else if (mat === dalleMat) logPiece(sx, sy, sz, { pos: [px, py, pz], rot: rot || null, quat: null }, "Dalle beton", "beton");
  };

  // ===== GARDE-CORPS : LE BARREAUDAGE =====
  // NF P01-012 : le vide entre deux barreaux ne doit JAMAIS depasser 110 mm - c est la
  // regle de la tete d enfant. On vise 105 pour garder 5 mm de marge d execution.
  // Avant : floor(L / pas) puis repartition sur L / nbBarreaux. Quand l arrondi perdait
  // un barreau le pas remontait avec : 113 mm mesures sur une longueur de 1,10 m.
  // Ici on calepine TRAVEE PAR TRAVEE, entre deux montants, et l ecart est garanti par
  // construction. Ca evite aussi qu un barreau tombe pile sur un montant.
  const ECART_GC_CIBLE = 0.10;      // le vide qu on cherche entre deux lames
  // 110 mm est la limite de la norme. On s arrete a 105 : 5 mm de marge pour que la
  // pose reelle ne fasse jamais franchir la limite a un ouvrage calcule juste dessous.
  const ECART_GC_MAX = 0.105;
  const calepinerBarreaux = (libre, secB) => {
    // On VISE 100 mm (arrondi au plus proche) au lieu de simplement rester sous le
    // plafond : avec un ceil on tombait parfois a 67 mm, serre pour rien. Puis on
    // verifie, et on ajoute une lame tant que le vide depasse les 110 reglementaires.
    let n = Math.max(1, Math.round((libre - ECART_GC_CIBLE) / (secB + ECART_GC_CIBLE)));
    let e = (libre - n * secB) / (n + 1);
    while ((e > ECART_GC_MAX) && (n < 400)) { n = n + 1; e = (libre - n * secB) / (n + 1); }
    const out = [];
    for (let i = 1; i <= n; i++) out.push(i * e + (i - 0.5) * secB);
    return { c: out, ecart: e };
  };
  // Montant de garde-corps : console encastree de hauteur hGC, chargee en tete par
  // l effort horizontal de la norme. NF P01-012 : 0,6 kN/m en habitation (cat. A et B),
  // 1,0 kN/m en lieu public (C1 a C4). On retient le cas defavorable : un garde-corps
  // calcule comme ca ne peut pas etre sous-dimensionne, quel que soit l usage reel.
  const QH_GARDE_CORPS = 1.0;                 // kN/m
  const ENTRAXE_MONTANT_MAX = 1.5;            // au dela, la main courante devient le probleme
  const choisirMontant = (Lgc, hGC) => {
    const gamme = [0.06, 0.07, 0.08, 0.10, 0.12];
    const portee = (c) => Math.min(
      ((c * c * c / 6) * (24 * 0.9 / 1.3) * 1000) / (QH_GARDE_CORPS * hGC),
      ENTRAXE_MONTANT_MAX);
    const nb = (c) => Math.max(2, Math.ceil(Lgc / portee(c)) + 1);
    const nMin = nb(gamme[gamme.length - 1]);
    let sec = gamme[gamme.length - 1];
    for (const c of gamme) { if (nb(c) <= nMin) { sec = c; break; } }
    return { sec: sec, nb: nMin, portee: portee(sec) };
  };

  // ===== CALEPINAGE DES LAMES =====
  // Une largeur n est jamais un multiple exact du pas des lames. En posant
  // floor(largeur / pas) il restait un VIDE au bord - 105 mm sur une terrasse de 4 m.
  // Un charpentier ne laisse pas ce trou : il reprend d abord sur le JEU entre lames,
  // qui a de la tolerance (3 a 8 mm pour un nominal de 5), et seulement si ca ne suffit
  // pas il REFEND la derniere lame. On fait les deux, dans cet ordre.
  // Rend la liste des lames en coordonnee locale : c = axe depuis le bord de depart.
  const calepinerLames = (largeurTotale, lgL, jeuNom) => {
    const n = Math.max(1, Math.round((largeurTotale + jeuNom) / (lgL + jeuNom)));
    const jeuReel = (n > 1) ? ((largeurTotale - n * lgL) / (n - 1)) : 0;
    const out = [];
    if ((n > 1) && (jeuReel >= 0.003) && (jeuReel <= 0.008)) {
      for (let k = 0; k < n; k++) out.push({ c: lgL / 2 + k * (lgL + jeuReel), w: lgL });
      return { lames: out, jeu: jeuReel, refendue: 0 };
    }
    const pas = lgL + jeuNom;
    const nPlein = Math.max(1, Math.floor((largeurTotale + jeuNom) / pas));
    // Les lames pleines occupent nPlein x pas EN COMPTANT le jeu qui suit la derniere :
    // c est de la que part la refendue, et ce qui reste jusqu au bord est sa largeur.
    const reste = largeurTotale - nPlein * pas;
    if (reste >= 0.012) {
      for (let k = 0; k < nPlein; k++) out.push({ c: lgL / 2 + k * pas, w: lgL });
      out.push({ c: nPlein * pas + reste / 2, w: reste });
      return { lames: out, jeu: jeuNom, refendue: reste };
    }
    // Reste trop mince pour faire une lame : on le repartit dans les jeux. Aucun trou,
    // et aucune chute ridicule de 8 mm a poser.
    const jeuElargi = (nPlein > 1) ? ((largeurTotale - nPlein * lgL) / (nPlein - 1)) : 0;
    for (let k = 0; k < nPlein; k++) out.push({ c: lgL / 2 + k * (lgL + jeuElargi), w: lgL });
    return { lames: out, jeu: jeuElargi, refendue: 0 };
  };

  // ===== PANNE DELARDEE =====
  // Section de la panne dans le plan (y, z), relative a son centre, une fois delardee.
  // tanP = tangente de la pente ; del = profondeur du plat a l arete aval (m).
  // signAval : +1 la pente descend vers les z croissants, -1 l inverse, 0 des deux cotes
  // (faitiere : un chevron vient mourir dessus de chaque cote, donc deux plats).
  const sectionDelardee = (h, b, tanP, signAval, del) => {
    const d = Math.max(0, Math.min(del, h * 0.6));          // jamais plus de 60 pour cent de la hauteur
    const plat = (tanP > 0.0001) ? d / tanP : 0;            // portee horizontale du plat
    let pts;
    if (d < 0.0005 || plat < 0.0005) {
      pts = [[-h/2, -b/2], [-h/2, b/2], [h/2, b/2], [h/2, -b/2]];
    } else if (signAval === 0) {
      const p2 = Math.min(plat, b/2);
      pts = (p2 >= b/2 - 0.0005)
        ? [[-h/2, -b/2], [-h/2, b/2], [h/2 - d, b/2], [h/2 - d + (b/2) * tanP, 0], [h/2 - d, -b/2]]
        : [[-h/2, -b/2], [-h/2, b/2], [h/2 - d, b/2], [h/2, b/2 - p2], [h/2, -b/2 + p2], [h/2 - d, -b/2]];
    } else {
      const p1 = Math.min(plat, b);
      pts = (p1 >= b - 0.0005)
        ? [[-h/2, -b/2], [-h/2, b/2], [h/2 - d, b/2], [h/2 - Math.max(0, d - b * tanP), -b/2]]
        : [[-h/2, -b/2], [-h/2, b/2], [h/2 - d, b/2], [h/2, b/2 - p1], [h/2, -b/2]];
      if (signAval < 0) pts = pts.map((q) => [q[0], -q[1]]);
    }
    // Sens trigonometrique impose : un profil IFC parcouru a l envers donne une aire negative.
    let aire = 0;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i], r = pts[(i + 1) % pts.length];
      aire += q[0] * r[1] - r[0] * q[1];
    }
    if (aire < 0) pts = pts.slice().reverse();
    return pts;
  };

  // Un profil IFC doit etre parcouru dans le sens TRIGONOMETRIQUE : a l envers son aire
  // est negative et le logiciel metier y lit un trou a la place de la piece. Un contour
  // miroite (signe de Z) change de sens, d ou le controle systematique.
  const profilTrigo = (pts) => {
    let aire = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      aire += a[0] * b[1] - b[0] * a[1];
    }
    return aire < 0 ? pts.slice().reverse() : pts;
  };

  // Prisme de section quelconque file selon X. Remplace addBox pour les pannes delardees.
  // Echantignole generique : dessus horizontal, base sur le rampant, talon aval.
  // Le hangar et le 4 pans gardent leur version locale ; celle-ci sert au carport.
  const addEchantignoleGen = (fx, zRef, yRef, signZ, eB2, pw, tanP, eEch) => {
    const tT = 0.05, hT = 0.06;
    const yTop = yRef + (pw / 2) * tanP + eEch;
    const z1 = zRef - pw / 2, z2 = zRef + pw / 2, z3 = z2 + tT;
    const yB = yTop - eEch;
    const yD = yB - (z3 - z1) * tanP;
    const s2 = signZ;
    const cont = [[yTop, z1], [yTop, z2], [yTop + hT, z2], [yTop + hT, z3], [yD, z3], [yB, z1]];
    const shp = new THREE.Shape();
    shp.moveTo(s2 * cont[0][1], cont[0][0]);
    for (let q = 1; q < cont.length; q++) shp.lineTo(s2 * cont[q][1], cont[q][0]);
    shp.closePath();
    const eDess = eB2 + 0.004;   // 2 mm par cote : sinon les flancs se disputent la profondeur
    const gE = new THREE.ExtrudeGeometry(shp, { depth: eDess, bevelEnabled: false });
    const mE = new THREE.Mesh(gE, woodMat);
    mE.rotation.y = -Math.PI / 2;
    mE.position.set(fx + eDess / 2, 0, 0);
    mE.castShadow = true;
    scene.add(mE);
    const yCe = (yD + yTop + hT) / 2, zCe = s2 * (z1 + z3) / 2;
    let ptsE = cont.map((q) => [q[0] - yCe, s2 * q[1] - zCe]);
    let aireE = 0;
    for (let q = 0; q < ptsE.length; q++) {
      const u = ptsE[q], w = ptsE[(q + 1) % ptsE.length];
      aireE += u[0] * w[1] - w[0] * u[1];
    }
    if (aireE < 0) ptsE = ptsE.slice().reverse();
    logPiece(eB2, (yTop - yD) + hT, pw + tT, { pos: [fx, yCe, zCe], rot: null, quat: null });
    metre[metre.length - 1].profil = { pts: ptsE, len: eB2, axe: "x" };
  };

  // ===== LIEN A COUPES D ABOUT =====
  // Profil dessine dans le plan (z, y) puis file selon X, comme l echantignole.
  // Pied coupe d aplomb contre le poteau, tete coupee parallele au rampant pour
  // venir porter a plat sous l arbaletrier. Deux exemplaires de part et d autre de
  // l entrait = une moise qui le serre au passage.
  const addLienCoupe = (x, ep, zA, yA, zB, yB, h, tanTete, nomForce) => {
    const dz = zB - zA, dy = yB - yA;
    const Lax = Math.sqrt(dz * dz + dy * dy);
    if (Lax < 0.08) return;
    const uz = dz / Lax, uy = dy / Lax;
    const nz = -uy, ny = uz;
    const croix = (az, ay, bz, by) => az * by - ay * bz;
    const inter = (pz, py, dz2, dy2, qz, qy, ez, ey) => {
      const den = croix(dz2, dy2, ez, ey);
      if (Math.abs(den) < 0.000001) return [pz, py];
      const t = croix(qz - pz, qy - py, ez, ey) / den;
      return [pz + t * dz2, py + t * dy2];
    };
    const cont = [];
    const bords = [1, -1].map((sg) => [zA + sg * (h / 2) * nz, yA + sg * (h / 2) * ny]);
    const pieds = bords.map((b) => inter(b[0], b[1], uz, uy, zA, yA, 0, 1));
    const tetes = bords.map((b) => inter(b[0], b[1], uz, uy, zB, yB, 1, tanTete));
    cont.push(pieds[0], tetes[0], tetes[1], pieds[1]);
    const shp = new THREE.Shape();
    shp.moveTo(cont[0][0], cont[0][1]);
    for (let q = 1; q < cont.length; q++) shp.lineTo(cont[q][0], cont[q][1]);
    shp.closePath();
    const g = new THREE.ExtrudeGeometry(shp, { depth: ep, bevelEnabled: false });
    const m = new THREE.Mesh(g, woodMat);
    m.rotation.y = -Math.PI / 2;
    m.position.set(x + ep / 2, 0, 0);
    m.castShadow = true;
    scene.add(m);
    const zc = (cont[0][0] + cont[1][0] + cont[2][0] + cont[3][0]) / 4;
    const yc = (cont[0][1] + cont[1][1] + cont[2][1] + cont[3][1]) / 4;
    let ptsL = cont.map((q) => [q[1] - yc, q[0] - zc]);
    let aireL = 0;
    for (let q = 0; q < ptsL.length; q++) {
      const u = ptsL[q], w = ptsL[(q + 1) % ptsL.length];
      aireL += u[0] * w[1] - w[0] * u[1];
    }
    if (aireL < 0) ptsL = ptsL.slice().reverse();
    logPiece(ep, h, Lax, { pos: [x, yc, zc], rot: null, quat: null }, nomForce);
    metre[metre.length - 1].profil = { pts: ptsL, len: ep, axe: "x" };
  };

  // ===== PIECE A PROFIL LIBRE DANS LE PLAN (z, y), FILEE SELON X =====
  // Sert aux abouts coupes d aplomb : arbaletrier qui bute dans le talon du poteau,
  // tete de poteau entaillee au rampant. Le profil reel part aussi dans l IFC.
  const addProfilZY = (x, ep, cont0, lgDebit, hDebit, nomForce) => {
    // Sens trigonometrique impose : un contour parcouru a l envers sort les normales
    // a l interieur et la piece apparait creuse.
    let aireC = 0;
    for (let q = 0; q < cont0.length; q++) {
      const u = cont0[q], w = cont0[(q + 1) % cont0.length];
      aireC += u[0] * w[1] - w[0] * u[1];
    }
    const cont = (aireC < 0) ? cont0.slice().reverse() : cont0;
    const shp = new THREE.Shape();
    shp.moveTo(cont[0][0], cont[0][1]);
    for (let q = 1; q < cont.length; q++) shp.lineTo(cont[q][0], cont[q][1]);
    shp.closePath();
    const g = new THREE.ExtrudeGeometry(shp, { depth: ep, bevelEnabled: false });
    const m = new THREE.Mesh(g, woodMat);
    m.rotation.y = -Math.PI / 2;
    m.position.set(x + ep / 2, 0, 0);
    m.castShadow = true;
    scene.add(m);
    let zc = 0, yc = 0;
    cont.forEach((q) => { zc += q[0]; yc += q[1]; });
    zc = zc / cont.length; yc = yc / cont.length;
    let pts = cont.map((q) => [q[1] - yc, q[0] - zc]);
    let aire = 0;
    for (let q = 0; q < pts.length; q++) {
      const u = pts[q], w = pts[(q + 1) % pts.length];
      aire += u[0] * w[1] - w[0] * u[1];
    }
    if (aire < 0) pts = pts.slice().reverse();
    // Le metre garde la section NOMINALE : les coupes d about sont un usinage.
    logPiece(ep, hDebit, lgDebit, { pos: [x, yc, zc], rot: null, quat: null }, nomForce);
    metre[metre.length - 1].profil = { pts: pts, len: ep, axe: "x" };
  };

  // kG et kD : BIAIS EN PLAN de chaque about, en dx par dz. Zero = coupe d equerre,
  // comme avant. Sert aux pannes d un toit en croupe, qui doivent mourir a l onglet sur
  // l aretier et non pas croiser la panne du pan voisin.
  const addPanneDelardee = (lgX, h, b, px, py, pz, tanP, signAval, del, mat, nomForce, kG, kD) => {
    const pts = sectionDelardee(h, b, tanP, signAval, del);
    const x1 = px - lgX / 2, x2 = px + lgX / 2;
    const bG = kG || 0, bD = kD || 0;
    const S1 = pts.map((q) => [x1 + q[1] * bG, py + q[0], pz + q[1]]);
    const S2 = pts.map((q) => [x2 + q[1] * bD, py + q[0], pz + q[1]]);
    const pos = [];
    const tri = (a, c, e) => { pos.push(a[0],a[1],a[2], c[0],c[1],c[2], e[0],e[1],e[2]); };
    for (let i = 1; i < pts.length - 1; i++) { tri(S1[0], S1[i + 1], S1[i]); tri(S2[0], S2[i], S2[i + 1]); }
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      tri(S1[i], S1[j], S2[j]); tri(S1[i], S2[j], S2[i]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat || woodMat);
    m.castShadow = true;
    scene.add(m);
    // Le metre garde la SECTION NOMINALE : le delardement est un usinage, pas une section de
    // debit. On commande bien une panne pleine. Seul l export IFC recoit le profil reel.
    logPiece(lgX, h, b, { pos: [px, py, pz], rot: null, quat: null }, nomForce);
    // Delardement nul : la section reste un rectangle, l IFC garde son profil rectangulaire.
    const plein = pts.every((q) => Math.abs(Math.abs(q[0]) - h / 2) < 0.000001);
    if (plein === false) metre[metre.length - 1].profil = { pts: pts, len: lgX, axe: "x" };
  };

  // ===== PANNE DELARDEE FILANT SELON Z =====
  // addPanneDelardee n extrude que selon X. Les pannes de CROUPE d un toit a quatre
  // pans filent selon Z : elles sortaient donc en boites d aplomb, dessus plat, pendant
  // que leurs voisines de grand pan avaient un dessus delarde. Au droit de l aretier les
  // deux dessus ne se rejoignaient pas. Meme dessin, meme coupes biaises, autre axe.
  // Pas de profil IFC : l export ne sait extruder un profil que selon X.
  const addPanneDelardeeZ = (lgZ, h, b, px, py, pz, tanP, signAval, del, mat, nomForce, kG, kD) => {
    const pts = sectionDelardee(h, b, tanP, signAval, del);
    const z1 = pz - lgZ / 2, z2 = pz + lgZ / 2;
    const bG = kG || 0, bD = kD || 0;
    const S1 = pts.map((q) => [px + q[1], py + q[0], z1 + q[1] * bG]);
    const S2 = pts.map((q) => [px + q[1], py + q[0], z2 + q[1] * bD]);
    const pos = [];
    const tri = (a, c, e) => { pos.push(a[0],a[1],a[2], c[0],c[1],c[2], e[0],e[1],e[2]); };
    for (let i = 1; i < pts.length - 1; i++) { tri(S1[0], S1[i], S1[i + 1]); tri(S2[0], S2[i + 1], S2[i]); }
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      tri(S1[i], S2[j], S1[j]); tri(S1[i], S2[i], S2[j]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat || woodMat);
    m.castShadow = true;
    scene.add(m);
    logPiece(b, h, lgZ, { pos: [px, py, pz], rot: null, quat: null }, nomForce);
  };

  // ===== POINCON A TETE ENCOCHEE =====
  // Le poincon monte jusqu au DESSUS de la panne faitiere et la recoit dans une encoche :
  // deux joues de part et d autre, la faitiere assise entre elles. C est l assemblage de base
  // d une ferme latine. Prisme file selon X, section dessinee dans le plan (z, y) : elle n est
  // pas convexe a cause de l encoche, d ou l extrusion plutot qu un eventail de triangles.
  const addPoinconEncoche = (x, b, h, yBas, yHaut, encB, encH, zc0) => {
    const zMonde = zc0 || 0;                                 // faitage decale : poincon hors axe
    const zc = -zMonde;                                      // le quart de tour envoie le X du contour sur le -Z
    const encBr = Math.min(encB, h - 0.02);                  // au moins 1 cm de joue de chaque cote
    const encHr = Math.min(encH, (yHaut - yBas) - 0.05);     // l encoche n avale jamais tout le poincon
    const cont = [
      [-h / 2 + zc, yBas], [h / 2 + zc, yBas], [h / 2 + zc, yHaut],
      [encBr / 2 + zc, yHaut], [encBr / 2 + zc, yHaut - encHr], [-encBr / 2 + zc, yHaut - encHr], [-encBr / 2 + zc, yHaut],
      [-h / 2 + zc, yHaut],
    ];
    const shp = new THREE.Shape();
    shp.moveTo(cont[0][0], cont[0][1]);
    for (let i = 1; i < cont.length; i++) shp.lineTo(cont[i][0], cont[i][1]);
    shp.closePath();
    const geo = new THREE.ExtrudeGeometry(shp, { depth: b, bevelEnabled: false });
    const m = new THREE.Mesh(geo, woodMat);
    m.rotation.y = Math.PI / 2;                              // le contour part sur Z, l extrusion sur X
    m.position.set(x - b / 2, 0, 0);
    m.castShadow = true;
    scene.add(m);
    // Metre : section nominale et longueur hors tout. L encoche est un usinage, comme le delardement.
    // L encoche qui porte la faitiere est la raison d etre de la piece : sans profil,
    // Cadwork recoit un poteau PLEIN et l assemblage disparait. Le contour est trace en
    // (z, y) et le quart de tour envoie son X sur le -Z de la scene, d ou le signe.
    const yCp = (yBas + yHaut) / 2;
    logPiece(b, h, yHaut - yBas, { pos: [x, yCp, zMonde], rot: null, quat: null });
    metre[metre.length - 1].profil = { pts: profilTrigo(cont.map((q) => [q[1] - yCp, -(q[0] - zc)])), len: b, axe: "x" };
  };

  // Poutre orientee entre 2 points (touche forcement les 2 extremites)
  const addBeam = (x1, y1, z1, x2, y2, z2, thick, mat) => {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.sqrt(dx*dx + dy*dy + dz*dz);
    const m = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len), mat || woodMat);
    m.position.set((x1+x2)/2, (y1+y2)/2, (z1+z2)/2);
    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    m.quaternion.copy(q);
    m.castShadow = true;
    scene.add(m);
    if (!mat || mat === woodMat) logPiece(thick, thick, len, { pos: [(x1+x2)/2, (y1+y2)/2, (z1+z2)/2], rot: null, quat: [q.x, q.y, q.z, q.w] });
  };

  // ===== PRISME VERTICAL A PARTIR D UN CONTOUR EN PLAN =====
  // Une coupe a l onglet est une coupe DANS LE PLAN, pas dans l elevation : on dessine
  // donc la piece par son contour vu de dessus, puis on l extrude vers le haut.
  const addPlanPrisme = (coins, yBas, h, mat) => {
    let aire = 0;
    for (let k = 0; k < coins.length; k++) {
      const q = coins[(k + 1) % coins.length];
      aire += coins[k][0] * q[1] - q[0] * coins[k][1];
    }
    const ord = (aire > 0) ? coins.slice().reverse() : coins;
    const sh = new THREE.Shape();
    sh.moveTo(ord[0][0], ord[0][1]);
    for (let k = 1; k < ord.length; k++) sh.lineTo(ord[k][0], ord[k][1]);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false });
    g.rotateX(Math.PI / 2);
    g.translate(0, yBas + h, 0);
    const mesh = new THREE.Mesh(g, mat || woodMat);
    mesh.castShadow = true;
    scene.add(mesh);
  };
  // Un cadre de 4 pieces coupees a l onglet : rectangle exterieur, rectangle interieur,
  // et chaque angle se partage a 45 degres. On consigne chaque piece a sa longueur de
  // debit, c est-a-dire mesuree sur sa face LA PLUS LONGUE.
  const poseCadreOnglet = (demiX, demiZ, larg, yBas, h, mat) => {
    const xi = demiX - larg, zi = demiZ - larg;
    const faces = [
      [[-demiX, demiZ], [demiX, demiZ], [xi, zi], [-xi, zi]],
      [[-demiX, -demiZ], [-xi, -zi], [xi, -zi], [demiX, -demiZ]],
      [[demiX, demiZ], [demiX, -demiZ], [xi, -zi], [xi, zi]],
      [[-demiX, demiZ], [-xi, zi], [-xi, -zi], [-demiX, -demiZ]],
    ];
    faces.forEach((c, k) => {
      addPlanPrisme(c, yBas, h, mat);
      // Longueur de debit = la face LA PLUS LONGUE, c est-a-dire l exterieure.
      // Et chaque piece est consignee a SON centre, pas a l origine : sans ca les
      // quatre se superposent au milieu dans l export IFC.
      const selonX = (k < 2);
      const lgDebit = selonX ? (2 * demiX) : (2 * demiZ);
      const cz = selonX ? ((k === 0) ? 1 : -1) * (demiZ - larg / 2) : 0;
      const cx = selonX ? 0 : ((k === 2) ? 1 : -1) * (demiX - larg / 2);
      if (selonX === true) logPiece(lgDebit, h, larg, { pos: [cx, yBas + h / 2, cz], rot: null, quat: null });
      else logPiece(larg, h, lgDebit, { pos: [cx, yBas + h / 2, cz], rot: null, quat: null });
    });
  };

  // ===== POUTRE RECTANGULAIRE ORIENTEE ENTRE 2 POINTS =====
  // addBeam ne prend qu une EPAISSEUR : il sort fatalement une section CARREE. Un
  // chevron demande en 100 x 140 sortait donc en 140 x 140, un aretier en 120 x 240
  // sortait en 240 x 240, et les empannons pareil. 20 pour cent de bois en trop sur
  // le chevron, 100 pour cent sur l aretier.
  // Ici la hauteur h est portee dans le plan VERTICAL de la piece et la largeur b a
  // l horizontale : c est la facon dont un chevron ou un aretier est reellement pose
  // sur un rampant. Les abouts restent coupes d equerre sur l axe.
  const addBeamRect = (x1, y1, z1, x2, y2, z2, b, h, nomForce) => {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.02) return;
    const uz = new THREE.Vector3(dx, dy, dz).normalize();
    let ux = new THREE.Vector3(0, 1, 0).cross(uz);
    if (ux.length() < 0.000001) ux = new THREE.Vector3(1, 0, 0);
    ux.normalize();
    const uy = new THREE.Vector3().crossVectors(uz, ux).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(ux, uy, uz));
    const m = new THREE.Mesh(new THREE.BoxGeometry(b, h, len), woodMat);
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, cz = (z1 + z2) / 2;
    m.position.set(cx, cy, cz);
    m.quaternion.copy(q);
    m.castShadow = true;
    scene.add(m);
    logPiece(b, h, len, { pos: [cx, cy, cz], rot: null, quat: [q.x, q.y, q.z, q.w] }, nomForce);
  };

  // ===== POUTRE RECTANGULAIRE A COUPES D ABOUT SUR UN PLAN =====
  // addBeamRect coupe ses abouts D EQUERRE sur l axe. Sur un rampant, l angle haut de
  // la piece ressort alors au dela de l egout : 40 mm pour un chevron de 140 a 35
  // degres, 42 mm pour un aretier dans l angle. Un charpentier ne coupe jamais comme
  // ca en pied : il coupe D APLOMB, a la verticale, au nu de l egout.
  // Ici chaque about recoit son propre PLAN de coupe - un point et une normale - et la
  // piece est arretee dessus, fibre par fibre. Sert aussi a faire mourir un empannon
  // sur le flanc de l aretier plutot que de le laisser le traverser.
  const addBeamRectCoupe = (x1, y1, z1, x2, y2, z2, b, h, c1, c2, nomForce) => {
    const P1 = new THREE.Vector3(x1, y1, z1), P2 = new THREE.Vector3(x2, y2, z2);
    const len0 = P1.distanceTo(P2);
    if (len0 < 0.02) return;
    const uz = P2.clone().sub(P1).normalize();
    let ux = new THREE.Vector3(0, 1, 0).cross(uz);
    if (ux.length() < 0.000001) ux = new THREE.Vector3(1, 0, 0);
    ux.normalize();
    const uy = new THREE.Vector3().crossVectors(uz, ux).normalize();
    // Les 4 fibres d angle de la section, dans le repere de la piece.
    const fib = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([sx, sy]) =>
      ux.clone().multiplyScalar(sx * b / 2).add(uy.clone().multiplyScalar(sy * h / 2)));
    // Ou chaque fibre rencontre le plan de coupe. Plan rasant : on garde la coupe droite.
    const station = (f, pl, defaut) => {
      if (pl === null || pl === undefined) return defaut;
      const den = pl.n.dot(uz);
      if (Math.abs(den) < 0.05) return defaut;
      return pl.n.dot(pl.q.clone().sub(P1).sub(f)) / den;
    };
    // Garde-fou : une coupe ne rallonge jamais une fibre de plus d un demi-metre.
    // Sans ca, un plan presque parallele a la piece l etire a l infini.
    const A = fib.map((f) => { const t = station(f, c1, 0); return (t < -0.5) ? 0 : t; });
    const B = fib.map((f) => { const t = station(f, c2, len0); return (t > len0 + 0.5) ? len0 : t; });
    const V = [];
    for (let k = 0; k < 4; k++) V.push(P1.clone().add(fib[k]).addScaledVector(uz, A[k]));
    for (let k = 0; k < 4; k++) V.push(P1.clone().add(fib[k]).addScaledVector(uz, B[k]));
    const pos = [];
    const tri = (a, c, e) => { pos.push(V[a].x, V[a].y, V[a].z, V[c].x, V[c].y, V[c].z, V[e].x, V[e].y, V[e].z); };
    tri(0, 1, 2); tri(0, 2, 3);                 // about du bas
    tri(4, 6, 5); tri(4, 7, 6);                 // about du haut
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      tri(k, k + 4, j + 4); tri(k, j + 4, j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.computeVertexNormals();
    const msh = new THREE.Mesh(g, woodMat);
    msh.castShadow = true;
    scene.add(msh);
    // Metre : la LONGUEUR DE DEBIT, donc la fibre la plus longue - c est ce qu on scie.
    let lgDeb = 0, sA = 0, sB = 0;
    for (let k = 0; k < 4; k++) { lgDeb = Math.max(lgDeb, B[k] - A[k]); sA += A[k]; sB += B[k]; }
    const ctr = P1.clone().addScaledVector(uz, (sA + sB) / 8);
    const qt = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ux, uy, uz));
    logPiece(b, h, Math.max(0.02, lgDeb), { pos: [ctr.x, ctr.y, ctr.z], rot: null,
      quat: [qt.x, qt.y, qt.z, qt.w] }, nomForce);
  };

  // ===== LIEN A COUPES D ABOUT, SUR N IMPORTE QUEL AZIMUT =====
  // addLienCoupe ne file que selon X : il ne sait dessiner qu un lien couche dans un
  // plan (z, y). Le poteau central d un toit en croupe doit etre contrevente dans les
  // DEUX sens, donc deux de ses quatre liens sont dans le plan (x, y).
  // Meme dessin, memes coupes : pied d aplomb contre le poteau, tete coupee parallele
  // au rampant pour porter a plat sous l arbaletrier.
  // az = rotation en plan depuis +Z vers +X : az = 0 envoie le lien vers les z
  // positifs, az = PI/2 vers les x positifs.
  // Pas de profil IFC : l export ne sait extruder un profil que selon X, et ces liens
  // partent dans quatre directions. Cadwork recoit donc une barre rectangulaire,
  // exactement comme l ancienne contrefiche.
  const addLienAzimut = (xc, zc, az, ep, u0, y0, u1, y1, h, tanTete, nomForce) => {
    const du = u1 - u0, dy = y1 - y0;
    const Lax = Math.sqrt(du * du + dy * dy);
    if (Lax < 0.08) return;
    const uu = du / Lax, uy = dy / Lax;
    const nu = -uy, ny = uu;
    const croix = (au, ay, bu, by) => au * by - ay * bu;
    const inter = (pu, py, d1, d2, qu, qy, e1, e2) => {
      const den = croix(d1, d2, e1, e2);
      if (Math.abs(den) < 0.000001) return [pu, py];
      const t = croix(qu - pu, qy - py, e1, e2) / den;
      return [pu + t * d1, py + t * d2];
    };
    const bords = [1, -1].map((sg) => [u0 + sg * (h / 2) * nu, y0 + sg * (h / 2) * ny]);
    const pieds = bords.map((bb) => inter(bb[0], bb[1], uu, uy, u0, y0, 0, 1));
    const tetes = bords.map((bb) => inter(bb[0], bb[1], uu, uy, u1, y1, 1, tanTete));
    const cont = [pieds[0], tetes[0], tetes[1], pieds[1]];
    const shp = new THREE.Shape();
    shp.moveTo(cont[0][0], cont[0][1]);
    for (let q = 1; q < cont.length; q++) shp.lineTo(cont[q][0], cont[q][1]);
    shp.closePath();
    const g = new THREE.ExtrudeGeometry(shp, { depth: ep, bevelEnabled: false });
    const m = new THREE.Mesh(g, woodMat);
    m.rotation.y = az - Math.PI / 2;
    m.position.set(xc + (ep / 2) * Math.cos(az), 0, zc - (ep / 2) * Math.sin(az));
    m.castShadow = true;
    scene.add(m);
    let uCtr = 0, yCtr = 0;
    cont.forEach((q) => { uCtr += q[0]; yCtr += q[1]; });
    uCtr = uCtr / cont.length; yCtr = yCtr / cont.length;
    logPiece(ep, h, Lax, { pos: [xc + uCtr * Math.sin(az), yCtr, zc + uCtr * Math.cos(az)],
      rot: null, quat: null }, nomForce);
  };

  // ===== LIEN DE CONTREVENTEMENT EN LONG, AU POTEAU D ANGLE =====
  // Carport 1 et 2 pans (Mathis, 18/11) : rien ne tenait l ouvrage dans le sens de la
  // longueur. Un lien a 45 degres par poteau d angle, dans le plan de sa file de poteaux,
  // tourne vers l interieur de la travee : pied coupe d aplomb contre le poteau, tete
  // coupee a l horizontale sous la sabliere ou la faitiere que le poteau porte.
  // La moise de la ferme serre le poteau juste a cote : le lien passe AU DESSUS d elle
  // s il en a la place, sinon il part plus bas et passe DESSOUS avant de monter.
  // yMH, yMB : dessus et dessous de la moise a ce poteau (null : pas de moise).
  // ep : jamais plus large que le poteau ni que la piece qui recoit la tete.
  const addLienContrevent = (xP, zP, yTete, yMH, yMB, potB, largMoise, liH, enB, ep) => {
    const sIn = (xP < 0) ? 1 : -1;
    const az = (sIn > 0) ? Math.PI / 2 : -Math.PI / 2;
    const u0 = potB / 2;                     // face du poteau
    const k = liH / Math.SQRT2;              // demi-hauteur d une coupe sur un lien a 45 degres
    const JEU = 0.02;
    let y0 = yTete - 0.70;                   // 70 cm de portee horizontale, a 45 degres
    if ((yMH === null) === false) {
      // La joue interieure de la moise occupe u de largMoise/2 a largMoise/2 + enB.
      const yMiniDessus = yMH + JEU + k - Math.max(0, largMoise / 2 - u0);
      const yMaxiDessous = yMB - JEU - k - (largMoise / 2 + enB - u0);
      if (y0 < yMiniDessus) {
        // Pas la place des 70 cm au dessus : un lien plus court au dessus s il garde au
        // moins 45 cm de portee, sinon il passe dessous (2 pans etroit : 1,30 m sinon).
        if (yTete - yMiniDessus >= 0.45) y0 = yMiniDessus;
        else y0 = Math.min(y0, yMaxiDessous);
      }
    }
    addLienAzimut(xP, zP, az, ep, u0, y0, u0 + (yTete - y0), yTete, liH, 0, "Lien");
  };

  // ============================================================
  // REGISTRE DES COUVERTURES (source unique de verite)
  // ============================================================
  const COUVERTURES = {
    tuile_terre: { label: "Tuile terre cuite", couleur: 0xc87650, espChevron: 0.50, espLiteau: 0.35, penteMin: 30, poids: 45, prixM2: null },
    tuile_beton: { label: "Tuile beton", couleur: 0x8b6355, espChevron: 0.45, espLiteau: 0.32, penteMin: 25, poids: 48, prixM2: null },
    ardoise: { label: "Ardoise", couleur: 0x4a4f57, espChevron: 0.45, espLiteau: 0.33, penteMin: 22, poids: 30, prixM2: null },
    bac_acier: { label: "Bac acier", couleur: 0x3a3a3f, espChevron: 0.70, espLiteau: 0.50, penteMin: 7, poids: 10, prixM2: null },
    zinc: { label: "Zinc (joint debout)", couleur: 0x9aa0a6, espChevron: 0.60, espLiteau: 0.45, penteMin: 5, poids: 12, prixM2: null },
    shingle: { label: "Shingle / bardeau bitume", couleur: 0x5a4632, espChevron: 0.45, espLiteau: 0.32, penteMin: 18, poids: 12, prixM2: null },
    fibrociment: { label: "Fibrociment ondule", couleur: 0xb8bcc0, espChevron: 0.90, espLiteau: 0.60, penteMin: 12, poids: 18, prixM2: null },
  };
  const getCouverture = (code) => {
    const c = COUVERTURES[code] || COUVERTURES.tuile_terre;
    const key = COUVERTURES[code] ? code : "tuile_terre";
    return { ...c, code: key };
  };

  // ===== SAILLIE DE LA COUVERTURE AU DELA DES ABOUTS DE CHEVRONS =====
  // Mathis, 15/11 : la toiture doit depasser d au moins 20 cm le bout des chevrons.
  // Monopente et carports ; jamais cote faitiere d une monopente.
  const SAILLIE_COUV = 0.20;

  // ===== NOMBRE DE PANNES : CALCULE A L EC5, PLUS SUPPOSE =====
  // AVANT : une regle fixe - 2 pannes par pan en trad et en hangar, une tous les 2,20 m
  // de rampant ailleurs. Ce n etait pas un calcul, c etait ce qu on aimerait voir.
  // MAINTENANT : le plus petit nombre de pannes intermediaires pour que
  //   - le CHEVRON tienne sa portee (flexion et fleches) avec la section du plancher
  //     metier (100 x 140 : ni la 3D ni le devis ne descendent en dessous), a
  //     l ecartement de la couverture et sous les charges du chantier ;
  //   - la PANNE tienne aussi, sur sa portee entre fermes et sur la largeur de toit
  //     qu elle reprend alors. Moins de pannes = des pannes plus chargees : si elles ne
  //     passent plus, on en garde une de plus.
  const chargeToitEC5 = ec5DescenteCharge((opts && opts.couverture) || params.couverture || "tuile_terre",
    params.sk || 0.45, pente, params.dS || 0, params.solaire ? true : false, params.site_expo || undefined);
  const ec5Commun = {
    G: chargeToitEC5.G, Q: chargeToitEC5.Q, S: chargeToitEC5.S,
    classeService: 2, typeBatiment: (typeProjet === "hangar") ? "agricole" : "courant",
    dureeVariable: "court", altitude: Number(params.altitude) || 0, console: false,
  };
  const chevronTientEC5 = (portee) => {
    const secCh = PLANCHER_METIER.Chevron;
    const r = ec5VerifierFlexion({ ...ec5Commun, portee: portee,
      entraxe: getCouverture(opts && opts.couverture).espChevron,
      b: secCh[0], h: secCh[1], classe: "C24" });
    return r.tauxMax <= 100;
  };
  // rampant = longueur de chevron d un appui d egout a l appui du haut ; porteePanne =
  // sa portee entre fermes (0 : l ouvrage ajoute lui-meme des appuis si besoin).
  // Largeur de toit reprise par la panne la plus chargee. Toit a deux pans : la
  // faitiere et les pannes reprennent un pas entier. Toit a UN pan (ovBas = depasse
  // d egout, mesuree le long du rampant) : sans panne intermediaire, c est la sabliere
  // basse qui porte le plus, un demi-pas plus la depasse.
  const lwPanneDe = (pas, n, ovBas) => ((ovBas === undefined) ? pas
    : Math.max((n > 0) ? pas : 0, pas / 2 + ovBas));
  // strict : renvoie -1 si aucun nombre ne fait tenir la panne (l ouvrage doit alors
  // ajouter des appuis) ; sinon on garde le nombre qui fait tenir le chevron.
  // REGLE METIER, AVANT L EC5 (Mathis, 18/11) : un chevron ne porte jamais plus de
  // 2,50 m entre deux appuis, mesure le long du rampant. Sans elle, l EC5 laissait un
  // 100 x 140 franchir 4,90 m : une trad 10 x 8 sortait sans aucune panne intermediaire,
  // un hangar 10 x 8 ou un 4 pans 8 x 6 aussi. L EC5 peut toujours en ajouter.
  const PORTEE_CHEVRON_MAXI = 2.50;
  const nbPannesEC5 = (rampant, porteePanne, strict, ovBas) => {
    let nChevron = -1;
    for (let n = 0; n <= 8; n++) {
      const pas = rampant / (n + 1);
      if (pas > PORTEE_CHEVRON_MAXI + 0.0005) continue;
      if (chevronTientEC5(pas) === false) continue;
      if (nChevron < 0) nChevron = n;
      const panneOk = ((porteePanne > 0) === false) ||
        ((dimensionnerPiece("Panne", { ...ec5Commun, portee: porteePanne, entraxe: lwPanneDe(pas, n, ovBas) }) === null) === false);
      if (panneOk) return n;
    }
    if (strict === true) return -1;
    return (nChevron < 0) ? 8 : nChevron;
  };

  // ============================================================
  // TEXTURES PROCEDURALES DE COUVERTURE (mode realiste)
  // ============================================================
  // ===== COORDONNEES DE TEXTURE D UN PAN DE TOITURE =====
  // Une BufferGeometry construite a la main n a pas d attribut "uv" : le shader lit
  // alors (0,0) pour tous les fragments et le pan sort d une seule couleur, celle du
  // premier texel. C est ce qui rendait le bac acier uniformement noir en vue realiste.
  // U = horizontale du pan, V = ligne de plus grande pente, ramenes sur [0,1].
  const uvDuPan = (v) => {
    const n = Math.floor(v.length / 3);
    const ax = v[3] - v[0], ay = v[4] - v[1], az = v[5] - v[2];
    const bx = v[6] - v[0], by = v[7] - v[1], bz = v[8] - v[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx = nx / nl; ny = ny / nl; nz = nz / nl;
    let ux = -nz, uy = 0, uz = nx;                       // n x Yup
    const ul = Math.sqrt(ux * ux + uz * uz) || 1;
    ux = ux / ul; uz = uz / ul;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    const us = [], vs = [];
    for (let i = 0; i < n; i++) {
      us.push(v[i * 3] * ux + v[i * 3 + 2] * uz);
      vs.push(v[i * 3] * vx + v[i * 3 + 1] * vy + v[i * 3 + 2] * vz);
    }
    let u0 = us[0], u1 = us[0], w0 = vs[0], w1 = vs[0];
    for (let i = 1; i < n; i++) {
      u0 = Math.min(u0, us[i]); u1 = Math.max(u1, us[i]);
      w0 = Math.min(w0, vs[i]); w1 = Math.max(w1, vs[i]);
    }
    const du = (u1 - u0) || 1, dw = (w1 - w0) || 1;
    const out = [];
    for (let i = 0; i < n; i++) out.push((us[i] - u0) / du, (vs[i] - w0) / dw);
    return out;
  };

  const makeCouvTexture = (couv) => {
    const S = 512;
    const c = document.createElement("canvas");
    c.width = S; c.height = S;
    const x = c.getContext("2d");
    const r = (couv.couleur >> 16) & 255, g = (couv.couleur >> 8) & 255, b = couv.couleur & 255;
    const shade = (f) => `rgb(${Math.min(255,Math.max(0,Math.round(r*f)))},${Math.min(255,Math.max(0,Math.round(g*f)))},${Math.min(255,Math.max(0,Math.round(b*f)))})`;
    const lab = couv.label || "";

    const rr = (px, py, pw, ph, rad, col) => {
      x.fillStyle = col;
      x.beginPath();
      x.moveTo(px+rad, py);
      x.arcTo(px+pw, py, px+pw, py+ph, rad);
      x.arcTo(px+pw, py+ph, px, py+ph, rad);
      x.arcTo(px, py+ph, px, py, rad);
      x.arcTo(px, py, px+pw, py, rad);
      x.closePath(); x.fill();
    };

    if (lab.indexOf("Bac") >= 0 || lab.indexOf("Zinc") >= 0) {
      x.fillStyle = shade(1); x.fillRect(0, 0, S, S);
      const step = 46;
      for (let i = 0; i < S; i += step) {
        x.fillStyle = shade(0.6); x.fillRect(i, 0, 5, S);
        x.fillStyle = shade(1.28); x.fillRect(i + step/2, 0, 3, S);
      }
    } else if (lab.indexOf("Fibrociment") >= 0) {
      const step = 50;
      for (let i = 0; i < S; i += step) {
        const grad = x.createLinearGradient(i, 0, i + step, 0);
        grad.addColorStop(0, shade(0.65)); grad.addColorStop(0.5, shade(1.2)); grad.addColorStop(1, shade(0.65));
        x.fillStyle = grad; x.fillRect(i, 0, step, S);
      }
    } else {
      // TUILES / ARDOISE / SHINGLE : ecailles bombees avec relief
      x.fillStyle = shade(0.5); x.fillRect(0, 0, S, S);
      const w = 74, h = 58;
      const rows = Math.ceil(S / (h * 0.62)) + 2;
      for (let row = 0; row < rows; row++) {
        const py = Math.round(row * h * 0.62);
        const off = (row % 2) * (w / 2);
        const cols = Math.ceil(S / w) + 2;
        for (let col = -1; col < cols; col++) {
          const px = Math.round(col * w + off);
          const v = 0.82 + ((row * 5 + col * 7) % 6) * 0.06;
          rr(px + 2, py, w - 4, h, Math.round(w * 0.42), shade(v));         // corps
          rr(px + 4, py + 2, w - 8, Math.round(h * 0.4), Math.round(w * 0.3), shade(v * 1.18)); // lumiere haut
          x.strokeStyle = shade(0.45); x.lineWidth = 4;                      // ombre bas
          x.beginPath();
          x.arc(px + w/2, py + h * 0.62, w/2, 0.35, Math.PI - 0.35, false);
          x.stroke();
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  };

  // Materiau de couverture selon le mode (technique = transparent / realiste = texture opaque)
  const makeRoofMaterial = (couv, surfX, surfY) => {
    const mode = (opts && opts.mode) ? opts.mode : "technique";
    if (mode !== "realiste") {
      // Vue technique : couleur transparente
      const mTech = new THREE.MeshStandardMaterial({
        color: couv.couleur, roughness: 0.8, metalness: 0.0, transparent: true, opacity: 0.4, side: THREE.DoubleSide
      });
      mTech.userData.estCouverture = true;
      return mTech;
    }
    // Vue realiste : on tente l'image, fallback procedural
    const code = couv.code || "";
    const rx = Math.max(1, (surfX || 4) / 2.4);
    const ry = Math.max(1, (surfY || 4) / 2.4);

    // Materiau procedural par defaut (s'affiche immediatement)
    const ptex = makeCouvTexture(couv);
    ptex.colorSpace = THREE.SRGBColorSpace;
    ptex.repeat.set(rx, ry);
    const mat = new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide });
    mat.userData.estCouverture = true;

    // Tentative de chargement de l'image reelle (async, remplace si trouvee)
    if (code) {
      const loader = new THREE.TextureLoader();
      const tryLoad = (ext, onFail) => {
        loader.load(
          "/textures/" + code + "." + ext,
          (img) => {
            img.colorSpace = THREE.SRGBColorSpace;
            img.wrapS = THREE.RepeatWrapping;
            img.wrapT = THREE.RepeatWrapping;
            img.repeat.set(rx, ry);
            mat.map = img;
            mat.needsUpdate = true;
          },
          undefined,
          () => { if (onFail) onFail(); }
        );
      };
      // essaie .jpg puis .png
      tryLoad("jpg", () => tryLoad("png", null));
    }
    return mat;
  };


  // ============================================================
  // CHARPENTE TRADITIONNELLE (2 pans)
  // ============================================================
  const drawCharpenteTrad = () => {
    const hf = lg / 2 * Math.tan((pente * Math.PI) / 180); // hauteur faitage
    const ang = Math.atan(hf / (lg/2));                    // angle de pente
    const pl = (lg/2) / Math.cos(ang);                     // longueur d'un arbaletrier
    const yFait = Ht + hf;                                  // hauteur du faitage
    // Debords de RIVE asymetriques : pas de depasse au pignon de CONTACT d'un volume accole
    const smf = (opts && opts.sansMurFace) || "";
    const debG = smf === "pignon_gauche" ? 0 : depAr;   // rive x = -L/2 : pignon arriere
    const debD = smf === "pignon_droit" ? 0 : depAv;    // rive x = +L/2 : pignon de facade
    const debLX = debG + debD;                            // allongement total en X
    const debCX = (debD - debG) / 2;                      // recentrage X des pieces filantes
    // Un pignon decoche dans la depasse se traite comme un pignon adosse : le toit
    // s arrete au nu du mur, queue de panne comprise. Sans ca la case ne sert a rien,
    // les 60 cm de queue de panne restent et on voit toujours un debord.
    const rivG = (smf === "pignon_gauche" || okDeb(1) === false) ? 0 : 0.3;
    const rivD = (smf === "pignon_droit" || okDeb(0) === false) ? 0 : 0.3;
    // QUEUES DE PANNE : pannes, sabliere et faitiere ressortent au pignon pour porter le
    // chevron de rive. Au moins le debord demande, et jamais moins loin que la couverture,
    // sinon elle porterait dans le vide. Rien ne ressort du cote ou un volume vient s accoler.
    const dpG = (smf === "pignon_gauche" || okDeb(1) === false) ? 0 : Math.max(debordPanne, rivG + debG);
    const dpD = (smf === "pignon_droit" || okDeb(0) === false) ? 0 : Math.max(debordPanne, rivD + debD);
    const dpLX = dpG + dpD;                               // allongement total des pannes
    const dpCX = (dpD - dpG) / 2;                         // recentrage quand un seul cote ressort

    // ===== MURS : ils montent jusqu a la SOUS-FACE DE LA SABLIERE =====
    // La sabliere est calee dans le plan porteur des chevrons, donc au-dessus de l arase brute :
    // sans cela un vide reste ouvert entre le haut du mur et la panne basse.
    const [sbB0, sbH0] = sec("Sabliere", 0.12, 0.24);
    const [arB0, arH0] = sec("Arbaletrier", 0.16, 0.16);
    const [pnB0, pnH0] = sec("Panne", 0.12, 0.24);
    const cosA0 = Math.cos(ang), tanA0 = Math.tan(ang);
    // Le chevron porte sur l arete AVAL du dessus de la panne, moins le delardement :
    // la largeur de la panne compte donc dans la hauteur du plan porteur.
    const dPerp0 = arH0 / 2 + (pnH0 + 0.03 - delardement) * cosA0 + pnB0 * Math.sin(ang);
    const hMurSousSabliere = Ht + dPerp0 / cosA0 - (sbB0 / 2) * tanA0 + delardement - sbH0;
    console.log("[DEVIA] Murs montes a " + hMurSousSabliere.toFixed(3) + " m (sous-face de la sabliere)");
    // Ou passent les pannes dans le pignon : memes formules que leur pose plus bas.
    const sinA0 = Math.sin(ang);
    const [pfB0, pfH0] = sec("Panne faitiere", 0.12, 0.24);
    const reservPignon = [];
    // Pannes par pan : calculees (nbPannesEC5), plus fixees a 2. Les fermes ont deja ete
    // comptees avec la meme regle que plus bas : la panne est verifiee sur leur entraxe.
    const entraxeTrad0 = entraxeFermesOptimal(L, params && params.couverture, params && params.sk, params && params.pente,
      params && params.dS, params && params.solaire, (params && Number(params.altitude)) || 0);
    const nbPannesPan0 = nbPannesEC5((lg / 2) / Math.cos(ang), L / Math.max(1, Math.round(L / entraxeTrad0)));
    for (let p0 = 1; p0 <= nbPannesPan0; p0++) {
      const t0 = p0 / (nbPannesPan0 + 1);
      const yRef0 = Ht + hf * t0 + (arH0 / 2) * cosA0;
      const zRef0 = (lg / 2) * (1 - t0) + (arH0 / 2) * sinA0;
      const yP0 = yRef0 + (pnB0 / 2) * tanA0 + 0.03 + pnH0 / 2;
      reservPignon.push({ z: zRef0, y: yP0, b: pnB0, h: pnH0 });
      reservPignon.push({ z: -zRef0, y: yP0, b: pnB0, h: pnH0 });
    }
    reservPignon.push({ z: 0, y: Ht + hf + dPerp0 / cosA0 - (pfB0 / 2) * tanA0 + delardement - pfH0 / 2, b: pfB0, h: pfH0 });
    // LA SABLIERE AUSSI : elle traversait le coin du triangle sans que le beton lui
    // laisse la place. Son axe est sur celui du mur, donc son encoche sort par le bord
    // du pignon : c est une entaille de coin, pas une poche fermee.
    reservPignon.push({ z: lg / 2, y: hMurSousSabliere + sbH0 / 2, b: sbB0, h: sbH0 });
    reservPignon.push({ z: -lg / 2, y: hMurSousSabliere + sbH0 / 2, b: sbB0, h: sbH0 });
    // ===== OU TOMBENT LES FERMES : il faut le savoir AVANT de monter les murs, pour y
    // reserver l encoche qui recoit le bout d entrait. =====
    const entraxeFOpt = entraxeFermesOptimal(L, params && params.couverture, params && params.sk, params && params.pente, params && params.dS, params && params.solaire, (params && Number(params.altitude)) || 0);
    const nbFermes = Math.max(1, Math.round(L / entraxeFOpt));
    // Un mur pignon maconne porte lui-meme les pannes dans ses reservations : il n y a donc
    // PAS de ferme en rive. En dessiner une la noierait dans le beton et la ferait payer pour rien.
    const smfF = (opts && opts.sansMurFace) || "";
    const pignonPorteur = (params.murs === "ossature_bois") === false && ((params.pignon || "plein") === "aucun") === false;
    const sansFermeGauche = pignonPorteur && (smfF === "pignon_gauche") === false;
    const sansFermeDroite = pignonPorteur && (smfF === "pignon_droit") === false;
    if (sansFermeGauche || sansFermeDroite) console.log("[DEVIA] Ferme de rive supprimee : le pignon maconne porte les pannes");
    // L ENTRAIT se loge JUSTE SOUS LA SABLIERE : son dessus affleure l arase, et la sabliere
    // vient porter sur son bout. Avant il flottait 90 mm plus bas, noye dans le beton.
    // Jamais plus petit que l arbaletrier, en largeur comme en hauteur (Mathis, 18/11) :
    // quand l EC5 ne lui trouvait pas de section, il restait au 160 x 160 par defaut
    // sous des arbaletriers de 160 x 300. Son dessus reste a l arase : il grandit vers le bas.
    const [enBs0, enHs0] = sec("Entrait", 0.16, 0.16);
    const enB0 = Math.max(enBs0, arB0), enH0 = Math.max(enHs0, arH0);
    const yEntrait = hMurSousSabliere - enH0 / 2;
    // Le beton remonte sous la sabliere, mais il DESCEND au droit de chaque ferme pour
    // laisser passer le bout d entrait : encoche ouverte par le haut, comme celles des
    // pannes dans le pignon. La sabliere vient alors porter sur le bout d entrait.
    const encochesEntrait = [];
    for (let iE = 0; iE <= nbFermes; iE++) {
      if (iE === 0 && sansFermeGauche) continue;
      if (iE === nbFermes && sansFermeDroite) continue;
      encochesEntrait.push({ cx: -L / 2 + (iE / nbFermes) * L, w: enB0 + 0.035, h: enH0 });
    }
    if (params.murs === "ossature_bois") { drawMursOssature(L, lg, hMurSousSabliere); } else { drawMursBeton(L, lg, hMurSousSabliere, reservPignon, encochesEntrait); }
    drawDalleBeton(L, lg, 0);

setPiece("Ferme");
    // ===== FERMES (tous les ~3.5m) =====
    // Chaque ferme = entrait + 2 arbaletriers + poincon + 2 contrefiches
    // Arbaletrier = prisme a COUPES VERTICALES : il ne monte plus jusqu a l axe du faitage,
    // il vient MOURIR SUR LA JOUE DU POINCON, ou il serait tenonne. Coupe d aplomb a l egout.
    const [poBa, poHa] = sec("Poincon", 0.18, 0.18);
    const addArbaOnglet = (x, signZ, arBw, arHw) => {
      const cosAa = Math.cos(ang), tanAa = Math.tan(ang);
      const dvA = (arHw / 2) / cosAa;                 // demi-hauteur mesuree a la verticale
      const yAxe = (z) => Ht + hf - z * tanAa;        // axe du rampant
      const zE = lg / 2;
      const z0 = Math.max(0.02, poHa / 2 - 0.03);     // l arbaletrier entre de 3 cm dans le poincon (tenon)
      const yB0 = yAxe(z0) - dvA, yH0 = yAxe(z0) + dvA;  // about contre le poincon
      const yBE = yAxe(zE) - dvA, yHE = yAxe(zE) + dvA;  // about egout
      const xa = x - arBw / 2, xb = x + arBw / 2;
      const s = signZ;
      const pos = [];
      const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
      const A1=[xa,yB0,s*z0], B1=[xa,yH0,s*z0], C1=[xa,yHE,s*zE], D1=[xa,yBE,s*zE];
      const A2=[xb,yB0,s*z0], B2=[xb,yH0,s*z0], C2=[xb,yHE,s*zE], D2=[xb,yBE,s*zE];
      quad(A1,B1,C1,D1); quad(A2,D2,C2,B2);          // 2 joues
      quad(B1,B2,C2,C1);                              // extrados
      quad(A1,D1,D2,A2);                              // intrados
      quad(A1,A2,B2,B1);                              // about contre le poincon (coupe verticale)
      quad(D1,C1,C2,D2);                              // about egout (coupe d aplomb)
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, woodMat);
      m.castShadow = true;
      scene.add(m);
      // L about contre le poincon et celui de l egout sont tailles A L APLOMB : sans
      // profil, Cadwork recoupe les deux bouts perpendiculairement a l axe.
      const yCa = (yB0 + yHE) / 2, zCa = s * (z0 + zE) / 2;
      logPiece(arBw, arHw, (zE - z0) / cosAa, { pos: [x, yCa, zCa], rot: [s * ang, 0, 0], quat: null });
      metre[metre.length - 1].profil = { pts: profilTrigo([
        [yB0 - yCa, s * z0 - zCa], [yH0 - yCa, s * z0 - zCa],
        [yHE - yCa, s * zE - zCa], [yBE - yCa, s * zE - zCa],
      ]), len: arBw, axe: "x" };
    };
    // Tete du poincon : il passe SOUS la faitiere et la PORTE. Son dessus s arrete a la
    // sous-face de la panne, et l embrevement creuse dedans la cale lateralement. Les joues
    // ne montent donc que de la profondeur de l encoche : le poincon soutient, il n enserre pas.
    // Memes formules que la pose de la faitiere plus bas - dPerp0 vaut dPerpSousChevron.
    const EMBREVEMENT_FAITIERE = 0.04;              // profondeur de l encoche sous la faitiere (m)
    const yFaitierePoincon = Ht + hf + dPerp0 / cosA0 - (pfB0 / 2) * tanA0 + delardement - pfH0 / 2;
    const ySousFaitiere = yFaitierePoincon - pfH0 / 2;
    const yTetePoincon = ySousFaitiere + EMBREVEMENT_FAITIERE;
    const fermeXs = [];
    const fermesDessinees = [];
    for (let i = 0; i <= nbFermes; i++) {
      const x = -L/2 + (i / nbFermes) * L;
      fermeXs.push(x);
      if (i === 0 && sansFermeGauche) continue;
      if (i === nbFermes && sansFermeDroite) continue;
      fermesDessinees.push(x);

      // ENTRAIT : son DESSUS affleure l arase, il se loge sous la sabliere qui vient
      // porter sur son bout. Avant il etait cale sur Ht, donc 90 mm plus bas, avec une
      // dalle de beton prise en sandwich entre lui et la panne basse.
      setPiece("Entrait");
      addBox(enB0, enH0, lg, x, yEntrait, 0, woodMat);

      // ARBALETRIERS (les 2 pans inclines, section forte) : aboutes en onglet au faitage
      setPiece("Arbaletrier");
      const [arB, arH] = sec("Arbaletrier", 0.16, 0.16);
      addArbaOnglet(x, 1, arB, arH);
      addArbaOnglet(x, -1, arB, arH);

      // POINCON : de l entrait jusqu au dessus de la faitiere, qu il porte dans son encoche.
      setPiece("Poincon");
      const [poB, poH] = sec("Poincon", 0.18, 0.18);
      // Son pied descend jusqu au DESSOUS de l entrait (tenon traversant). Cale sur Ht il
      // depasserait maintenant de 10 mm sous lui, l entrait ayant pris 90 mm de hauteur.
      addPoinconEncoche(x, poB, poH, yEntrait - enH0 / 2, yTetePoincon, pfB0, EMBREVEMENT_FAITIERE);

      // LIENS DE FAITAGE (echarpes a 45 deg du poincon vers la sous-face de la faitiere)
      // Contreventement longitudinal : 2 par ferme courante, 1 seul vers l interieur en rive.
      setPiece("Lien de faitage");
      // Section : celle de la contrefiche. Elle suit donc l EC5 et les reglages de sections,
      // au lieu des 70x70 en dur qui faisaient batonnet sous un poincon de 180.
      // JAMAIS plus large que la faitiere qui le recoit, moins 20 mm pour qu il rentre
      // franchement dedans au lieu d affleurer (deux faces a fleur se disputent la
      // profondeur, cf. echantignoles). Regle geometrique : le cas ne peut plus revenir,
      // quels que soient les reglages de sections.
      const lienSec = Math.min(sec("Contrefiche", 0.16, 0.16)[0], pfB0 - 0.02);
      const lienDiag = lienSec * Math.SQRT2;        // une coupe horizontale traverse la piece sur s*V2
      // PORTEE : de combien le pied descend sous la faitiere, le long du poincon. 1,00 m,
      // bride par la mi-travee et par l entrait, qu une echarpe ne traverse pas.
      const lienPortee = Math.min(1.0, L / (2 * nbFermes) - 0.1, ySousFaitiere - Ht - 0.25);
      if (lienPortee > lienDiag + 0.10) {
        // 4 mm de recouvrement a chaque bout : a contact EXACT les faces seraient coplanaires
        // avec le poincon et la faitiere, et se disputeraient la profondeur (cf. echantignoles).
        const JEU_LIEN = 0.004;
        const xPoinc = poB / 2 - JEU_LIEN;          // face laterale du poincon
        const yTeteL = ySousFaitiere + JEU_LIEN;    // sous-face de la faitiere
        const yBasL = yTeteL - lienPortee;          // point le plus bas du pied
        // ABOUTS TAILLES : tete coupee a l HORIZONTALE, elle porte a plat sous la faitiere ;
        // pied coupe D APLOMB, il porte contre le poincon. Avant, les deux bouts etaient
        // coupes d equerre a l axe et ne touchaient que par une arete.
        // Section dans le plan (x, y), prisme file selon Z sur l epaisseur du lien.
        const addLien = (signe) => {
          const cont = [
            [x + signe * (xPoinc + lienPortee - lienDiag), yTeteL],
            [x + signe * (xPoinc + lienPortee), yTeteL],
            [x + signe * xPoinc, yBasL],
            [x + signe * xPoinc, yBasL + lienDiag],
          ];
          let aireL = 0;
          for (let q = 0; q < cont.length; q++) {
            const a = cont[q], b = cont[(q + 1) % cont.length];
            aireL += a[0] * b[1] - b[0] * a[1];
          }
          const ordreL = aireL < 0 ? cont.slice().reverse() : cont;
          const shpL = new THREE.Shape();
          shpL.moveTo(ordreL[0][0], ordreL[0][1]);
          for (let q = 1; q < ordreL.length; q++) shpL.lineTo(ordreL[q][0], ordreL[q][1]);
          shpL.closePath();
          const gL = new THREE.ExtrudeGeometry(shpL, { depth: lienSec, bevelEnabled: false });
          const mL = new THREE.Mesh(gL, woodMat);
          mL.position.z = -lienSec / 2;             // centre sur le plan du faitage
          mL.castShadow = true;
          scene.add(mL);
          const longL = (lienPortee - lienDiag / 2) * Math.SQRT2;
          const dirL = new THREE.Vector3(signe, 1, 0).normalize();
          const qL = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirL);
          logPiece(lienSec, lienSec, longL, {
            pos: [x + signe * (xPoinc + lienPortee / 2), yTeteL - lienPortee / 2, 0],
            rot: null, quat: [qL.x, qL.y, qL.z, qL.w],
          });
        };
        const estPremiereFerme = (i === 0);
        const estDerniereFerme = (i === nbFermes);
        if (estDerniereFerme === false) addLien(1);    // vers X+
        if (estPremiereFerme === false) addLien(-1);   // vers X-
      }

      // CONTREFICHES (jambes de force du bas du poincon vers les arbaletriers)
      // Dessinees point-a-point : touchent forcement les 2 extremites
      const cfBaseY = Ht + hf * 0.15;           // depart : bas du poincon
      const cfT = 0.55;                          // arrivee : 55% le long de l'arbaletrier
      const cfEndY = Ht + cfT * hf;
      const cfEndZ = (lg/2) * (1 - cfT);
      setPiece("Contrefiche");
      const cfSec = sec("Contrefiche", 0.16, 0.16)[0];
      addBeam(x, cfBaseY, 0, x, cfEndY, cfEndZ, cfSec, woodMat);   // vers pan Z+
      addBeam(x, cfBaseY, 0, x, cfEndY, -cfEndZ, cfSec, woodMat);  // vers pan Z-
    }

setPiece("Sabliere");
    // ===== SABLIERES = PANNES BASSES =====
    // Elles etaient centrees sur l axe des arbaletriers, donc noyees dedans et ne portaient rien.
    // Regle unique pour les trois niveaux de pannes : le DESSUS est dans le plan du rampant
    // (sous-face des chevrons), l extrados des arbaletriers etant a arH/2 perpendiculaire de leur axe.
    const [sbB, sbH] = sec("Sabliere", 0.12, 0.24);
    const [arBr, arHr] = sec("Arbaletrier", 0.16, 0.16);
    const [pnBr, pnHr] = sec("Panne", 0.12, 0.24);
    const cosR = Math.cos(ang), tanR = Math.tan(ang);
    // Le plan porteur n est PAS l extrados des arbaletriers : les chevrons passent par-dessus les
    // pannes (voir dPerpChevron plus bas). Sabliere et faitiere doivent atteindre CE plan, sinon
    // les chevrons flottent au-dessus d elles.
    const dPerpSousChevron = arHr / 2 + (pnHr + 0.03 - delardement) * cosR + pnBr * Math.sin(ang);
    const yPlanRampant = Ht + dPerpSousChevron / cosR;        // sous-face des chevrons a l aplomb du mur
    const ySabl = yPlanRampant - (sbB / 2) * tanR + delardement - sbH / 2;  // dessus delarde dans le plan des chevrons
    addPanneDelardee(L + dpLX, sbH, sbB, dpCX, ySabl, lg/2, tanR, 1, delardement, woodMat);
    addPanneDelardee(L + dpLX, sbH, sbB, dpCX, ySabl, -lg/2, tanR, -1, delardement, woodMat);

setPiece("Panne faitiere");
    // ===== PANNE FAITIERE : posee sur les poincons, son dessus a l arete du toit =====
    const [pfB, pfH] = sec("Panne faitiere", 0.12, 0.24);
    const yFaitPanne = yFait + dPerpSousChevron / cosR - (pfB / 2) * tanR + delardement - pfH / 2;
    addPanneDelardee(L + dpLX, pfH, pfB, dpCX, yFaitPanne, 0, tanR, 0, delardement, woodMat);
    console.log("[DEVIA] Pannes : dessus sabliere " + (ySabl + sbH / 2).toFixed(3) + " m, dessus faitiere " + (yFaitPanne + pfH / 2).toFixed(3) + " m, sous-face chevrons au mur " + yPlanRampant.toFixed(3) + " m");

    // ===== EMPILEMENT PERPENDICULAIRE STRICT (base : ligne de rampant = axe arbaletriers) =====
    // Toute la geometrie du pan derive de cette ligne par decalages perpendiculaires dPerp :
    // y = yLigne + dPerp*cos(ang), z = zLigne +- dPerp*sin(ang)
    const [arB2, arH2] = sec("Arbaletrier", 0.16, 0.16);
    const [pnB, pnH] = sec("Panne", 0.12, 0.24);
    const [chB, chH] = sec("Chevron", 0.10, 0.14);
    const cosA = Math.cos(ang), sinA = Math.sin(ang);

setPiece("Panne");
    // ===== PANNES D'APLOMB (droites, coin amont pose sur l'extrados, calees par echantignoles) =====
    const tanA = Math.tan(ang);
    const nbPannesParPan = nbPannesPan0;
    // Ce que chaque piece porte reellement, pour le calcul des sections.
    const pasTrad = ((lg / 2) / Math.cos(ang)) / (nbPannesParPan + 1);
    declarePortee("Chevron", pasTrad, getCouverture(opts && opts.couverture).espChevron);
    declarePortee("Panne", 0, pasTrad);
    declarePortee("Panne faitiere", 0, pasTrad);
    declarePortee("Sabliere", 0, pasTrad / 2 + (Math.max(depGa, depDr) + 0.10) / Math.cos(ang));
    const pannesInfo = [];
    for (let p = 1; p <= nbPannesParPan; p++) {
      const t = p / (nbPannesParPan + 1);
      const yRef = Ht + hf * t + (arH2/2) * cosA;   // extrados au droit de l'axe de la panne
      const zRef = (lg/2) * (1 - t) + (arH2/2) * sinA;
      const eEch = 0.03;                             // epaisseur mini de l'echantignole sous le coin amont
      const yP = yRef + (pnB/2) * tanA + eEch + pnH/2; // la panne repose SUR le dessus de la cale
      pannesInfo.push({ zRef, yRef });
      addPanneDelardee(L + dpLX, pnH, pnB, dpCX, yP, zRef, tanA, 1, delardement, woodMat);   // pan Z+
      addPanneDelardee(L + dpLX, pnH, pnB, dpCX, yP, -zRef, tanA, -1, delardement, woodMat); // pan Z-
    }

setPiece("Echantignole");
    // ===== ECHANTIGNOLES v2 : dessus HORIZONTAL (la sous-face de la panne repose dessus),
    // base sur le rampant, talon vertical a l'aval qui bloque la panne =====
    const addEchantignole = (fx, zRef, yRef, signZ) => {
      const eB2 = arB2;                             // largeur = celle de l arbaletrier
      const eEch2 = 0.03;                           // epaisseur conservee au nu amont
      const tT = 0.05;                              // epaisseur du talon
      const hT = 0.06;                              // hauteur du talon
      const yTop = yRef + (pnB/2) * tanA + eEch2;   // dessus horizontal = sous-face de la panne
      const z1 = zRef - pnB/2;                      // nu AMONT de la panne : la cale s y arrete net
      const z2 = zRef + pnB/2;                      // nu aval de la panne
      const z3 = z2 + tT;                           // arriere du talon
      const yB = yTop - eEch2;                      // pied amont, sur l extrados
      const yD = yB - (z3 - z1) * tanA;             // pied aval, sur l extrados
      const s = signZ;
      // Section dans le plan (z, y) : trapeze + talon. Elle n est PAS convexe, d ou
      // l extrusion (comme la tete du poincon) : l eventail de triangles debordait.
      const cont = [[yTop, z1], [yTop, z2], [yTop + hT, z2], [yTop + hT, z3], [yD, z3], [yB, z1]];
      const shp = new THREE.Shape();
      shp.moveTo(s * cont[0][1], cont[0][0]);
      for (let q = 1; q < cont.length; q++) shp.lineTo(s * cont[q][1], cont[q][0]);
      shp.closePath();
      // 2 mm de plus de chaque cote : a largeur EGALE, les flancs de la cale tombent
      // exactement dans ceux de l arbaletrier, les deux faces se disputent la meme
      // profondeur et la cale apparait decoupee. Le metre et l IFC gardent eB2.
      const eDess = eB2 + 0.004;
      const g = new THREE.ExtrudeGeometry(shp, { depth: eDess, bevelEnabled: false });
      const m = new THREE.Mesh(g, woodMat);
      m.rotation.y = -Math.PI / 2;                  // le contour part sur Z, l extrusion sur X
      m.position.set(fx + eDess / 2, 0, 0);
      m.castShadow = true;
      scene.add(m);
      // Le metre garde la cale nominale, mais l IFC recevait une BOITE centree sur la
      // face du dessus : elle remontait d une demi-hauteur et penetrait dans la panne.
      const yCe = (yD + yTop + hT) / 2, zCe = s * (z1 + z3) / 2;
      let ptsE = cont.map((q) => [q[0] - yCe, s * q[1] - zCe]);
      let aireE = 0;
      for (let q = 0; q < ptsE.length; q++) {
        const u = ptsE[q], w = ptsE[(q + 1) % ptsE.length];
        aireE += u[0] * w[1] - w[0] * u[1];
      }
      if (aireE < 0) ptsE = ptsE.slice().reverse();   // profil IFC : aire positive obligatoire
      logPiece(eB2, (yTop - yD) + hT, pnB + tT, { pos: [fx, yCe, zCe], rot: null, quat: null });
      metre[metre.length - 1].profil = { pts: ptsE, len: eB2, axe: "x" };
    };
    pannesInfo.forEach(({ zRef, yRef }) => {
      fermesDessinees.forEach((fx) => {
        addEchantignole(fx, zRef, yRef, 1);
        addEchantignole(fx, zRef, yRef, -1);
      });
    });

setPiece("Chevron");
    // ===== CHEVRONS : CALEPINAGE PAR TRAVEE, poses SUR les pannes =====
    const ENTRAXE_CHEVRON_MAX = 0.6;
    const dPerpChevron = arH2/2 + (pnH + 0.03 - delardement) * cosA + pnB * sinA + chH/2;
    const chevronXs = [];
    for (let t = 0; t < fermeXs.length - 1; t++) {
      const x0 = fermeXs[t], x1 = fermeXs[t + 1];
      const travee = x1 - x0;
      const nbInter = Math.max(0, Math.ceil(travee / ENTRAXE_CHEVRON_MAX) - 1);
      for (let j = 1; j <= nbInter; j++) {
        chevronXs.push(x0 + (j / (nbInter + 1)) * travee);
      }
    }
    // Chevron = prisme a COUPES VERTICALES : onglet au faitage (z=0, les 2 pans s'emboitent)
    // et coupe d'aplomb a l'egout. Le rampant du pan : y(z) = Ht + hf - |z|*tan(ang).
    const addChevronOnglet = (x, signZ) => {
      const dv = (dPerpChevron - chH/2) / cosA;    // decalage VERTICAL du dessous (perp -> vertical)
      const dvH = chH / cosA;                       // epaisseur verticale du chevron
      const yLigne = (z) => Ht + hf - z * tanA;     // rampant de base (z >= 0)
      let debZ = ((signZ === 1) ? depGa : depDr);   // z positif = gauche, z negatif = droite
      const decsCh = (opts && opts.decoupesDebord) || null;
      if (decsCh) {
        const faceCh = signZ === 1 ? "gouttereau_avant" : "gouttereau_arriere";
        for (const dd of decsCh) { if (dd.face === faceCh && x >= dd.a && x <= dd.b) debZ = 0; }
      }
      const zE = lg/2 + debZ;                       // egout (aplomb du mur + depasse, coupe au droit d'une aile)
      const yB0 = yLigne(0) + dv,  yH0 = yB0 + dvH;   // about faitage (z=0)
      const yBE = yLigne(zE) + dv, yHE = yBE + dvH;   // about egout (z=zE)
      const x1 = x - chB/2, x2 = x + chB/2;
      const s = signZ;
      const pos = [];
      const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
      const A1=[x1,yB0,0], B1=[x1,yH0,0], C1=[x1,yHE,s*zE], D1=[x1,yBE,s*zE];
      const A2=[x2,yB0,0], B2=[x2,yH0,0], C2=[x2,yHE,s*zE], D2=[x2,yBE,s*zE];
      quad(A1,B1,C1,D1); quad(A2,D2,C2,B2);        // 2 joues
      quad(B1,B2,C2,C1);                            // dessus
      quad(A1,D1,D2,A2);                            // dessous
      quad(A1,A2,B2,B1);                            // about faitage (coupe onglet verticale)
      quad(D1,C1,C2,D2);                            // about egout (coupe d'aplomb)
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, woodMat);
      m.castShadow = true;
      scene.add(m);
      // Abouts a l aplomb, comme l arbaletrier : onglet au faitage, coupe d aplomb a l egout.
      const yCc = (yB0 + yHE) / 2, zCc = s * zE / 2;
      logPiece(chB, chH, zE / cosA, { pos: [x, yCc, zCc], rot: [s * ang, 0, 0], quat: null });
      metre[metre.length - 1].profil = { pts: profilTrigo([
        [yB0 - yCc, 0 - zCc], [yH0 - yCc, 0 - zCc],
        [yHE - yCc, s * zE - zCc], [yBE - yCc, s * zE - zCc],
      ]), len: chB, axe: "x" };
    };
    // Chevrons au droit des fermes aussi (poses sur les pannes, au-dessus des arbaletriers)
    fermeXs.forEach((fx) => chevronXs.push(fx));
    // Les queues de panne se calepinent comme le reste du toit : on remplit le debord au
    // MEME entraxe, et le dernier chevron - le chevron de rive - vient au nu du bout de panne.
    // Un debord de 60 cm vaut donc exactement une travee de chevron, d ou le defaut.
    const chevronsDebord = (signe, dp) => {
      if (dp <= 0.05) return;
      const xBout = L/2 + dp - chB/2;                              // axe du chevron de rive
      const zone = xBout - L/2;
      const nb = Math.max(1, Math.ceil(zone / ENTRAXE_CHEVRON_MAX));
      for (let k = 1; k <= nb; k++) chevronXs.push(signe * (L/2 + (k / nb) * zone));
    };
    chevronsDebord(1, dpD);
    chevronsDebord(-1, dpG);
    chevronXs.forEach((x) => {
      addChevronOnglet(x, 1);   // pan Z+
      addChevronOnglet(x, -1);  // pan Z-
    });

    // ===== COUVERTURE : posee sur les chevrons, FAITAGE FERME =====
    // Chaque pan est prolonge de ext = dPerp*tan(ang) le long du rampant pour que
    // les 2 pans decales se rejoignent au plan central (z=0) : plus de fente au faitage.
    const couv = getCouverture(opts && opts.couverture);
    const dPerpCouv = dPerpChevron + chH / 2 + 0.01;
    const ext = dPerpCouv * Math.tan(ang);
    // La depasse d egout se regle PAN PAR PAN : le pan z positif suit la case
    // Arriere, le pan z negatif la case Avant. Hauteur et centre du pan en dependent,
    // ils sont donc calcules dans construirePan et non une fois pour les deux.
    const extBasDe = (sgn) => (((sgn === 1) ? depGa : depDr) / cosA);
    // Avec queue de panne, le chevron de rive vient au nu du bout de panne : la
    // couverture l affleure deja. SANS queue de panne, ce chevron est a cheval sur le
    // nu du mur et il faut encore une demi-largeur pour le coiffer jusqu au bord.
    const sailG = (dpG > 0.001) ? 0 : chB / 2;
    const sailD = (dpD > 0.001) ? 0 : chB / 2;
    const panW = L + dpLX + sailG + sailD;        // la couverture couvre les queues de panne
    const tradRoofMat = makeRoofMaterial(couv, panW, pl + ext + (debord / cosA));
    const cXpan = dpCX + (sailD - sailG) / 2;
    // Pan sur mesure : encoche triangulaire le long des noues au droit d'une aile en penetration
    const construirePan = (signZ) => {
      const faceP = signZ === 1 ? "gouttereau_avant" : "gouttereau_arriere";
      const extBas = extBasDe(signZ);
      const panH = pl + ext + extBas;
      const yR = Ht + hf/2 + dPerpCouv * cosA + (ext/2) * sinA - (extBas/2) * sinA;
      const zR = lg/4 + dPerpCouv * sinA - (ext/2) * cosA + (extBas/2) * cosA;
      const notches = [];
      const decsP = (opts && opts.decoupesDebord) || null;
      if (decsP) { for (const dd of decsP) { if (dd.face === faceP && typeof dd.xApex === "number") notches.push(dd); } }
      const yDeZ = (zz) => panH/2 - ext - zz / cosA;   // z local du batiment (0 = faitage) -> y dans le plan du pan
      const tris = [];
      const rect = (xa, xb) => { if (xb - xa > 0.001) { tris.push([xa, -panH/2, xb, -panH/2, xb, panH/2], [xa, -panH/2, xb, panH/2, xa, panH/2]); } };
      if (notches.length === 0) { rect(-panW/2, panW/2); }
      else {
        notches.sort((u, v) => u.xApex - v.xApex);
        let curseur = -panW/2;
        for (const nt of notches) {
          const xA = nt.xApex - cXpan;
          let xF1 = nt.xApex - nt.zNoue - cXpan;
          let xF2 = nt.xApex + nt.zNoue - cXpan;
          if (xF1 < -panW/2) xF1 = -panW/2;
          if (xF2 > panW/2) xF2 = panW/2;
          let yA = yDeZ(lg/2 - nt.dApex);
          let yF = yDeZ(lg/2 - nt.dPied);
          if (yF < -panH/2) yF = -panH/2;
          if (yA > panH/2) yA = panH/2;
          rect(curseur, xF1);
          // encoche : deux trapezes de part et d'autre de l'apex
          tris.push([xF1, panH/2, xA, yA, xA, panH/2]);
          tris.push([xF1, panH/2, xF1, yF, xA, yA]);
          tris.push([xA, panH/2, xF2, yF, xF2, panH/2]);
          tris.push([xA, panH/2, xA, yA, xF2, yF]);
          // sous les pieds de noue, le pan continue jusqu'a l'egout
          if (yF > -panH/2 + 0.01) {
            tris.push([xF1, -panH/2, xF2, -panH/2, xF2, yF]);
            tris.push([xF1, -panH/2, xF2, yF, xF1, yF]);
          }
          curseur = xF2;
        }
        rect(curseur, panW/2);
      }
      const pos = [], uv = [];
      for (const t of tris) {
        for (let k = 0; k < 3; k++) {
          const px2 = t[k*2], py2 = t[k*2 + 1];
          pos.push(px2, py2, 0);
          uv.push((px2 + panW/2) / panW, (py2 + panH/2) / panH);
        }
      }
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      g2.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
      g2.computeVertexNormals();
      const mP = new THREE.Mesh(g2, tradRoofMat);
      mP.position.set(cXpan, yR, signZ * zR);
      mP.rotation.x = signZ * (ang - Math.PI/2);
      scene.add(mP);
    };
    construirePan(1);
    construirePan(-1);

    // ===== PANNEAUX SOLAIRES (surimposition sur le pan Z+) =====
    if (params.solaire && SOLAIRE_KWC[params.solaire]) {
      const nbPanneaux = SOLAIRE_KWC[params.solaire].nb;
      const panL = 1.95, panW = 1.13, panEp = 0.045;   // panneau 500Wc paysage le long du rampant
      const margeBord = 0.35;                            // marge peripherique sur le pan
      const dPerpSol = dPerpCouv + 0.10;                 // rails ~10cm au-dessus de la couverture
      const panMat = new THREE.MeshStandardMaterial({ color: 0x101a2e, roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide });
      const cadreMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.7 });
      // calepinage : colonnes le long de L (panneau en portrait vu du pan : panW le long de L, panL le long du rampant)
      const nbColMax = Math.floor((L - 2 * margeBord) / (panW + 0.05));
      const nbRangMax = Math.floor((pl - 2 * margeBord) / (panL + 0.05));
      if (nbColMax > 0 && nbRangMax > 0) {
        const nbCol = Math.min(nbColMax, Math.ceil(Math.sqrt(nbPanneaux * (L / pl))));
        const nbRang = Math.ceil(nbPanneaux / nbCol);
        let poses = 0;
        for (let r = 0; r < nbRang && poses < nbPanneaux; r++) {
          for (let c = 0; c < nbCol && poses < nbPanneaux; c++) {
            const nbColCetteRangee = Math.min(nbCol, nbPanneaux - r * nbCol);
            const x = -(nbColCetteRangee - 1) * (panW + 0.05) / 2 + c * (panW + 0.05);
            if (c >= nbColCetteRangee) continue;
            // position le long du rampant : depuis le bas du pan (egout) vers le haut
            const sRamp = margeBord + panL/2 + r * (panL + 0.05);
            if (sRamp + panL/2 > pl - margeBord) continue;
            // conversion rampant -> monde : bas du pan a (Ht, lg/2), direction montante (cos vers +y, -sin vers z=0)
            const yP2 = Ht + sRamp * Math.sin(ang) + dPerpSol * cosA;
            const zP2 = lg/2 - sRamp * Math.cos(ang) + dPerpSol * sinA;
            const pan = new THREE.Mesh(new THREE.BoxGeometry(panW, panEp, panL), panMat);
            pan.position.set(x, yP2, zP2);
            pan.rotation.x = ang;
            pan.castShadow = true;
            scene.add(pan);
            const cadre = new THREE.Mesh(new THREE.BoxGeometry(panW + 0.03, panEp * 0.6, panL + 0.03), cadreMat);
            cadre.position.set(x, yP2 - panEp * 0.35, zP2);
            cadre.rotation.x = ang;
            scene.add(cadre);
            poses++;
          }
        }
      }
    }
  };

  // ============================================================
  // CARPORT (1 pente, pas de murs)
  // ============================================================
  // ============================================================
  // CARPORT 2 PANS (poteaux des deux cotes, faitage au milieu)
  // Reprend l empilement du hangar, qui est deja un abri sur poteaux sans murs.
  // ============================================================
  const drawCarport2Pans = (Ht = HT_SUR_DALLE) => {
    // CARPORT 2 PANS ASYMETRIQUE. Memes assemblages que le 1 pan, mais la ferme n est
    // pas symetrique : le DEUXIEME POTEAU est sous la FAITIERE, pas a l autre egout.
    //   - poteau A a l egout du GRAND pan, tete entaillee qui recoit sa sabliere ;
    //   - arbaletrier du grand pan : du faitage il descend la pente et se coupe sur A ;
    //   - poteau B sous la faitiere, qu il recoit dans son encoche ;
    //   - arbaletrier du petit pan : il part de B et descend la pente jusqu a sa sabliere ;
    //   - entrait MOISE de la panne intermediaire du grand pan jusqu a la sabliere du
    //     petit pan : c est lui qui porte le petit pan en porte-a-faux, en prenant
    //     appui sur le poteau B et en se bridant sous l arbaletrier du grand pan.
    const dp = debordPanne;
    // Pignon decoche = plus de queue de panne de ce cote.
    const dpD = okDeb(0) ? dp : 0, dpG = okDeb(1) ? dp : 0;
    const brutF = (params && params.carport_faitage);
    const pctF = ((brutF === undefined) || (brutF === null) || (brutF === "")) ? 33 : (parseFloat(brutF) || 33);
    const f = Math.min(0.75, Math.max(0.25, pctF / 100));

    const angP = (pente * Math.PI) / 180;
    const cosP = Math.cos(angP), sinP = Math.sin(angP), tanP = Math.tan(angP);
    const zFait = -lg / 2 + f * lg;
    const lgAvant = f * lg, lgArriere = (1 - f) * lg;
    const grandArr = (lgArriere >= lgAvant);
    const sG = grandArr ? 1 : -1;                          // cote du GRAND pan
    const lgG = Math.max(lgAvant, lgArriere);              // portee horizontale du grand pan
    const lgP = Math.min(lgAvant, lgArriere);              // du petit pan
    const plG = lgG / cosP, plP = lgP / cosP;
    const yFait = Ht + lgG * tanP;                         // le grand pan pose son egout a Ht
    const yEgG = Ht;
    const yEgP = yFait - lgP * tanP;                       // l egout du petit pan est plus haut

    const [potB] = sec("Poteau", 0.25, 0.25);
    const [arB, arH] = sec("Arbaletrier", 0.20, 0.28);
    const [enB, enH] = sec("Entrait", 0.10, 0.28);         // enB = UNE joue de la moise
    const [chB, chH] = sec("Chevron", 0.12, 0.20);
    const [liB, liH] = sec("Lien", 0.20, 0.20);
    const [pw, ph] = sec("Panne", 0.18, 0.28);
    const eEch = 0.03;

    const zEgG = sG * lg / 2, zEgP = -sG * lg / 2;         // les deux egouts
    const yG = (z) => yEgG + sG * (zEgG - z) * tanP;       // sous-face d arbaletrier, grand pan
    const yP = (z) => yEgP - sG * (zEgP - z) * tanP;       // petit pan
    const dAxeArb = (arH / 2) / cosP;
    const dPerp = arH / 2 + (ph + eEch - delardement) * cosP + pw * sinP + chH / 2;
    const LEVEE = dAxeArb + dPerp / cosP;
    const LEVEE_DESSUS = LEVEE + (chH / 2) / cosP;
    const yDesG = (z) => yG(z) + arH / cosP;               // plan d assise des pannes
    const yDesP = (z) => yP(z) + arH / cosP;
    const yPanG = (z) => yDesG(z) + (pw / 2) * tanP + eEch + ph / 2;
    const yPanP = (z) => yDesP(z) + (pw / 2) * tanP + eEch + ph / 2;

    // Faitiere : son dessus delarde touche le plan des chevrons au faitage.
    const yDessusFait = yFait + LEVEE - (chH / 2) / cosP;
    const yPfait = yDessusFait - ph / 2 + delardement - (pw / 2) * tanP;
    const ySousFait = yPfait - ph / 2;
    const yJoueFait = yPfait + ph / 2 - delardement;       // les joues s arretent au ras des aretes

    // Une ferme tous les 5 m au plus (Mathis, 18/11) : 10 m de long = 3 fermes.
    const porteeP2 = L / Math.max(1, Math.ceil(L / 5));
    // Au moins une panne intermediaire sur le grand pan : c est a son nu que s arrete
    // l entrait moise (Mathis, 18/11). Sans elle, il s arretait en plein arbaletrier.
    const nbIntG = Math.max(1, nbPannesEC5(plG, porteeP2));
    const nbIntP = nbPannesEC5(plP, porteeP2);
    const pasRG = plG / (nbIntG + 1), pasRP = plP / (nbIntP + 1);
    declarePortee("Chevron", Math.max(pasRG, pasRP), getCouverture(opts && opts.couverture).espChevron);
    declarePortee("Panne", 0, Math.max(pasRG, pasRP));
    declarePortee("Panne faitiere", 0, (pasRG + pasRP) / 2);
    declarePortee("Sabliere", 0, Math.max(pasRG, pasRP) / 2 + Math.max(depGa, depDr, 0.10) / cosP);
    const pasG = lgG / (nbIntG + 1), pasP = lgP / (nbIntP + 1);

    // L entrait est horizontal, son dessus a la sous-face de la sabliere du petit pan.
    const yEntraitHaut = yPanP(zEgP) - ph / 2;
    const yEntraitBas = yEntraitHaut - enH;
    // Cote grand pan il s arrete sous la panne intermediaire la plus proche de ce niveau.
    // On part d une VRAIE panne : le milieu du pan pouvait gagner sans en porter aucune.
    let zEntG = zEgG - sG * pasG;
    for (let i = 1; i <= nbIntG; i++) {
      const z = zEgG - sG * i * pasG;
      if (Math.abs(yG(z) - yEntraitHaut) < Math.abs(yG(zEntG) - yEntraitHaut)) zEntG = z;
    }
    zEntG = zEntG + sG * pw / 2;                          // jusqu au nu exterieur de la panne
    const zEntP = zEgP - sG * pw / 2;                      // jusqu au nu exterieur de la sabliere
    // Les joues serrent l arbaletrier du grand pan et les liens : elles se calent sur eux
    // et s ENTAILLENT de 25 mm dans le poteau B, plus large (Mathis, 04/12 : calees contre
    // le poteau, elles ne touchaient plus l arbaletrier et le lien du petit pan ne butait
    // plus sous la moise).
    const largeurMoise = liB;
    const xMoise = largeurMoise / 2 + enB / 2;

    drawDalleBeton(L, lg, 0.3);

    setPiece("Poteau");
    const nbInt = Math.max(1, Math.ceil(L / 5));
    const xs = [];
    for (let i = 0; i <= nbInt; i++) xs.push(-L / 2 + (i / nbInt) * L);
    // Poteau A : meme tete que sur le 1 pan, encoche de sabliere plus logement d about.
    const contPoteauA = () => {
      const zi = zEgG + sG * potB / 2;      // face exterieure
      const zo = zEgG - sG * potB / 2;      // face interieure, cote arbaletrier
      const zc1 = zEgG + sG * pw / 2;
      const zc2 = zEgG - sG * pw / 2;
      const ySeat = yPanG(zEgG) - ph / 2;
      const yJoue = yPanG(zEgG) + ph / 2;
      const pts = [
        [zi, Y0_DALLE], [zo, Y0_DALLE],
        [zo, yG(zo)], [zc2, yG(zc2)],
        [zc2, ySeat], [zc1, ySeat],
        [zc1, yJoue], [zi, yJoue],
      ];
      return (sG > 0) ? pts.slice().reverse() : pts;
    };
    const hPotA = yPanG(zEgG) + ph / 2 - Y0_DALLE;
    xs.forEach((x) => { addProfilZY(x, potB, contPoteauA(), hPotA, potB, "Poteau"); });
    // Poteau B : il monte de la dalle jusqu au dessus de la faitiere, qu il encoche.
    xs.forEach((x) => { addPoinconEncoche(x, potB, potB, Y0_DALLE, yJoueFait, pw, ph - delardement, zFait); });

    setPiece("Arbaletrier");
    // Grand pan : du nu du poteau B jusque dans le logement du poteau A, coupes d aplomb.
    const zG1 = zFait + sG * potB / 2, zG2 = zEgG - sG * pw / 2;
    const contArbG = [
      [zG1, yG(zG1)], [zG2, yG(zG2)], [zG2, yDesG(zG2)], [zG1, yDesG(zG1)],
    ];
    // Petit pan : du nu du poteau B jusqu au nu exterieur de sa sabliere.
    const zP1 = zFait - sG * potB / 2, zP2 = zEgP - sG * pw / 2;
    const contArbP = [
      [zP1, yP(zP1)], [zP2, yP(zP2)], [zP2, yDesP(zP2)], [zP1, yDesP(zP1)],
    ];
    xs.forEach((x) => {
      addProfilZY(x, arB, contArbG, Math.abs(zG2 - zG1) / cosP, arH, "Arbaletrier");
      addProfilZY(x, arB, contArbP, Math.abs(zP2 - zP1) / cosP, arH, "Arbaletrier");
    });

    setPiece("Lien");
    const dPied = Math.min(0.6, Math.max(0.3, Ht * 0.25));
    xs.forEach((x) => {
      // Sous le poteau A : triangle poteau / arbaletrier du grand pan.
      const zTa = zEgG - sG * 0.35 * lgG;
      addLienCoupe(x, liB, zEgG - sG * potB / 2, yG(zEgG) - 0.75, zTa, yG(zTa), liH, -sG * tanP, "Lien");
      // Sous le poteau B : il reprend le grand pan et se fait serrer par la moise.
      const zTb = zFait + sG * 0.45 * lgG;
      const zPiedB = zFait + sG * potB / 2, yPiedB = yEntraitBas - dPied;
      if (yG(zTb) > yPiedB + 0.30) {
        addLienCoupe(x, liB, zPiedB, yPiedB, zTb, yG(zTb), liH, -sG * tanP, "Lien");
      } else {
        // Faitage decale vers un bord : a 45 % du grand pan, l arbaletrier passe a peine
        // au-dessus du pied, voire dessous (8x6 a 45 deg, faitage 25 % : le lien descendait
        // et finissait 1,61 m sous l arbaletrier, 06/12). Meme regle que le lien du petit
        // pan : il monte a 45 degres et porte a plat sous l arbaletrier.
        const dB = (yG(zPiedB) - yPiedB) / (1 + tanP);
        const zTb45 = zPiedB + sG * dB;
        addLienCoupe(x, liB, zPiedB, yPiedB, zTb45, yG(zTb45), liH, -sG * tanP, "Lien");
      }
      // Et un second DE L AUTRE COTE du meme poteau : il epaule le porte-a-faux du petit pan.
      // Il traverse la moise, qui le serre au passage, et porte a plat SOUS L ARBALETRIER
      // du petit pan (Mathis, 04/12 : il butait sous la moise). Tete a environ 45 degres,
      // coupee parallele au rampant. Pres de l egout, l arbaletrier du petit pan passe entre
      // les joues comme le lien : la tete peut s y appuyer a la hauteur de la moise.
      // Sans la place (petit pan minuscule), il garde son appui sous la moise.
      const zPiedC = zFait - sG * potB / 2, yPiedC = yEntraitBas - dPied;
      const dC = Math.min((yP(zPiedC) - yPiedC) / (1 + tanP), Math.abs(zP2 - zPiedC) - pw);
      const zTc = zPiedC - sG * dC;
      if ((dC > 0.15) && (yP(zTc) > yPiedC + 0.30)) {
        addLienCoupe(x, liB, zPiedC, yPiedC, zTc, yP(zTc), liH, sG * tanP, "Lien");
      } else {
        addLienCoupe(x, liB, zPiedC, yPiedC, zFait - sG * (dPied + potB / 2), yEntraitBas, liH, 0, "Lien");
      }
    });

    setPiece("Entrait");
    // La moise : deux joues de la panne intermediaire du grand pan jusqu a la sabliere
    // du petit pan. Elles serrent au passage l arbaletrier du grand pan, le lien, le
    // poteau B et l arbaletrier du petit pan, et portent la sabliere a leur bout.
    const lgEnt = Math.abs(zEntG - zEntP);
    const zEntC = (zEntG + zEntP) / 2;
    xs.forEach((x) => {
      [-1, 1].forEach((cote) => {
        addBox(enB, enH, lgEnt, x + cote * xMoise, yEntraitHaut - enH / 2, zEntC, woodMat);
      });
    });

    // CONTREVENTEMENT EN LONG : un lien par poteau d angle (Mathis, 18/11). Poteau
    // d egout du grand pan : tete sous sa sabliere, pas de moise a cet endroit. Poteau
    // sous la faitiere : tete sous la faitiere, la moise le serre.
    setPiece("Lien");
    const epLc2 = Math.min(liB, potB, pw);
    [xs[0], xs[xs.length - 1]].forEach((x) => {
      addLienContrevent(x, zEgG, yPanG(zEgG) - ph / 2, null, null, potB, largeurMoise, liH, enB, epLc2);
      addLienContrevent(x, zFait, ySousFait, yEntraitHaut, yEntraitBas, potB, largeurMoise, liH, enB, epLc2);
    });

    // PANNES : sabliere du grand pan dans l encoche du poteau A, sabliere du petit pan
    // posee sur la moise, intermediaires sur les arbaletriers, faitiere sur le poteau B.
    const niv = [];
    niv.push({ z: zEgG, yRef: yDesG(zEgG), yP: yPanG(zEgG), nom: "Sabliere", sg: sG, bout: true });
    for (let i = 1; i <= nbIntG; i++) {
      const z = zEgG - sG * i * pasG;
      niv.push({ z: z, yRef: yDesG(z), yP: yPanG(z), nom: "Panne", sg: sG, bout: false });
    }
    niv.push({ z: zEgP, yRef: yDesP(zEgP), yP: yPanP(zEgP), nom: "Sabliere", sg: -sG, bout: true });
    for (let i = 1; i <= nbIntP; i++) {
      const z = zEgP + sG * i * pasP;
      niv.push({ z: z, yRef: yDesP(z), yP: yPanP(z), nom: "Panne", sg: -sG, bout: false });
    }
    niv.forEach((n) => {
      setPiece(n.nom);
      addPanneDelardee(L + dpG + dpD, ph, pw, (dpD - dpG) / 2, n.yP, n.z, tanP, n.sg, delardement, woodMat, n.nom);
    });
    setPiece("Panne faitiere");
    addPanneDelardee(L + dpG + dpD, ph, pw, (dpD - dpG) / 2, yPfait, zFait, tanP, 0, delardement, woodMat, "Panne faitiere");
    console.log("[DEVIA] Carport 2 pans asymetrique : faitage a " + Math.round(f * 100) +
      " pour cent, egouts a " + yEgG.toFixed(2) + " (grand pan) et " + yEgP.toFixed(2) +
      " m, faitage a " + yFait.toFixed(2) + " m, entrait de z=" + zEntG.toFixed(2) + " a z=" + zEntP.toFixed(2));

    setPiece("Echantignole");
    niv.filter((n) => (n.bout === false)).forEach((n) => {
      xs.forEach((x) => { addEchantignoleGen(x, n.sg * n.z, n.yRef, n.sg, arB, pw, tanP, eEch); });
    });

    setPiece("Chevron");
    const espM = getCouverture(opts && opts.couverture).espChevron;
    const nbCh = Math.max(2, Math.floor((L + dpG + dpD) / espM));
    // Coupe d aplomb a l egout, COUPE D ONGLET au faitage : les deux pans ont la meme
    // pente, la bissectrice est donc verticale et une coupe d aplomb en z = zFait fait
    // un onglet parfait. La depasse de toiture saisie s ajoute a chaque egout.
    // Le grand pan est du cote sG : c est l arriere quand sG vaut 1, l avant sinon.
    const extG = Math.max(0.10, (sG > 0) ? depGa : depDr);
    const extP = Math.max(0.10, (sG > 0) ? depDr : depGa);
    const sousG = (z) => yG(z) + LEVEE - (chH / 2) / cosP;
    const dessG = (z) => yG(z) + LEVEE + (chH / 2) / cosP;
    const sousPt = (z) => yP(z) + LEVEE - (chH / 2) / cosP;
    const dessPt = (z) => yP(z) + LEVEE + (chH / 2) / cosP;
    const zChG = zEgG + sG * extG, zChP = zEgP - sG * extP;
    const contChG = [[zChG, sousG(zChG)], [zFait, sousG(zFait)], [zFait, dessG(zFait)], [zChG, dessG(zChG)]];
    const contChP = [[zChP, sousPt(zChP)], [zFait, sousPt(zFait)], [zFait, dessPt(zFait)], [zChP, dessPt(zChP)]];
    const lgChG = Math.abs(zFait - zChG) / cosP, lgChP = Math.abs(zFait - zChP) / cosP;
    for (let i = 0; i <= nbCh; i++) {
      const x = -L / 2 - dpG + (i / nbCh) * (L + dpG + dpD);
      addProfilZY(x, chB, contChG, lgChG, chH, "Chevron");
      addProfilZY(x, chB, contChP, lgChP, chH, "Chevron");
    }

    setPiece("Liteau");
    // ===== LITEAUX : il n y en avait aucun =====
    // Ni a l ecran ni au devis : la couverture etait juste remontee de 30 mm au dessus
    // des chevrons. Section du NF DTU 40.21 d apres l ecartement des chevrons. Le
    // premier rang est au nu de l egout, le dernier s arrete au faitage, de chaque pan.
    const secLit2 = (espM <= 0.45) ? [0.027, 0.040]
      : ((espM <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLit2 = secLit2[0], lgLit2 = secLit2[1];
    const espLit2 = getCouverture(opts && opts.couverture).espLiteau;
    const lgLitX2 = L + dpG + dpD + chB, cxLit2 = (dpD - dpG) / 2;
    // zEg = egout du pan, sens = vers ou l on monte, dess = dessus des chevrons du pan.
    const poseLitPan = (zEg, sens, dess) => {
      const zA = zEg + sens * lgLit2 / 2, zB = zFait - sens * lgLit2 / 2;
      const nb = Math.max(1, Math.ceil(Math.abs(zB - zA) / Math.max(0.05, espLit2 * cosP)));
      for (let i = 0; i <= nb; i++) {
        const z = zA + (i / nb) * (zB - zA);
        addBox(lgLitX2, epLit2, lgLit2, cxLit2, dess(z) + epLit2 / 2, z, woodMat);
      }
    };
    poseLitPan(zChG, -sG, dessG);
    poseLitPan(zChP, sG, dessPt);

    // ===== COUVERTURE : deux pans, jusqu au bord exterieur du chevron de rive =====
    const couvC = getCouverture(opts && opts.couverture);
    const matC = makeRoofMaterial(couvC, L, Math.max(plG, plP));
    // Posee SUR les liteaux : leur epaisseur, plus la demi-largeur fois la pente, car
    // un liteau pose a plat remonte de son arete aval quand la pente augmente.
    const epLiteau = epLit2 + (lgLit2 / 2) * tanP + 0.008;
    const debEgG = extG + SAILLIE_COUV, debEgP = extP + SAILLIE_COUV;
    const xA = -L / 2 - dpG - chB / 2 - SAILLIE_COUV, xB = L / 2 + dpD + chB / 2 + SAILLIE_COUV;
    const yFaitT = yFait + LEVEE_DESSUS + epLiteau;
    const bords = [
      [zEgG + sG * debEgG, yEgG + LEVEE_DESSUS + epLiteau - debEgG * tanP],
      [zEgP - sG * debEgP, yEgP + LEVEE_DESSUS + epLiteau - debEgP * tanP],
    ];
    bords.forEach((eg) => {
      const som = [
        xA, eg[1], eg[0],  xB, eg[1], eg[0],  xB, yFaitT, zFait,
        xA, eg[1], eg[0],  xB, yFaitT, zFait,  xA, yFaitT, zFait,
      ];
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(som), 3));
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(som)), 2));
      g.computeVertexNormals();
      scene.add(new THREE.Mesh(g, matC));
    });
  };

  // ============================================================
  // CARPORT 4 PANS (pavillon sur poteaux, croupe aux deux bouts)
  // ============================================================
  const drawCarport4Pans = (Ht = HT_SUR_DALLE) => {
    // CARPORT 4 PANS SUR POTEAUX, monte comme une vraie ferme :
    //   poteaux -> sablieres dans leur encoche -> entrait moise colle dessous ->
    //   deux arbaletriers -> poincon qui remonte de l entrait et porte la faitiere ->
    //   deux liens sur le poincon -> pannes intermediaires sur les arbaletriers.
    // Jusque la c est une ferme 2 pans. Les deux CROUPES viennent ensuite, et elles
    // ne sont pas egales : le recul du faitage est plus court a l avant (petit pan)
    // qu a l arriere (grand pan).
    const dp = debordPanne;
    // Pignon decoche = plus de queue de panne de ce cote.
    const dpD = okDeb(0) ? dp : 0, dpG = okDeb(1) ? dp : 0;
    const angC = (pente * Math.PI) / 180;
    const cosC = Math.cos(angC), sinC = Math.sin(angC), tanC = Math.tan(angC);
    const hf = (lg / 2) * tanC;
    const yApex = Ht + hf;
    const plC = (lg / 2) / cosC;

    const [potB] = sec("Poteau", 0.25, 0.25);
    const [arB, arH] = sec("Arbaletrier", 0.20, 0.28);
    const [enB, enH] = sec("Entrait", 0.10, 0.28);        // enB = UNE joue de la moise
    const [chB, chH] = sec("Chevron", 0.12, 0.20);
    const [liB, liH] = sec("Lien", 0.20, 0.20);
    const [poB, poH] = sec("Poincon", 0.22, 0.22);
    const [pw, ph] = sec("Panne", 0.18, 0.28);
    const eEch = 0.03, EMBREV = 0.04;

    // Croupe standard = recul egal a la demi-largeur, soit l aretier a 45 degres.
    // Le champ ne joue que sur celle de devant, en pour cent de ce standard.
    const brutC = (params && params.carport_croupe);
    // 100 par defaut : les deux croupes egales, le sommet au milieu (Mathis, 15/11).
    const pctC = ((brutC === undefined) || (brutC === null) || (brutC === "")) ? 100 : (parseFloat(brutC) || 100);
    const kAv = Math.min(1.2, Math.max(0.3, pctC / 100));
    const reculAr = Math.min(lg / 2, (L - 0.8) / 2);
    const reculAv = Math.min((lg / 2) * kAv, (L - 0.8) - reculAr);
    const xG = -L / 2 + reculAv, xD = L / 2 - reculAr;
    const Lf = xD - xG;

    const yL = (z) => Ht + (lg / 2 - Math.abs(z)) * tanC;  // sous-face d arbaletrier
    const dAxe = (arH / 2) / cosC;
    const dPerp = arH / 2 + (ph + eEch - delardement) * cosC + pw * sinC + chH / 2;
    const LEVEE = dAxe + dPerp / cosC;
    const LEVEE_DESSUS = LEVEE + (chH / 2) / cosC;
    const yDes = (z) => yL(z) + arH / cosC;
    const yPan = (z) => yDes(z) + (pw / 2) * tanC + eEch + ph / 2;
    const yDessusFait = yApex + LEVEE - (chH / 2) / cosC;
    const yPfait = yDessusFait - ph / 2 + delardement - (pw / 2) * tanC;
    const ySousFait = yPfait - ph / 2;
    const yTetePoincon = ySousFait + EMBREV;

    const nbInter = nbPannesEC5(plC, L / Math.max(2, Math.ceil(L / 4)));
    const pasR4 = plC / (nbInter + 1);
    ["Chevron", "Empannon", "Empannon de croupe"].forEach((nomCh) => {
      declarePortee(nomCh, pasR4, getCouverture(opts && opts.couverture).espChevron);
    });
    declarePortee("Panne", 0, pasR4);
    declarePortee("Panne faitiere", 0, pasR4);
    declarePortee("Sabliere", 0, pasR4 / 2 + Math.max(0.10, debord) / cosC);
    const pas = (lg / 2) / (nbInter + 1);
    const yEntraitHaut = yL(lg / 2 - 0.5 * pas);
    const yEntraitBas = yEntraitHaut - enH;
    const xMoise = liB / 2 + enB / 2;
    // ===== LES QUATRE EGOUTS ET LES DEUX CROUPES =====
    // AVANT : une depasse par cote, prise case par case. Or les croupes n ont pas la
    // pente des grands pans (70 pour cent de recul devant par defaut) : 30 cm de depasse
    // partout faisaient descendre l egout de croupe plus bas que celui des grands pans.
    // La gouttiere faisait une marche dans chaque angle, et l aretier ne tombait plus
    // dans l angle d egout.
    // MAINTENANT, comme le 4 pans maconne : un toit en croupe n a pas de pignon, ses
    // quatre cotes sont des egouts. La depasse saisie vaut pour les grands pans, celle
    // des croupes s en deduit pour que l egout reste DE NIVEAU tout autour.
    // Les PLANS sont definis par le DESSUS des chevrons, qui passent tous a la meme
    // hauteur au droit des axes de poteaux : les aretiers tombent donc exactement dans
    // les angles, en plan comme en hauteur.
    const extZ4c = Math.max(0.10, pw / 2 + 0.03, debord);
    const zEg4c = lg / 2 + extZ4c;
    const H_T4 = Ht + LEVEE_DESSUS;                       // dessus des chevrons au droit des axes
    const croupe4c = (sC) => {
      const recul = (sC > 0) ? reculAr : reculAv;
      const kH = recul / (lg / 2);                         // avance en x de l aretier par metre en z
      const tanCr = tanC / Math.max(0.05, kH);
      const cosCr = 1 / Math.sqrt(1 + tanCr * tanCr);
      const extX = kH * extZ4c;
      return {
        s: sC, recul: recul, kH: kH, tanCr: tanCr, cosCr: cosCr, extX: extX,
        xF: (sC > 0) ? xD : xG,                            // bout de faitage de ce cote
        xEgA: L / 2 + extX,                                // egout de croupe, en distance au centre
        // Un chevron plus pentu est plus haut a la verticale : sa sous-face descend
        // d autant sous le meme dessus. C est cet ecart qui decale l aretier des sous-faces.
        eps: chH / cosCr - chH / cosC,
      };
    };
    const crAv = croupe4c(-1), crAr = croupe4c(1);
    const cr4 = (sC) => ((sC > 0) ? crAr : crAv);
    const T_gp = (z) => H_T4 + (lg / 2 - Math.abs(z)) * tanC;               // dessus chevrons, grand pan
    const U_gp = (z) => T_gp(z) - chH / cosC;                               // sous-face
    const T_cr = (c, x) => H_T4 + (L / 2 - c.s * x) * c.tanCr;              // dessus, croupe
    const U_cr = (c, x) => T_cr(c, x) - chH / c.cosCr;
    // Aretier en plan, au niveau des DESSUS (couverture, liteaux, aretier)...
    const xHipT = (c, z) => c.xF + c.s * c.kH * Math.abs(z);
    const zHipT = (c, x) => Math.max(0, c.s * (x - c.xF)) / c.kH;
    // ... et au niveau des SOUS-FACES (la ou se rejoignent les pannes).
    const xHipU = (c, z) => c.xF + c.s * (c.kH * Math.abs(z) - c.eps / c.tanCr);
    const zHipU = (c, x) => Math.max(0, c.s * (x - c.xF) + c.eps / c.tanCr) / c.kH;
    // Delardement effectif : meme bornage que sectionDelardee.
    const delEff = (tanP) => ((delardement < 0.0005 || delardement / Math.max(tanP, 0.0001) < 0.0005)
      ? 0 : Math.min(delardement, ph * 0.6));

    drawDalleBeton(L, lg, 0.3);

    setPiece("Poteau");
    // QUATRE poteaux, un par angle, et rien entre les deux : un poteau au milieu d un
    // long cote couperait l entree en deux et generait la seconde voiture. La ceinture
    // de sablieres franchit donc toute la longueur, et les fermes se posent dessus.
    const xs = [-L / 2, L / 2];
    const contPoteau = (z0, sInt) => {
      const zi = z0 - sInt * potB / 2, zo = z0 + sInt * potB / 2;
      const zc1 = z0 - sInt * pw / 2, zc2 = z0 + sInt * pw / 2;
      const ySeat = yPan(z0) - ph / 2, yJoue = yPan(z0) + ph / 2;
      const pts = [
        [zi, Y0_DALLE], [zo, Y0_DALLE], [zo, yL(zo)], [zc2, yL(zc2)],
        [zc2, ySeat], [zc1, ySeat], [zc1, yJoue], [zi, yJoue],
      ];
      return (sInt > 0) ? pts : pts.slice().reverse();
    };
    const hPot = yPan(lg / 2) + ph / 2 - Y0_DALLE;
    xs.forEach((x) => {
      addProfilZY(x, potB, contPoteau(-lg / 2, 1), hPot, potB, "Poteau");
      addProfilZY(x, potB, contPoteau(lg / 2, -1), hPot, potB, "Poteau");
    });

    setPiece("Sabliere");
    // Ceinture sur les quatre cotes : un pavillon pousse dans les deux directions.
    // AVANT : les deux sablieres de croupe etaient des boites a dessus plat, arretees
    // a une largeur de panne des angles. Les empannons de croupe les traversaient
    // (le dessus plat depassait leur plan), et rien ne fermait les angles.
    // MAINTENANT : un cadre coupe a l onglet sur les quatre poteaux d angle, comme les
    // sablieres du 4 pans maconne. Chaque cote est delarde a la pente de SON pan ; la
    // croupe, plus raide, est delardee plus profond pour garder la meme hauteur de
    // piece et des onglets qui se rejoignent.
    addPanneDelardee(L, ph, pw, 0, yPan(lg / 2), lg / 2, tanC, 1, delardement, woodMat, "Sabliere", -1, 1);
    addPanneDelardee(L, ph, pw, 0, yPan(-lg / 2), -lg / 2, tanC, -1, delardement, woodMat, "Sabliere", 1, -1);
    [crAv, crAr].forEach((c) => {
      const uAxe = U_cr(c, c.s * L / 2);                 // sous-face des chevrons au droit de l axe
      let dCr = yPan(lg / 2) + ph / 2 + (pw / 2) * c.tanCr - uAxe;
      dCr = Math.max(0, Math.min(dCr, ph * 0.6));
      if (dCr / Math.max(c.tanCr, 0.0001) < 0.0005) dCr = 0;
      const ySC = uAxe - ph / 2 + dCr - (pw / 2) * c.tanCr;
      addPanneDelardeeZ(lg, ph, pw, c.s * L / 2, ySC, 0, c.tanCr, c.s, dCr, woodMat, "Sabliere", -c.s, c.s);
    });

    // ===== LES DEUX FERMES, aux deux bouts du faitage =====
    const fermeXs = [xG, xD];
    fermeXs.forEach((x) => {
      setPiece("Entrait");
      [-1, 1].forEach((cote) => {
        addBox(enB, enH, lg, x + cote * xMoise, yEntraitHaut - enH / 2, 0, woodMat);
      });
      setPiece("Arbaletrier");
      [1, -1].forEach((sz) => {
        const z1 = sz * (lg / 2 - pw / 2), z2 = sz * poH / 2;
        const cont = [[z1, yL(z1)], [z2, yL(z2)], [z2, yDes(z2)], [z1, yDes(z1)]];
        addProfilZY(x, arB, cont, Math.abs(z1 - z2) / cosC, arH, "Arbaletrier");
      });
      setPiece("Poincon");
      addPoinconEncoche(x, poB, poH, yEntraitHaut, yTetePoincon, pw, EMBREV);
      setPiece("Lien");
      [1, -1].forEach((sz) => {
        const zT = sz * 0.45 * (lg / 2);
        addLienCoupe(x, liB, sz * poH / 2, yEntraitHaut + 0.12, zT, yL(zT), liH, -sz * tanC, "Lien");
      });
    });

    setPiece("Panne faitiere");
    // Une croupe plus raide que les grands pans a ses chevrons plus hauts a la verticale :
    // au bout du faitage leur sous-face passe sous le dessus de la faitiere. Elle s arrete
    // donc la ou les sous-faces se croisent, sans quitter l encoche du poincon.
    const xFait1 = Math.min(xHipU(crAv, 0), xG + poB / 2 - 0.03);
    const xFait2 = Math.max(xHipU(crAr, 0), xD - poB / 2 + 0.03);
    addPanneDelardee(xFait2 - xFait1, ph, pw, (xFait1 + xFait2) / 2, yPfait, 0, tanC, 0, delardement, woodMat, "Panne faitiere");

    setPiece("Panne");
    // Elles s arretent sur les aretiers : leur longueur depend de la hauteur atteinte.
    // AVANT : abouts d equerre, et les pannes de croupe etaient des boites a dessus
    // plat de la meme hauteur que celles des grands pans, alors que la croupe a sa
    // propre pente. Elles se croisaient dans les angles et traversaient les empannons.
    // MAINTENANT, meme ceinture que le 4 pans maconne : chaque panne s arrete sur la
    // ligne d aretier coupee en biais, celle de croupe est delardee a la pente de la
    // croupe, et les deux se rejoignent face contre face.
    const niv4 = [];
    for (let i = 1; i <= nbInter; i++) {
      const t = i / (nbInter + 1);
      const z = (lg / 2) * (1 - t);
      niv4.push({ z: z, t: t, yRef: yDes(z), yP: yPan(z), x1: xHipU(crAv, z), x2: xHipU(crAr, z) });
    }
    niv4.forEach((n) => {
      addPanneDelardee(n.x2 - n.x1, ph, pw, (n.x1 + n.x2) / 2, n.yP, n.z, tanC, 1, delardement, woodMat, "Panne",
        -crAv.kH, crAr.kH);
      addPanneDelardee(n.x2 - n.x1, ph, pw, (n.x1 + n.x2) / 2, n.yP, -n.z, tanC, -1, delardement, woodMat, "Panne",
        crAv.kH, -crAr.kH);
      [crAv, crAr].forEach((c) => {
        const xP = c.s * (L / 2 - c.recul * n.t);
        const lenC = 2 * zHipU(c, xP);
        if (lenC < 0.4) return;
        const dC = delEff(c.tanCr);
        const yPC = U_cr(c, xP) + dC - ph / 2 - (pw / 2) * c.tanCr;
        addPanneDelardeeZ(lenC, ph, pw, xP, yPC, 0, c.tanCr, c.s, delardement, woodMat, "Panne",
          -c.s / c.kH, c.s / c.kH);
      });
    });

    setPiece("Echantignole");
    niv4.forEach((n) => {
      fermeXs.forEach((x) => {
        addEchantignoleGen(x, n.z, n.yRef, 1, arB, pw, tanC, eEch);
        addEchantignoleGen(x, n.z, n.yRef, -1, arB, pw, tanC, eEch);
      });
    });

    // ============================================================
    // TOIT : REPRIS SUR LE 4 PANS MACONNE
    // ============================================================
    // AVANT : aretiers et empannons en addBeam, donc CARRES (240 x 240 et 180 x 180
    // la ou le chevron fait 120 x 200), descendus au jugé ; empannons de grand pan et
    // de croupe repartis chacun sur sa grille, qui ne se rencontraient pas sur
    // l aretier ; pas un liteau, la couverture posee 30 mm au dessus des chevrons.
    setPiece("Aretier");
    const [arrB4, arrH4] = sec("Aretier", 0.14, 0.24);
    // Vecteurs en plan d un aretier, du coin d egout vers le bout de faitage, et sa
    // normale tournee vers la croupe.
    const hip4 = (c, sz) => {
      const dx = c.xF - c.s * c.xEgA, dz = -sz * zEg4c;
      const d = Math.max(0.001, Math.sqrt(dx * dx + dz * dz));
      let nx = dz / d, nz = -dx / d;
      if (nx * c.s < 0) { nx = -nx; nz = -nz; }
      return { x0: c.s * c.xEgA, z0: sz * zEg4c, ex: dx / d, ez: dz / d, d: d, nx: nx, nz: nz };
    };
    // Pied coupe d aplomb, perpendiculairement a l aretier, recule juste assez pour
    // que ses deux angles restent dans l emprise du toit.
    const planPiedAret4 = (c, sz) => {
      const h = hip4(c, sz);
      const rec = Math.min(0.4, (arrB4 / 2) * Math.max(
        Math.abs(h.ez) / Math.max(0.05, Math.abs(h.ex)),
        Math.abs(h.ex) / Math.max(0.05, Math.abs(h.ez))));
      return { n: new THREE.Vector3(h.ex, 0, h.ez), q: new THREE.Vector3(h.x0 + h.ex * rec, 0, h.z0 + h.ez * rec) };
    };
    // Les deux FACES de l aretier : c est contre elles que meurent les empannons.
    const faceAret4 = (c, sz, versCroupe) => {
      const h = hip4(c, sz);
      const k = (versCroupe ? 1 : -1) * arrB4 / 2;
      return { n: new THREE.Vector3(h.nx, 0, h.nz), q: new THREE.Vector3(h.x0 + h.nx * k, 0, h.z0 + h.nz * k) };
    };
    [crAv, crAr].forEach((c) => {
      [1, -1].forEach((sz) => {
        const h = hip4(c, sz);
        const montee = zEg4c * tanC;
        const cosA = h.d / Math.sqrt(h.d * h.d + montee * montee);
        // Ses deux aretes hautes ne doivent sortir d aucun des deux pans qu il separe.
        const retrait = (arrB4 / 2) * Math.max(Math.abs(h.nz) * tanC, Math.abs(h.nx) * c.tanCr) + 0.006;
        const off = (arrH4 / 2) / cosA + retrait;
        addBeamRectCoupe(h.x0, T_gp(zEg4c) - off, h.z0, c.xF, T_gp(0) - off, 0, arrB4, arrH4,
          planPiedAret4(c, sz), undefined, "Aretier");
      });
    });

    const couv4 = getCouverture(opts && opts.couverture);
    const esp4 = couv4.espChevron;
    setPiece("Chevron");
    // Coupe d aplomb a l egout, coupe d aplomb au faitage : les deux versants se
    // rencontrent face contre face sur la faitiere.
    const nbCh4 = Math.max(2, Math.floor(Lf / esp4));
    [1, -1].forEach((sz) => {
      const zEg = sz * zEg4c;
      const cont = [[zEg, U_gp(zEg)], [0, U_gp(0)], [0, T_gp(0)], [zEg, T_gp(zEg)]];
      const lgc = zEg4c / cosC;
      // Rentres d une demi-largeur : le flanc du chevron de rive affleure le bout de
      // faitage, il ne passe pas sous la croupe qui descend deja.
      const xC1 = xG + chB / 2, xC2 = xD - chB / 2;
      for (let i = 0; i <= nbCh4; i++) {
        const x = xC1 + (i / nbCh4) * (xC2 - xC1);
        addProfilZY(x, chB, cont, lgc, chH, "Chevron");
      }
    });

    // ===== EMPANNONS : UNE SEULE GRILLE LE LONG DE CHAQUE ARETIER =====
    // Ceux du grand pan et ceux de la croupe se rencontrent par paires AUX MEMES POINTS
    // de l aretier - c est ce qui le tient. Le pas respecte l ecartement maxi de la
    // couverture dans les deux directions, la croupe pouvant etre plus courte que la
    // demi-largeur. Section du chevron, pied d aplomb a l egout, tete coupee contre la
    // face de l aretier.
    const axGP = (z) => T_gp(z) - (chH / 2) / cosC;
    const axCR = (c, x) => T_cr(c, x) - (chH / 2) / c.cosCr;
    const planEgZ4 = (sz) => ({ n: new THREE.Vector3(0, 0, 1), q: new THREE.Vector3(0, 0, sz * zEg4c) });
    const planEgX4 = (c) => ({ n: new THREE.Vector3(1, 0, 0), q: new THREE.Vector3(c.s * c.xEgA, 0, 0) });
    [crAv, crAr].forEach((c) => {
      const nE = Math.max(2, Math.ceil(Math.max(zEg4c, c.recul + c.extX) / esp4));
      [1, -1].forEach((sz) => {
        const h = hip4(c, sz);
        setPiece("Empannon");
        for (let k = 1; k < nE; k++) {
          const f = k / nE;
          const xb = h.x0 + (c.xF - h.x0) * f, zh = h.z0 * (1 - f);
          // Un empannon qui tomberait sur l angle du cadre de sablieres n a pas d appui
          // propre : c est l aretier qui porte la couverture a cet endroit.
          if (c.s * xb > L / 2 - pw / 2 + chB / 2) continue;
          addBeamRectCoupe(xb, axGP(zEg4c), h.z0, xb, axGP(zh), zh, chB, chH,
            planEgZ4(sz), faceAret4(c, sz, false), "Empannon");
        }
        setPiece("Empannon de croupe");
        for (let k = 1; k <= nE; k++) {
          const f = k / nE;
          const xh = h.x0 + (c.xF - h.x0) * f, zA = h.z0 * (1 - f);
          // Le dernier rang tombe sur l axe : c est le chevron central de croupe, il
          // n y en a qu un, on le pose avec le premier aretier.
          if (Math.abs(zA) < 0.02 && sz < 0) continue;
          if (Math.abs(zA) > lg / 2 - pw / 2 + chB / 2) continue;
          addBeamRectCoupe(h.x0, axCR(c, h.x0), zA, xh, axCR(c, xh), zA, chB, chH,
            planEgX4(c), faceAret4(c, sz, true), "Empannon de croupe");
        }
      });
    });

    setPiece("Liteau");
    // ===== LITEAUX : il n y en avait aucun =====
    // Section du NF DTU 40.21 d apres l ecartement des chevrons. Chaque liteau est
    // dessine par son CONTOUR EN PLAN, ses deux bouts coupes a l onglet sur les
    // aretiers ; premier rang au nu de l egout, dernier au faitage.
    const secLit4c = (esp4 <= 0.45) ? [0.027, 0.040]
      : ((esp4 <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLit4c = secLit4c[0], lgLit4c = secLit4c[1];
    const espLit4c = couv4.espLiteau;
    // Grands pans : entre l aretier de devant et celui de derriere.
    const zBasL = zEg4c - lgLit4c / 2, zHautL = lgLit4c / 2;
    const nbLitGP4 = Math.max(2, Math.ceil((zBasL - zHautL) / Math.max(0.05, espLit4c * cosC)));
    for (let i = 0; i <= nbLitGP4; i++) {
      const zc = zBasL - (i / nbLitGP4) * (zBasL - zHautL);
      const za = zc - lgLit4c / 2, zb = zc + lgLit4c / 2;
      const xa1 = xHipT(crAv, za), xa2 = xHipT(crAr, za);
      const xb1 = xHipT(crAv, zb), xb2 = xHipT(crAr, zb);
      if (xb2 - xb1 < 0.24) continue;
      [1, -1].forEach((sz) => {
        addPlanPrisme([[xa1, sz * za], [xa2, sz * za], [xb2, sz * zb], [xb1, sz * zb]], T_gp(zc), epLit4c, woodMat);
        logPiece(xb2 - xb1, epLit4c, lgLit4c, { pos: [(xb1 + xb2) / 2, T_gp(zc) + epLit4c / 2, sz * zc], rot: null, quat: null });
      });
    }
    // Croupes : chacune a sa pente, donc son pas et sa montee.
    [crAv, crAr].forEach((c) => {
      const uBas = c.xEgA - lgLit4c / 2, uHaut = c.s * c.xF + lgLit4c / 2;
      if (uBas - uHaut < 0.05) return;
      const nb = Math.max(2, Math.ceil((uBas - uHaut) / Math.max(0.05, espLit4c * c.cosCr)));
      for (let i = 0; i <= nb; i++) {
        const u = uBas - (i / nb) * (uBas - uHaut);
        const ua = u - lgLit4c / 2, ub = u + lgLit4c / 2;
        const za = zHipT(c, c.s * ua), zb = zHipT(c, c.s * ub);
        if (zb < 0.12) continue;
        addPlanPrisme([[c.s * ua, -za], [c.s * ua, za], [c.s * ub, zb], [c.s * ub, -zb]], T_cr(c, c.s * u), epLit4c, woodMat);
        logPiece(lgLit4c, epLit4c, 2 * zb, { pos: [c.s * u, T_cr(c, c.s * u) + epLit4c / 2, 0], rot: null, quat: null });
      }
    });

    // ===== COUVERTURE : sur les liteaux, 50 mm au dela des abouts =====
    // Un liteau pose a plat remonte de son arete aval quand la pente augmente : on
    // prend la plus raide des pentes, et la couverture reste a la meme distance des
    // quatre plans - ses aretiers tombent donc sur ceux de la charpente.
    setPiece("Divers");
    const mat4 = makeRoofMaterial(couv4, L, plC);
    const LIFT4c = epLit4c + (lgLit4c / 2) * Math.max(tanC, crAv.tanCr, crAr.tanCr) + 0.008;
    const SAI4c = SAILLIE_COUV;
    const zCv = zEg4c + SAI4c;
    const yC = T_gp(zEg4c) + LIFT4c - SAI4c * tanC, yF = T_gp(0) + LIFT4c;
    const xE1 = -(crAv.xEgA + SAI4c * crAv.kH), xE2 = crAr.xEgA + SAI4c * crAr.kH;
    const pan4 = (v) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(v)), 2));
      g.computeVertexNormals();
      scene.add(new THREE.Mesh(g, mat4));
    };
    pan4([xE1, yC, zCv,  xE2, yC, zCv,  xD, yF, 0,  xE1, yC, zCv,  xD, yF, 0,  xG, yF, 0]);
    pan4([xE1, yC, -zCv,  xG, yF, 0,  xD, yF, 0,  xE1, yC, -zCv,  xD, yF, 0,  xE2, yC, -zCv]);
    pan4([xE1, yC, -zCv,  xE1, yC, zCv,  xG, yF, 0]);
    pan4([xE2, yC, -zCv,  xD, yF, 0,  xE2, yC, zCv]);
    console.log("[DEVIA] Carport 4 pans : croupe avant " + Math.round(kAv * 100) +
      " pour cent (recul " + reculAv.toFixed(2) + " m), croupe arriere recul " +
      reculAr.toFixed(2) + " m, faitage de " + Lf.toFixed(2) + " m");
  };

  const drawCarport = () => {
    // 1 pan = le carport historique, inchange. 2 et 4 pans sont des variantes du
    // formulaire : on ajoute sans retirer, pour que les devis deja enregistres
    // gardent exactement la forme sous laquelle ils ont ete chiffres.
    const nbPansCarport = String((params && params.carport_pans) || "1");
    if (nbPansCarport === "2") { drawCarport2Pans(); return; }
    if (nbPansCarport === "4") { drawCarport4Pans(); return; }
    // DEMI-FERME DE MONOPENTE. Poteau -> arbaletrier encastre dans la tete de poteau ->
    // echantignole -> pannes toutes alignees -> chevron sur le delardement.
    // L ENTRAIT EST MOISE : deux joues de part et d autre, qui serrent le poteau, le lien
    // et le talon d arbaletrier. C est ce qui lui permet de passer PLUS HAUT que la
    // sous-face d arbaletrier, entre la sabliere et la premiere panne intermediaire.
    // ===== LA DALLE EST SOUS LE BOIS, PLUS AUTOUR =====
    // drawDalleBeton coule une dalle de 140 mm dont le DESSUS est a +0,14 - elle est
    // posee au dessus du plan de terrain, sinon elle serait invisible. Or les poteaux
    // partaient de y = 0 : les quatre pieds etaient noyes de 140 mm dans le beton.
    // Tout le bois demarre maintenant au nu superieur de la dalle, et la hauteur
    // saisie devient la hauteur LIBRE sous l abri, mesuree depuis le sol fini.
    const Y0C = 0.14;
    const denivele = lg * Math.tan((pente * Math.PI) / 180);
    const Hbas = Ht + Y0C;
    const Hhaut = Ht + Y0C + denivele;
    const angM = Math.atan(denivele / lg);
    const cosM = Math.cos(angM), sinM = Math.sin(angM), tanM = Math.tan(angM);
    const plM = lg / cosM;
    const dp = debordPanne;
    // Pignon decoche = plus de queue de panne de ce cote.
    const dpD = okDeb(0) ? dp : 0, dpG = okDeb(1) ? dp : 0;

    const [potB] = sec("Poteau", 0.25, 0.25);
    const [arB, arH] = sec("Arbaletrier", 0.20, 0.28);
    const [enB, enH] = sec("Entrait", 0.10, 0.28);   // enB = UNE joue de la moise
    const [chB, chH] = sec("Chevron", 0.12, 0.20);
    const [liB, liH] = sec("Lien", 0.20, 0.20);
    // Une seule section de panne pour les trois roles : c est la condition pour que
    // sabliere, intermediaires et faitiere soient alignees sur le meme plan.
    const [pw, ph] = sec("Panne", 0.18, 0.28);
    const eEch = 0.03;

    const yLigne = (z) => Hbas + (z + lg / 2) * tanM;   // sous-face de l arbaletrier
    const dAxeArb = (arH / 2) / cosM;
    const dPerp = arH / 2 + (ph + eEch - delardement) * cosM + pw * sinM + chH / 2;
    const LEVEE = dAxeArb + dPerp / cosM;
    const LEVEE_DESSUS = LEVEE + (chH / 2) / cosM;
    const yDessusArb = (z) => yLigne(z) + arH / cosM;   // plan d assise des pannes
    const yPanne = (z) => yDessusArb(z) + (pw / 2) * tanM + eEch + ph / 2;
    // TETE DE POTEAU. Elle fait trois choses d un coup, dans un seul profil :
    //  - un LOGEMENT a son angle interieur, au rampant, ou vient mourir l about
    //    d arbaletrier, coupe d aplomb AVANT le poteau ;
    //  - une ENCOCHE qui recoit la panne de rive (sabliere en bas, faitiere en haut),
    //    assise exactement au meme niveau que si elle etait sur une echantignole ;
    //  - une JOUE exterieure qui monte au dessus de la panne et la retient.
    // sInt = +1 quand l ouvrage est du cote des z croissants (poteau avant), -1 sinon.
    const contPoteau = (z0, sInt) => {
      const zi = z0 - sInt * potB / 2;      // face exterieure
      const zo = z0 + sInt * potB / 2;      // face interieure, cote arbaletrier
      const zc1 = z0 - sInt * pw / 2;       // cote exterieur de l encoche
      const zc2 = z0 + sInt * pw / 2;       // joue contre laquelle l about vient buter
      const ySeat = yPanne(z0) - ph / 2;    // assise de la panne
      const yJoue = yPanne(z0) + ph / 2;    // la joue monte au ras du dessus de panne
      const pts = [
        [zi, Y0C], [zo, Y0C],
        [zo, yLigne(zo)], [zc2, yLigne(zc2)],
        [zc2, ySeat], [zc1, ySeat],
        [zc1, yJoue], [zi, yJoue],
      ];
      return (sInt > 0) ? pts : pts.slice().reverse();
    };

    // Nombre de pannes intermediaires : il fixe aussi la hauteur de l entrait.
    const nbInter = nbPannesEC5(plM, L / Math.max(1, Math.ceil(L / 5)), false, Math.max(0.10, depDr) / cosM);
    const pasR1 = plM / (nbInter + 1);
    declarePortee("Chevron", pasR1, getCouverture(opts && opts.couverture).espChevron);
    declarePortee("Panne", 0, pasR1);
    declarePortee("Panne faitiere", 0, pasR1 / 2 + 0.10 / cosM);
    declarePortee("Sabliere", 0, pasR1 / 2 + Math.max(0.10, depDr) / cosM);
    const pasPanne = lg / (nbInter + 1);
    // L entrait coupe la sous-face d arbaletrier a mi-chemin entre la sabliere et la
    // premiere panne intermediaire : c est la hauteur demandee.
    const zCroise = -lg / 2 + 0.5 * pasPanne;
    const yEntraitHaut = Math.min(yLigne(zCroise), yPanne(-lg / 2) - ph / 2);
    const yEntraitBas = yEntraitHaut - enH;
    // Joues collees au flanc du poteau (250), la plus large des pieces serrees : calees sur
    // le lien (200), elles entraient de 25 mm dans chaque poteau.
    const largeurMoise = Math.max(liB, potB, arB);
    const xMoise = largeurMoise / 2 + enB / 2;

    drawDalleBeton(L, lg, 0.3);

    setPiece("Poteau");
    // Une demi-ferme tous les 5 m au plus (Mathis, 18/11) : 10 m de long = 3 demi-fermes.
    // Avec 2 seulement, les pannes portaient 10 m et il en fallait 6 lignes.
    const nbInt = Math.max(1, Math.ceil(L / 5));
    const xs = [];
    for (let i = 0; i <= nbInt; i++) xs.push(-L / 2 + (i / nbInt) * L);
    const hPotAv = yPanne(-lg / 2) + ph / 2 - Y0C;   // longueur de DEBIT, depuis la dalle
    const hPotAr = yPanne(lg / 2) + ph / 2 - Y0C;
    xs.forEach((x) => {
      addProfilZY(x, potB, contPoteau(-lg / 2, 1), hPotAv, potB, "Poteau");
      addProfilZY(x, potB, contPoteau(lg / 2, -1), hPotAr, potB, "Poteau");
    });

    setPiece("Arbaletrier");
    // Abouts coupes D APLOMB AVANT le poteau : ils meurent dans le logement de la tete
    // de poteau, sous l encoche de la panne de rive. Entre les deux l arbaletrier
    // traverse la moise de l entrait, qui le serre.
    const zArbBas = -lg / 2 + pw / 2;
    const zArbHaut = lg / 2 - pw / 2;
    const contArba = [
      [zArbBas, yLigne(zArbBas)],
      [zArbHaut, yLigne(zArbHaut)],
      [zArbHaut, yDessusArb(zArbHaut)],
      [zArbBas, yDessusArb(zArbBas)],
    ];
    const lgArba = (zArbHaut - zArbBas) / cosM;
    xs.forEach((x) => { addProfilZY(x, arB, contArba, lgArba, arH, "Arbaletrier"); });

    setPiece("Lien");
    // Un lien par pied de ferme, piece pleine dans le plan de la ferme : pied coupe
    // d aplomb contre le poteau, tete coupee parallele au rampant pour porter a plat
    // sous l arbaletrier. Celui de devant le reprend cote sabliere, celui de derriere
    // cote faitiere. Les joues de l entrait viennent les serrer au croisement.
    const dPied = Math.min(0.6, Math.max(0.3, Hbas * 0.25));
    const yPiedLien = yEntraitBas - dPied;
    xs.forEach((x) => {
      [-1, 1].forEach((sgn) => {
        const zPied = sgn * (lg / 2 - potB / 2);
        const zTete = sgn * (lg / 2 - 0.35 * lg);
        addLienCoupe(x, liB, zPied, yPiedLien, zTete, yLigne(zTete), liH, tanM, "Lien");
      });
    });

    setPiece("Entrait");
    // LA MOISE : deux joues, une de chaque cote, qui serrent au passage les deux poteaux,
    // les deux liens et le talon d arbaletrier qu elles recouvrent pres de la sabliere.
    // D un bout a l autre : jusqu au nu exterieur des deux poteaux (Mathis, 18/11).
    // Avant, elles s arretaient a l axe des poteaux et n en serraient que la moitie.
    xs.forEach((x) => {
      [-1, 1].forEach((cote) => {
        addBox(enB, enH, lg + potB, x + cote * xMoise, yEntraitHaut - enH / 2, 0, woodMat);
      });
    });

    // CONTREVENTEMENT EN LONG : un lien par poteau d angle (Mathis, 18/11), tete sous la
    // sabliere devant, sous la faitiere derriere.
    setPiece("Lien");
    const epLc1 = Math.min(liB, potB, pw);
    [xs[0], xs[xs.length - 1]].forEach((x) => {
      addLienContrevent(x, -lg / 2, yPanne(-lg / 2) - ph / 2, yEntraitHaut, yEntraitBas, potB, largeurMoise, liH, enB, epLc1);
      addLienContrevent(x, lg / 2, yPanne(lg / 2) - ph / 2, yEntraitHaut, yEntraitBas, potB, largeurMoise, liH, enB, epLc1);
    });

    // PANNES : sabliere en bas, faitiere en haut, intermediaires entre les deux,
    // toutes assises sur l arbaletrier donc toutes dans le meme plan.
    const niv = [];
    for (let i = 0; i <= nbInter + 1; i++) {
      const z = -lg / 2 + i * pasPanne;
      const bout = ((i === 0) || (i === nbInter + 1));
      const nom = (i === 0) ? "Sabliere" : ((i === nbInter + 1) ? "Panne faitiere" : "Panne");
      niv.push({ z: z, yRef: yDessusArb(z), yP: yPanne(z), nom: nom, bout: bout });
    }
    niv.forEach((n) => {
      setPiece(n.nom);
      addPanneDelardee(L + dpG + dpD, ph, pw, (dpD - dpG) / 2, n.yP, n.z, tanM, -1, delardement, woodMat, n.nom);
    });
    console.log("[DEVIA] Carport 1 pan : " + xs.length + " demi-ferme(s), " + niv.length +
      " pannes alignees, entrait moise a " + yEntraitHaut.toFixed(3) + " m");

    setPiece("Echantignole");
    // Les pannes de rive sont tenues par l encoche du poteau : pas d echantignole la.
    niv.filter((n) => (n.bout === false)).forEach((n) => {
      xs.forEach((x) => { addEchantignoleGen(x, -n.z, n.yRef, -1, arB, pw, tanM, eEch); });
    });

    setPiece("Chevron");
    // Poses a plat sur le delardement, abouts coupes d aplomb, et la depasse de
    // toiture saisie au formulaire vient s ajouter a l egout.
    const espM = getCouverture(opts && opts.couverture).espChevron;
    const nbCh = Math.max(2, Math.floor((L + dpG + dpD) / espM));
    // Sur une monopente la depasse n a de sens qu a l EGOUT, cote sabliere : c est la
    // que l eau tombe. En tete, le chevron s arrete juste au dela de la faitiere, le
    // temps de la couvrir. Avant, la depasse saisie s ajoutait AUSSI en tete - 390 mm
    // de chevron et de couverture en porte-a-faux au dessus du poteau haut, pour rien.
    const extAv = Math.max(0.10, debord);   // egout bas, z negatif : la seule depasse
    const zChB = -lg / 2 - extAv, zChH = lg / 2 + pw / 2;
    const sousCh = (z) => yLigne(z) + LEVEE - (chH / 2) / cosM;
    const dessCh = (z) => yLigne(z) + LEVEE + (chH / 2) / cosM;
    const contCh = [
      [zChB, sousCh(zChB)], [zChH, sousCh(zChH)], [zChH, dessCh(zChH)], [zChB, dessCh(zChB)],
    ];
    const lgCh = (zChH - zChB) / cosM;
    for (let i = 0; i <= nbCh; i++) {
      const x = -L / 2 - dpG + (i / nbCh) * (L + dpG + dpD);
      addProfilZY(x, chB, contCh, lgCh, chH, "Chevron");
    }

setPiece("Liteau");
    // ===== LITEAUX : ils manquaient completement sur le carport =====
    // La couverture etait simplement remontee de 30 mm au dessus des chevrons pour ne
    // pas scintiller avec eux, mais il n y avait AUCUN liteau - ni a l ecran, ni au
    // devis. Sur un 6 x 5 c est une cinquantaine de metres lineaires de lattage oublies.
    // Section selon le NF DTU 40.21 : elle depend de l ecartement des chevrons.
    const secLitC = (espM <= 0.45) ? [0.027, 0.040]
      : ((espM <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLitC = secLitC[0], lgLitC = secLitC[1];
    const espLitC = getCouverture(opts && opts.couverture).espLiteau;
    const lgLitX = L + dpG + dpD + chB;                 // il couvre jusqu au nu des chevrons de rive
    const cxLitX = (dpD - dpG) / 2;
    const zLitBas = zChB + lgLitC / 2, zLitHaut = zChH - lgLitC / 2;
    const nbLitC = Math.max(2, Math.ceil((zLitHaut - zLitBas) / Math.max(0.05, espLitC * cosM)));
    for (let i = 0; i <= nbLitC; i++) {
      const z = zLitBas + (i / nbLitC) * (zLitHaut - zLitBas);
      addBox(lgLitX, epLitC, lgLitC, cxLitX, dessCh(z) + epLitC / 2, z, woodMat);
    }

    // ===== COUVERTURE (1 pan) : sommets explicites, une PlaneGeometry tournee sort a plat =====
    const couvM = getCouverture(opts && opts.couverture);
    const matM = makeRoofMaterial(couvM, L, plM);
    // Le plan de couverture etait EXACTEMENT au niveau du dessus des chevrons : les
    // deux surfaces se disputaient le meme pixel et les chevrons transparaissaient a
    // travers la texture. On le remonte de l epaisseur du liteau, comme en vrai.
    // Elle se pose maintenant SUR les liteaux. On la remonte de leur epaisseur, plus
    // la demi-largeur du liteau fois la pente : un liteau est pose a plat, donc son
    // arete aval remonte quand la pente augmente, et la couverture y replongeait.
    const epLiteau = epLitC + (lgLitC / 2) * tanM + 0.008;
    // Elle depasse aussi l about des chevrons, sinon leurs 10 derniers centimetres
    // sortent de la couverture a l egout comme au faitage.
    const zAv = zChB - SAILLIE_COUV, zAr = zChH + 0.04;
    const yAvT = yLigne(zAv) + LEVEE_DESSUS + epLiteau;
    const yArT = yLigne(zAr) + LEVEE_DESSUS + epLiteau;
    // Elle va jusqu au bord EXTERIEUR du chevron de rive, pas jusqu a son axe :
    // sinon la derniere demi-largeur de chevron reste a decouvert de chaque cote.
    const xA = -L / 2 - dpG - chB / 2 - SAILLIE_COUV, xB = L / 2 + dpD + chB / 2 + SAILLIE_COUV;
    const somM = [
      xA, yAvT, zAv,  xB, yAvT, zAv,  xB, yArT, zAr,
      xA, yAvT, zAv,  xB, yArT, zAr,  xA, yArT, zAr,
    ];
    const gM = new THREE.BufferGeometry();
    gM.setAttribute("position", new THREE.BufferAttribute(new Float32Array(somM), 3));
    gM.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(somM)), 2));
    gM.computeVertexNormals();
    scene.add(new THREE.Mesh(gM, matM));
  };

  // ============================================================
  // MONOPENTE (1 pan + murs, mur arriere haut, mur avant bas)
  // ============================================================
  const drawMonopente = () => {
    // ============================================================
    // MONOPENTE REALISTE - charpente complete
    // ============================================================
    // Calcul deniveles
    const denivele = lg * Math.tan((pente * Math.PI) / 180);
    const Hbas = Ht;             // hauteur mur avant
    const Hhaut = Ht + denivele; // hauteur mur arriere
    const ang = Math.atan(denivele / lg);
    const longueurChevron = lg / Math.cos(ang);
    const yCentre = Hbas + denivele/2;
    // ===== DEPASSE DE TOITURE =====
    // Les 0.30 / 0.40 d origine etaient des debords de principe, les memes partout.
    // Ils deviennent le minimum, et chaque cote suit sa case : une rive decochee
    // est coupee a l aplomb. z positif = sabliere HAUTE, z negatif = sabliere BASSE.
    const dpMp = okDeb(0) ? Math.max(0.15, depAv) : 0;   // pignon x positif = la facade
    const dpMm = okDeb(1) ? Math.max(0.15, depAr) : 0;   // pignon x negatif
    const lgFilM = L + dpMp + dpMm;      // longueur des pieces filantes
    const cxFilM = (dpMp - dpMm) / 2;    // leur centre
    const dHautM = depGa / Math.cos(ang);  // rallonge de rampant en haut (z+)
    const dBasM  = depDr / Math.cos(ang);  // et en bas (z-)
    const lgRampM = longueurChevron + dHautM + dBasM;
    // Glissement du milieu du rampant vers le haut quand les deux debords different.
    const dRampM = (dHautM - dBasM) / 2;
    const dyRampM = dRampM * Math.sin(ang), dzRampM = dRampM * Math.cos(ang);

    // ===== CHOIX COUVERTURE (bac acier / tuiles) =====
    const couv = getCouverture(opts && opts.couverture);
    const couvColor = couv.couleur;
    const monopenteRoofMat = makeRoofMaterial(couv, L, longueurChevron);

    // ===== 4 MURS BETON (hauteurs variables) + DALLE =====
    setPiece("Divers");
    const epMur = 0.2;
    const betonTriMat = new THREE.MeshStandardMaterial({ color: 0xb4b4b8, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
    // Mur arriere (Z+, haut) : 2 fenetres construites autour
    {
      const y0 = 1.0, y1 = Math.min(2.0, Hhaut - 0.3);
      const fen = [{ cx: -L/4, w: 1.2 }, { cx: L/4, w: 1.2 }].filter(f => f.cx - f.w/2 > -L/2 + 0.3 && f.cx + f.w/2 < L/2 - 0.3);
      let cursor = -L/2 + epMur/2;
      for (const f of fen.sort((a,b) => a.cx - b.cx)) {
        const x0 = f.cx - f.w/2, x1 = f.cx + f.w/2;
        if (x0 > cursor) addBox(x0 - cursor, Hhaut, epMur, (cursor + x0)/2, Hhaut/2, lg/2, betonMat);
        addBox(f.w, y0, epMur, f.cx, y0/2, lg/2, betonMat);
        if (Hhaut > y1) addBox(f.w, Hhaut - y1, epMur, f.cx, (y1 + Hhaut)/2, lg/2, betonMat);
        cursor = x1;
      }
      const xFinAr = L/2 - epMur/2;
      if (cursor < xFinAr) addBox(xFinAr - cursor, Hhaut, epMur, (cursor + xFinAr)/2, Hhaut/2, lg/2, betonMat);
    }
    // Mur avant (Z-, bas) : porte centree
    {
      const pw = 0.9, ph = Math.min(2.1, Hbas - 0.2);
      if (L >= 1.6 && ph > 1.6) {
        const seg = (L - epMur)/2 - pw/2;
        addBox(seg, Hbas, epMur, -(pw/2 + seg/2), Hbas/2, -lg/2, betonMat);
        addBox(seg, Hbas, epMur, (pw/2 + seg/2), Hbas/2, -lg/2, betonMat);
        if (Hbas > ph) addBox(pw, Hbas - ph, epMur, 0, (ph + Hbas)/2, -lg/2, betonMat);
      } else {
        addBox(L - epMur, Hbas, epMur, 0, Hbas/2, -lg/2, betonMat);
      }
    }
    // Murs pignons : le rectangle bas reste ici (il porte le metre et l export IFC
    // du mur) ; la partie haute est dessinee plus bas avec le toit, car son rampant se
    // calcule sur les pannes et les chevrons.
    addBox(epMur, Hbas, lg + epMur, -L/2, Hbas/2, 0, betonMat);
    addBox(epMur, Hbas, lg + epMur, L/2, Hbas/2, 0, betonMat);

    // Dalle interieure
    drawDalleBeton(L, lg, 0);

    // ============================================================
    // TOIT : MEME PRINCIPE QUE L APPENTIS ET LE CARPORT
    // ============================================================
    // AVANT : quatre pannes, toujours quatre, quelle que soit la taille. Les chevrons
    // etaient poses a +0,07 de la ligne de rampant parce qu on les supposait hauts de
    // 0,08 - mais le chevron calcule fait 0,14 : les pannes le traversaient de 30 mm.
    // Les liteaux faisaient 25 x 40 a +0,15, la couverture etait a +0,20, au jugé.
    // MAINTENANT tout part d UNE ligne : l arete haute des murs. Sabliere basse sur le
    // mur avant, sabliere haute sur le mur arriere, pannes posees sur l arete des
    // pignons entre les deux - toutes de meme section, donc toutes dans un seul plan.
    // Les chevrons portent sur leur delardement, les liteaux sur les chevrons, la
    // couverture sur les liteaux. Plus une seule constante de hauteur.
    const cosM = Math.cos(ang), tanM = Math.tan(ang);
    const plMp = lg / cosM;
    const [chBM, chHM] = sec("Chevron", 0.10, 0.14);
    const [pwM, phM] = sec("Panne", 0.14, 0.20);
    const ligneM = (z) => Hbas + (z + lg / 2) * tanM;                 // arete haute des murs
    const yPanM = (z) => ligneM(z) + phM / 2;                          // panne posee dessus
    // Sous-face des chevrons : elle passe sur le plat delarde de chaque panne. Meme
    // bornage que sectionDelardee (60 pour cent de la hauteur au plus) ; sans delardement
    // le chevron porte sur l arete aval du dessus de la panne.
    const delM = (delardement < 0.0005 || delardement / Math.max(tanM, 0.0001) < 0.0005)
      ? 0 : Math.min(delardement, phM * 0.6);
    const sousChM = (z) => ligneM(z) + phM - delM + (pwM / 2) * tanM;
    const dessChM = (z) => sousChM(z) + chHM / cosM;

    // ===== MURS PIGNONS =====
    // AVANT : au dessus du rectangle, un triangle SANS EPAISSEUR qui s arretait a mi
    // hauteur des pannes. MAINTENANT : un voile de l epaisseur du mur, de l arase des
    // facades jusque sous les chevrons (5 mm de jeu), sur toute la profondeur des murs.
    // Les pannes y sont scellees - c est la maconnerie qui les porte - et le comble
    // est ferme au pignon. Pas de ligne au metre : le triangle n y etait pas non plus.
    const zPgA = -lg / 2 - epMur / 2, zPgB = lg / 2 + epMur / 2;
    const voilePignon = (xc) => {
      const shp = new THREE.Shape();
      shp.moveTo(zPgA, Hbas);
      shp.lineTo(zPgB, Hbas);
      shp.lineTo(zPgB, sousChM(zPgB) - 0.005);
      shp.lineTo(zPgA, sousChM(zPgA) - 0.005);
      shp.closePath();
      const gP = new THREE.ExtrudeGeometry(shp, { depth: epMur, bevelEnabled: false });
      const mP = new THREE.Mesh(gP, betonMat);
      // Le profil est dessine dans le plan (z, y) puis extrude selon x.
      mP.rotation.y = -Math.PI / 2;
      mP.position.set(xc + epMur / 2, 0, 0);
      mP.castShadow = true; mP.receiveShadow = true;
      scene.add(mP);
    };
    setPiece("Divers");
    voilePignon(-L / 2);
    voilePignon(L / 2);

    // Un chevron ne franchit pas plus de 2,2 m sans appui.
    // Appuis et pannes choisis ENSEMBLE, sur le bois qu ils consomment.
    // Pour 1 a 6 travees entre pignons : le moins de pannes qui fasse tenir chevrons et
    // pannes sur cette portee, leur section EC5, et l arbaletrier qu il faut a chaque
    // appui intermediaire. On garde la combinaison qui demande le MOINS DE BOIS (a
    // egalite, le moins d appuis). Plus de nombre choisi d avance : sur un 12 m, tout
    // porter de pignon a pignon demandait 10 pannes de 200 x 300.
    const aireM = (nom, dim) => {
      const pl = PLANCHER_METIER[nom] || [0, 0];
      const c = dim.conseillee;
      return (Math.max(c.b, pl[0]) / 1000) * (Math.max(c.h, pl[1]) / 1000);
    };
    const ovBasM = (depDr + epMur / 2) / cosM;
    let nbTravChoixM = 1, nbInterM = -1, boisMiniM = 1e9;
    for (let t = 1; t <= 6; t++) {
      const nT = nbPannesEC5(plMp, L / t, true, ovBasM);
      if (nT < 0) continue;
      const dP = dimensionnerPiece("Panne", { ...ec5Commun, portee: L / t, entraxe: lwPanneDe(plMp / (nT + 1), nT, ovBasM) });
      if (dP === null) continue;
      let bois = (nT + 2) * lgFilM * aireM("Panne", dP);
      if (t > 1) {
        const dA = dimensionnerPiece("Arbaletrier", { ...ec5Commun, portee: lg / cosM, entraxe: L / t });
        if (dA === null) continue;
        bois = bois + (t - 1) * ((lg + epMur) / cosM) * aireM("Arbaletrier", dA);
      }
      if (bois < boisMiniM - 0.001) { boisMiniM = bois; nbTravChoixM = t; nbInterM = nT; }
    }
    if (nbInterM < 0) nbInterM = nbPannesEC5(plMp, 0, false, ovBasM);
    const nivM = [];
    for (let i = 0; i <= nbInterM + 1; i++) {
      const z = -lg / 2 + (i / (nbInterM + 1)) * lg;
      const bout = (i === 0) || (i === nbInterM + 1);
      nivM.push({ z: z, nom: (i === 0) ? "Sabliere" : (bout ? "Panne faitiere" : "Panne") });
    }
    nivM.forEach((n) => {
      setPiece(n.nom);
      // Pannes scellees dans les pignons, qui ressortent en queue pour la rive.
      addPanneDelardee(lgFilM, phM, pwM, cxFilM, yPanM(n.z), n.z, tanM, -1, delardement, woodMat, n.nom);
    });

    // ===== PORTEE REELLE DES PANNES =====
    // Elles portent de pignon a pignon : sur toute la longueur. Le calcul, lui, prenait
    // l entraxe de fermes d une charpente traditionnelle - L quand la panne passait,
    // L / 2 sinon - alors qu aucune ferme n etait dessinee au milieu : sur un 10 m la
    // panne etait taillee pour 5 m et posee sur 10.
    // Meme regle metier que la trad : le MOINS d appuis possible tant que la panne
    // tient l EC5, mais sur sa vraie largeur chargee (l ecart entre pannes, le long du
    // rampant). Quand il en faut, l appui intermediaire est un arbaletrier rampant
    // scelle dans les deux murs de facade, les pannes calees dessus par echantignoles.
    const pasRampM = plMp / (nbInterM + 1);
    // Sans panne intermediaire, la piece la plus chargee est la sabliere basse : la
    // moitie du rampant plus la depasse d egout.
    const lwPanneM = (nbInterM > 0) ? pasRampM : (pasRampM / 2 + (depDr + epMur / 2) / cosM);
    const chargeM = ec5DescenteCharge((opts && opts.couverture) || params.couverture || "tuile_terre",
      params.sk || 0.45, pente, params.dS || 0, params.solaire ? true : false, params.site_expo || undefined);
    const panneTientM = (portee) => dimensionnerPiece("Panne", {
      portee: portee, entraxe: lwPanneM, G: chargeM.G, Q: chargeM.Q, S: chargeM.S,
      classeService: 2, typeBatiment: "courant", dureeVariable: "court",
      altitude: Number(params.altitude) || 0, console: false });
    // L arbaletrier intermediaire doit tenir lui aussi : il franchit toute la profondeur
    // et reprend une travee entiere de toiture. S il ne tient pas, on en ajoute un.
    const arbTientM = (n) => dimensionnerPiece("Arbaletrier", {
      portee: lg / cosM, entraxe: L / n, G: chargeM.G, Q: chargeM.Q, S: chargeM.S,
      classeService: 2, typeBatiment: "courant", dureeVariable: "court",
      altitude: Number(params.altitude) || 0, console: false });
    const nbTravM = nbTravChoixM;
    declarePortee("Panne", L / nbTravM, lwPanneM);
    declarePortee("Sabliere", L / nbTravM, pasRampM / 2 + (depDr + epMur / 2) / cosM, "Panne");
    declarePortee("Panne faitiere", L / nbTravM, pasRampM / 2, "Panne");
    if (nbTravM > 1) {
      const [arBM, arHM] = sec("Arbaletrier", 0.16, 0.24);
      const eEchM = 0.03;
      const dessArbM = (z) => ligneM(z) - (pwM / 2) * tanM - eEchM;    // dessus de l arbaletrier
      const zArbA = -lg / 2 - epMur / 2 + 0.05, zArbB = lg / 2 + epMur / 2 - 0.05;   // 15 cm dans chaque mur
      const contArbM = [
        [zArbA, dessArbM(zArbA) - arHM / cosM], [zArbB, dessArbM(zArbB) - arHM / cosM],
        [zArbB, dessArbM(zArbB)], [zArbA, dessArbM(zArbA)],
      ];
      for (let i = 1; i < nbTravM; i++) {
        const xA = -L / 2 + (i / nbTravM) * L;
        setPiece("Arbaletrier");
        addProfilZY(xA, arBM, contArbM, (zArbB - zArbA) / cosM, arHM, "Arbaletrier");
        setPiece("Echantignole");
        nivM.forEach((n) => {
          if (n.nom === "Sabliere" || n.nom === "Panne faitiere") return;   // posees sur les murs
          addEchantignoleGen(xA, -n.z, dessArbM(n.z), -1, arBM, pwM, tanM, eEchM);
        });
      }
      declarePortee("Arbaletrier", lg / cosM, L / nbTravM);
      console.log("[DEVIA] Monopente : pannes trop longues d un pignon a l autre, " + (nbTravM - 1) +
        " arbaletrier(s) intermediaire(s), travees de " + (L / nbTravM).toFixed(2) + " m");
    }

    setPiece("Chevron");
    // Abouts coupes d aplomb aux deux egouts, depasse saisie de chaque cote, comptee
    // depuis le NU EXTERIEUR du mur. Une rive decochee : coupe au nu du mur.
    const extBasM = depDr + epMur / 2;
    // Cote faitiere, jamais de depasse (Mathis, 15/11) : les chevrons s arretent au nu
    // exterieur du mur haut, quoi que dise la case.
    const extHautM = epMur / 2;
    const zChBM = -lg / 2 - extBasM, zChHM = lg / 2 + extHautM;
    const contChM = [
      [zChBM, sousChM(zChBM)], [zChHM, sousChM(zChHM)], [zChHM, dessChM(zChHM)], [zChBM, dessChM(zChBM)],
    ];
    const lgChM = (zChHM - zChBM) / cosM;
    const espChevron = couv.espChevron;
    // L ecartement de la couverture est un MAXIMUM : on arrondit le nombre au dessus.
    // Chevrons de rive au nu du bout des pannes, pas a cheval dessus.
    const xChAM = -L / 2 - dpMm + chBM / 2, xChBM = L / 2 + dpMp - chBM / 2;
    const nbChevrons = Math.max(2, Math.ceil((xChBM - xChAM) / espChevron));
    for (let i = 0; i <= nbChevrons; i++) {
      const x = xChAM + (i / nbChevrons) * (xChBM - xChAM);
      addProfilZY(x, chBM, contChM, lgChM, chHM, "Chevron");
    }
    // Un chevron porte d une panne a la suivante, le long du rampant.
    declarePortee("Chevron", pasRampM, (xChBM - xChAM) / nbChevrons);

    setPiece("Liteau");
    // Section du NF DTU 40.21 d apres l ecartement des chevrons. Les liteaux sont
    // couches DANS LA PENTE, a plat sur les chevrons : un liteau pose d aplomb laisse
    // l arete amont du chevron lui entrer dedans de 6 a 12 mm selon la pente.
    // Premier rang : son arete haute au nu de l about bas du chevron ; dernier rang au
    // nu de l about haut. Rien ne depasse des chevrons.
    const secLitM = (espChevron <= 0.45) ? [0.027, 0.040]
      : ((espChevron <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLitM = secLitM[0], lgLitM = secLitM[1];
    const sinM = Math.sin(ang);
    const zLitBM = zChBM + (lgLitM / 2) * cosM + epLitM * sinM;
    const zLitHM = zChHM - (lgLitM / 2) * cosM;
    const nbLitM = Math.max(2, Math.ceil((zLitHM - zLitBM) / Math.max(0.05, couv.espLiteau * cosM)));
    for (let i = 0; i <= nbLitM; i++) {
      const z = zLitBM + (i / nbLitM) * (zLitHM - zLitBM);
      // z = milieu de la face d appui sur le chevron ; le centre est a demi-epaisseur
      // au dessus, perpendiculairement au rampant.
      addBox(lgFilM, epLitM, lgLitM, cxFilM, dessChM(z) + (epLitM / 2) * cosM, z - (epLitM / 2) * sinM,
        woodMat, [-ang, 0, 0]);
    }

    // ===== COUVERTURE : sur les liteaux, 40 mm au dela de l about des chevrons =====
    setPiece("Divers");
    // Le dessus des liteaux est un plan parallele aux chevrons, a epLit au dessus.
    const LIFT_M = epLitM / cosM + 0.008;
    const zCvB = zChBM - SAILLIE_COUV, zCvH = zChHM;
    const yCvB = dessChM(zCvB) + LIFT_M, yCvH = dessChM(zCvH) + LIFT_M;
    const xCvA = -L / 2 - dpMm - SAILLIE_COUV, xCvB = L / 2 + dpMp + SAILLIE_COUV;   // 20 cm au dela des rives
    const somM = [
      xCvA, yCvB, zCvB,  xCvB, yCvB, zCvB,  xCvB, yCvH, zCvH,
      xCvA, yCvB, zCvB,  xCvB, yCvH, zCvH,  xCvA, yCvH, zCvH,
    ];
    const gCvM = new THREE.BufferGeometry();
    gCvM.setAttribute("position", new THREE.BufferAttribute(new Float32Array(somM), 3));
    gCvM.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(somM)), 2));
    gCvM.computeVertexNormals();
    scene.add(new THREE.Mesh(gCvM, makeRoofMaterial(couv, lgFilM, lgChM)));
    // Hauteur perpendiculaire de la couverture au dessus de la ligne des murs : sert
    // a poser les panneaux solaires 10 cm au dessus, sans constante.
    const dPerpCouvM = (dessChM(-lg / 2) + LIFT_M - Hbas) * cosM;
    console.log("[DEVIA] Monopente : " + nivM.length + " pannes alignees (dont 2 sablieres), " +
      (nbChevrons + 1) + " chevrons, " + (nbLitM + 1) + " liteaux " +
      Math.round(lgLitM * 1000) + "x" + Math.round(epLitM * 1000));

    // ===== PANNEAUX SOLAIRES (pan unique, portrait, marges strictes - le surplus n est pas pose) =====
    if (params.solaire && SOLAIRE_KWC[params.solaire]) {
      const nbPanneaux = SOLAIRE_KWC[params.solaire].nb;
      const panL = 1.95, panW = 1.13, panEp = 0.045;   // portrait : panL le long du rampant
      const margeBord = 0.35;                            // marge peripherique reglementaire de pose
      const cosAM = Math.cos(ang), sinAM = Math.sin(ang);
      const dPerpSolM = dPerpCouvM + 0.10;               // rails 10 cm au dessus de la couverture
      const panMat = new THREE.MeshStandardMaterial({ color: 0x101a2e, roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide });
      const cadreMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.7 });
      const nbColMax = Math.floor((L - 2 * margeBord) / (panW + 0.05));
      let restants = nbPanneaux;
      if (nbColMax > 0) {
        let r = 0;
        while (restants > 0) {
          const sRamp = margeBord + panL/2 + r * (panL + 0.05);
          if (sRamp + panL/2 > longueurChevron - margeBord) break;
          const nbCetteRangee = Math.min(nbColMax, restants);
          for (let c = 0; c < nbCetteRangee; c++) {
            const x = -(nbCetteRangee - 1) * (panW + 0.05) / 2 + c * (panW + 0.05);
            // conversion rampant -> monde : bas du pan a (Hbas, -lg/2), montee vers Z+
            const yP2 = Hbas + sRamp * sinAM + dPerpSolM * cosAM;
            const zP2 = -lg/2 + sRamp * cosAM - dPerpSolM * sinAM;
            const pan = new THREE.Mesh(new THREE.BoxGeometry(panW, panEp, panL), panMat);
            pan.position.set(x, yP2, zP2);
            pan.rotation.x = -ang;
            pan.castShadow = true;
            scene.add(pan);
            const cadre = new THREE.Mesh(new THREE.BoxGeometry(panW + 0.03, panEp * 0.6, panL + 0.03), cadreMat);
            cadre.position.set(x, yP2 - panEp * 0.35, zP2);
            cadre.rotation.x = -ang;
            scene.add(cadre);
            restants--;
          }
          r++;
        }
      }
      if (restants > 0) console.warn("[DEVIA] Solaire monopente : " + restants + " panneau(x) non poses - marges de pose respectees, agrandir la structure ou reduire les kWc");
    }
  };

  // ============================================================
  // HANGAR (poteaux + 2 pans, sans murs, grande portee)
  // ============================================================
  const drawHangar = (Ht = HT_SUR_DALLE) => {
    // Debord de panne au pignon, commun a toutes les pieces filantes du hangar.
    const dpH0 = Math.max(debordPanne, 0.4);
    // ===== DEPASSE DE TOITURE PAR PIGNON =====
    // Une rive NON cochee est coupee a l aplomb, comme en trad : sinon la queue de panne
    // de 40 cm ferait un debord sur les quatre cotes quoi qu on decoche.
    const dpHp = okDeb(0) ? Math.max(dpH0, depAv) : 0;   // pignon x positif = la facade
    const dpHm = okDeb(1) ? Math.max(dpH0, depAr) : 0;   // pignon x negatif
    const lgFilH = L + dpHp + dpHm;        // longueur des pieces filantes
    const cxFilH = (dpHp - dpHm) / 2;      // et leur centre, decale si une seule rive deborde
    // ===== DALLE BETON (apparente) =====
    drawDalleBeton(L, lg, 0.3);

    const hf = lg / 2 * Math.tan((pente * Math.PI) / 180);
    const ang = Math.atan(hf / (lg/2));
    const pl = (lg/2) / Math.cos(ang);
    const yFait = Ht + hf;
    const [potHB] = sec("Poteau", 0.22, 0.22); const sectionPotau = potHB; // section calculee (flambement) ou fallback

    // PLAN PORTEUR DES CHEVRONS AU FAITAGE.
    // Les pannes d aplomb remontent la ligne d appui des chevrons bien au-dessus de l apex
    // de la ferme : une faitiere posee a l apex, comme avant, ne touchait rien du tout
    // (62 cm de vide mesures). On reprend ici EXACTEMENT le decalage perpendiculaire que
    // les chevrons appliquent plus bas, pour que le dessus de la faitiere soit leur appui.
    const cosA0 = Math.cos(ang), sinA0 = Math.sin(ang);
    const arH0 = sec("Arbaletrier", 0.16, 0.16)[1];
    const [pw0, ph0] = sec("Panne", 0.12, 0.12);
    const chH0 = sec("Chevron", 0.10, 0.14)[1];
    const dPerpChev0 = arH0 / 2 + (ph0 + 0.03 - delardement) * cosA0 + pw0 * sinA0 + chH0 / 2;
    const ySousChevFaitage = yFait + (dPerpChev0 - chH0 / 2) / cosA0;
    // Section de la faitiere lue ici : le poincon doit la porter, et il est dessine avant elle.
    const [pfw, pfh] = sec("Panne faitiere", 0.16, 0.16);
    const ySousFaitiereH = ySousChevFaitage - pfh;
    const EMBREV_FAIT_H = 0.04;                     // meme embrevement qu en charpente trad

setPiece("Poteau");
    // ===== POTEAUX (specificite hangar : 4 coins + intermediaires) =====
    const nbPoteauxLong = Math.max(2, Math.ceil(L / 4));
    for (let i = 0; i <= nbPoteauxLong; i++) {
      const x = -L/2 + (i / nbPoteauxLong) * L;
      // Du nu de la dalle jusqu a l egout : meme longueur de debit qu avant.
      addBox(sectionPotau, Ht - Y0_DALLE, sectionPotau, x, Y0_DALLE + (Ht - Y0_DALLE) / 2, lg/2);   // cote Z+
      addBox(sectionPotau, Ht - Y0_DALLE, sectionPotau, x, Y0_DALLE + (Ht - Y0_DALLE) / 2, -lg/2);  // cote Z-
    }

setPiece("Sabliere");
    // ===== SABLIERES (longues poutres sur les poteaux) =====
    const [sbB, sbH] = sec("Sabliere", 0.20, 0.20);
    addBox(lgFilH, sbH, sbB, cxFilH, Ht, lg/2, woodMat);
    addBox(lgFilH, sbH, sbB, cxFilH, Ht, -lg/2, woodMat);

setPiece("Ferme");
    // ===== FERMES COMPLETES (tous les ~3m) =====
    // Dans un hangar, le portique EST poteau + ferme : une ferme posee entre deux poteaux
    // ferait travailler la sabliere en flexion sur une portee qu elle n a pas prevue.
    const nbFermes = nbPoteauxLong;
    const fermeXsH = [];
    for (let i = 0; i <= nbFermes; i++) {
      const x = -L/2 + (i / nbFermes) * L;
      fermeXsH.push(x);

      // Entrait (poutre horizontale basse)
      setPiece("Entrait");
      const [enB, enH] = sec("Entrait", 0.16, 0.16);
      addBox(enB, enH, lg, x, Ht, 0, woodMat);
      // Arbaletriers (pans inclines, section forte)
      setPiece("Arbaletrier");
      const [arB, arH] = sec("Arbaletrier", 0.16, 0.16);
      addBox(arB, arH, pl, x, Ht + hf/2, lg/4, woodMat, [ang, 0, 0]);
      addBox(arB, arH, pl, x, Ht + hf/2, -lg/4, woodMat, [-ang, 0, 0]);
      // Poincon (vertical central)
      setPiece("Poincon");
      const [poB, poH] = sec("Poincon", 0.18, 0.18);
      // Il monte jusqu a la faitiere et la recoit dans une encoche, au lieu de s arreter
      // a l apex en la laissant flotter au-dessus de lui.
      addPoinconEncoche(x, poB, poH, Ht, ySousFaitiereH + EMBREV_FAIT_H, pfw, EMBREV_FAIT_H);

      // Liens de faitage (echarpes ~45deg du poincon vers la sous-face de la faitiere)
      // Contreventement longitudinal : 2 liens par ferme intermediaire, 1 vers l interieur en pignon
      setPiece("Lien de faitage");
      const lienSecH = 0.07;
      const lienPorteeH = Math.min(0.7, L / (2 * nbFermes) - 0.1);
      if (lienPorteeH > 0.25) {
        const yHautLienH = ySousFaitiereH;
        const yBasLienH = yHautLienH - lienPorteeH;
        const premiereFermeH = (i === 0);
        const derniereFermeH = (i === nbFermes);
        if (derniereFermeH === false) addBeam(x, yBasLienH, 0, x + lienPorteeH, yHautLienH, 0, lienSecH, woodMat);
        if (premiereFermeH === false) addBeam(x, yBasLienH, 0, x - lienPorteeH, yHautLienH, 0, lienSecH, woodMat);
      }
      // Contrefiches (jambes de force, point-a-point)
      const cfBaseY = Ht + hf * 0.15;
      const cfT = 0.55;
      const cfEndY = Ht + cfT * hf;
      const cfEndZ = (lg/2) * (1 - cfT);
      setPiece("Contrefiche");
      const cfSec = sec("Contrefiche", 0.16, 0.16)[0];
      addBeam(x, cfBaseY, 0, x, cfEndY, cfEndZ, cfSec, woodMat);
      addBeam(x, cfBaseY, 0, x, cfEndY, -cfEndZ, cfSec, woodMat);
    }

setPiece("Panne faitiere");
    // ===== PANNE FAITIERE =====
    // addBox prend (dimX, dimY, dimZ) : la LARGEUR passait en hauteur, la faitiere etait
    // couchee. Le metre et l IFC enregistraient la meme erreur (section 300x200 au lieu
    // de 200x300). Hauteur = pfh, epaisseur = pfw, comme toutes les autres pieces.
    addBox(lgFilH, pfh, pfw, cxFilH, ySousFaitiereH + pfh / 2, 0, woodMat);

    // ===== PANNES D APLOMB (droites, calees par echantignoles - pattern trad) =====
    setPiece("Panne");
    const [arBH, arHH] = sec("Arbaletrier", 0.16, 0.16);
    const cosAH = Math.cos(ang), sinAH = Math.sin(ang), tanAH = Math.tan(ang);
    const nbPannesParPan = nbPannesEC5((lg / 2) / Math.cos(ang), L / Math.max(2, Math.ceil(L / 4)));
    const pasHang = ((lg / 2) / Math.cos(ang)) / (nbPannesParPan + 1);
    declarePortee("Chevron", pasHang, getCouverture(opts && opts.couverture).espChevron);
    declarePortee("Panne", 0, pasHang);
    declarePortee("Panne faitiere", 0, pasHang);
    declarePortee("Sabliere", 0, pasHang / 2 + (Math.max(depGa, depDr) + 0.10) / Math.cos(ang));
    const [pw, ph] = sec("Panne", 0.12, 0.12);
    const eEchH = 0.03;
    const pannesInfoH = [];
    for (let p = 1; p <= nbPannesParPan; p++) {
      const t = p / (nbPannesParPan + 1);
      const yRefH = Ht + hf * t + (arHH/2) * cosAH;
      const zRefH = (lg/2) * (1 - t) + (arHH/2) * sinAH;
      const yPH = yRefH + (pw/2) * tanAH + eEchH + ph/2;
      pannesInfoH.push({ zRefH, yRefH });
      addPanneDelardee(lgFilH, ph, pw, cxFilH, yPH, zRefH, tanAH, 1, delardement, woodMat);
      addPanneDelardee(lgFilH, ph, pw, cxFilH, yPH, -zRefH, tanAH, -1, delardement, woodMat);
    }

setPiece("Echantignole");
    // ===== ECHANTIGNOLES (dessus horizontal, base sur rampant, talon aval - pattern trad) =====
    const addEchantignoleH = (fx, zRef, yRef, signZ) => {
      const eB2 = arBH;                             // largeur = celle de l arbaletrier
      const eEch2 = 0.03;                           // epaisseur conservee au nu amont
      const tT = 0.05;                              // epaisseur du talon
      const hT = 0.06;                              // hauteur du talon
      const yTop = yRef + (pw/2) * tanAH + eEch2;   // dessus horizontal = sous-face de la panne
      const z1 = zRef - pw/2;                      // nu AMONT de la panne : la cale s y arrete net
      const z2 = zRef + pw/2;                      // nu aval de la panne
      const z3 = z2 + tT;                           // arriere du talon
      const yB = yTop - eEch2;                      // pied amont, sur l extrados
      const yD = yB - (z3 - z1) * tanAH;             // pied aval, sur l extrados
      const s = signZ;
      // Section dans le plan (z, y) : trapeze + talon. Elle n est PAS convexe, d ou
      // l extrusion (comme la tete du poincon) : l eventail de triangles debordait.
      const cont = [[yTop, z1], [yTop, z2], [yTop + hT, z2], [yTop + hT, z3], [yD, z3], [yB, z1]];
      const shp = new THREE.Shape();
      shp.moveTo(s * cont[0][1], cont[0][0]);
      for (let q = 1; q < cont.length; q++) shp.lineTo(s * cont[q][1], cont[q][0]);
      shp.closePath();
      // 2 mm de plus de chaque cote : a largeur EGALE, les flancs de la cale tombent
      // exactement dans ceux de l arbaletrier, les deux faces se disputent la meme
      // profondeur et la cale apparait decoupee. Le metre et l IFC gardent eB2.
      const eDess = eB2 + 0.004;
      const g = new THREE.ExtrudeGeometry(shp, { depth: eDess, bevelEnabled: false });
      const m = new THREE.Mesh(g, woodMat);
      m.rotation.y = -Math.PI / 2;                  // le contour part sur Z, l extrusion sur X
      m.position.set(fx + eDess / 2, 0, 0);
      m.castShadow = true;
      scene.add(m);
      // Le metre garde la cale nominale, mais l IFC recevait une BOITE centree sur la
      // face du dessus : elle remontait d une demi-hauteur et penetrait dans la panne.
      const yCe = (yD + yTop + hT) / 2, zCe = s * (z1 + z3) / 2;
      let ptsE = cont.map((q) => [q[0] - yCe, s * q[1] - zCe]);
      let aireE = 0;
      for (let q = 0; q < ptsE.length; q++) {
        const u = ptsE[q], w = ptsE[(q + 1) % ptsE.length];
        aireE += u[0] * w[1] - w[0] * u[1];
      }
      if (aireE < 0) ptsE = ptsE.slice().reverse();   // profil IFC : aire positive obligatoire
      logPiece(eB2, (yTop - yD) + hT, pw + tT, { pos: [fx, yCe, zCe], rot: null, quat: null });
      metre[metre.length - 1].profil = { pts: ptsE, len: eB2, axe: "x" };
    };
    pannesInfoH.forEach((pi) => {
      fermeXsH.forEach((fx) => {
        addEchantignoleH(fx, pi.zRefH, pi.yRefH, 1);
        addEchantignoleH(fx, pi.zRefH, pi.yRefH, -1);
      });
    });

    setPiece("Chevron");
    // ===== CHEVRONS : CALEPINAGE PAR TRAVEE (repartis entre les fermes, entraxe maxi 0.6m) =====
    const ENTRAXE_CHEVRON_MAX_H = 0.6;
    const [chB, chH] = sec("Chevron", 0.10, 0.14);
    const chevronXsH = [];
    for (let t = 0; t < fermeXsH.length - 1; t++) {
      const x0 = fermeXsH[t], x1 = fermeXsH[t + 1];
      const travee = x1 - x0;
      const nbInter = Math.max(0, Math.ceil(travee / ENTRAXE_CHEVRON_MAX_H) - 1);
      for (let j = 1; j <= nbInter; j++) {
        chevronXsH.push(x0 + (j / (nbInter + 1)) * travee);
      }
    }
    // Chevrons poses SUR les pannes d aplomb (offset perpendiculaire - pattern trad)
    // Le chevron porte sur l arete AVAL du dessus de la panne, moins le delardement :
    // la largeur de la panne entre donc dans la hauteur du plan porteur.
    const dPerpChevH = arHH/2 + (ph + eEchH - delardement) * cosAH + pw * sinAH + chH/2;
    // Chevron = prisme a COUPES VERTICALES (pattern trad) : onglet au faitage (z=0),
    // coupe d aplomb a l egout. Rampant du pan : y(z) = Ht + hf - z x tan(ang)
    const addChevronOngletH = (x, signZ) => {
      const dv = (dPerpChevH - chH/2) / cosAH;
      const dvH = chH / cosAH;
      const yLigneH = (z) => Ht + hf - z * tanAH;
      // Le chevron depasse de la sabliere du cote demande : la ligne de rampant se
      // prolonge telle quelle, l about reste d aplomb.
      const zE = lg/2 + ((signZ === 1) ? depGa : depDr);
      const yB0 = yLigneH(0) + dv,  yH0 = yB0 + dvH;
      const yBE = yLigneH(zE) + dv, yHE = yBE + dvH;
      const x1 = x - chB/2, x2 = x + chB/2;
      const s = signZ;
      const pos = [];
      const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
      const A1=[x1,yB0,0], B1=[x1,yH0,0], C1=[x1,yHE,s*zE], D1=[x1,yBE,s*zE];
      const A2=[x2,yB0,0], B2=[x2,yH0,0], C2=[x2,yHE,s*zE], D2=[x2,yBE,s*zE];
      quad(A1,B1,C1,D1); quad(A2,D2,C2,B2);
      quad(B1,B2,C2,C1);
      quad(A1,D1,D2,A2);
      quad(A1,A2,B2,B1);
      quad(D1,C1,C2,D2);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, woodMat);
      m.castShadow = true;
      scene.add(m);
      // Abouts a l aplomb, comme l arbaletrier : onglet au faitage, coupe d aplomb a l egout.
      const yCh = (yB0 + yHE) / 2, zCh = s * zE / 2;
      logPiece(chB, chH, zE / cosAH, { pos: [x, yCh, zCh], rot: [s * ang, 0, 0], quat: null });
      metre[metre.length - 1].profil = { pts: profilTrigo([
        [yB0 - yCh, 0 - zCh], [yH0 - yCh, 0 - zCh],
        [yHE - yCh, s * zE - zCh], [yBE - yCh, s * zE - zCh],
      ]), len: chB, axe: "x" };
    };
    // Chevrons au droit des fermes aussi (poses sur les pannes, au-dessus des arbaletriers)
    fermeXsH.forEach((fx) => chevronXsH.push(fx));
    chevronXsH.forEach((x) => {
      addChevronOngletH(x, 1);
      addChevronOngletH(x, -1);
    });

    // ===== COUVERTURE (2 pans) - texture tuile en realiste, transparent en technique =====
    const couv = getCouverture(opts && opts.couverture);
    const dPerp = dPerpChevH + chH/2 + 0.04;
    // Toit prolonge jusqu au faitage (meme compensation que les chevrons A2)
    const ralT = dPerp * tanAH;
    const plToit = pl + ralT;
    const dY = dPerp * Math.cos(ang) + (ralT/2) * sinAH;
    const dZ = dPerp * Math.sin(ang) - (ralT/2) * cosAH;
    // Les deux pans peuvent avoir des debords d egout differents : chacun a donc sa
    // propre longueur de rampant, et glisse vers le bas de la moitie de sa rallonge.
    const posePanH = (sgn, depEgout) => {
      const extB = depEgout / cosAH;
      const plP = plToit + extB;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(lgFilH, plP),
        makeRoofMaterial(couv, lgFilH, plP));
      m.position.set(cxFilH, Ht + hf/2 + dY - (extB/2) * sinAH,
        sgn * (lg/4 + dZ + (extB/2) * cosAH));
      m.rotation.x = sgn * (ang - Math.PI/2);
      scene.add(m);
    };
    posePanH(1, depGa);
    posePanH(-1, depDr);

    // ===== PANNEAUX SOLAIRES (pan Z+, portrait, marges strictes - le surplus n est pas pose) =====
    if (params.solaire && SOLAIRE_KWC[params.solaire]) {
      const nbPanneaux = SOLAIRE_KWC[params.solaire].nb;
      const panL = 1.95, panW = 1.13, panEp = 0.045;   // portrait : panL le long du rampant (comme la trad)
      const margeBord = 0.35;                            // marge peripherique reglementaire de pose
      const dPerpSolH = dPerp + 0.10;                    // rails ~10cm au-dessus de la couverture
      const panMat = new THREE.MeshStandardMaterial({ color: 0x101a2e, roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide });
      const cadreMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.7 });
      const nbColMax = Math.floor((L - 2 * margeBord) / (panW + 0.05));
      let restants = nbPanneaux;
      if (nbColMax > 0) {
        let r = 0;
        while (restants > 0) {
          const sRamp = margeBord + panL/2 + r * (panL + 0.05);
          if (sRamp + panL/2 > pl - margeBord) break;
          const nbCetteRangee = Math.min(nbColMax, restants);
          for (let c = 0; c < nbCetteRangee; c++) {
            const x = -(nbCetteRangee - 1) * (panW + 0.05) / 2 + c * (panW + 0.05);
            const yP2 = Ht + sRamp * sinAH + dPerpSolH * cosAH;
            const zP2 = lg/2 - sRamp * cosAH + dPerpSolH * sinAH;
            const pan = new THREE.Mesh(new THREE.BoxGeometry(panW, panEp, panL), panMat);
            pan.position.set(x, yP2, zP2);
            pan.rotation.x = ang;
            pan.castShadow = true;
            scene.add(pan);
            const cadre = new THREE.Mesh(new THREE.BoxGeometry(panW + 0.03, panEp * 0.6, panL + 0.03), cadreMat);
            cadre.position.set(x, yP2 - panEp * 0.35, zP2);
            cadre.rotation.x = ang;
            scene.add(cadre);
            restants--;
          }
          r++;
        }
      }
      if (restants > 0) console.warn("[DEVIA] Solaire hangar : " + restants + " panneau(x) non poses - marges de pose respectees, agrandir la structure ou reduire les kWc");
    }
  };

  // ============================================================
  // APPENTIS (toit 1 pan accole a un mur arriere haut)
  // ============================================================
  const drawTerrasse = () => {
    // ===== DEUX TERRASSES EN UNE, SELON params.appuis =====
    // "dalle"    : dalle beton, CADRE de lambourdes de 45 coupe a l onglet dans les
    //              angles, lambourdes intermediaires aboutees dedans, lames vissees.
    // "ossature" : plots beton -> poteaux bois -> poutres MOISEES boulonnees de part et
    //              d autre du poteau -> solives en travers suspendues dans des sabots,
    //              dessus affleurant -> lames.
    const modeT = ((params && params.appuis) === "dalle") ? "dalle" : "ossature";
    const epLame = 0.028, lgLame = 0.145, jeuLame = 0.005;
    // Entraxe des supports de lame : c est la charge PONCTUELLE qui commande (2 kN sur
    // 50x50, EN 1991-1-1), pas la charge repartie. Meme regle que le balcon.
    const ENTRAXE_LAME = 0.45;
    const LONGUEUR_MAX_POUTRE = 5.0;             // longueur de debit en bois massif
    const hStruct = Math.max(Ht, 0.25);          // dessus des lames
    const yDessousLame = hStruct - epLame;       // tout le bois s arrete la

    // Charges d une terrasse : les memes qu un balcon (EN 1991-1-1 cat. A).
    const qELUt = 1.35 * EC5_BALCON_G + 1.5 * EC5_BALCON_Q;
    const qSLSt = EC5_BALCON_G + EC5_BALCON_Q;
    const fmdT = 24 * 0.9 / 1.3, EmT = 11000 * 1000;
    const porteeAdm = (b, h, wE, wS, cap) => Math.min(
      Math.sqrt(8 * ((b * h * h / 6) * fmdT * 1000) / wE),
      Math.pow((384 * EmT * (b * h * h * h / 12)) / (5 * wS * 300), 1 / 3), cap);

    if (modeT === "dalle") {
      // ===== DALLE BETON =====
      const epDalle = 0.15;
      const yHautDalle = yDessousLame - 0.045;        // 45 mm de lambourde entre les deux
      addBox(L + 0.1, epDalle, lg + 0.1, 0, yHautDalle - epDalle / 2, 0, dalleMat);

      // ===== LAMBOURDES 45 SUR LA DALLE =====
      // 45 mm, c est la lambourde elle-meme : c est elle qui ventile la sous-face des
      // lames. Le cadre peripherique est coupe a l onglet, les intermediaires s aboutent.
      setPiece("Lambourde");
      const lamH = 0.045, lamB = 0.07;
      poseCadreOnglet(L / 2, lg / 2, lamB, yHautDalle, lamH, woodMat);
      // Intermediaires dans le sens lg : perpendiculaires aux lames, donc c est leur
      // ecartement SELON X qui fixe la portee de la lame.
      const nbTravLam = Math.max(1, Math.ceil((L - lamB) / ENTRAXE_LAME));
      const lgLamb = lg - 2 * lamB;
      for (let k = 1; k < nbTravLam; k++) {
        const x = -L / 2 + lamB / 2 + (k / nbTravLam) * (L - lamB);
        addBox(lamB, lamH, lgLamb, x, yHautDalle + lamH / 2, 0, woodMat);
      }
      console.log("[DEVIA] Terrasse sur dalle : lambourdes 45x70 a " +
        ((L - lamB) / nbTravLam).toFixed(3) + " m, cadre a l onglet, " +
        (nbTravLam - 1) + " intermediaires");
    } else {
      // ===== OSSATURE BOIS COMPLETE =====
      const [soB, soH] = sec("Solive", 0.08, 0.20);
      const [moB, moH] = sec("Porteuse", 0.10, 0.24);
      const [potB] = sec("Poteau", 0.12, 0.12);
      // 1) Files de moises : c est la SOLIVE qui fixe leur ecartement.
      const porteeSol = porteeAdm(soB, soH, qELUt * ENTRAXE_LAME, qSLSt * ENTRAXE_LAME, LONGUEUR_MAX_POUTRE);
      const nbTravZ = Math.max(1, Math.ceil(lg / porteeSol));
      const nbFiles = nbTravZ + 1;
      const ecartFiles = lg / nbTravZ;
      // 2) Poteaux sous les moises : c est la MOISE qui fixe leur entraxe. Elle est
      //    double, donc chaque moitie ne reprend que la moitie de la bande.
      const wMoiELU = qELUt * ecartFiles / 2, wMoiSLS = qSLSt * ecartFiles / 2;
      const porteeMoi = porteeAdm(moB, moH, wMoiELU, wMoiSLS, LONGUEUR_MAX_POUTRE);
      let nbTravX = Math.max(1, Math.ceil(L / porteeMoi));
      while ((((L - potB) / nbTravX + potB / 2) > (LONGUEUR_MAX_POUTRE + 0.001)) && (nbTravX < 40)) {
        nbTravX = nbTravX + 1;
      }
      const nbPotX = nbTravX + 1;
      const xPotT = (i) => (-L / 2 + potB / 2 + (i / nbTravX) * (L - potB));
      const zFile = (j) => (-lg / 2 + (j / nbTravZ) * lg);
      const yHautBois = yDessousLame;                  // moises et solives affleurent
      const yBasMoise = yHautBois - moH;
      // 3) Plots beton sous chaque poteau
      setPiece("Plot");
      const plotMat = new THREE.MeshStandardMaterial({ color: 0x9a9aa0, roughness: 0.9, metalness: 0.0 });
      const hPlot = Math.min(0.2, Math.max(0.08, yBasMoise * 0.25));
      for (let j = 0; j < nbFiles; j++) {
        for (let i = 0; i < nbPotX; i++) {
          addBox(0.25, hPlot, 0.25, xPotT(i), hPlot / 2, zFile(j), plotMat);
          // addBox ne consigne que le bois et le beton : une piece dessinee avec son
          // propre materiau sort du metre en silence. On la consigne a la main.
          logPiece(0.25, hPlot, 0.25, { pos: [xPotT(i), hPlot / 2, zFile(j)], rot: null, quat: null }, "Plot", "beton");
        }
      }
      // 4) Poteaux bois, du plot jusqu au nu superieur : la moise les enserre.
      setPiece("Poteau");
      const hPotT = yHautBois - hPlot;
      for (let j = 0; j < nbFiles; j++) {
        for (let i = 0; i < nbPotX; i++) {
          addBox(potB, hPotT, potB, xPotT(i), hPlot + hPotT / 2, zFile(j));
        }
      }
      // 5) MOISES : deux poutres boulonnees de part et d autre du poteau, debitees en
      //    troncons qui aboutent SUR un poteau et jamais au-dela de la longueur de debit.
      setPiece("Porteuse");
      for (let j = 0; j < nbFiles; j++) {
        for (const sg of [-1, 1]) {
          const zM = zFile(j) + sg * (potB / 2 + moB / 2);
          for (let k = 0; k < nbTravX; k++) {
            const x0 = (k === 0) ? (-L / 2) : xPotT(k);
            const x1 = (k === (nbTravX - 1)) ? (L / 2) : xPotT(k + 1);
            addBox(x1 - x0, moH, moB, (x0 + x1) / 2, yBasMoise + moH / 2, zM, woodMat);
          }
        }
      }
      // 6) SOLIVES en travers, suspendues entre deux files, dessus affleurant.
      setPiece("Solive");
      const nbTravSol = Math.max(1, Math.ceil((L - soB) / ENTRAXE_LAME));
      const xSol = (i) => (-L / 2 + soB / 2 + (i / nbTravSol) * (L - soB));
      const ySolT = yHautBois - soH / 2;
      for (let j = 0; j < nbTravZ; j++) {
        const z0 = zFile(j) + potB / 2 + moB, z1 = zFile(j + 1) - potB / 2 - moB;
        for (let i = 0; i <= nbTravSol; i++) {
          addBox(soB, soH, z1 - z0, xSol(i), ySolT, (z0 + z1) / 2, woodMat);
        }
      }
      // 7) SABOTS : deux par solive, sur la face de la moise qui la recoit.
      setPiece("Sabot");
      const sabotMat = new THREE.MeshStandardMaterial({ color: 0x9aa0ab, roughness: 0.55, metalness: 0.75 });
      for (let j = 0; j < nbTravZ; j++) {
        const z0 = zFile(j) + potB / 2 + moB, z1 = zFile(j + 1) - potB / 2 - moB;
        for (let i = 0; i <= nbTravSol; i++) {
          for (const zS of [z0 + 0.03, z1 - 0.03]) {
            addBox(soB + 0.008, soH * 0.75, 0.06, xSol(i), ySolT - soH * 0.1, zS, sabotMat);
            logPiece(soB + 0.008, soH * 0.75, 0.06, { pos: [xSol(i), ySolT - soH * 0.1, zS], rot: null, quat: null }, "Sabot", "acier");
          }
        }
      }
      console.log("[DEVIA] Terrasse ossature : " + (nbFiles * nbPotX) + " plots et poteaux, " +
        nbFiles + " files de moises a " + ecartFiles.toFixed(2) + " m, poteaux a " +
        ((L - potB) / nbTravX).toFixed(2) + " m, solives a " +
        ((L - soB) / nbTravSol).toFixed(3) + " m");
    }

    // ===== LAMES DE TERRASSE (sens L, en travers des supports) =====
    setPiece("Lame de terrasse");
    const calepT = calepinerLames(lg, lgLame, jeuLame);
    calepT.lames.forEach((la) => {
      addBox(L, epLame, la.w, 0, hStruct - epLame / 2, -lg / 2 + la.c, woodMat);
    });
    console.log("[DEVIA] Terrasse : " + calepT.lames.length + " lames sur " + lg.toFixed(2) +
      " m, jeu " + Math.round(calepT.jeu * 1000) + " mm" +
      ((calepT.refendue > 0) ? (", derniere refendue a " + Math.round(calepT.refendue * 1000) + " mm") : ""));

    // ===== BANDEAU DE RIVE, A L ONGLET DANS LES ANGLES =====
    // Coupe a 45 dans les quatre angles : aucun bout de fil n apparait sur la tranche.
    setPiece("Planche de rive");
    const epRive = 0.022;
    const hRive = (modeT === "dalle") ? (0.045 + epLame + 0.02) : (sec("Porteuse", 0.10, 0.24)[1] + epLame + 0.02);
    poseCadreOnglet(L / 2 + epRive, lg / 2 + epRive, epRive, hStruct - hRive, hRive, woodMat);
  };

  const drawSasLiaison = () => {
    // Sas de liaison a toit plat : parois laterales en ossature bois complete
    // (lisse basse + montants 45x120 entraxe 60 + lisse haute), murailleres
    // d appui aux pignons, solives, panneau OSB 22, etancheite, bandeaux de rive
    const [soB, soH] = sec("Solive", 0.08, 0.20);
    const [ppB, ppH] = sec("Muraillere", 0.12, 0.32);
    const hToit = Math.max(Ht, 2.2);
    const yMur = hToit - ppH / 2;
    const ySolive = hToit - soH / 2;
    const xMur = L / 2 - ppB / 2;

    // ===== 2 MURAILLERES (aux pignons d appui sur les volumes voisins) =====
    setPiece("Muraillere");
    addBox(ppB, ppH, lg, xMur, yMur, 0, woodMat);
    addBox(ppB, ppH, lg, -xMur, yMur, 0, woodMat);

    // ===== SOLIVES (portee entre les murailleres, entraxe ~50 cm) =====
    setPiece("Solive");
    const portee = L - 2 * ppB;
    const nbSolives = Math.max(2, Math.round(lg / 0.5) + 1);
    for (let i = 0; i < nbSolives; i++) {
      const z = -lg/2 + soB/2 + (i / (nbSolives - 1)) * (lg - soB);
      addBox(portee, soH, soB, 0, ySolive, z, woodMat);
    }

    // ===== PAROIS LATERALES EN OSSATURE BOIS (lisses + montants entraxe 60) =====
    const [moB, moH] = sec("Montant", 0.045, 0.12);
    const [, liH] = sec("Lisse", 0.045, 0.12);
    const hHautOss = hToit - soH;
    const hMontant = Math.max(0.3, hHautOss - 2 * liH);
    const lOss = L - 2 * ppB;
    for (const sz of [-1, 1]) {
      const zParoi = sz * (lg / 2 - moH / 2);
      setPiece("Lisse");
      addBox(lOss, liH, moH, 0, liH / 2, zParoi, woodMat);
      addBox(lOss, liH, moH, 0, hHautOss - liH / 2, zParoi, woodMat);
      setPiece("Montant");
      const nbMont = Math.max(2, Math.round(lOss / 0.6) + 1);
      for (let i = 0; i < nbMont; i++) {
        const x = -lOss/2 + moB/2 + (i / (nbMont - 1)) * (lOss - moB);
        addBox(moB, hMontant, moH, x, liH + hMontant / 2, zParoi, woodMat);
      }
    }

    // ===== PANNEAU OSB 22 mm (au metre) + ETANCHEITE (membrane) =====
    setPiece("Panneau OSB");
    addBox(L, 0.022, lg, 0, hToit + 0.011, 0, woodMat);
    const etancheMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.95 });
    const memb = new THREE.Mesh(new THREE.BoxGeometry(L, 0.006, lg), etancheMat);
    memb.position.set(0, hToit + 0.022 + 0.003, 0);
    scene.add(memb);

    // ===== BANDEAUX DE RIVE (gouttereaux) =====
    setPiece("Bandeau de rive");
    for (const sz of [-1, 1]) {
      addBox(L, 0.2, 0.027, 0, hToit - 0.05, sz * (lg / 2 + 0.02), woodMat);
    }
  };

  const drawEtage = () => {
    // Etage sur solivage type Cadwork : solives ENTRE les murailleres, dessus affleurant
    // Poteaux peripheriques (entraxe max 3m) -> murailleres en rive -> solives a fleur entre les deux
    const [soB, soH] = sec("Solive", 0.08, 0.20);
    const [ppB, ppH] = sec("Muraillere", 0.12, 0.32);
    const [potB] = sec("Poteau", 0.14, 0.14);
    const hPlancher = Math.max(Ht, 2.2);             // niveau du dessus (solives ET murailleres)
    const yMur = hPlancher - ppH / 2;                // murailleres : dessus a hPlancher
    const ySolive = hPlancher - soH / 2;             // solives : dessus a hPlancher (affleurant)
    const hPot = hPlancher - ppH;                    // tete de poteau sous la muraillere
    const zMur = lg / 2 - ppB / 2;                   // murailleres en rive
    // Le poteau est plus large que la muraillere (150 contre 120) : centre sur le meme
    // axe, son nu EXTERIEUR sortait de 15 mm. On le cale sur le nu du batiment.
    const zPot = lg / 2 - potB / 2;
    const lgSolive = lg - 2 * ppB;                  // s arretent contre les murailleres

    // ===== PORTEE DE LA MURAILLERE, ET LONGUEUR MAXI DE DEBIT =====
    // Avant : entraxe des poteaux a 3 m en dur, et la muraillere sortait en UNE piece de
    // la longueur du batiment - 10 m de bois massif, ca ne se livre pas. Desormais c est
    // la portee calculee qui commande, plafonnee par la longueur de debit, et chaque
    // about de muraillere tombe SUR un poteau.
    const LONGUEUR_MAX_POUTRE = 5.0;                // bois massif courant
    const gPlanch = EC5_PLANCHER_REV + EC5_POIDS_CHARPENTE;
    const qELUp = 1.35 * gPlanch + 1.5 * EC5_PLANCHER_Q;   // kN/m2
    const qSLSp = gPlanch + EC5_PLANCHER_Q;                // kN/m2
    const bandeMur = lgSolive / 2;                  // elle reprend une demi-portee de solive
    const wMurELU = qELUp * bandeMur, wMurSLS = qSLSp * bandeMur;
    const Wmur = ppB * ppH * ppH / 6, Imur = ppB * ppH * ppH * ppH / 12;
    const fmdP = 24 * 0.9 / 1.3, EmP = 11000 * 1000;
    const porteeMur = Math.min(
      Math.sqrt(8 * (Wmur * fmdP * 1000) / wMurELU),             // flexion ELU
      Math.pow((384 * EmP * Imur) / (5 * wMurSLS * 300), 1 / 3), // fleche <= L/300
      LONGUEUR_MAX_POUTRE);
    let nbTravP = Math.max(1, Math.ceil(L / porteeMur));
    // Les travees de rive sont un demi-poteau plus longues : c est sur elles qu on verifie.
    while ((((L - potB) / nbTravP + potB / 2) > (LONGUEUR_MAX_POUTRE + 0.001)) && (nbTravP < 40)) {
      nbTravP = nbTravP + 1;
    }
    const nbPotX = nbTravP + 1;
    const xPot = (i) => (-L/2 + potB/2 + (i / nbTravP) * (L - potB));
    const entraxePot = (L - potB) / nbTravP;

    // ===== POTEAUX (2 files laterales sous les murailleres, entraxe max 3m) =====
    // Uniquement si le plancher est autoporte : sur murs porteurs (sous-sol maconne),
    // les solives reposent sur les murailleres et leurs sabots, sans poteau bois.
    const appuisEtage = ((params && params.appuis) === "murs") ? "murs" : "poteaux";
    if (appuisEtage === "poteaux") {
      setPiece("Poteau");
      for (const zf of [-zPot, zPot]) {
        for (let i = 0; i < nbPotX; i++) {
          addBox(potB, hPot, potB, xPot(i), hPot / 2, zf);
        }
      }
      // ===== LIENS DE CONTREVENTEMENT =====
      // Deux files de poteaux et des poutres posees dessus, sans aucune triangulation :
      // dans le sens de la longueur le portique est un mecanisme, rien ne l empeche de se
      // coucher. Un lien a la tete de chaque poteau ferme le triangle. En travers, ce sont
      // les solives et le panneau de plancher colle-visse qui font diaphragme.
      setPiece("Lien");
      const lienSec = Math.min(sec("Lien", 0.10, 0.10)[0], potB - 0.02);
      const LIEN = Math.min(1.0, entraxePot / 2 - 0.15, hPot * 0.45);
      // ===== UN LIEN TAILLE, PAS UNE BARRE POSEE EN BIAIS =====
      // addBeam coupe les deux abouts D EQUERRE sur l axe de la piece : le pied passait
      // au travers du poteau et la tete ne touchait la muraillere que par une arete.
      // Un lien se taille sur les pieces qu il rejoint : PIED D APLOMB contre le poteau,
      // TETE A L HORIZONTALE sous la muraillere. A 45 degres, chacune de ces coupes
      // mesure la section x racine de 2, et les deux faces longues restent paralleles.
      // Pied et tete mordent de 20 mm dans la piece d en face : sans ce recouvrement,
      // deux faces coplanaires se disputent la profondeur et se dessinent par plaques.
      const MORS_LIEN = 0.02;
      const addLienTaille = (xP, zf, sg) => {
        const xF = xP + sg * (potB / 2 - MORS_LIEN);   // pied, dans la face du poteau
        const yT = hPot + MORS_LIEN;                   // tete, sous la muraillere
        const run = LIEN - potB / 2;                   // course reelle a 45 degres
        const yF = yT - run;
        const d = lienSec * Math.SQRT2;                // hauteur des coupes
        const pts = [[xF, yF], [xF + sg * run, yT], [xF + sg * (run + d), yT], [xF, yF - d]];
        // Winding trigo impose, sinon ExtrudeGeometry sort les normales a l envers.
        let aire = 0;
        for (let k = 0; k < pts.length; k++) {
          const q = pts[(k + 1) % pts.length];
          aire += pts[k][0] * q[1] - q[0] * pts[k][1];
        }
        const ordre = (aire < 0) ? pts.slice().reverse() : pts;
        const sh = new THREE.Shape();
        sh.moveTo(ordre[0][0], ordre[0][1]);
        for (let k = 1; k < ordre.length; k++) sh.lineTo(ordre[k][0], ordre[k][1]);
        sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, { depth: lienSec, bevelEnabled: false });
        const mesh = new THREE.Mesh(g, woodMat);
        mesh.position.set(0, 0, zf - lienSec / 2);
        mesh.castShadow = true;
        scene.add(mesh);
        // Debit : longueur hors tout mesuree SUR l axe du lien, coupes comprises.
        const debit = run * Math.SQRT2 + 2 * lienSec;
        const cx = (xF + xF + sg * (run + d)) / 2, cy = (yT + yF - d) / 2;
        logPiece(lienSec, lienSec, debit, { pos: [cx, cy, zf], rot: [0, 0, sg * Math.PI / 4], quat: null });
      };
      if (LIEN > 0.25) {
        for (const zf of [-zPot, zPot]) {
          for (let i = 0; i < nbPotX; i++) {
            for (const sg of [-1, 1]) {
              const auBord = ((i === 0) && (sg === -1)) || ((i === nbPotX - 1) && (sg === 1));
              if (auBord === true) continue;
              addLienTaille(xPot(i), zf, sg);
            }
          }
        }
        console.log("[DEVIA] Etage : " + (nbPotX * 2) + " poteaux a " + entraxePot.toFixed(2) +
          " m, liens de " + Math.round(LIEN * 100) + " cm a chaque tete");
      }
    } else {
      console.log("[DEVIA] Plancher sur murs porteurs : aucun poteau bois chiffre");
      // NIVEAU ENTERRE : jusqu ici le plancher flottait au-dessus du vide. On dessine le volume
      // maconne qui le porte - 4 murs peripheriques + dalle basse - uniquement quand le volume
      // est reellement enterre (pose negative). Sur des murs existants hors sol, ces murs
      // appartiennent au batiment en place et n ont pas a etre representes ni chiffres.
      const poseEtage = (params && typeof params.pose === "number") ? params.pose : 0;
      if (poseEtage < -0.05) {
        const epSS = 0.2;
        addBox(L, hPot, epSS, 0, hPot / 2, lg / 2 - epSS / 2, betonMat);
        addBox(L, hPot, epSS, 0, hPot / 2, -lg / 2 + epSS / 2, betonMat);
        addBox(epSS, hPot, lg - 2 * epSS, L / 2 - epSS / 2, hPot / 2, 0, betonMat);
        addBox(epSS, hPot, lg - 2 * epSS, -L / 2 + epSS / 2, hPot / 2, 0, betonMat);
        drawDalleBeton(L, lg, 0);
        console.log("[DEVIA] Niveau enterre : 4 murs beton de " + hPot.toFixed(2) + " m et dalle basse (hors chiffrage bois)");
      }
    }

    // ===== 2 MURAILLERES (sens L, en rive, sur les tetes de poteaux) =====
    // Debitee en troncons qui aboutent SUR un poteau, jamais plus longs que le debit.
    setPiece("Muraillere");
    for (const zf of [zMur, -zMur]) {
      for (let k = 0; k < nbTravP; k++) {
        const x0 = (k === 0) ? (-L/2) : xPot(k);
        const x1 = (k === (nbTravP - 1)) ? (L/2) : xPot(k + 1);
        addBox(x1 - x0, ppH, ppB, (x0 + x1) / 2, yMur, zf, woodMat);
      }
    }
    console.log("[DEVIA] Etage : muraillere, portee admissible " + porteeMur.toFixed(2) +
      " m -> " + nbTravP + " troncons");

    // ===== SOLIVES (sens lg, ENTRE les murailleres, dessus affleurant) =====
    setPiece("Solive");
    const remedeP = (params && params.remede) || "";
    const entraxeSol = remedeP === "dense" ? 0.4 : 0.5;
    const nbSolives = Math.max(2, Math.round(L / entraxeSol) + 1);
    if (remedeP === "porteuse") {
      // Poutre porteuse centrale : les solives portent en DEUX travees
      const [pbB, pbH] = sec("Poutre porteuse", 0.12, 0.30);
      setPiece("Poutre porteuse");
      addBox(L, pbH, pbB, 0, ySolive - soH / 2 - pbH / 2, 0, woodMat);
      if (appuisEtage === "poteaux") {
        setPiece("Poteau");
        const hPotC = ySolive - soH / 2 - pbH;
        for (let i = 0; i < nbPotX; i++) {
          addBox(potB, hPotC, potB, xPot(i), hPotC / 2, 0);
        }
      }
      setPiece("Solive");
      const demi = (lgSolive - pbB) / 2;
      for (let i = 0; i < nbSolives; i++) {
        const x = -L/2 + soB/2 + (i / (nbSolives - 1)) * (L - soB);
        for (const sz of [-1, 1]) {
          addBox(soB, soH, demi, x, ySolive, sz * (pbB / 2 + demi / 2), woodMat);
        }
      }
      console.log("[DEVIA] Plancher : poutre porteuse centrale, solives en 2 travees de " + demi.toFixed(2) + " m");
    } else {
      for (let i = 0; i < nbSolives; i++) {
        const x = -L/2 + soB/2 + (i / (nbSolives - 1)) * (L - soB);
        addBox(soB, soH, lgSolive, x, ySolive, 0, woodMat);
      }
      if (remedeP === "dense") console.log("[DEVIA] Plancher : solivage resserre a 40 cm");
    }

    // ===== SABOTS METALLIQUES : 2 par solive, aux appuis sur les murailleres =====
    setPiece("Sabot");
    const sabotMat = new THREE.MeshStandardMaterial({ color: 0x9aa0ab, roughness: 0.55, metalness: 0.75 });
    for (let i = 0; i < nbSolives; i++) {
      const x = -L/2 + soB/2 + (i / (nbSolives - 1)) * (L - soB);
      for (const sz of [-1, 1]) {
        const zS = sz * (lgSolive / 2 - 0.03);
        addBox(soB + 0.008, soH * 0.75, 0.06, x, ySolive - soH * 0.1, zS, sabotMat);
        logPiece(soB + 0.008, soH * 0.75, 0.06, { pos: [x, ySolive - soH * 0.1, zS], rot: null, quat: null }, "Sabot", "acier");
      }
    }

    // ===== PANNEAU DE PLANCHER (pose sur les solives, chiffre au m2) =====
    setPiece("Panneau plancher");
    const realPan = (opts && opts.mode) === "realiste";
    const panMat = new THREE.MeshStandardMaterial({
      color: realPan === true ? 0xc9a978 : 0xb99a6a,
      roughness: 0.9,
      transparent: realPan === false,
      opacity: realPan === true ? 1.0 : 0.28,
      depthWrite: realPan === true,
    });
    addBox(L, 0.022, lg, 0, hPlancher + 0.011, 0, panMat);
  };

  const drawBalcon = () => {
    // Balcon bois en porte-a-faux : mur d'ancrage + muraillere + solives console + rive + lames
    // L = largeur le long du mur, lg = profondeur du porte-a-faux
    const [soB, soH] = sec("Solive balcon", 0.08, 0.22);
    const epLame = 0.028;
    const lgLame = 0.145;
    const jeuLame = 0.005;
    const hBalcon = Math.max(Ht, 2.5);              // niveau du dessus des lames
    const yDessusSolive = hBalcon - epLame;
    const ySolive = yDessusSolive - soH / 2;

    // ===== MUR D'ANCRAGE (beton) - masque si le balcon est ancre sur un batiment de la scene =====
    if (!(opts && opts.sansMurAncrage)) {
      setPiece("Divers");
      addBox(L + 1.2, hBalcon + 1.2, 0.2, 0, (hBalcon + 1.2) / 2, -0.1, betonMat);
    }

    // ===== MURAILLERE =====
    // Sa section fixe la largeur d appui contre le mur, mais elle est DESSINEE plus bas,
    // dans la serie des poutres filantes, pour rester exactement a leur niveau.
    const [muB, muH] = sec("Muraillere", 0.10, 0.24);

    // ===== POUTRES FILANTES, ET PLUS DE SOLIVES =====
    // Schema arrete avec Mathis le 10/11. Plus aucune solive : des poutres filent la
    // longueur, assez rapprochees pour que la LAME porte de l une a l autre, et les
    // lames se posent en travers. Un seul sens de pose a lire sur le plan, et la charge
    // descend droit du platelage dans le bras de console.
    // ENTRAXE : c est la lame qui le fixe, et c est la charge PONCTUELLE qui commande -
    // 2 kN sur 50x50 (EN 1991-1-1 cat. A). En charge repartie une lame de 28 mm tiendrait
    // plus d un metre : ce serait un trampoline. A 0.45 m elle est a 64 pour cent de sa
    // flexion et flechit 1.3 mm, ce qui laisse la marge que le fluage de la classe 3
    // (balcon expose a la pluie) va manger.
    const ENTRAXE_LAME_MAX = 0.45;
    const zMurP = muB / 2;                        // axe de la muraillere, contre le mur
    const zRiveP = muB + lg - 0.05;               // axe de la poutre de rive, au nu avant
    const spanP = Math.max(0.2, zRiveP - zMurP);
    const nbTravP = Math.max(2, Math.ceil(spanP / ENTRAXE_LAME_MAX));
    const nbPoutres = nbTravP + 1;                // muraillere + intermediaires + rive
    const entraxeP = spanP / nbTravP;

    const qELUb = 1.35 * EC5_BALCON_G + 1.5 * EC5_BALCON_Q;   // kN/m2
    const qSLSb = EC5_BALCON_G + EC5_BALCON_Q;                // kN/m2
    // Une poutre intermediaire reprend une bande d un entraxe, les deux de rive la moitie.
    const wIntELU = qELUb * entraxeP,       wIntSLS = qSLSb * entraxeP;
    const wRivELU = qELUb * entraxeP / 2,   wRivSLS = qSLSb * entraxeP / 2;
    const fmdB = 24 * 0.9 / 1.3;        // MPa, C24, meme base que le bloc console
    const EmB = 11000 * 1000;           // E0,mean C24 en kN/m2
    const ENTRAXE_CONSOLE_MAX = 3.5;    // au dela, console et poutres deviennent hors d echelle
    const GAMME_POU = [[0.06,0.12],[0.06,0.16],[0.06,0.18],[0.08,0.16],[0.08,0.18],
      [0.10,0.20],[0.12,0.24],[0.14,0.26],[0.16,0.28],[0.18,0.30],[0.20,0.32]];
    // Portee admissible d une poutre : flexion ELU, puis fleche <= L/300.
    const porteePou = (b, h, wE, wS) => {
      const W = b * h * h / 6, I = b * h * h * h / 12;
      const eFlex = Math.sqrt(8 * (W * fmdB * 1000) / wE);
      const eFlec = Math.pow((384 * EmB * I) / (5 * wS * 300), 1 / 3);
      return Math.min(eFlex, eFlec, ENTRAXE_CONSOLE_MAX);
    };
    // Ce sont les poutres INTERMEDIAIRES qui commandent l entraxe des consoles.
    const nbCons = (b, h) => Math.max(2, Math.ceil(L / porteePou(b, h, wIntELU, wIntSLS)) + 1);
    const grosP = GAMME_POU[GAMME_POU.length - 1];
    const nbConsoles = nbCons(grosP[0], grosP[1]);   // le moins de consoles atteignable
    let pouB = grosP[0], pouH = grosP[1];
    for (const bh of GAMME_POU) {                    // puis la plus petite section qui y arrive
      if (nbCons(bh[0], bh[1]) <= nbConsoles) { pouB = bh[0]; pouH = bh[1]; break; }
    }
    const entraxeConsole = L / Math.max(1, nbConsoles - 1);
    // La rive porte deux fois moins : elle a droit a sa propre section.
    let rivB = grosP[0], rivH = grosP[1];
    for (const bh of GAMME_POU) {
      if (porteePou(bh[0], bh[1], wRivELU, wRivSLS) >= entraxeConsole) { rivB = bh[0]; rivH = bh[1]; break; }
    }
    // Toutes les poutres sont alignees PAR LE DESSUS : le platelage reste plan et c est
    // en dessous qu elles descendent, la ou le bras de console vient les chercher.
    const yHautPl = hBalcon - epLame;
    // TOUTES les poutres ont la MEME hauteur : alignees par le dessus pour que le
    // platelage reste plan, elles doivent l etre aussi par le dessous, sinon le bras de
    // console ne vient au contact que de la plus profonde et les autres flottent. Seules
    // les LARGEURS varient selon ce que chaque poutre reprend.
    const hPou = Math.max(pouH, rivH);
    const hPlusBas = hPou;
    // Les poutres sont posees EN UNE SEULE SERIE, muraillere comprise : dans ce schema
    // la muraillere EST la premiere poutre filante du platelage, rien de plus. Avant elle
    // gardait sa hauteur de 240 alors que les autres faisaient 180 : elle descendait donc
    // 60 mm plus bas, elle seule touchait le bras de console, et les six autres flottaient.
    // La poutre de rive remplace l ancienne lisse 220x60, qui n etait pas structurelle
    // alors que c est elle qui ferme le platelage. Ici elle est calculee.
    for (let k = 0; k <= nbTravP; k++) {
      const estMur = (k === 0), estRive = (k === nbTravP);
      setPiece(estMur ? "Muraillere" : (estRive ? "Poutre de rive" : "Sommier balcon"));
      const bK = estMur ? muB : (estRive ? rivB : pouB);
      addBox(L, hPou, bK, 0, yHautPl - hPou / 2, zMurP + k * entraxeP, woodMat);
    }
    console.log("[DEVIA] Balcon " + L.toFixed(2) + " x " + lg.toFixed(2) + " m : " + nbPoutres +
      " poutres a " + entraxeP.toFixed(3) + " m (lame 28 mm), intermediaires " +
      Math.round(pouB*1000) + "x" + Math.round(pouH*1000) + " a " + wIntELU.toFixed(2) +
      " kN/m, rive " + Math.round(rivB*1000) + "x" + Math.round(rivH*1000) + " -> " +
      nbConsoles + " consoles a " + entraxeConsole.toFixed(2) + " m");

    // ===== CONSOLES =====
    // Le bras file sur toute la profondeur et porte TOUTES les poutres : il recoit donc
    // une charge repartie, pas deux ou trois charges ponctuelles. La jambe de force le
    // reprend a mi-longueur, a 45 vrai. Il travaille en FLEXION (about au-dela de la
    // jambe) autant qu en compression : les deux sont verifies, la plus grosse gagne.
    setPiece("Console balcon");
    const brasLg = muB + lg;                              // du mur jusqu au nu avant
    const zJambe = brasLg / 2;                            // jambe a mi-longueur, 45 vrai
    const hMont = zJambe;
    const wBras = qELUb * lg * entraxeConsole / brasLg;   // kN/m repartis sur le bras
    const aboutB = brasLg - zJambe;
    const Mbras = wBras * aboutB * aboutB / 2;            // kN.m sur l appui de la jambe
    const Rjambe = wBras * brasLg * brasLg / (2 * zJambe);// kN descendus dans la jambe
    const Nc = Rjambe * Math.SQRT2;                       // kN compression jambe a 45
    const lJambe = zJambe * Math.SQRT2;                   // m
    let cSec = 0.24;
    for (const b of [0.10, 0.12, 0.15, 0.18, 0.20, 0.24]) {
      const lambda = (lJambe * Math.sqrt(12)) / b;        // elancement
      const kc = ec5GetKc("C24", lambda);
      const sigma = (Nc * 1e-3) / (b * b);                // MPa, compression
      const sigmaM = (Mbras * 1e-3) / (b * b * b / 6);    // MPa, flexion du bras
      if (sigma <= kc * 14.5 && sigmaM <= fmdB) { cSec = b; break; }
    }
    cSec = Math.max(cSec, 0.10);                          // plancher esthetique 10x10
    const yBras = yHautPl - hPlusBas - cSec / 2;          // bras plaque sous la plus basse
    const yTeteMont = yBras - cSec / 2;
    // Repartition REGULIERE le long du mur.
    for (let i = 0; i < nbConsoles; i++) {
      const x = -L/2 + cSec/2 + (i / Math.max(1, nbConsoles - 1)) * (L - cSec);
      // 1. Bras horizontal sous les poutres, du mur jusqu au nu avant
      addBox(cSec, cSec, brasLg, x, yBras, brasLg / 2, woodMat);
      // 2. Montant vertical plaque sur la face du mur, sous le bras
      addBox(cSec, hMont, cSec, x, yTeteMont - hMont / 2, cSec / 2, woodMat);
      // 3. Jambe de force du pied du montant jusqu a mi-bras
      addBeam(x, yTeteMont - hMont + cSec / 2, cSec / 2, x, yBras, zJambe, cSec, woodMat);
    }


    // ===== LAMES DE PLANCHER, EN TRAVERS DES POUTRES =====
    // Elles filent du mur vers l exterieur : perpendiculaires aux poutres, donc portees
    // par elles. C est ce qui permet de supprimer les solives.
    setPiece("Lame de terrasse");
    const lgLameZ = muB + lg;
    const calepB = calepinerLames(L, lgLame, jeuLame);
    calepB.lames.forEach((la) => {
      addBox(la.w, epLame, lgLameZ, -L/2 + la.c, hBalcon - epLame / 2, lgLameZ / 2, woodMat);
    });
    console.log("[DEVIA] Balcon : " + calepB.lames.length + " lames sur " + L.toFixed(2) +
      " m, jeu " + Math.round(calepB.jeu * 1000) + " mm" +
      ((calepB.refendue > 0) ? (", derniere refendue a " + Math.round(calepB.refendue * 1000) + " mm") : ""));


    // ===== GARDE-CORPS (NF P01-012 : h 1m, barreaudage <= 11cm) =====
    // Sur les 3 cotes libres (avant + 2 lateraux), pas cote mur
    setPiece("Garde-corps");
    const hGC = 1.0;                                  // hauteur main courante
    // Remplissage et lisses taillees dans la MEME lame que le platelage : les lisses
    // haute et basse sont la meme planche, simplement couchee.
    const lameB = 0.145, lameE = 0.028;
    const tabL = 0.20, tabE = 0.035;                  // tablette a plat sur le dessus
    const chxMB = choisirMontant(L, hGC);
    const montantSec = chxMB.sec;
    const zAvant = muB + lg + 0.06 - montantSec / 2;  // nu avant du balcon
    const yHautMont = hBalcon + hGC - tabE;           // dessus des montants, sous la tablette
    const yMC = yHautMont - montantSec / 2;           // lisse haute, a la section des montants
    const yLB = hBalcon + 0.02 + montantSec / 2;      // lisse basse, 20 mm au-dessus du sol
    const yBasL = hBalcon + 0.02 + montantSec;        // dessus de la lisse basse
    const hBarreau = (yHautMont - montantSec) - yBasL;

    // --- Cote AVANT (le long de x) ---
    // Montants (angles + intermediaires tous les ~1.5m)
    const nbMontantsAv = chxMB.nb;
    const xMB = (i) => (-L/2 + montantSec/2 + (i / (nbMontantsAv - 1)) * (L - montantSec));
    setPiece("Montant garde-corps");
    for (let i = 0; i < nbMontantsAv; i++) {
      addBox(montantSec, yHautMont - hBalcon, montantSec, xMB(i), (hBalcon + yHautMont) / 2, zAvant);
    }
    // Lisses ENTRE les poteaux, a leur section : le poteau reste continu de bas en haut.
    for (let t = 0; t < nbMontantsAv - 1; t++) {
      const xa = xMB(t) + montantSec / 2, xb = xMB(t + 1) - montantSec / 2;
      setPiece("Lisse haute");
      addBox(xb - xa, montantSec, montantSec, (xa + xb) / 2, yMC, zAvant);
      setPiece("Lisse basse");
      addBox(xb - xa, montantSec, montantSec, (xa + xb) / 2, yLB, zAvant);
      setPiece("Barreaudage");
      calepinerBarreaux(xb - xa, lameB).c.forEach((c) => {
        addBox(lameB, hBarreau, lameE, xa + c, yBasL + hBarreau / 2, zAvant);
      });
    }
    setPiece("Main courante");
    addBox(L + 0.06, tabE, tabL, 0, hBalcon + hGC - tabE / 2, zAvant, woodMat);

    // --- Cotes LATERAUX (le long de z, du mur au nu avant) ---
    const lgGC = zAvant - montantSec / 2;             // du mur a l'avant
    for (const xSide of [-L/2 + montantSec/2, L/2 - montantSec/2]) {
      // Montants intermediaires
      const nbMontantsLat = choisirMontant(lgGC, hGC).nb;
      const zML = (i) => (montantSec/2 + (i / (nbMontantsLat - 1)) * (lgGC - montantSec/2));
      setPiece("Montant garde-corps");
      for (let i = 0; i < nbMontantsLat; i++) {
        addBox(montantSec, yHautMont - hBalcon, montantSec, xSide, (hBalcon + yHautMont) / 2, zML(i));
      }
      for (let t = 0; t < nbMontantsLat - 1; t++) {
        const za = zML(t) + montantSec / 2, zb = zML(t + 1) - montantSec / 2;
        setPiece("Lisse haute");
        addBox(montantSec, montantSec, zb - za, xSide, yMC, (za + zb) / 2);
        setPiece("Lisse basse");
        addBox(montantSec, montantSec, zb - za, xSide, yLB, (za + zb) / 2);
        setPiece("Barreaudage");
        calepinerBarreaux(zb - za, lameB).c.forEach((c) => {
          addBox(lameE, hBarreau, lameB, xSide, yBasL + hBarreau / 2, za + c);
        });
      }
      setPiece("Main courante");
      addBox(tabL, tabE, lgGC, xSide, hBalcon + hGC - tabE / 2, lgGC / 2, woodMat);
    }
  };

  const drawGardeCorps = () => {
    // Garde-corps autonome : ligne droite le long de X, pose au sol, h 1.00m (NF P01-012 habitation)
    const hGC = 1.0;                      // DESSUS DE LA TABLETTE au-dessus du sol fini
    const lameB = 0.145, lameE = 0.028;   // la lame de terrasse, reprise telle quelle
    const tabL = 0.20, tabE = 0.035;      // tablette : large et plate, on pose un verre dessus
    const chxM = choisirMontant(L, hGC);
    const montantSec = chxM.sec;

    // ===== DALLE BETON =====
    // Elle etait posee de -0.15 a 0, donc ENTIEREMENT sous le niveau du sol : le terrain
    // de la 3D est un plan opaque a y = 0, et il la masquait completement. Elle monte
    // maintenant au-dessus du sol et le garde-corps se pose dessus.
    const epDalleGC = 0.15;
    const lgDalle = Math.max(0.8, lg || 1.2);
    addBox(L + 0.3, epDalleGC, lgDalle, 0, epDalleGC / 2, -lgDalle / 2 + montantSec / 2, dalleMat);
    const y0 = epDalleGC;                 // niveau du sol fini

    // Montants : angles + intermediaires a l entraxe calcule. Ils montent jusque SOUS
    // la tablette, qu ils portent avec les lisses hautes.
    const nbMontants = chxM.nb;
    const xM = (i) => (-L/2 + montantSec/2 + (i / (nbMontants - 1)) * (L - montantSec));
    const yHautMont = y0 + hGC - tabE;
    setPiece("Montant garde-corps");
    for (let i = 0; i < nbMontants; i++) {
      addBox(montantSec, yHautMont - y0, montantSec, xM(i), (y0 + yHautMont) / 2, 0, woodMat);
    }

    // ===== LISSES HAUTE ET BASSE, A LA SECTION DES MONTANTS =====
    // Elles courent ENTRE les poteaux, pas au travers : un poteau de garde-corps est
    // continu de la dalle a la tablette, c est lui qui encaisse l effort horizontal.
    const yLH = yHautMont - montantSec / 2;
    const yLB2 = y0 + 0.02 + montantSec / 2;
    const yBasL = y0 + 0.02 + montantSec;             // dessus de la lisse basse
    const hLame = (yHautMont - montantSec) - yBasL;   // jusqu a la sous-face de la haute
    let ecartPire = 0;
    for (let t = 0; t < nbMontants - 1; t++) {
      const xa = xM(t) + montantSec / 2, xb = xM(t + 1) - montantSec / 2;
      setPiece("Lisse haute");
      addBox(xb - xa, montantSec, montantSec, (xa + xb) / 2, yLH, 0, woodMat);
      setPiece("Lisse basse");
      addBox(xb - xa, montantSec, montantSec, (xa + xb) / 2, yLB2, 0, woodMat);
      setPiece("Barreaudage");
      const cal = calepinerBarreaux(xb - xa, lameB);
      ecartPire = Math.max(ecartPire, cal.ecart);
      cal.c.forEach((c) => addBox(lameB, hLame, lameE, xa + c, yBasL + hLame / 2, 0, woodMat));
    }

    // ===== TABLETTE =====
    // A plat sur toute la longueur, debordante de chaque cote : c est la surface sur
    // laquelle on pose un verre ou un coude, et c est elle qui donne la hauteur de 1,00 m.
    setPiece("Main courante");
    addBox(L + 0.06, tabE, tabL, 0, y0 + hGC - tabE / 2, 0, woodMat);
    console.log("[DEVIA] Garde-corps " + L.toFixed(2) + " m : montants " +
      Math.round(montantSec * 1000) + "x" + Math.round(montantSec * 1000) + " a " +
      ((L - montantSec) / (nbMontants - 1)).toFixed(2) + " m, lames " +
      Math.round(lameB * 1000) + "x" + Math.round(lameE * 1000) + ", vide " +
      Math.round(ecartPire * 1000) + " mm (cible 100, maxi 110)");
  };

  const drawAppentis = () => {
    // ============================================================
    // APPENTIS - LA MEME LOGISTIQUE QUE LE CARPORT
    // ============================================================
    // AVANT : des pannes posees dans le vide sur la ligne de rampant - aucun
    // arbaletrier, aucun entrait, aucun lien, rien dessous. Les chevrons etaient cales
    // par un decalage empirique (secChevron x 0,8) au lieu de porter sur le
    // delardement. Les liteaux faisaient 25 x 40. Les poteaux partaient de y = 0, donc
    // noyes de 140 mm dans la dalle. Et la muraillere etait enfoncee de 115 mm DANS le
    // mur beton au lieu d etre plaquee contre lui.
    // MAINTENANT c est la demi-ferme du carport : poteau -> arbaletrier encastre dans
    // sa tete -> entrait MOISE qui serre le poteau et le lien au passage -> toutes les
    // pannes assises sur l arbaletrier par echantignole, donc dans un seul plan ->
    // chevrons poses sur le delardement -> liteaux -> couverture.
    // Le poteau haut du carport est remplace par le MUR d adossement : c est la
    // muraillere qui joue son role, plaquee contre le nu interieur du mur.
    const EP_MUR_AP = 0.25;
    const Y0A = 0.14;                                   // dessus de la dalle beton
    const denivele = lg * Math.tan((pente * Math.PI) / 180);
    const Hbas = Ht + Y0A;                              // hauteur LIBRE sous l abri
    const angA = Math.atan(denivele / lg);
    const cosA = Math.cos(angA), sinA = Math.sin(angA), tanA = Math.tan(angA);
    const plA = lg / cosA;

    // ===== DEPASSE =====
    // Adosse : le cote z positif EST le mur, il ne peut pas deborder. Seuls les deux
    // pignons et l egout bas sont pilotables, et la depasse de toiture saisie ne part
    // que de l egout - c est la que l eau tombe.
    const dpAp = okDeb(0) ? Math.max(0.15, depAv) : 0;  // pignon x positif
    const dpAm = okDeb(1) ? Math.max(0.15, depAr) : 0;  // pignon x negatif
    const lgFilA = L + dpAp + dpAm;
    const cxFilA = (dpAp - dpAm) / 2;
    const extAv = Math.max(0.10, debord);               // egout bas, z negatif

    const couv = getCouverture(opts && opts.couverture);
    const espChevron = couv.espChevron;

    // ===== SECTIONS =====
    // Une seule section de panne pour les trois roles - sabliere, intermediaires,
    // muraillere - c est la condition pour qu elles soient toutes dans le meme plan.
    const [potB] = sec("Poteau", 0.20, 0.20);
    const [arB, arH] = sec("Arbaletrier", 0.16, 0.24);
    const [enB, enH] = sec("Entrait", 0.08, 0.22);      // enB = UNE joue de la moise
    const [chB, chH] = sec("Chevron", 0.10, 0.16);
    const [liB, liH] = sec("Lien", 0.16, 0.16);
    const [pw, ph] = sec("Panne", 0.15, 0.22);
    const eEch = 0.03;

    const yLigne = (z) => Hbas + (z + lg / 2) * tanA;   // sous-face de l arbaletrier
    const yDessusArb = (z) => yLigne(z) + arH / cosA;   // plan d assise des pannes
    const yPanne = (z) => yDessusArb(z) + (pw / 2) * tanA + eEch + ph / 2;
    const dAxeArb = (arH / 2) / cosA;
    const dPerp = arH / 2 + (ph + eEch - delardement) * cosA + pw * sinA + chH / 2;
    const LEVEE = dAxeArb + dPerp / cosA;
    const LEVEE_DESSUS = LEVEE + (chH / 2) / cosA;
    const sousCh = (z) => yLigne(z) + LEVEE - (chH / 2) / cosA;
    const dessCh = (z) => yLigne(z) + LEVEE + (chH / 2) / cosA;

    const zMurInt = lg / 2 - EP_MUR_AP / 2;             // nu interieur du mur
    const zSab = -lg / 2;                               // axe de la sabliere
    const zMu = zMurInt - pw / 2;                       // axe de la muraillere, plaquee

    // ===== MUR D ADOSSEMENT =====
    // Il monte jusqu au dessus de la couverture, pas une hauteur devinee.
    const hMurAp = dessCh(zMurInt) + 0.30;
    if ((opts && opts.sansMurAncrage) ? false : true) {
      addBox(L + 0.5, hMurAp, EP_MUR_AP, 0, hMurAp / 2, lg / 2, betonMat);
    }
    drawDalleBeton(L, lg, 0.2);

    // ===== TETE DE POTEAU =====
    // Meme dessin que le carport : un LOGEMENT au rampant ou meurt l about
    // d arbaletrier, une ENCOCHE qui recoit la sabliere a son niveau exact, et une
    // JOUE exterieure qui monte au ras du dessus de panne et la retient.
    const contPotAp = () => {
      const zi = zSab - potB / 2;                       // face exterieure, cote ouvert
      const zo = zSab + potB / 2;                       // face interieure
      const zc1 = zSab - pw / 2, zc2 = zSab + pw / 2;
      const ySeat = yPanne(zSab) - ph / 2;
      const yJoue = yPanne(zSab) + ph / 2;
      return [
        [zi, Y0A], [zo, Y0A],
        [zo, yLigne(zo)], [zc2, yLigne(zc2)],
        [zc2, ySeat], [zc1, ySeat],
        [zc1, yJoue], [zi, yJoue],
      ];
    };

    // Un poteau tous les 4,5 m au plus, et chacun porte une demi-ferme complete.
    // A 3,5 m un appentis de 4 m sortait avec TROIS demi-fermes alors que deux
    // suffisent largement. Verification de la sabliere a 4,5 m de portee, section
    // 150 x 260 en C24 sous une couverture tuile : 9,8 m admissibles a l ELU et 9,0 m
    // a la fleche. La portee n est pas ce qui commande ici, c est le bon sens.
    const nbTrav = Math.max(1, Math.ceil(L / 4.5));
    const xs = [];
    for (let i = 0; i <= nbTrav; i++) xs.push(-L / 2 + (i / nbTrav) * L);

    // ===== TETE DE POTEAU ARRIERE =====
    // Plaque contre le nu interieur du mur, sa face exterieure au contact. Sa tete est
    // coupee PARALLELE AU RAMPANT : c est elle qui recoit l about haut de
    // l arbaletrier, qui portait jusqu ici sur le mur seul.
    const zPotArr = zMurInt - potB / 2;
    const contPotArr = () => {
      const zi = zMurInt, zo = zMurInt - potB;
      return [[zi, Y0A], [zo, Y0A], [zo, yLigne(zo)], [zi, yLigne(zi)]];
    };

    setPiece("Poteau");
    const hPotAp = yPanne(zSab) + ph / 2 - Y0A;         // longueur de DEBIT
    const hPotArr = yLigne(zMurInt) - Y0A;
    xs.forEach((x) => {
      addProfilZY(x, potB, contPotAp(), hPotAp, potB, "Poteau");
      addProfilZY(x, potB, contPotArr(), hPotArr, potB, "Poteau");
    });

    setPiece("Arbaletrier");
    // About bas coupe d aplomb AVANT le poteau, il meurt dans son logement sous
    // l encoche de sabliere. About haut contre le nu du mur.
    const zArbBas = zSab + pw / 2, zArbHaut = zMurInt;
    const contArbA = [
      [zArbBas, yLigne(zArbBas)], [zArbHaut, yLigne(zArbHaut)],
      [zArbHaut, yDessusArb(zArbHaut)], [zArbBas, yDessusArb(zArbBas)],
    ];
    const lgArbA = (zArbHaut - zArbBas) / cosA;
    xs.forEach((x) => { addProfilZY(x, arB, contArbA, lgArbA, arH, "Arbaletrier"); });

    // ===== NIVEAUX DE PANNE =====
    const nbInter = nbPannesEC5(plA, L / nbTrav, false, extAv / cosA);
    const pasA = (zMu - zSab) / (nbInter + 1);
    const zCroise = zSab + 0.5 * pasA;
    // Avec moins de pannes, le premier intervalle s allonge et la moise montait avec
    // lui : a l avant elle ressortait de la couverture. Elle ne passe jamais plus haut
    // que le dessous de la sabliere.
    const yEntraitHaut = Math.min(yLigne(zCroise), yPanne(zSab) - ph / 2);
    const yEntraitBas = yEntraitHaut - enH;
    // Joues contre le poteau (200) et non contre le lien (160) : elles y entraient de 20 mm.
    const xMoise = Math.max(liB, potB, arB) / 2 + enB / 2;
    const dPied = Math.min(0.6, Math.max(0.3, Ht * 0.25));
    const yPiedLien = yEntraitBas - dPied;

    setPiece("Lien");
    // Lien de ferme : pied coupe d aplomb contre le poteau, tete coupee parallele au
    // rampant pour porter a plat SOUS l arbaletrier. Les joues de l entrait le serrent
    // au croisement - c est ce qui fait tenir l assemblage.
    const zTeteL = zSab + 0.35 * lg;
    const zTeteArr = zMurInt - 0.35 * lg;
    xs.forEach((x) => {
      // Celui du poteau avant reprend l arbaletrier cote sabliere.
      addLienCoupe(x, liB, zSab + potB / 2, yPiedLien, zTeteL, yLigne(zTeteL), liH, tanA, "Lien");
      // Celui du poteau ARRIERE part sous l entrait, TRAVERSE la moise - les deux joues
      // le serrent au passage - et vient porter a plat sous l arbaletrier.
      addLienCoupe(x, liB, zMurInt - potB, yPiedLien, zTeteArr, yLigne(zTeteArr), liH, tanA, "Lien");
    });
    // Liens LONGITUDINAUX, un de chaque cote du poteau, sous la sabliere : c est eux
    // qui empechent la file de poteaux de se coucher dans le sens de la longueur.
    const ySousSabl = yPanne(zSab) - ph / 2;
    const demiTrav = (L / nbTrav) / 2 - potB / 2 - 0.05;
    xs.forEach((x, k) => {
      [Math.PI / 2, -Math.PI / 2].forEach((az) => {
        const versDroite = (az > 0);
        if (versDroite && (k === xs.length - 1)) return;   // rien a brider au dela du dernier
        if ((versDroite === false) && (k === 0)) return;
        const u0 = potB / 2;
        const u1 = Math.min(u0 + (ySousSabl - yPiedLien), u0 + demiTrav);
        if (u1 <= u0 + 0.20) return;
        addLienAzimut(x, zSab, az, liB, u0, yPiedLien, u1, ySousSabl, liH, 0, "Lien");
      });
    });

    setPiece("Entrait");
    // LA MOISE : deux joues, une de chaque cote, qui serrent le poteau, le lien et le
    // talon d arbaletrier. C est ce qui lui permet de passer PLUS HAUT que la sous-face
    // d arbaletrier, entre la sabliere et la premiere panne intermediaire.
    const zEnA = zSab - potB / 2, zEnB = zMurInt;
    xs.forEach((x) => {
      [-1, 1].forEach((cote) => {
        addBox(enB, enH, zEnB - zEnA, x + cote * xMoise,
          yEntraitHaut - enH / 2, (zEnA + zEnB) / 2, woodMat);
      });
    });

    // ===== PANNES : sabliere, intermediaires, muraillere, toutes dans le meme plan =====
    const nivA = [];
    for (let i = 0; i <= nbInter + 1; i++) {
      const z = zSab + i * pasA;
      const nom = (i === 0) ? "Sabliere" : ((i === nbInter + 1) ? "Muraillere" : "Panne");
      nivA.push({ z: z, yRef: yDessusArb(z), yP: yPanne(z), nom: nom, bout: (i === 0) });
    }
    nivA.forEach((n) => {
      setPiece(n.nom);
      addPanneDelardee(lgFilA, ph, pw, cxFilA, n.yP, n.z, tanA, -1, delardement, woodMat, n.nom);
    });
    // Elles portent d une demi-ferme a la suivante : L / nbTrav. Le calcul prenait
    // l entraxe optimal d une trad - 8 m sur un appentis de 8 m dessine en 2 travees de
    // 4 : des pannes de 160 x 320 la ou 4 m suffisent. Sabliere et muraillere sont
    // taillees comme elles pour rester dans le meme plan, le devis le dit.
    const pasRampA = (pasA / cosA);
    declarePortee("Panne", L / nbTrav, pasRampA);
    declarePortee("Sabliere", L / nbTrav, pasRampA / 2 + extAv / cosA, "Panne");
    declarePortee("Muraillere", L / nbTrav, pasRampA / 2, "Panne");
    declarePortee("Arbaletrier", 0, L / nbTrav);

    setPiece("Echantignole");
    // La sabliere est tenue par l encoche du poteau : pas d echantignole la.
    nivA.filter((n) => (n.bout === false)).forEach((n) => {
      xs.forEach((x) => { addEchantignoleGen(x, -n.z, n.yRef, -1, arB, pw, tanA, eEch); });
    });

    setPiece("Chevron");
    // Poses a plat sur le delardement, abouts coupes d aplomb. Ils descendent jusqu a
    // la depasse saisie et montent mourir au nu du mur.
    const zChB = zSab - extAv, zChH = zMurInt;
    const contChA = [
      [zChB, sousCh(zChB)], [zChH, sousCh(zChH)], [zChH, dessCh(zChH)], [zChB, dessCh(zChB)],
    ];
    const lgChA = (zChH - zChB) / cosA;
    const nbChA = Math.max(2, Math.floor(lgFilA / espChevron));
    for (let i = 0; i <= nbChA; i++) {
      const x = -L / 2 - dpAm + (i / nbChA) * lgFilA;
      addProfilZY(x, chB, contChA, lgChA, chH, "Chevron");
    }
    declarePortee("Chevron", pasA / cosA, lgFilA / nbChA);

    setPiece("Liteau");
    // Section selon le NF DTU 40.21, d apres l ecartement des chevrons. Avant : 25 x 40
    // partout, quelle que soit la couverture.
    const secLitA = (espChevron <= 0.45) ? [0.027, 0.040]
      : ((espChevron <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLitA = secLitA[0], lgLitA = secLitA[1];
    const zLitB = zChB + lgLitA / 2, zLitH = zChH - lgLitA / 2;
    const nbLitA = Math.max(2, Math.ceil((zLitH - zLitB) / Math.max(0.05, couv.espLiteau * cosA)));
    for (let i = 0; i <= nbLitA; i++) {
      const z = zLitB + (i / nbLitA) * (zLitH - zLitB);
      addBox(lgFilA + chB, epLitA, lgLitA, cxFilA, dessCh(z) + epLitA / 2, z, woodMat);
    }

    // ===== COUVERTURE : posee sur les liteaux, arretee au nu du mur =====
    const LIFT_A = epLitA + (lgLitA / 2) * tanA + 0.008;
    const zAvA = zChB - 0.04, zArA = zMurInt;
    const yAvA = yLigne(zAvA) + LEVEE_DESSUS + LIFT_A;
    const yArA = yLigne(zArA) + LEVEE_DESSUS + LIFT_A;
    const xAA = -L / 2 - dpAm - chB / 2, xBA = L / 2 + dpAp + chB / 2;
    const somA = [
      xAA, yAvA, zAvA,  xBA, yAvA, zAvA,  xBA, yArA, zArA,
      xAA, yAvA, zAvA,  xBA, yArA, zArA,  xAA, yArA, zArA,
    ];
    const gA = new THREE.BufferGeometry();
    gA.setAttribute("position", new THREE.BufferAttribute(new Float32Array(somA), 3));
    gA.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(somA)), 2));
    gA.computeVertexNormals();
    scene.add(new THREE.Mesh(gA, makeRoofMaterial(couv, lgFilA, lgChA)));
    console.log("[DEVIA] Appentis : " + xs.length + " demi-ferme(s), " + nivA.length +
      " pannes alignees, " + (nbLitA + 1) + " liteaux " +
      Math.round(lgLitA * 1000) + "x" + Math.round(epLitA * 1000));
  };

  // ============================================================
  // 4 PANS (toit en croupe)
  // ============================================================
  const draw4Pans = () => {
    // ============================================================
    // TOIT 4 PANS / CROUPE - REECRIT LE 04/11 SUR L EMPILEMENT DE LA TRAD.
    //
    // AVANT : le 4 pans centrait toutes ses pieces sur la LIGNE DE RAMPANT et descendait
    // les pannes en dessous (SOUS_CHEV_Q). C etait un modele de SURFACE DE TOIT, pas une
    // charpente : 4 aretiers de 6,31 m dans le vide, pas un entrait, pas un poincon, pas
    // une contrefiche, pas une echantignole. 7,615 m3 pour 71 pieces, et rien qui porte.
    //
    // MAINTENANT on EMPILE, comme la trad et le hangar : entrait sur le mur, arbaletriers
    // dessus, pannes delardees sur echantignoles, chevrons sur les pannes.
    // CONSEQUENCE VOULUE, acceptee par Mathis : a hauteur de mur egale, le faitage monte
    // d environ 35 cm. C est l epaisseur de charpente qui etait escamotee.
    // ============================================================
    const hf = (lg / 2) * Math.tan((pente * Math.PI) / 180);
    const angQ = Math.atan(hf / (lg / 2));
    const cosQ = Math.cos(angQ), sinQ = Math.sin(angQ), tanQ = Math.tan(angQ);
    const yApex = Ht + hf;                      // axe des arbaletriers au faitage
    const plQ = (lg / 2) / cosQ;                // longueur d un arbaletrier

    const reculCroupe = Math.min(lg / 2, (L - 0.6) / 2);
    const Lfait = Math.max(0.4, L - 2 * reculCroupe);
    const xFaitGauche = -Lfait / 2;
    const xFaitDroit = Lfait / 2;

    const couv = getCouverture(opts && opts.couverture);
    const espChevron = couv.espChevron;
    const roof4Mat = makeRoofMaterial(couv, L, plQ + 0.1 / cosQ + (parseFloat(params.debord) || 0) / cosQ);
    // Connu ici parce que les contrefiches doivent venir buter SOUS une panne, comme sur
    // une coupe de charpentier - et pas a 55 % de l arbaletrier, au hasard.
    const nbPannes = nbPannesEC5(plQ, Math.max(Lfait / Math.max(1, Math.round(Lfait / 3.0)), (L - Lfait) / 2));
    const pasR4p = plQ / (nbPannes + 1);
    ["Chevron", "Empannon", "Empannon de croupe"].forEach((nomCh) => {
      declarePortee(nomCh, pasR4p, getCouverture(opts && opts.couverture).espChevron);
    });
    declarePortee("Panne", 0, pasR4p);
    declarePortee("Panne faitiere", 0, pasR4p);
    declarePortee("Sabliere", 0, pasR4p / 2 + (debord + 0.10) / Math.cos(Math.atan(Math.tan((pente * Math.PI) / 180))));
    const tPanneBasse = 1 / (nbPannes + 1);

    // ===== SECTIONS =====
    const [enB, enH] = sec("Entrait", 0.16, 0.16);
    const [arB, arH] = sec("Arbaletrier", 0.16, 0.16);
    const [poB, poH] = sec("Poincon", 0.18, 0.18);
    const [sbB, sbH] = sec("Sabliere", 0.16, 0.16);
    const [pw, ph] = sec("Panne", 0.12, 0.24);
    const [chB, chH] = sec("Chevron", 0.10, 0.14);
    const [pfB, pfH] = sec("Panne faitiere", 0.16, 0.16);
    const [arrB, arrH] = sec("Aretier", 0.12, 0.24);
    const [liB, liH] = sec("Lien", 0.20, 0.20);
    const eEch = 0.03;                          // epaisseur d echantignole au nu amont
    const EMBREV = 0.04;                        // embrevement du poincon sous la faitiere

    // ===== PLAN PORTEUR DES CHEVRONS =====
    // Il etait cale sur l ARBALETRIER seul : arbaletrier, echantignole, panne, chevron.
    // Resultat a l egout : 270 mm de vide entre le dessus de la sabliere et la sous-face
    // du chevron sur un 10 x 8, 361 mm sur un 7 x 9 a 45 degres. Les chevrons partaient
    // de nulle part, ils ne touchaient rien au bas du rampant.
    // Le plan doit satisfaire DEUX appuis a la fois :
    //   - a l egout, le dessus de la PANNE SABLIERE posee a plat sur la sabliere ;
    //   - plus haut, le dessus des pannes calees sur echantignole sur l arbaletrier.
    // On prend donc le plus haut des deux, et la panne sabliere est debitee a la
    // hauteur qui comble exactement l ecart. Dans le cas courant les deux tombent
    // ensemble et elle sort a la section de panne standard.
    const LEVEE_SUR_PANNE = (arH / 2) / cosQ + ph + eEch - delardement + pw * tanQ + (chH / 2) / cosQ;
    // UNE SEULE SABLIERE. Il y en avait deux empilees : la sabliere scellee sur le mur,
    // et une panne sabliere posee dessus qui portait les chevrons. Or les entraits sont
    // loges dans des encoches du beton, pas sur la sabliere : celle du bas ne portait
    // donc rien. On n en garde qu une, debitee a la hauteur reelle qui separe le mur du
    // plan des chevrons. Elle s elargit si son elancement depasse 3, limite de l EC5.
    const leveeSurSabl = (w, hS) => hS + (w / 2) * tanQ + (chH / 2) / cosQ;
    let sbB4 = sbB;
    let LEVEE = Math.max(LEVEE_SUR_PANNE, leveeSurSabl(sbB4, sbH));
    let hSabl4 = LEVEE - (sbB4 / 2) * tanQ - (chH / 2) / cosQ;
    if (hSabl4 > 2.9 * sbB4) {
      sbB4 = hSabl4 / 2.9;
      LEVEE = Math.max(LEVEE, leveeSurSabl(sbB4, sbH));
      hSabl4 = LEVEE - (sbB4 / 2) * tanQ - (chH / 2) / cosQ;
    }
    const dPerpChev = LEVEE * cosQ;             // montee perpendiculaire equivalente
    const LEVEE_DESSUS = LEVEE + (chH / 2) / cosQ;   // -> DESSUS des chevrons (plan de couverture)
    const ySousFaitiere = yApex + (dPerpChev - chH / 2) / cosQ - pfH;
    const yTetePoincon = ySousFaitiere + EMBREV;
    // Sous-face du chevron a l aplomb de l axe du mur, et le long du rampant.
    const yChevSousMur = Ht + LEVEE - (chH / 2) / cosQ;
    const yChevSousZ = (z) => yChevSousMur + (lg / 2 - Math.abs(z)) * tanQ;

    // ===== DEPASSE DE TOITURE =====
    // Deux defauts corriges ici d un coup.
    // 1) Le 4 pans ne lisait PAS la depasse saisie. Chevrons et couverture s arretaient
    //    a L/2 et lg/2, c est a dire sur l AXE des murs - donc 100 mm en DECA de leur
    //    face exterieure. Le toit etait plus court que le batiment.
    // 2) Un toit en croupe n a pas de pignon : les QUATRE cotes sont des egouts. Le
    //    masque avant / arriere / gauche / droite ne s applique donc pas, une depasse
    //    sur un seul cote sortirait l aretier de sa diagonale. On prend la depasse
    //    saisie sur les quatre faces.
    // La croupe peut avoir une pente differente des grands pans quand reculCroupe est
    // bride par la longueur. Sa depasse HORIZONTALE est alors corrigee pour que la
    // ligne d egout reste de NIVEAU tout autour : d x tan(pente) doit etre le meme des
    // deux cotes, sinon la gouttiere fait une marche dans chaque angle.
    const NU_MUR_4P = 0.10;                     // demi-epaisseur de mur : on part de sa face
    const tanC4 = (reculCroupe > 0.01) ? (hf / reculCroupe) : tanQ;
    const cosC4a = 1 / Math.sqrt(1 + tanC4 * tanC4);
    const extZ4 = NU_MUR_4P + debord;           // projection horizontale au dela de l axe, grands pans
    const extX4 = (tanC4 > 0.0001) ? (extZ4 * tanQ / tanC4) : extZ4;   // idem en croupe
    const dyEg4 = extZ4 * tanQ;                 // de combien l egout descend
    const zEg4 = lg / 2 + extZ4;                // ligne d egout des grands pans
    const xEg4 = L / 2 + extX4;                 // ligne d egout des croupes

    // ===== LA LIGNE D ARETIER, EN PLAN =====
    // C est la meme droite qu on sorte du nu du mur ou du nu de l egout : extX4 et extZ4
    // ont ete calcules dans ce rapport la. Tout ce qui meurt sur un aretier - pannes,
    // liteaux, empannons - s y refere maintenant, au lieu que chacun recalcule son bout.
    const kHip4 = (xEg4 - Lfait / 2) / Math.max(0.001, zEg4);   // dx par dz le long de l aretier
    const xHip4 = (z) => Lfait / 2 + kHip4 * Math.abs(z);
    const zHip4 = (x) => Math.max(0, (Math.abs(x) - Lfait / 2) / Math.max(0.001, kHip4));
    // Plans de coupe VERTICAUX : d aplomb sur un egout, le long d un aretier, ou
    // perpendiculaire a l aretier pour sa propre coupe de pied.
    const planEgZ = (sz) => ({ n: new THREE.Vector3(0, 0, 1), q: new THREE.Vector3(0, 0, sz * zEg4) });
    const planEgX = (sx) => ({ n: new THREE.Vector3(1, 0, 0), q: new THREE.Vector3(sx * xEg4, 0, 0) });
    const planFaitage = { n: new THREE.Vector3(0, 0, 1), q: new THREE.Vector3(0, 0, 0) };
    const planBoutFait = (sx) => ({ n: new THREE.Vector3(1, 0, 0), q: new THREE.Vector3(sx * Lfait / 2, 0, 0) });
    const planLeLongAret = (sx, sz) => {
      const dx = sx * (Lfait / 2 - xEg4), dz = -sz * zEg4;
      return { n: new THREE.Vector3(dz, 0, -dx).normalize(),
        q: new THREE.Vector3(sx * xEg4, 0, sz * zEg4) };
    };
    const planPiedAret = (sx, sz) => {
      const dx = sx * (Lfait / 2 - xEg4), dz = -sz * zEg4;
      const d = Math.max(0.001, Math.sqrt(dx * dx + dz * dz));
      const ex = dx / d, ez = dz / d;
      // On RECULE la coupe le long de l aretier de ce qu il faut pour que ses deux
      // angles de pied restent dans l emprise de la toiture : la coupe est d aplomb,
      // donc un angle sortait en x et l autre en z - 42 mm mesures a 45 degres.
      const rec = Math.min(0.4, (arrB / 2) * Math.max(
        Math.abs(ez) / Math.max(0.05, Math.abs(ex)),
        Math.abs(ex) / Math.max(0.05, Math.abs(ez))));
      return { n: new THREE.Vector3(ex, 0, ez),
        q: new THREE.Vector3(sx * xEg4 + ex * rec, 0, sz * zEg4 + ez * rec) };
    };

    // ===== MURS : l entrait se loge sous la sabliere, le bois reste AU-DESSUS du beton =====
    const hMur = Ht;
    const yEntrait = hMur - enH / 2;
    // Les fermes se placent sous la partie a DEUX pans : ailleurs c est la croupe.
    // ===== LES APPUIS DE FAITIERE : UN POTEAU CENTRAL, ET LUI SEUL SI LE FAITAGE EST COURT =====
    // AVANT : les fermes etaient posees aux DEUX BOUTS du faitage. Sur un 10 x 8 le
    // faitage ne fait que 2 m : deux poincons a 1 m l un de l autre, et RIEN au milieu,
    // la ou le poteau central doit croiser l entrait de croupe.
    // MAINTENANT on compte des appuis INTERMEDIAIRES de faitiere - ses deux bouts sont
    // tenus par les quatre aretiers qui s y rejoignent - espaces de 3 m au plus, et on
    // force leur nombre a etre IMPAIR : il y en a donc toujours un pile au milieu.
    // Sur un 10 x 8 ca donne UN seul poteau au lieu de deux, et la faitiere porte sur
    // 1 m de chaque cote au lieu de 1 m en console.
    let nbPoteaux4 = Math.max(1, Math.ceil(Lfait / 3.0) - 1);
    if (nbPoteaux4 % 2 === 0) nbPoteaux4 = nbPoteaux4 + 1;
    const fermeXs = [];
    for (let iF = 1; iF <= nbPoteaux4; iF++) {
      fermeXs.push(-Lfait / 2 + (iF * Lfait) / (nbPoteaux4 + 1));
    }
    const encoches4 = fermeXs.map((cx) => ({ cx: cx, w: enB + 0.035, h: enH }));
    if (params.murs === "ossature_bois") { drawMursOssature(L, lg, hMur); }
    else { drawMursBeton(L, lg, hMur, [], encoches4); }
    drawDalleBeton(L, lg, 0);

setPiece("Sabliere");
    // ===== SABLIERES SUR LES 4 MURS (un toit en croupe n a pas de pignon) =====
    const ySabl = hMur + sbH / 2;
    // AVANT : les deux longues faisaient L + 0,20 (donc 100 mm de bois DANS LE VIDE a
    // chaque bout, au dela du mur) et les deux courtes toute la largeur. Les quatre se
    // traversaient dans les angles : 240 x 240 x 160 de bois occupe par DEUX pieces a
    // la fois, compte deux fois au metre, quatre fois de suite.
    // MAINTENANT c est un CADRE COUPE A L ONGLET, le meme dessin que le cadre de
    // lambourdes de la terrasse sur dalle : chaque angle se partage a 45 degres, aucun
    // recouvrement, et c est sur cet angle que vient tomber l aretier.
    // Une seule piece, du dessus du mur jusqu au plan des chevrons : c est elle qui les
    // porte a l egout, son arete haute aval arrivant exactement dessous.
    poseCadreOnglet(L / 2 + sbB4 / 2, lg / 2 + sbB4 / 2, sbB4, hMur, hSabl4, woodMat);

    // ===== FERMES COMPLETES SOUS LE FAITAGE =====
    // Le poteau doit avoir de la JOUE de chaque cote de son encoche, sinon la faitiere
    // de 160 mm posee dans un poteau de 180 ne laisse que 10 mm de bois par cote.
    const poH4 = Math.max(poH, pfB + 0.08);     // dimension selon Z : encoche + 40 mm par joue
    const poB4 = poB;                           // dimension selon X

    // ===== LES LIENS =====
    // Un lien de charpente se taille a 45 degres : c est la pente ou il reprend le
    // mieux le devers du poteau. On cherche donc le point ou la SOUS-FACE de
    // l arbaletrier croise la droite a 45 degres partie du pied du poteau, et on y
    // coupe la tete parallelement au rampant. Pied coupe d aplomb contre le poteau.
    // AVANT : des contrefiches a 11 degres - elles partaient a 2,92 m pour arriver a
    // 3,43 m sur 2,67 m de portee - abouts coupes d equerre par addBeam. Ca ne
    // contreventait rien, c etait une barre posee presque a plat dans le vide.
    // Le lien porte sous l arbaletrier, et c est l arbaletrier qui porte la panne :
    // c est bien la panne sous les chevrons qui est soulagee, par le chemin normal.
    const poseLien4 = (xc, zc, az, tanPan, recul0, demiArb) => {
      const e = demiArb / Math.cos(Math.atan(tanPan));
      const y0 = yEntrait + enH / 2 + 0.08;                 // juste au dessus de l entrait
      const selonZ = (Math.abs(Math.cos(az)) > 0.5);
      const u0 = (selonZ ? poH4 : poB4) / 2;                // on part de la joue du poteau
      let u1 = (yApex - e - y0 + u0 + recul0 * tanPan) / (1 + tanPan);
      let tt = -tanPan;
      if (u1 < recul0) {                                     // la tete arrive sous la faitiere
        u1 = Math.min(recul0, yApex - e - y0 + u0);
        tt = 0;
      }
      if (u1 <= u0 + 0.25) return;
      const y1 = yApex - Math.max(0, u1 - recul0) * tanPan - e;
      addLienAzimut(xc, zc, az, liB, u0, y0, u1, y1, liH, tt, "Lien");
    };

    fermeXs.forEach((xF) => {
      const central = (Math.abs(xF) < 0.001);
      setPiece("Entrait");
      addBox(enB, enH, lg, xF, yEntrait, 0, woodMat);
      setPiece("Arbaletrier");
      addBox(arB, arH, plQ, xF, Ht + hf / 2, lg / 4, woodMat, [angQ, 0, 0]);
      addBox(arB, arH, plQ, xF, Ht + hf / 2, -lg / 4, woodMat, [-angQ, 0, 0]);
      setPiece("Poincon");
      addPoinconEncoche(xF, poB4, poH4, yEntrait - enH / 2, yTetePoincon, pfB, EMBREV);
      setPiece("Lien");
      // Les deux liens du plan de la ferme, sous les arbaletriers de grand pan.
      poseLien4(xF, 0, 0, tanQ, 0, arH / 2);
      poseLien4(xF, 0, Math.PI, tanQ, 0, arH / 2);
      // Et sur le poteau CENTRAL, les deux autres, sous les arbaletriers de croupe :
      // sans eux le poteau n est tenu que dans un seul plan et se couche le long du
      // faitage. C est la paire qui manquait completement.
      if (central) {
        poseLien4(0, 0, Math.PI / 2, tanC4, Lfait / 2, arH / 2);
        poseLien4(0, 0, -Math.PI / 2, tanC4, Lfait / 2, arH / 2);
      }
    });

    // ===== FERME DE CROUPE : elle CROISE les fermes de grand pan, au poincon =====
    // Un toit en croupe a DEUX fermes perpendiculaires qui se croisent : celle des grands
    // pans file selon Z, celle des croupes selon X, et elles partagent les poincons.
    // Sans la seconde, les deux pans de croupe n ont aucun arbaletrier et les empannons
    // s appuient dans le vide sur les aretiers.
    setPiece("Entrait");
    // L entrait de croupe est coupe de part et d autre du poteau central : les deux
    // entraits se croisent sous lui, l un selon X, l autre selon Z. Avant il filait sur
    // toute la longueur et traversait l entrait de ferme - 160 x 160 x 160 de bois
    // compte deux fois, et aucun assemblage lisible a l endroit le plus charge.
    const lgEnCroupe = Math.max(0.3, (L - enB) / 2);
    addBox(lgEnCroupe, enH, enB, -(enB / 2 + lgEnCroupe / 2), yEntrait, 0, woodMat);
    addBox(lgEnCroupe, enH, enB, (enB / 2 + lgEnCroupe / 2), yEntrait, 0, woodMat);
    setPiece("Arbaletrier");
    // Section rectangulaire, comme les arbaletriers de grand pan : addBeam les sortait
    // en carre de arB x arB.
    addBeamRect(-L / 2, Ht, 0, xFaitGauche, yApex, 0, arB, arH);
    addBeamRect(L / 2, Ht, 0, xFaitDroit, yApex, 0, arB, arH);
    // Les contrefiches de croupe partaient du BOUT du faitage, c est a dire du vide
    // des qu il n y a plus de poincon a cet endroit. Ce sont les deux liens selon X du
    // poteau central qui font ce travail, poses plus haut.

setPiece("Panne faitiere");
    // ===== PANNE FAITIERE : portee par les poincons, dessus dans le plan des chevrons =====
    addBox(Lfait, pfH, pfB, 0, ySousFaitiere + pfH / 2, 0, woodMat);

setPiece("Panne");
    // ===== CEINTURE DE PANNES SUR LES 4 PANS =====
    // Un chevron ne franchit pas plus de ~2,2 m : on repartit les niveaux sur le rampant.
    const niveauxPanne = [];
    for (let iP = 1; iP <= nbPannes; iP++) {
      const t = iP / (nbPannes + 1);
      const yRef = Ht + hf * t + (arH / 2) / cosQ;        // dessus de l arbaletrier
      const zRef = (lg / 2) * (1 - t);
      // La panne se place depuis le PLAN DES CHEVRONS, pas depuis l arbaletrier : son
      // plat delarde doit venir pile sous le chevron. Quand c est la sabliere qui
      // commande le plan, l echantignole grandit d autant - c est son role.
      const yP = yChevSousZ(zRef) - (pw / 2) * tanQ - ph / 2 + delardement;
      niveauxPanne.push({ t: t, yRef: yRef, zRef: zRef, yP: yP });
      // Grands pans : la panne va d un aretier a l autre, abouts coupes EN BIAIS pour
      // mourir dessus. Avant ils etaient d equerre : la panne de grand pan et celle de
      // croupe occupaient le meme volume de 60 x 60 mm dans chacun des quatre angles,
      // et laissaient un creux de 60 x 60 juste a cote. Quatre fois par niveau.
      const lenPanne = 2 * xHip4(zRef);
      addPanneDelardee(lenPanne, ph, pw, 0, yP, zRef, tanQ, 1, delardement, woodMat,
        undefined, -kHip4, kHip4);
      addPanneDelardee(lenPanne, ph, pw, 0, yP, -zRef, tanQ, -1, delardement, woodMat,
        undefined, kHip4, -kHip4);
      // Croupes : meme niveau, filant selon Z entre les deux aretiers du bout.
      // /!\ addPanneDelardee n extrude que selon X : la panne de croupe est une boite
      // d aplomb, sans delardement. A reprendre quand l aide saura filer selon Z.
      const xCroupe = L / 2 - reculCroupe * t;
      if (zHip4(xCroupe + pw / 2) > 0.15) {
        // La croupe a sa propre pente des que reculCroupe est bride : sa panne se cale
        // sur le plan de croupe, sinon elle sort du rampant quand les deux pentes
        // different. Elle est maintenant DELARDEE comme sa voisine de grand pan - elles
        // avaient deux dessus differents qui ne se rejoignaient pas sur l aretier - et
        // coupee a l onglet sur les deux aretiers.
        const ySousCroupe = (Ht + hf + LEVEE) - (chH / 2) / cosC4a
          - Math.max(0, xCroupe - Lfait / 2) * tanC4;
        const yPC = ySousCroupe - (pw / 2) * tanC4 - ph / 2 + delardement;
        const biaisC = 1 / Math.max(0.001, kHip4);
        addPanneDelardeeZ(2 * zHip4(xCroupe), ph, pw, xCroupe, yPC, 0, tanC4, 1,
          delardement, woodMat, undefined, -biaisC, biaisC);
        addPanneDelardeeZ(2 * zHip4(xCroupe), ph, pw, -xCroupe, yPC, 0, tanC4, -1,
          delardement, woodMat, undefined, biaisC, -biaisC);
      }
    }

setPiece("Echantignole");
    // ===== ECHANTIGNOLES : dessus horizontal, talon aval (meme dessin qu en trad) =====
    // La hauteur de l echantignole n est plus figee a eEch : elle comble ce qu il y a
    // entre le dessus de l arbaletrier et le dessous de la panne, qui depend maintenant
    // du plan des chevrons. C est exactement son role sur un chantier.
    const addEchant4 = (fx, zRef, yRef, yPanneBas, signZ) => {
      const eB2 = arB, tT = 0.05, hT = 0.06;
      const yB = yRef + (pw / 2) * tanQ;                 // dessus de l arbaletrier au nu amont
      const yTop = Math.max(yPanneBas, yB + 0.015);      // dessous de la panne
      const z1 = zRef - pw / 2, z2 = zRef + pw / 2, z3 = z2 + tT;
      const yD = yB - (z3 - z1) * tanQ;
      const s = signZ;
      const cont = [[yTop, z1], [yTop, z2], [yTop + hT, z2], [yTop + hT, z3], [yD, z3], [yB, z1]];
      const shp = new THREE.Shape();
      shp.moveTo(s * cont[0][1], cont[0][0]);
      for (let q = 1; q < cont.length; q++) shp.lineTo(s * cont[q][1], cont[q][0]);
      shp.closePath();
      // 2 mm de plus de chaque cote : a largeur EGALE les flancs se disputent la profondeur.
      const eDess = eB2 + 0.004;
      const g = new THREE.ExtrudeGeometry(shp, { depth: eDess, bevelEnabled: false });
      const m = new THREE.Mesh(g, woodMat);
      m.rotation.y = -Math.PI / 2;
      m.position.set(fx + eDess / 2, 0, 0);
      m.castShadow = true;
      scene.add(m);
      const yCe = (yD + yTop + hT) / 2, zCe = s * (z1 + z3) / 2;
      let ptsE = cont.map((q) => [q[0] - yCe, s * q[1] - zCe]);
      let aireE = 0;
      for (let q = 0; q < ptsE.length; q++) {
        const u = ptsE[q], w = ptsE[(q + 1) % ptsE.length];
        aireE += u[0] * w[1] - w[0] * u[1];
      }
      if (aireE < 0) ptsE = ptsE.slice().reverse();
      logPiece(eB2, (yTop - yD) + hT, pw + tT, { pos: [fx, yCe, zCe], rot: null, quat: null });
      metre[metre.length - 1].profil = { pts: ptsE, len: eB2, axe: "x" };
    };
    niveauxPanne.forEach((n) => {
      fermeXs.forEach((fx) => {
        addEchant4(fx, n.zRef, n.yRef, n.yP - ph / 2, 1);
        addEchant4(fx, n.zRef, n.yRef, n.yP - ph / 2, -1);
      });
    });

setPiece("Aretier");
    // ===== ARETIERS : dans le plan de couverture, du coin au bout de faitage =====
    // Les deux pans qui se coupent sont remontes de la MEME hauteur verticale : leur
    // intersection, donc l aretier, se remonte d autant.
    // Section RECTANGULAIRE, hauteur dans le plan vertical, et pied pose sur la ligne
    // d egout et non plus sur l axe du mur.
    // Un aretier n est pas une boite : son dessus est DELARDE aux deux pentes qu il
    // separe, c est meme sa taille la plus caracteristique. Represente en boite pleine,
    // ses deux aretes hautes ressortent AU DESSUS des deux pans - mesure a 26 mm sur un
    // 7 x 9 a 45 degres, 31 mm sur un 9 x 7 a 55 - et transpercent la couverture.
    // On le descend de ce que le delardement lui enleverait : la boite reste sous les
    // deux plans, et les empannons la retrouvent toujours puisqu ils sont bien plus bas.
    const dAret4 = Math.sqrt((xEg4 - Lfait / 2) * (xEg4 - Lfait / 2) + zEg4 * zEg4);
    const nXAr4 = zEg4 / Math.max(0.001, dAret4);               // perpendiculaire en plan
    const nZAr4 = (xEg4 - Lfait / 2) / Math.max(0.001, dAret4);
    const retraitAret = (arrB / 2) * Math.max(nXAr4 * tanC4, nZAr4 * tanQ) + 0.006;
    const yAretBas = Ht + LEVEE_DESSUS - dyEg4 - arrH / 2 - retraitAret;
    const yAretHaut = yApex + LEVEE_DESSUS - arrH / 2 - retraitAret;
    // Pied coupe D APLOMB au nu de l egout, tete coupee d aplomb au bout du faitage :
    // avant, l about d equerre faisait ressortir l angle bas de 42 mm hors de la toiture.
    [[-1, xFaitGauche], [1, xFaitDroit]].forEach(([sx, xf]) => {
      [1, -1].forEach((sz) => {
        // Tete laissee d equerre : au sommet les quatre pans se replient, et une coupe
        // d aplomb y rallongeait les fibres hautes jusqu a ressortir du toit de 54 mm.
        addBeamRectCoupe(sx * xEg4, yAretBas, sz * zEg4, xf, yAretHaut, 0, arrB, arrH,
          planPiedAret(sx, sz), undefined);
      });
    });

setPiece("Chevron");
    // ===== CHEVRONS DES GRANDS PANS (entre les deux aretiers) =====
    const yChevBas = Ht + LEVEE - dyEg4;
    const yChevHaut = yApex + LEVEE;
    const nbChevGrandPan = Math.max(2, Math.floor(Lfait / espChevron));
    for (let i = 0; i <= nbChevGrandPan; i++) {
      const x = xFaitGauche + (i / nbChevGrandPan) * Lfait;
      // Pied d aplomb au nu de l egout, tete d aplomb au faitage : les deux versants
      // se rencontrent alors face contre face sur la faitiere.
      addBeamRectCoupe(x, yChevBas, zEg4, x, yChevHaut, 0, chB, chH, planEgZ(1), planFaitage);
      addBeamRectCoupe(x, yChevBas, -zEg4, x, yChevHaut, 0, chB, chH, planEgZ(-1), planFaitage);
    }

setPiece("Empannon");
    // ===== EMPANNONS DES GRANDS PANS : ils butent sur l aretier =====
    // Un empannon est un chevron raccourci : meme section que le chevron. Avant il
    // sortait en carre de 0,9 x chH, donc 126 x 126 au lieu de 100 x 140 - plus epais
    // et moins haut que le chevron d a cote, ce qui n a aucun sens a la pose.
    // ===== UNE SEULE GRILLE LE LONG DE L ARETIER =====
    // Les empannons des DEUX pans qui bordent un aretier doivent le rencontrer AUX
    // MEMES POINTS : sur un chantier on les cloue par paires, de part et d autre, et
    // c est ce qui fait tenir l aretier.
    // Chacun avait sa propre repartition : celui de grand pan decoupait le recul de
    // croupe en 9 intervalles, celui de croupe decoupait toute la largeur en 19. Les
    // deux grilles derivaient le long de l aretier - 42 mm au premier empannon, 332 mm
    // au dernier, sur un simple 10 x 8. C est ce decalage qu on voyait.
    // Maintenant une seule grille, parametree LE LONG DE L ARETIER : k = 0 au coin,
    // k = nEmpAret au bout du faitage. Son pas vaut l entraxe de chevron sur les deux
    // pans a la fois, puisque l aretier avance d autant en x et en z.
    const nEmpAret = Math.max(2, Math.round(zEg4 / espChevron));
    [1, -1].forEach((signZ) => {
      [[xFaitGauche, -xEg4], [xFaitDroit, xEg4]].forEach(([xf, xCoin]) => {
        for (let k = 1; k < nEmpAret; k++) {
          const f = k / nEmpAret;
          const xb = xCoin + (xf - xCoin) * f;
          const yh = yChevBas + (hf + dyEg4) * f;
          const zh = signZ * zEg4 * (1 - f);
          // Pied d aplomb a l egout ; tete laissee d equerre, elle meurt DANS l aretier
          // et une coupe d aplomb y rallongeait les fibres hautes au dela de l arete.
          addBeamRectCoupe(xb, yChevBas, signZ * zEg4, xb, yh, zh, chB, chH,
            planEgZ(signZ), undefined);
        }
      });
    });

setPiece("Empannon de croupe");
    // ===== EMPANNONS DE CROUPE (les deux triangles de bout) =====
    // Meme grille que les empannons de grand pan, parcourue depuis les DEUX coins de la
    // croupe vers le milieu : chaque empannon de croupe a donc son jumeau de l autre
    // cote de l aretier, au meme point. Au dernier rang les deux se rejoignent sur
    // l axe : c est le chevron central de la croupe, et il n y en a qu un.
    [-1, 1].forEach((signX) => {
      const xCoin = signX * xEg4;
      const xf = signX * (Lfait / 2);
      for (let k = 1; k <= nEmpAret; k++) {
        const f = k / nEmpAret;
        const zAbs = zEg4 * (1 - f);
        const xh = xCoin + (xf - xCoin) * f;
        const yh = yChevBas + (hf + dyEg4) * f;
        const cotes = (zAbs < 0.02) ? [0] : [1, -1];
        cotes.forEach((sz) => {
          addBeamRectCoupe(xCoin, yChevBas, sz * zAbs, xh, yh, sz * zAbs, chB, chH,
            planEgX(signX), undefined);
        });
      }
    });

setPiece("Liteau");
    // ===== LITEAUX : ils manquaient COMPLETEMENT sur le 4 pans =====
    // Deux consequences, une visible et une chere.
    // VISIBLE : la couverture etait posee PILE sur le dessus des chevrons - mesure a
    // 0,1 mm pres. Deux surfaces dans le meme plan, la carte graphique ne sait pas
    // laquelle est devant, et la charpente transperce la toiture par plaques. C est
    // tout le "bug" de la toiture.
    // CHERE : aucun liteau au devis. Sur un 10 x 8 il en manque environ 300 metres
    // lineaires, soit toute la fourniture de lattage d une toiture de 110 m2.
    // Tous les autres types de toit en posent et remontent leur couverture d autant
    // (epLiteau = 0,03 en trad, en hangar, en monopente). Le 4 pans ne faisait ni l un
    // ni l autre.
    // SECTION : elle depend de l ECARTEMENT DES CHEVRONS, c est la regle du NF DTU
    // 40.21. 25 x 40 etait sous-dimensionne pour a peu pres toutes les couvertures.
    const secLit4 = (espChevron <= 0.45) ? [0.027, 0.040]
      : ((espChevron <= 0.60) ? [0.032, 0.050] : [0.040, 0.060]);
    const epLit4 = secLit4[0], lgLit4 = secLit4[1];
    const espLit4 = couv.espLiteau;
    const cosC4b = 1 / Math.sqrt(1 + tanC4 * tanC4);
    const yEgChev = Ht + LEVEE_DESSUS - dyEg4;   // dessus des chevrons sur la ligne d egout

    // Chaque liteau est dessine par son CONTOUR EN PLAN : ses deux bouts suivent
    // l aretier, donc ils sont coupes a l onglet et non plus d equerre. Et le premier
    // rang est pose au NU de l egout, pas a cheval dessus - il ressortait de 20 mm.
    const poseLitX = (z, yBas) => {
      const za = Math.abs(z) - lgLit4 / 2, zb = Math.abs(z) + lgLit4 / 2;
      const xa = xHip4(za), xb = xHip4(zb);
      if (xb < 0.12) return;
      const sz = (z >= 0) ? 1 : -1;
      addPlanPrisme([[-xa, sz * za], [xa, sz * za], [xb, sz * zb], [-xb, sz * zb]], yBas, epLit4, woodMat);
      logPiece(2 * xb, epLit4, lgLit4, { pos: [0, yBas + epLit4 / 2, z], rot: null, quat: null });
    };
    const poseLitZ = (x, yBas) => {
      const xa = Math.abs(x) - lgLit4 / 2, xb = Math.abs(x) + lgLit4 / 2;
      const za = zHip4(xa), zb = zHip4(xb);
      if (zb < 0.12) return;
      const sx = (x >= 0) ? 1 : -1;
      addPlanPrisme([[sx * xa, -za], [sx * xa, za], [sx * xb, zb], [sx * xb, -zb]], yBas, epLit4, woodMat);
      logPiece(lgLit4, epLit4, 2 * zb, { pos: [x, yBas + epLit4 / 2, 0], rot: null, quat: null });
    };

    // Grands pans : du nu de l egout jusqu au faitage.
    const zBasL4 = zEg4 - lgLit4 / 2, zHautL4 = lgLit4 / 2;
    const nbLitGP = Math.max(2, Math.ceil((zBasL4 - zHautL4) / Math.max(0.05, espLit4 * cosQ)));
    for (let i = 0; i <= nbLitGP; i++) {
      const z = zBasL4 - (i / nbLitGP) * (zBasL4 - zHautL4);
      const yBas = yEgChev + (zEg4 - z) * tanQ;
      poseLitX(z, yBas);
      poseLitX(-z, yBas);
    }

    // Croupes : du nu de l egout jusqu au bout de faitage. Elles ont leur propre pente
    // des que reculCroupe est bride, donc leur propre montee.
    const xBasL4 = xEg4 - lgLit4 / 2, xHautL4 = Lfait / 2 + lgLit4 / 2;
    const nbLitCR = Math.max(2, Math.ceil((xBasL4 - xHautL4) / Math.max(0.05, espLit4 * cosC4b)));
    for (let i = 0; i <= nbLitCR; i++) {
      const x = xBasL4 - (i / nbLitCR) * (xBasL4 - xHautL4);
      const yBas = yEgChev + (xEg4 - x) * tanC4;
      poseLitZ(x, yBas);
      poseLitZ(-x, yBas);
    }

    // ===== COUVERTURE 4 PANS : posee sur les LITEAUX, plus sur les chevrons =====
    // On la remonte au dessus du liteau, plus la demi-largeur du liteau fois la pente :
    // un liteau est pose a plat, donc son arete aval remonte quand la pente augmente.
    // Sans ce terme la toiture replongeait dans le lattage des 45 degres.
    const LIFT4 = epLit4 + (lgLit4 / 2) * Math.max(tanQ, tanC4) + 0.008;
    // SAILLIE D EGOUT : la couverture ressort un peu au dela du bout des chevrons, pour
    // que l eau tombe dans la gouttiere et pas sur l about du bois. Elle s arretait pile
    // sur la coupe d aplomb des chevrons. 50 mm en projection horizontale, et la saillie
    // de croupe est corrigee comme la depasse pour que la ligne d egout reste de niveau.
    const SAI4 = 0.05;
    const saiX4 = (tanC4 > 0.0001) ? (SAI4 * tanQ / tanC4) : SAI4;
    const zCv4 = zEg4 + SAI4, xCv4 = xEg4 + saiX4;
    const yC = Ht + LEVEE_DESSUS - dyEg4 + LIFT4 - SAI4 * tanQ;  // egout, saillie comprise
    const yF = yApex + LEVEE_DESSUS + LIFT4;       // faitage
    const pan = (sommets) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(sommets), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvDuPan(sommets)), 2));
      geo.computeVertexNormals();
      scene.add(new THREE.Mesh(geo, roof4Mat));
    };
    pan([-xCv4, yC, zCv4,   xCv4, yC, zCv4,   xFaitDroit, yF, 0,
         -xCv4, yC, zCv4,   xFaitDroit, yF, 0,   xFaitGauche, yF, 0]);
    pan([-xCv4, yC, -zCv4,   xFaitGauche, yF, 0,   xFaitDroit, yF, 0,
         -xCv4, yC, -zCv4,   xFaitDroit, yF, 0,   xCv4, yC, -zCv4]);
    pan([-xCv4, yC, -zCv4,   -xCv4, yC, zCv4,   xFaitGauche, yF, 0]);
    pan([xCv4, yC, -zCv4,   xFaitDroit, yF, 0,   xCv4, yC, zCv4]);
  };

  const drawPenetration = () => {
    // Noues v1 : ce volume (l'aile) penetre le pan du corps principal, pan principal continu.
    // Repere local aile : faitage le long de X, mur de contact au pignon opts.sansMurFace.
    const pen = opts.penetration;
    const s = opts.sansMurFace === "pignon_droit" ? 1 : -1;
    const aRad = ((pente || 35) * Math.PI) / 180;
    const pRad = ((pen.penteRef || 35) * Math.PI) / 180;
    const hF = Ht + (lg / 2) * Math.tan(aRad);
    const hE = pen.hEgoutRef;
    if (hF <= hE + 0.05) return;
    const dR = (hF - hE) / Math.tan(pRad);
    const xw = s * L / 2;
    const refDeb = pen.debordRef || 0;
    // La noue court jusqu'au bord du DEBORD de la reference, ou jusqu'a l'egout de l'aile (debord compris)
    const zParRef = (hF - hE + refDeb * Math.tan(pRad)) / Math.tan(aRad);
    const zParAile = lg / 2 + debord;
    const zE = zParRef > zParAile ? zParAile : zParRef;
    const yPied = hF - zE * Math.tan(aRad);
    const dPied = (yPied - hE) / Math.tan(pRad);   // negatif = au-dela du mur, au-dessus du toit de l'aile
    setPiece("Noue");
    // Noue posee A PLAT sur le pan de la reference : relevee d'une demi-epaisseur suivant la normale du pan
    const nxN = -s * Math.sin(pRad), nyN = Math.cos(pRad);
    const relN = 0.06;
    for (const sz of [-1, 1]) {
      addBeam(xw + s * dPied + nxN * relN, yPied + nyN * relN, sz * zE, xw + s * dR + nxN * relN, hF + nyN * relN, 0, 0.12, woodMat);
    }
    setPiece("Panne faitiere");
    addBox(dR + 0.25, 0.24, 0.12, xw + s * (dR + 0.25) / 2, hF - 0.12, 0, woodMat);

    // ===== N2 : chevrons d'emprunt entre faitiere et noues =====
    const couvPen = getCouverture(opts && opts.couverture);
    const esp = (couvPen && couvPen.espChevron) ? couvPen.espChevron : 0.5;
    const plage = (dR - dPied) > 0.01 ? (dR - dPied) : 0.01;
    const dEmp0 = dPied > 0 ? dPied : 0;
    const plageEmp = (dR - dEmp0) > 0.01 ? (dR - dEmp0) : 0.01;
    setPiece("Chevron");
    const nEmp = Math.max(1, Math.floor(plageEmp / esp));
    for (let ie = 1; ie <= nEmp; ie++) {
      const dE2 = dEmp0 + (ie / (nEmp + 1)) * plageEmp;
      const zN = zE * (dR - dE2) / plage;
      const yN = hF - zN * Math.tan(aRad);
      const xE2 = xw + s * dE2;
      for (const sz of [-1, 1]) {
        addBeam(xE2, hF - 0.02, 0, xE2, yN, sz * zN, 0.07, woodMat);
      }
    }

    // ===== N2 : couverture de la greffe (un pan taille en pointe de chaque cote) =====
    const matPen = makeRoofMaterial(couvPen, dR, zE + 0.3);
    matPen.side = THREE.DoubleSide;
    // Greffe COPLANAIRE a la couverture de l'aile : meme decalage perpendiculaire que le pan trad
    const [arB3, arH3] = sec("Arbaletrier", 0.16, 0.16);
    const [pnB3, pnH3] = sec("Panne", 0.12, 0.12);
    const [chB3, chH3] = sec("Chevron", 0.10, 0.14);
    const cosA3 = Math.cos(aRad), sinA3 = Math.sin(aRad);
    const dPerp3 = arH3/2 + (pnH3 + 0.03) * cosA3 + chH3 + 0.01;
    const hcr3 = dPerp3 / cosA3;                        // remontee au faitage : ferme le joint central
    const dPiedG = dPied > 0 ? dPied : 0;               // la greffe demarre au mur (avant : couverture de l'aile)
    const zEG = zE * (dR - dPiedG) / plage;
    const yPiedG = hF - zEG * Math.tan(aRad);
    for (const sz of [-1, 1]) {
      const g = new THREE.BufferGeometry();
      const pts = [
        xw, hF + hcr3, 0,
        xw + s * dR, hF + hcr3, 0,
        xw + s * dPiedG, yPiedG + dPerp3 * cosA3, sz * (zEG + dPerp3 * sinA3),
        xw, hF + hcr3, 0,
        xw + s * dPiedG, yPiedG + dPerp3 * cosA3, sz * (zEG + dPerp3 * sinA3),
        xw, yPiedG + dPerp3 * cosA3, sz * (zEG + dPerp3 * sinA3),
      ];
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
      const uC = dR > 0.01 ? dPiedG / dR : 0;
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, uC, 0, 0, 1, uC, 0, 0, 0]), 2));
      g.computeVertexNormals();
      scene.add(new THREE.Mesh(g, matPen));
    }
    console.log("[DEVIA] Penetration : noues + faitiere + " + (nEmp * 2) + " empannons + couverture de greffe");
  };

  // ============================================================
  // SWITCH SELON TYPE PROJET
  // ============================================================
  if (typeProjet === "carport") {
    drawCarport();
  } else if (typeProjet === "monopente") {
    drawMonopente();
  } else if (typeProjet === "hangar") {
    drawHangar();
  } else if (typeProjet === "appentis") {
    drawAppentis();
  } else if (typeProjet === "4_pans") {
    draw4Pans();
  } else if (typeProjet === "terrasse") {
    drawTerrasse();
  } else if (typeProjet === "sas_liaison") {
    drawSasLiaison();
  } else if (typeProjet === "etage") {
    drawEtage();
  } else if (typeProjet === "balcon") {
    drawBalcon();
  } else if (typeProjet === "garde_corps") {
    drawGardeCorps();
  } else {
    drawCharpenteTrad();
    if (opts && opts.penetration && opts.sansMurFace && opts.sansMurFace.indexOf("pignon") === 0) drawPenetration();
  }

  // Retourne le centre Y pour la camera
  let yCentre;
  if (typeProjet === "carport" || typeProjet === "monopente" || typeProjet === "appentis") {
    yCentre = Ht + (lg * Math.tan((pente * Math.PI) / 180)) / 2;
  } else if (typeProjet === "hangar") {
    yCentre = Ht * 0.7 + (lg/2 * Math.tan((pente * Math.PI) / 180)) / 2;
  } else {
    // charpente_trad ET 4_pans
    yCentre = Ht/2 + (lg/2 * Math.tan((pente * Math.PI) / 180)) / 2;
  }

  // Marque les pieces en BOIS. Un seul point de passage : tout ce qui porte le materiau bois
  // est marque ici, le viewer n a plus qu a lire ce drapeau pour tracer les aretes.
  scene.traverse((oM) => { if (oM.isMesh === true && oM.material === woodMat) oM.userData.boisDevia = true; });

  // ===== LA COUVERTURE PART AUSSI A L EXPORT =====
  // Elle n etait consignee nulle part : ni au metre, ni dans l IFC, donc absente de cadwork.
  // On la releve ici, a la fin, quel que soit le type de toit : tout mesh portant le drapeau
  // estCouverture devient une dalle de toiture, orientee par son propre quaternion.
  // Le metre l ignore (comme le beton) : la couverture reste chiffree au m2 par le devis.
  (function releveCouverture() {
    const codeC = String((opts && opts.couverture) || (params && params.couverture) || "tuile_terre");
    const infoC = COUVERTURE_CW[codeC] || COUVERTURE_CW.tuile_terre;
    const pans = [];
    scene.traverse((oC) => {
      if (oC.isMesh === true && oC.material && oC.material.userData
          && oC.material.userData.estCouverture === true) pans.push(oC);
    });
    pans.forEach((oC) => {
      oC.updateMatrixWorld(true);
      if (oC.geometry.boundingBox === null) oC.geometry.computeBoundingBox();
      const bb = oC.geometry.boundingBox;
      const w = bb.max.x - bb.min.x, h = bb.max.y - bb.min.y;
      if (w < 0.05 || h < 0.05) return;                     // garde-fou : jamais une piece degeneree
      const c = new THREE.Vector3((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2);
      c.applyMatrix4(oC.matrixWorld);
      const q = new THREE.Quaternion();
      oC.getWorldQuaternion(q);
      logPiece(w, h, infoC.ep, { pos: [c.x, c.y, c.z], rot: null, quat: [q.x, q.y, q.z, q.w] }, "Couverture", "couverture");
    });
    if (pans.length > 0) console.log("[DEVIA] Couverture exportee : " + pans.length + " pan(s), " + infoC.nom);
  })();

  const POTEAU_AU_SOL = 0.30;   // bas du poteau a moins de 30 cm du terrain : dalle, plot ou sol
  const piedsAuSol = metre.filter((pq) => {
    if ((pq.nom === "Poteau" && pq.matiere === "bois" && Array.isArray(pq.pos)) === false) return false;
    let yBas;
    if (pq.profil && pq.profil.axe === "x" && Array.isArray(pq.profil.pts) && pq.profil.pts.length > 0) {
      yBas = pq.pos[1] + Math.min(...pq.profil.pts.map((u) => u[0]));
    } else if ((pq.rot === null || pq.rot === undefined) && (pq.quat === null || pq.quat === undefined) && Array.isArray(pq.dimsBrutes)) {
      yBas = pq.pos[1] - pq.dimsBrutes[1] / 2;
    } else {
      return false;
    }
    return yBas <= POTEAU_AU_SOL;
  });
  piedsAuSol.forEach(() => { logPiece(0.15, 0.01, 0.15, null, "Pied de poteau", "acier"); });
  metre.portees = porteesReelles;
  return { yCentre, metre, densiteBois, essence };
}
import { useAuth } from "./src/hooks/useAuth.js";
import Login from "./src/components/Login.jsx";
import { signOut } from "./src/lib/auth.js";
import { supabase } from "./src/lib/supabase.js";

// En-tetes des appels a /api/chat. La passerelle refuse desormais les requetes
// anonymes : sans cela, n importe qui ayant trouve l adresse pouvait depenser la
// cle Anthropic de DEVIA, sans compte ni licence.
async function enTetesIA() {
  let jeton = "";
  try {
    const { data } = await supabase.auth.getSession();
    jeton = (data && data.session && data.session.access_token) || "";
    if (jeton === "") {
      const rafr = await supabase.auth.refreshSession();
      jeton = (rafr && rafr.data && rafr.data.session && rafr.data.session.access_token) || "";
    }
  } catch (eJeton) {
    console.warn("[DEVIA] Lecture du jeton impossible", eJeton);
  }
  if (jeton === "") {
    throw new Error("Session introuvable dans ce navigateur : deconnecte-toi, reconnecte-toi, puis relance analyse.");
  }
  console.log("[DEVIA] Jeton transmis a la passerelle (" + jeton.length + " caracteres)");
  return { "Content-Type": "application/json", Authorization: "Bearer " + jeton };
}
import { useLicense } from "./src/hooks/useLicense.js";
import ActivateLicense from "./src/components/ActivateLicense.jsx";
import LicenceExpiree from "./src/components/LicenceExpiree.jsx";
import NouveauMotDePasse from "./src/components/NouveauMotDePasse.jsx";
import SubscriptionBanner from "./src/components/SubscriptionBanner.jsx";
import UserMenu from "./src/components/UserMenu.jsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const T = {
bg: "#0f172a", surface: "#0f172a", card: "#162032", border: "#1e293b",
accent: "#f59e0b", accentLo: "#f59e0b18", text: cl("#f1f5f9", "#0f172a"), muted: "#64748b",
dim: "#334155", ok: "#10b981", blue: "#60a5fa", red: "#ef4444",
purple: "#94a3b8", orange: "#f97316",
};

// ================================================================
// CAPTURE 3D - Genere 3 vues PNG en base64 pour le PDF
// ================================================================
// ================================================================
// ASSEMBLAGE MULTI-OUVRAGES (fonction commune viewer / capture PDF)
// construireOuvrage(o, extraOpts, decoupes) doit construire, ajouter a la
// scene et renvoyer le THREE.Group de l'ouvrage. Retourne les groupes places.
// ================================================================
function ajusterProlongements(liste) {
  if (Array.isArray(liste) === false) return;
  liste.forEach((o) => {
    if (o === undefined || o === null) return;
    const t = o.type_projet || o.type || "";
    if (t !== "monopente" && t !== "appentis") return;
    if (o.pos === undefined || o.pos === null) return;
    const ref = liste[(o.pos.contre || 1) - 1];
    if (ref === undefined || ref === null || ref === o) return;
    const pO = Number(o.pente) || 0;
    const pR = Number(ref.pente) || 0;
    if (pO <= 0 || pR <= 0) return;
    if (Math.abs(pO - pR) > 2) return;           // pentes differentes : batiment independant
    const hRef = Number(ref.hauteur) || 0;
    const lgO = Number(o.largeur) || 0;
    if (hRef <= 0 || lgO <= 0) return;
    const hBas = Math.round((hRef - lgO * Math.tan((pR * Math.PI) / 180)) * 100) / 100;
    if (hBas < 0.5) {
      console.warn("[DEVIA] Prolongement de rampant impossible : le mur bas tomberait a " + hBas.toFixed(2) + " m, hauteurs conservees");
      return;
    }
    o.pente = pR;
    o.hauteur = hBas;
    console.log("[DEVIA] Prolongement de rampant : " + t + " calee sur l egout du porteur (mur bas " + hBas.toFixed(2) + " m, pente " + pR + " degres)");
  });
}

function assemblerOuvrages(listeOuvrages, construireOuvrage) {
      const gap = 2.0;
      ajusterProlongements(listeOuvrages);
      const groupes = [];
      const construire = (o, extraOpts) => {
        const grp = construireOuvrage(o, extraOpts, decoupesParOuvrage.get(o) || null);
        const poseY = typeof o.pose === "number" ? o.pose : 0;
        if (Math.abs(poseY) > 0.01) { grp.position.y = poseY; }
        groupes.push(grp);
        return grp;
      };
      // ===== ANCRAGE SEMANTIQUE : balcons/appentis ancres, monopente accolee =====
      console.log("[DEVIA-DEBUG] types des ouvrages :", listeOuvrages.map(o => o.type_projet));
      const AVEC_MURS = ["charpente_trad", "monopente", "4_pans"];
      const idxPorteur = listeOuvrages.findIndex(o => AVEC_MURS.includes(o.type_projet));
      // ===== PRE-PASSE NOUES : decoupe du DEBORD de la reference au droit de chaque aile en penetration =====
      const decoupesParOuvrage = new Map();
      listeOuvrages.forEach((oP) => {
        if (oP.pos === undefined || oP.pos === null) return;
        const refP = listeOuvrages[(oP.pos.contre || 1) - 1];
        if (refP === undefined || refP === oP) return;
        const refFC2 = refP.faitageCardinal || "";
        const oFC2 = oP.faitageCardinal || "";
        const fc2 = oP.pos.facade || "";
        const goutt2 = (refFC2 === "nord_sud" && (fc2 === "est" || fc2 === "ouest")) || (refFC2 === "est_ouest" && (fc2 === "sud" || fc2 === "nord"));
        const perp2 = (refFC2 === "nord_sud" && oFC2 === "est_ouest") || (refFC2 === "est_ouest" && oFC2 === "nord_sud");
        if (goutt2 === false || perp2 === false) return;
        if (AVEC_MURS.includes(oP.type_projet) === false || AVEC_MURS.includes(refP.type_projet || "") === false) return;
        const fA2 = (oP.hauteur || 3) + ((oP.largeur || 6) / 2) * Math.tan(((oP.pente || 35) * Math.PI) / 180);
        const fR2 = (refP.hauteur || 3) + ((refP.largeur || 6) / 2) * Math.tan(((refP.pente || 35) * Math.PI) / 180);
        if (fA2 >= fR2) return;
        // Etendues le long du mur de contact (les faitages sont croises : aile = largeur, ref = longueur)
        const aH2 = (oP.largeur || 6) / 2;
        const rH2 = (refP.longueur || 8) / 2;
        const al2 = oP.pos.alignement || "";
        let cAxe = oP.pos.decalage || 0;
        if (fc2 === "est" || fc2 === "ouest") {
          if (al2 === "sud") cAxe = rH2 - aH2;
          else if (al2 === "nord") cAxe = -(rH2 - aH2);
        } else {
          if (al2 === "est") cAxe = rH2 - aH2;
          else if (al2 === "ouest") cAxe = -(rH2 - aH2);
        }
        let m0 = cAxe - aH2, m1 = cAxe + aH2;
        if (m0 < -rH2) m0 = -rH2;
        if (m1 > rH2) m1 = rH2;
        // Axe monde -> X local de la reference (nord_sud : x local = -z monde)
        const qR2 = refFC2 === "nord_sud" ? 1 : 0;
        const a2 = qR2 === 1 ? -m1 : m0;
        const b2 = qR2 === 1 ? -m0 : m1;
        const face2 = qR2 === 1 ? (fc2 === "est" ? "gouttereau_avant" : "gouttereau_arriere") : (fc2 === "sud" ? "gouttereau_avant" : "gouttereau_arriere");
        const tanP2 = Math.tan(((refP.pente || 35) * Math.PI) / 180);
        const tanA2 = Math.tan(((oP.pente || 35) * Math.PI) / 180);
        const hE2 = refP.hauteur || 3;
        if (fA2 <= hE2 + 0.05) return;
        const refDeb2 = refP.debord || 0;
        const dR3 = (fA2 - hE2) / tanP2;
        const zPR = (fA2 - hE2 + refDeb2 * tanP2) / tanA2;
        const zPA = (oP.largeur || 6) / 2 + (oP.debord || 0);
        const zN3 = zPR > zPA ? zPA : zPR;
        const yP3 = fA2 - zN3 * tanA2;
        const dP3 = (yP3 - hE2) / tanP2;
        const liste2 = decoupesParOuvrage.get(refP) || [];
        liste2.push({ face: face2, a: a2, b: b2, xApex: (a2 + b2) / 2, dApex: dR3, zNoue: zN3, dPied: dP3 });
        decoupesParOuvrage.set(refP, liste2);
        console.log("[DEVIA] Decoupe debord : " + face2 + " de x=" + a2.toFixed(2) + " a x=" + b2.toFixed(2) + " (penetration aile)");
      });
      const rangee = [];
      const ancres = [];
      const accoles = [];
      const enterres = [];
      listeOuvrages.forEach((o, i) => {
        if (typeof o.pose === "number" && o.pose < -0.05) { enterres.push(o); return; }
        if (idxPorteur < 0 || i === idxPorteur) { rangee.push(o); return; }
        if (o.pos && o.pos.contre) { accoles.push(o); return; }
        const porteur = listeOuvrages[idxPorteur];
        const balconAncrable = o.type_projet === "balcon"
          && ((o.hauteur || 2.5) + 2.0 <= (porteur.hauteur || 3));
        // Appentis : haut du rampant (Ht + lg*tan(pente)) sous le haut du mur porteur (-10cm)
        const hautAppentis = (o.hauteur || 2.2) + (o.largeur || 2) * Math.tan(((o.pente || 15) * Math.PI) / 180);
        const appentisAncrable = o.type_projet === "appentis"
          && hautAppentis <= (porteur.hauteur || 3) - 0.1;
        const monopenteAccolable = o.type_projet === "monopente";
        if (balconAncrable || appentisAncrable || monopenteAccolable) ancres.push(o); else rangee.push(o);
      });

      // Rangee : cote a cote le long de X
      const totalW = rangee.reduce((acc, o) => acc + (o.longueur || 8), 0) + gap * Math.max(0, rangee.length - 1);
      let cursorX = -totalW / 2;
      const posRangee = new Map();
      rangee.forEach((o, i) => {
        if (i > 0) cursorX += gap;
        const isPorteur = listeOuvrages.indexOf(o) === idxPorteur;
        const balconsAncres = ancres.filter(a => a.type_projet === "balcon");
        const extra = (isPorteur && balconsAncres.length > 0)
          ? { pfBalcon: { cx: 0, w: 1.4, yPlancher: balconsAncres[0].hauteur || 2.5 } }
          : null;
        const grp = construire(o, extra);
        if (o.faitageCardinal === "nord_sud") grp.rotation.y = Math.PI / 2;
        grp.position.x = cursorX + (o.longueur || 8) / 2;
        posRangee.set(o, grp.position.x);
        cursorX += (o.longueur || 8);
      });

      // Niveaux enterres : sous leur volume de reference, jamais a cote
      enterres.forEach((o) => {
        let ref = (o.pos && o.pos.contre) ? listeOuvrages[o.pos.contre - 1] : null;
        if (ref === undefined || ref === null) ref = (idxPorteur >= 0) ? listeOuvrages[idxPorteur] : listeOuvrages[0];
        const grp = construire(o);
        if (o.faitageCardinal === "nord_sud") grp.rotation.y = Math.PI / 2;
        grp.position.x = posRangee.get(ref) || 0;
        console.log("[DEVIA] Niveau enterre place sous V" + (listeOuvrages.indexOf(ref) + 1) + " a " + o.pose + " m");
      });

      // Ancres : colles sur le porteur, sans mur d'ancrage propre
      ancres.forEach((o) => {
        const porteur = listeOuvrages[idxPorteur];
        const px = posRangee.get(porteur) || 0;
        const grp = construire(o, { sansMurAncrage: true });
        if (o.type_projet === "monopente") {
          // Garage accole : cote haut (Z+ local) tourne contre le pignon X+ du porteur, pente vers l'exterieur
          grp.rotation.y = -Math.PI / 2;
          // +0.1 : demi-epaisseur mur, plaque sur la FACE du pignon
          grp.position.x = px + (porteur.longueur || 8) / 2 + (o.largeur || 4) / 2 + 0.1;
          grp.position.z = 0;
        } else if (o.type_projet === "appentis" && (o.longueur || 8) <= 3) {
          // PORCHE : adosse au pignon avant (x = +L/2 du porteur), centre sur la porte
          grp.rotation.y = -Math.PI / 2; // son cote haut (Z+) tourne vers le pignon (X+)
          // +0.1 : demi-epaisseur mur, plaque sur la FACE du pignon
          grp.position.x = px + (porteur.longueur || 8) / 2 + (o.largeur || 2) / 2 + 0.1;
          grp.position.z = 0;
        } else {
          // Balcon ou grand appentis : contre le gouttereau Z+ (cote haut vers le mur)
          // Appentis : demi-tour pour presenter le cote haut (muraillere) au mur
          if (o.type_projet === "appentis") grp.rotation.y = Math.PI;
          grp.position.x = px;
          // Balcon : +0.10 = demi-epaisseur mur (murs centres, ep 0.2) -> muraillere et montants sur la FACE
          grp.position.z = (porteur.largeur || 6) / 2 + (o.type_projet === "appentis" ? -(o.largeur || 2) / 2 + (o.largeur || 2) + 0.1 : 0.1);
        }
      });

      // ===== ACCOLES : places selon les positions extraites du plan =====
      const places = new Map();
      rangee.forEach((o) => { places.set(o, { x: posRangee.get(o) || 0, z: 0, rot: o.faitageCardinal === "nord_sud" ? Math.PI / 2 : 0 }); });
      const demiEmprise = (o, rot) => {
        const quart = Math.abs(Math.round(rot / (Math.PI / 2))) % 2;
        if (quart === 1) return { hx: (o.largeur || 6) / 2, hz: (o.longueur || 8) / 2 };
        return { hx: (o.longueur || 8) / 2, hz: (o.largeur || 6) / 2 };
      };
      let attente = accoles.slice();
      let tours = 0;
      while (attente.length > 0 && tours < 10) {
        tours += 1;
        const encore = [];
        attente.forEach((o) => {
          const ref = listeOuvrages[(o.pos.contre || 1) - 1];
          const pRef = places.get(ref);
          if (pRef === undefined || ref === o) { encore.push(o); return; }
          let rot = o.faitageCardinal === "nord_sud" ? Math.PI / 2 : (o.faitageCardinal === "est_ouest" ? 0 : ((o.pos.faitage === "perpendiculaire") ? pRef.rot + Math.PI / 2 : pRef.rot));
          if (o.type_projet === "sas_liaison") {
            const fcS = o.pos.facade || "";
            const cotS = o.pos.cote || "";
            if (fcS === "est" || fcS === "ouest" || cotS === "pignon_droit" || cotS === "pignon_gauche") { rot = 0; }
            else { rot = Math.PI / 2; }
            console.log("[DEVIA] Sas accole : orientation FORCEE, murailleres vers les volumes relies");
          }
          if (o.type_projet === "monopente" || o.type_projet === "appentis") {
            const fcM = o.pos.facade || "";
            const cotM = o.pos.cote || "";
            if (fcM === "est" || cotM === "pignon_droit") { rot = -Math.PI / 2; }
            else if (fcM === "ouest" || cotM === "pignon_gauche") { rot = Math.PI / 2; }
            else if (fcM === "sud" || cotM === "gouttereau_avant") { rot = Math.PI; }
            else if (fcM === "nord" || cotM === "gouttereau_arriere") { rot = 0; }
            console.log("[DEVIA] " + o.type_projet + " accole : sens de pente FORCE, cote haut contre V" + o.pos.contre);
          }
          const dR = demiEmprise(ref, pRef.rot);
          const dA = demiEmprise(o, rot);
          const dec = o.pos.decalage || 0;
          let px = pRef.x, pz = pRef.z;
          if (o.pos.facade) {
            // Placement CARDINAL : nord = -Z, sud = +Z, est = +X, ouest = -X
            const fc = o.pos.facade;
            if (fc === "est") px = pRef.x + dR.hx + dA.hx + 0.2;
            else if (fc === "ouest") px = pRef.x - dR.hx - dA.hx - 0.2;
            else if (fc === "sud") pz = pRef.z + dR.hz + dA.hz + 0.2;
            else pz = pRef.z - dR.hz - dA.hz - 0.2;
            const al = o.pos.alignement;
            if (fc === "est" || fc === "ouest") {
              if (al === "sud") pz = pRef.z + (dR.hz - dA.hz);
              else if (al === "nord") pz = pRef.z - (dR.hz - dA.hz);
              else pz = pRef.z + dec;
            } else {
              if (al === "est") px = pRef.x + (dR.hx - dA.hx);
              else if (al === "ouest") px = pRef.x - (dR.hx - dA.hx);
              else px = pRef.x + dec;
            }
          }
          else if (o.pos.cote === "pignon_droit") { px = pRef.x + dR.hx + dA.hx + 0.2; pz = pRef.z + dec; }
          else if (o.pos.cote === "pignon_gauche") { px = pRef.x - dR.hx - dA.hx - 0.2; pz = pRef.z + dec; }
          else if (o.pos.cote === "gouttereau_avant") { px = pRef.x + dec; pz = pRef.z + dR.hz + dA.hz + 0.2; }
          else { px = pRef.x + dec; pz = pRef.z - dR.hz - dA.hz - 0.2; }
          // Mur de jonction : deux corps a murs accoles = le mur de contact de l'accole disparait
          let extraMur = null;
          if (AVEC_MURS.includes(o.type_projet) && AVEC_MURS.includes(ref.type_projet || "")) {
            const FACES = ["pignon_droit", "gouttereau_avant", "pignon_gauche", "gouttereau_arriere"];
            const versRef = o.pos.facade ? ({ est: 2, ouest: 0, sud: 3, nord: 1 }[o.pos.facade]) : ({ pignon_droit: 2, pignon_gauche: 0, gouttereau_avant: 3, gouttereau_arriere: 1 }[o.pos.cote]);
            if (versRef === 0 || versRef > 0) {
              const q = ((Math.round(rot / (Math.PI / 2)) % 4) + 4) % 4;
              extraMur = { sansMurFace: FACES[(versRef + q) % 4] };
              console.log("[DEVIA] Jonction : mur " + extraMur.sansMurFace + " retire sur " + (o.type_projet || "ouvrage"));
            }
          }
          // Penetration de toiture : aile perpendiculaire plus basse contre un GOUTTEREAU de la reference -> noues
          const refFC = ref.faitageCardinal || "";
          const oFC = o.faitageCardinal || "";
          const fcPen = o.pos.facade || "";
          const contactGoutt = (refFC === "nord_sud" && (fcPen === "est" || fcPen === "ouest"))
            || (refFC === "est_ouest" && (fcPen === "sud" || fcPen === "nord"))
            || (fcPen === "" && (o.pos.cote === "gouttereau_avant" || o.pos.cote === "gouttereau_arriere"));
          const perpFaitages = (refFC === "nord_sud" && oFC === "est_ouest")
            || (refFC === "est_ouest" && oFC === "nord_sud")
            || ((refFC === "" || oFC === "") && o.pos.faitage === "perpendiculaire");
          if (extraMur && contactGoutt && perpFaitages && AVEC_MURS.includes(o.type_projet) && AVEC_MURS.includes(ref.type_projet || "")) {
            const fAile = (o.hauteur || 3) + ((o.largeur || 6) / 2) * Math.tan(((o.pente || 35) * Math.PI) / 180);
            const fRef = (ref.hauteur || 3) + ((ref.largeur || 6) / 2) * Math.tan(((ref.pente || 35) * Math.PI) / 180);
            if (fAile < fRef) {
              extraMur.penetration = { hEgoutRef: ref.hauteur || 3, penteRef: ref.pente || 35, debordRef: ref.debord || 0 };
            }
          }
          const grp = construire(o, extraMur);
          grp.rotation.y = rot;
          grp.position.x = px;
          grp.position.z = pz;
          places.set(o, { x: px, z: pz, rot: rot });
          console.log("[DEVIA] Accolage : " + (o.type_projet || "ouvrage") + " contre V" + o.pos.contre + " cote " + o.pos.cote + " a x=" + px.toFixed(2) + " z=" + pz.toFixed(2));
        });
        attente = encore;
      }
      attente.forEach((o) => {
        // Reference introuvable : placement de secours en bout de rangee
        let maxX = 0;
        places.forEach((p, oo) => { const d = demiEmprise(oo, p.rot); if (p.x + d.hx > maxX) maxX = p.x + d.hx; });
        const dA = demiEmprise(o, 0);
        const grp = construire(o, null);
        grp.position.x = maxX + 2.0 + dA.hx;
        places.set(o, { x: maxX + 2.0 + dA.hx, z: 0, rot: 0 });
        console.warn("[DEVIA] Accolage : reference introuvable, ouvrage place en bout de rangee");
      });

      // Recentrage de l'ensemble sur l'origine (sol et camera)
      if (groupes.length > 1) {
        const boite = new THREE.Box3();
        groupes.forEach((g) => { boite.expandByObject(g); });
        if (boite.isEmpty() === false) {
          const centre = new THREE.Vector3();
          boite.getCenter(centre);
          groupes.forEach((g) => { g.position.x -= centre.x; g.position.z -= centre.z; });
        }
      }
      return groupes;
}

function capture3DViews(view3DParams) {
  const W = 800;
  const H = 600;

  // Renderer offscreen avec fond transparent
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true
  });
  renderer.setSize(W, H);
  renderer.setClearColor(0xffffff, 0); // transparent

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 200);

  // Lumieres
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xfff8e7, 1.2);
  sun.position.set(10, 20, 10);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d4e8, 0.4);
  fill.position.set(-10, 10, -5);
  scene.add(fill);

  // Params
  const L = view3DParams.longueur || 8;
  const lg = view3DParams.largeur || 6;
  const Ht = view3DParams.hauteur || 3;
  const pente = view3DParams.pente || 35;
  const typeProjet = view3DParams.type_projet || "charpente_trad";

  // Construction de la scene via fonction commune
  // Couleurs adaptees pour le PDF (plus contrastees sur fond blanc)
  const pdfOpts = {
    woodColor: 0xa8743a,
    roofColor: 0x6b4a3f,
    wallColor: 0xd8d2c0,
    wallOpacity: 0.25,
    couverture: view3DParams.couverture
  };
  let yCentre;
  let empriseL = L, empriseLg = lg;
  if (view3DParams.ouvrages && view3DParams.ouvrages.length > 1) {
    // ===== MULTI-OUVRAGES : MEME assemblage que le viewer (fonction commune) =====
    const construirePdf = (o, extraOpts, decoupes) => {
      const grp = new THREE.Group();
      buildScene3D(grp, { ...view3DParams, ...o }, {
        ...pdfOpts,
        couverture: o.couverture || view3DParams.couverture,
        decoupesDebord: decoupes || null,
        ...(extraOpts || {}),
      });
      scene.add(grp);
      return grp;
    };
    const groupesPdf = assemblerOuvrages(view3DParams.ouvrages, construirePdf);
    const boitePdf = new THREE.Box3();
    groupesPdf.forEach((g) => { boitePdf.expandByObject(g); });
    if (boitePdf.isEmpty() === false) {
      const taillePdf = new THREE.Vector3();
      boitePdf.getSize(taillePdf);
      empriseL = Math.max(taillePdf.x, 6);
      empriseLg = Math.max(taillePdf.z, 6);
      yCentre = boitePdf.max.y * 0.5;
    } else {
      yCentre = Ht;
    }
  } else {
    const buildResult = buildScene3D(scene, view3DParams, pdfOpts);
    yCentre = buildResult.yCentre;
  }

  // Pas de sol (sinon ca pollue les vues sur fond blanc)

  // Distance camera proportionnelle a la taille (emprise totale en multi)
  const maxDim = Math.max(empriseL, empriseLg, Ht * 2);
  const dist = maxDim * 1.8;

  // ============ CAPTURE 3 VUES ============
  const views = {};
  // Version pivotee de 90 degres du rendu courant (pour les pages pleine feuille)
  const tourner90 = () => {
    const src = renderer.domElement;
    const c2 = document.createElement("canvas");
    c2.width = src.height;
    c2.height = src.width;
    const ctx = c2.getContext("2d");
    ctx.translate(c2.width / 2, c2.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
    return c2.toDataURL("image/png");
  };

  // 1. FACE (regard depuis Z positif vers Z negatif)
  camera.position.set(0, yCentre, dist);
  camera.lookAt(0, yCentre, 0);
  renderer.render(scene, camera);
  views.face = renderer.domElement.toDataURL("image/png");
  views.faceRot = tourner90();

  // 2. COTE (regard depuis X positif vers X negatif)
  camera.position.set(dist, yCentre, 0);
  camera.lookAt(0, yCentre, 0);
  renderer.render(scene, camera);
  views.cote = renderer.domElement.toDataURL("image/png");
  views.coteRot = tourner90();

  // 3. PERSPECTIVE (3/4 classique)
  camera.position.set(dist * 0.7, yCentre + dist * 0.4, dist * 0.7);
  camera.lookAt(0, yCentre, 0);
  renderer.render(scene, camera);
  views.perspective = renderer.domElement.toDataURL("image/png");

  // Nettoyage
  renderer.dispose();

  return views;
}

// ================================================================
// GENERATEUR PDF PRO
// ================================================================
function generatePDF(result, params, zoneInfo, nomProjet, view3DParams) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4"
  });

  const pageW = 210; // largeur A4 mm
  const pageH = 297; // hauteur A4 mm
  const margin = 15;
  let y = 0; // position verticale courante

  // Couleurs (ardoise + ambre, comme le site)
  const C_OR = [245, 158, 11];        // ambre DEVIA (accents, TOTAL TTC)
  const C_NOIR = [15, 23, 42];        // ardoise fonce (bandeau, en-tete du tableau)
  const C_TEXTE = [30, 41, 59];       // texte principal
  const C_GRIS = [100, 116, 139];     // gris ardoise secondaire
  const C_GRIS_LIGHT = [226, 232, 240]; // gris clair (separateurs)
  // Fond de page = gris du mode clair du logiciel (Mathis, 07/12) ; tableaux et blocs
  // en blanc par-dessus, comme les cartes du logiciel.
  const C_FOND = [226, 232, 240];
  const C_TRAIT = [203, 213, 225];   // traits sur le fond gris (le gris clair y disparait)
  const peindreFond = () => {
    doc.setFillColor(...C_FOND);
    doc.rect(0, 0, pageW, pageH, "F");
  };
  peindreFond();
  doc.internal.events.subscribe("addPage", peindreFond);
  // Carte blanche SOUS un contenu deja dessine : on la trace une fois sa hauteur connue,
  // puis on remonte ses commandes avant celles du contenu dans le flux de la page.
  const marquerBloc = () => {
    const page = doc.getCurrentPageInfo().pageNumber;
    return { page: page, debut: doc.internal.pages[page].length };
  };
  const carteSous = (marque, x, y0, w, h) => {
    if ((doc.getCurrentPageInfo().pageNumber === marque.page) === false) return; // bloc coupe par un saut de page
    const flux = doc.internal.pages[marque.page];
    const fin = flux.length;
    doc.saveGraphicsState();
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...C_TRAIT);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, y0, w, h, 2, 2, "FD");
    doc.restoreGraphicsState();
    const ajout = flux.splice(fin);
    flux.splice(marque.debut, 0, ...ajout);
  };
  const xCarte = margin - 4, wCarte = pageW - 2 * margin + 8;

  // Formatage montants : remplace les espaces insecables (U+202F/U+00A0) que jsPDF rend mal
  const fmtEUR = (n) => (Number(n) || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ") + " EUR";

  // ============ EN-TETE BANDEAU NOIR ============
  doc.setFillColor(...C_NOIR);
  doc.rect(0, 0, pageW, 32, "F");

  // Logo DEVIA (texte stylise, compact)
  doc.setTextColor(...C_OR);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("DEVIA", margin, 13);
  doc.setFontSize(6.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(148, 163, 184);
  doc.text("Devis charpente IA", margin, 18);

  // Bloc droit : numero devis + date
  const numDevis = "DEV-" + new Date().getFullYear() + "-" + String(Date.now()).slice(-4);
  const dateDevis = new Date().toLocaleDateString("fr-FR");
  const dateValid = new Date(Date.now() + 30 * 24 * 3600 * 1000).toLocaleDateString("fr-FR");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("DEVIS " + numDevis, pageW - margin, 12, { align: "right" });
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(203, 213, 225);
  doc.text("Date : " + dateDevis, pageW - margin, 19, { align: "right" });
  doc.text("Valide jusqu'au : " + dateValid, pageW - margin, 25, { align: "right" });

  // Ligne or sous bandeau
  doc.setDrawColor(...C_OR);
  doc.setLineWidth(0.8);
  doc.line(0, 32, pageW, 32);

  y = 42;
  const marqueInfos = marquerBloc();

  // ============ INFOS ENTREPRISE (gauche) + CLIENT (droite) ============
  doc.setTextColor(...C_GRIS);
  doc.setFontSize(7);
  doc.setFont("helvetica", "bold");
  doc.text("ENTREPRISE", margin, y);
  doc.text("CLIENT / PROJET", pageW / 2 + 5, y);

  doc.setLineWidth(0.3);
  doc.setDrawColor(...C_OR);
  doc.line(margin, y + 1.5, margin + 22, y + 1.5);
  doc.line(pageW / 2 + 5, y + 1.5, pageW / 2 + 5 + 30, y + 1.5);

  y += 8;
  const yStart = y;

  // --- Colonne gauche : ENTREPRISE (compteur independant) ---
  let yG = yStart;
  doc.setTextColor(...C_TEXTE);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text(params.entreprise || "Non renseigne", margin, yG);
  yG += 6;
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...C_GRIS);
  if (params.adresse) {
    const adrLines = doc.splitTextToSize(params.adresse, 80);
    doc.text(adrLines, margin, yG);
    yG += adrLines.length * 4;
  }
  if (params.siret) {
    doc.text("SIRET : " + params.siret, margin, yG);
    yG += 4;
  }

  // --- Colonne droite : CLIENT / PROJET (compteur independant) ---
  let yD = yStart;
  doc.setTextColor(...C_TEXTE);
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  const projetDesc = result.projet && result.projet.description ? result.projet.description : (nomProjet || "Devis charpente");
  const projetLines = doc.splitTextToSize(projetDesc, 80);
  doc.text(projetLines, pageW / 2 + 5, yD);
  yD += projetLines.length * 4 + 2;
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...C_GRIS);
  if (result.projet) {
    if (result.projet.commune) {
      doc.text("Chantier : " + result.projet.commune, pageW / 2 + 5, yD);
      yD += 4;
    }
    if (result.projet.longueur && result.projet.largeur) {
      doc.text("Dimensions : " + result.projet.longueur + " x " + result.projet.largeur + " m", pageW / 2 + 5, yD);
      yD += 4;
    }
    if (result.projet.surface) {
      doc.text("Surface : " + result.projet.surface + " m2", pageW / 2 + 5, yD);
      yD += 4;
    }
    if (result.projet.pente) {
      doc.text("Pente : " + result.projet.pente + " deg", pageW / 2 + 5, yD);
      yD += 4;
    }
    if (view3DParams && view3DParams.debord) {
      doc.text("Depasse de toiture : " + Math.round(view3DParams.debord * 100) + " cm", pageW / 2 + 5, yD);
      yD += 4;
    }
  }

  y = Math.max(yG, yD) + 8;

  // ============ VUE 3D EN-TETE : perspective seule, en haut a droite ============
  let viewsPdf = null;
  if (view3DParams) {
    try {
      viewsPdf = capture3DViews(view3DParams);
      const persW = 78;
      const persH = persW * 0.75; // ratio 800x600
      if (y > pageH - (persH + 20)) { doc.addPage(); y = 20; }
      const persX = pageW - margin - persW;
      doc.addImage(viewsPdf.perspective, "PNG", persX, y, persW, persH);
      doc.setFontSize(7);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...C_GRIS);
      doc.text("Perspective du projet", persX + persW / 2, y + persH + 4, { align: "center" });
      // Charges de calcul dans la zone gauche
      if (zoneInfo) {
        let yC = y + 4;
        doc.setFontSize(7);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...C_GRIS);
        doc.text("CHARGES DE CALCUL", margin, yC);
        doc.setLineWidth(0.3);
        doc.setDrawColor(...C_OR);
        doc.line(margin, yC + 1.5, margin + 25, yC + 1.5);
        yC += 7;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(...C_TEXTE);
        const skPdf = (zoneInfo.skAltitude === null || zoneInfo.skAltitude === undefined) ? zoneInfo.sk : zoneInfo.skAltitude;
        const lignesCharges = [
          "Zone de neige " + (zoneInfo.neige || "-") + "  -  sk " + skPdf + " kN/m2",
          "Zone de vent " + (zoneInfo.vent || "-") + "  -  qb " + zoneInfo.qb + " kN/m2",
          "Zone sismique " + (zoneInfo.sismique || "-") + "  -  " + zoneInfo.ag + " g",
          "Dimensionnement selon Eurocode 5",
          "(EN 1990 / 1991 / 1995)",
        ];
        lignesCharges.forEach((lc) => { doc.text(lc, margin, yC); yC += 5.5; });
      }
      y += persH + 10;
    } catch (e) {
      console.error("Erreur capture 3D :", e);
    }
  }

  carteSous(marqueInfos, xCarte, 36, wCarte, (y - 3) - 36);

  // ============ TABLEAU DES POSTES ============
  const postes = result.postes || [];
  const ligneDetail = (p) => [
    (p.designation || "").replace(/^Ouvrage \d+ - /, ""),
    (p.nbPieces === undefined || p.nbPieces === null) ? "-" : String(p.nbPieces),
    p.quantite ? String(p.quantite) : "-",
    p.unite || "-",
    ""
  ];
  // Regroupe une liste de postes par categorie (ordre d'apparition conserve)
  const lignesParCategorie = (liste, corps) => {
    const ordre = [];
    const parCat = new Map();
    liste.forEach((p) => {
      const cat = p.categorie || "Autres";
      if (parCat.has(cat) === false) { parCat.set(cat, []); ordre.push(cat); }
      parCat.get(cat).push(p);
    });
    ordre.forEach((cat) => {
      const lignes = parCat.get(cat);
      corps.push([{
        content: cat.toUpperCase(),
        colSpan: 5,
        styles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: "bold", fontSize: 8 }
      }]);
      lignes.forEach((p) => corps.push(ligneDetail(p)));
      const totalCat = lignes.reduce((acc, p) => acc + (Number(p.totalHT) || 0), 0);
      corps.push([
        { content: cat + " : ", colSpan: 4, styles: { halign: "right", fontStyle: "bold" } },
        { content: fmtEUR(totalCat), styles: { halign: "right", fontStyle: "bold" } }
      ]);
    });
  };
  let tableBody;
  if (result._ouvrages && result._ouvrages.length > 1) {
    tableBody = [];
    result._ouvrages.forEach((ouv, oi) => {
      const desc = (ouv.projet && ouv.projet.description) || "";
      tableBody.push([{
        content: "OUVRAGE " + (oi + 1) + (desc ? " - " + desc : ""),
        colSpan: 5,
        styles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 8.5 }
      }]);
      lignesParCategorie(ouv.postes || [], tableBody);
      const sousHT = (ouv.postes || []).reduce((acc, p) => acc + (Number(p.totalHT) || 0), 0);
      tableBody.push([
        { content: "Sous-total Ouvrage " + (oi + 1), colSpan: 4, styles: { halign: "right", fontStyle: "bold", textColor: [15, 23, 42], fillColor: [241, 245, 249] } },
        { content: fmtEUR(sousHT), styles: { halign: "right", fontStyle: "bold", fillColor: [241, 245, 249] } }
      ]);
    });
  } else {
    tableBody = [];
    lignesParCategorie(postes, tableBody);
  }

  autoTable(doc, {
    startY: y,
    head: [["Designation", { content: "Pieces", styles: { halign: "right" } }, { content: "Qte", styles: { halign: "right" } }, { content: "Unite", styles: { halign: "center" } }, { content: "Montant HT", styles: { halign: "right" } }]],
    body: tableBody,
    theme: "striped",
    styles: {
      font: "helvetica",
      fillColor: [255, 255, 255],
      fontSize: 9,
      cellPadding: 3,
      textColor: C_TEXTE,
      lineColor: C_GRIS_LIGHT,
      lineWidth: 0.1
    },
    headStyles: {
      fillColor: C_NOIR,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 9,
      cellPadding: 4
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 88 },
      1: { cellWidth: 20, halign: "right" },
      2: { cellWidth: 18, halign: "right" },
      3: { cellWidth: 20, halign: "center" },
      4: { cellWidth: 42, halign: "right", fontStyle: "bold" }
    },
    margin: { left: margin - 4, right: margin - 4 }
  });

  y = doc.lastAutoTable.finalY + 6;

  // ============ TOTAUX (bloc droit aligne) ============
  if (y > pageH - 50) { doc.addPage(); y = 20; }

  const totaux = result.totaux || {};
  const xTotaux = pageW - margin - 70;
  const marqueTotaux = marquerBloc();
  const yHautTotaux = y - 5;

  doc.setDrawColor(...C_GRIS_LIGHT);
  doc.setLineWidth(0.2);
  doc.line(xTotaux, y, pageW - margin, y);

  y += 6;
  doc.setTextColor(...C_TEXTE);
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("Total HT", xTotaux, y);
  doc.setFont("helvetica", "bold");
  const totalHTstr = fmtEUR(totaux.totalHT);
  doc.text(totalHTstr, pageW - margin, y, { align: "right" });

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.text("TVA " + (params.tva || 20) + "%", xTotaux, y);
  doc.setFont("helvetica", "bold");
  const tvaStr = fmtEUR(totaux.tva);
  doc.text(tvaStr, pageW - margin, y, { align: "right" });

  y += 4;
  doc.setDrawColor(...C_OR);
  doc.setLineWidth(0.5);
  doc.line(xTotaux, y, pageW - margin, y);

  y += 8;
  doc.setFillColor(...C_OR);
  doc.rect(xTotaux, y - 5, pageW - margin - xTotaux, 9, "F");
  doc.setTextColor(...C_NOIR);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL TTC", xTotaux + 2, y + 1);
  const totalTTCstr = fmtEUR(totaux.totalTTC);
  doc.text(totalTTCstr, pageW - margin - 2, y + 1, { align: "right" });
  carteSous(marqueTotaux, xTotaux - 6, yHautTotaux, (pageW - margin + 4) - (xTotaux - 6), (y + 8) - yHautTotaux);

  y += 16;

  // ============ NOTES ============
  if (result.notes && result.notes.length > 0) {
    if (y > pageH - 40) { doc.addPage(); y = 20; }
    const marqueNotes = marquerBloc();
    const yHautNotes = y - 5;

    doc.setTextColor(...C_GRIS);
    doc.setFontSize(7);
    doc.setFont("helvetica", "bold");
    doc.text("NOTES", margin, y);
    doc.setLineWidth(0.3);
    doc.setDrawColor(...C_OR);
    doc.line(margin, y + 1.5, margin + 12, y + 1.5);

    y += 7;
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXTE);
    result.notes.forEach(note => {
      if (y > pageH - 25) { doc.addPage(); y = 20; }
      const lines = doc.splitTextToSize("- " + note, pageW - 2 * margin);
      doc.text(lines, margin, y);
      y += lines.length * 4 + 1;
    });
    carteSous(marqueNotes, xCarte, yHautNotes, wCarte, (y + 2) - yHautNotes);
  }

  // ============ VUES 3D PLEINE PAGE : 3D pivote de 90 degres et agrandi ============
  if (viewsPdf) {
    const vuesFin = [
      { img: viewsPdf.faceRot || viewsPdf.face, titre: "Vue de face" },
      { img: viewsPdf.coteRot || viewsPdf.cote, titre: "Vue de cote" },
    ];
    vuesFin.forEach((v) => {
      if (v.img === undefined || v.img === null) return;
      doc.addPage();
      const marqueVue = marquerBloc();
      doc.setFontSize(11);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...C_TEXTE);
      doc.text(v.titre, margin, 20);
      doc.setLineWidth(0.4);
      doc.setDrawColor(...C_OR);
      doc.line(margin, 22.5, margin + 30, 22.5);
      let imgW3 = pageW - 2 * margin;
      let imgH3 = imgW3 * (4 / 3);
      const dispo = pageH - 27 - 22;
      if (imgH3 > dispo) { imgH3 = dispo; imgW3 = imgH3 * 0.75; }
      doc.addImage(v.img, "PNG", (pageW - imgW3) / 2, 27, imgW3, imgH3);
      carteSous(marqueVue, xCarte, 12, wCarte, (27 + imgH3 + 4) - 12);
    });
  }

  // ============ PIED DE PAGE (sur chaque page) ============
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const pwF = doc.internal.pageSize.getWidth();
    const phF = doc.internal.pageSize.getHeight();
    doc.setDrawColor(...C_TRAIT);
    doc.setLineWidth(0.2);
    doc.line(margin, phF - 15, pwF - margin, phF - 15);

    doc.setFontSize(7);
    doc.setTextColor(...C_GRIS);
    doc.setFont("helvetica", "normal");
    doc.text("Genere par DEVIA - " + dateDevis, margin, phF - 10);
    doc.text(params.mentions || "Devis valable 30 jours", pwF / 2, phF - 10, { align: "center" });
    doc.text("Page " + i + "/" + totalPages, pwF - margin, phF - 10, { align: "right" });
    doc.setFontSize(6);
    const avertSections = doc.splitTextToSize(
      "Sections de bois indicatives : predimensionnement Eurocode 5 etabli par logiciel d apres les plans, " +
      "a confirmer avant execution. Ne vaut pas note de calcul de structure.", pwF - 2 * margin);
    doc.text(avertSections, pwF / 2, phF - 6, { align: "center" });
  }

  // ============ TELECHARGER ============
  const fileName = "Devis_" + (params.entreprise || "DEVIA").replace(/\s+/g, "_") + "_" + numDevis + ".pdf";
  // Couleurs rattachees au sRVB (Mathis, 07/12 : « le bleu n est pas le meme ») : sans
  // profil, certains lecteurs (Apercu sur Mac) affichent le PDF plus sature que le
  // logiciel dans le navigateur. DefaultRGB rattache toutes les couleurs au profil sRVB.
  // Branche a la fin, apres les images : la cle /ColorSpace s ecrit juste apres /XObject.
  try {
    const profilSrvb = atob("AAACTGxjbXMEQAAAbW50clJHQiBYWVogB+oADAAHAAwAFQAVYWNzcEFQUEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAA2Y3BydAAAAUAAAABMd3RwdAAAAYwAAAAUY2hhZAAAAaAAAAAsclhZWgAAAcwAAAAUYlhZWgAAAeAAAAAUZ1hZWgAAAfQAAAAUclRSQwAAAggAAAAgZ1RSQwAAAggAAAAgYlRSQwAAAggAAAAgY2hybQAAAigAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAaAAAAHABzAFIARwBCACAAYgB1AGkAbAB0AC0AaQBuAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADAAAAAcAE4AbwAgAGMAbwBwAHkAcgBpAGcAaAB0ACwAIAB1AHMAZQAgAGYAcgBlAGUAbAB5WFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsNYWVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c");
    let objProfil = 0;
    doc.internal.events.subscribe("putResources", function () {
      objProfil = this.internal.newObject();
      this.internal.putStream({ data: profilSrvb, additionalKeyValues: [{ key: "N", value: 3 }, { key: "Alternate", value: "/DeviceRGB" }], objectId: objProfil });
      this.internal.write("endobj");
    });
    doc.internal.events.subscribe("putXobjectDict", function () {
      if (objProfil > 0) this.internal.write(">> /ColorSpace << /DefaultRGB [/ICCBased " + objProfil + " 0 R]");
    });
  } catch (eProfil) {
    console.warn("[DEVIA] PDF : profil sRVB non ajoute", eProfil);
  }
  doc.save(fileName);
}

// ============================================================
// ZONES DE NEIGE PAR COMMUNE (Eurocode 1 - annexe nationale)
// Source : cours TCB de M. Gojon, "10.La neige.pdf" - annexe page 6 pour les
// departements, page 2 pour les cantons de Savoie et Haute-Savoie et pour le bareme.
// Rattachement commune -> canton : Code officiel geographique INSEE 2014, soit les
// cantons d AVANT le redecoupage de 2015, ceux auxquels l annexe Eurocode se refere.
// Fabrique par insee/construire_zones.py (hors depot).
//
// /!\ 22 departements ont plusieurs zones sans que le cours detaille leurs cantons.
// Pour ceux-la on retient la zone la PLUS FORTE et on le DIT a l ecran : surdimensionner
// coute de l argent, sousdimensionner fait tomber un toit.
const NEIGE_SK = {"A1":0.45,"A2":0.45,"B1":0.55,"B2":0.55,"C1":0.65,"C2":0.65,"D":0.9,"E":1.4};
const NEIGE_DEP = {"01":"C2","02":"C1","03":"A2","04":"C1","05":"C1","06":"C1","07":"C2","08":"C1","09":"C2","10":"A1","11":"D","12":"A2","13":"A2","14":"A1","15":"A2","16":"A2","17":"A2","18":"A1","19":"A2","2A":"A2","2B":"A2","21":"A1","22":"A1","23":"A2","24":"A2","25":"E","26":"C2","27":"A1","28":"A1","29":"A1","30":"B2","31":"C2","32":"A2","33":"A2","34":"C2","35":"A1","36":"A1","37":"A1","38":"C2","39":"C1","40":"A2","41":"A1","42":"A2","43":"A2","44":"A1","45":"A1","46":"A2","47":"A2","48":"A2","49":"A1","50":"A1","51":"A1","52":"A1","53":"A1","54":"C1","55":"C1","56":"A1","57":"C1","58":"A1","59":"C1","60":"A1","61":"A1","62":"A1","63":"A2","64":"A2","65":"A2","66":"D","67":"C1","68":"C1","69":"A2","70":"C1","71":"B1","72":"A1","73":"C2","74":"E","75":"A1","76":"A1","77":"A1","78":"A1","79":"A1","80":"A1","81":"C2","82":"A2","83":"C2","84":"C2","85":"A1","86":"A1","87":"A2","88":"C1","89":"A1","90":"C2","91":"A1","92":"A1","93":"A1","94":"A1","95":"A1"};
// Departements a plusieurs zones, non detailles par cantons : code -> zones possibles
const NEIGE_MIXTES = {"01":"A2/C2","02":"A1/C1","06":"A2/C1","08":"A1/C1","09":"A2/C2","11":"C2/D","25":"B1/C1/E","31":"A2/C2","34":"B2/C2","39":"B1/C1","54":"A1/B1/C1","55":"A1/C1","57":"A1/B1/C1","59":"A1/C1","66":"C2/D","67":"B1/C1","70":"B1/C1","71":"A2/B1","81":"A2/C2","83":"A2/C2","84":"B2/C2","88":"A1/B1/C1"};
// Communes de Savoie et Haute-Savoie qui s ecartent du defaut de leur departement
const NEIGE_EXCEPTIONS = {"73002":"E","73003":"E","73004":"E","73005":"E","73006":"E","73007":"E","73011":"E","73012":"E","73013":"E","73014":"E","73015":"E","73019":"E","73020":"E","73021":"E","73023":"E","73024":"E","73026":"E","73032":"E","73034":"E","73036":"E","73038":"E","73040":"E","73041":"E","73045":"E","73046":"E","73047":"E","73048":"E","73049":"E","73052":"E","73053":"E","73054":"E","73055":"E","73056":"E","73057":"E","73061":"E","73063":"E","73067":"E","73068":"E","73069":"E","73071":"E","73072":"E","73074":"E","73075":"E","73077":"E","73079":"E","73080":"E","73081":"E","73083":"E","73086":"E","73088":"E","73089":"E","73090":"E","73093":"E","73094":"E","73095":"E","73096":"E","73099":"E","73101":"E","73106":"E","73109":"E","73110":"E","73111":"E","73112":"E","73113":"E","73114":"E","73115":"E","73116":"E","73117":"E","73119":"E","73120":"E","73121":"E","73123":"E","73124":"E","73126":"E","73129":"E","73130":"E","73131":"E","73132":"E","73133":"E","73135":"E","73138":"E","73139":"E","73142":"E","73143":"E","73144":"E","73146":"E","73150":"E","73153":"E","73154":"E","73157":"E","73161":"E","73162":"E","73163":"E","73166":"E","73167":"E","73168":"E","73169":"E","73170":"E","73173":"E","73175":"E","73176":"E","73177":"E","73178":"E","73181":"E","73186":"E","73187":"E","73188":"E","73189":"E","73190":"E","73192":"E","73194":"E","73196":"E","73197":"E","73198":"E","73201":"E","73202":"E","73203":"E","73205":"E","73206":"E","73207":"E","73211":"E","73212":"E","73215":"E","73216":"E","73217":"E","73220":"E","73221":"E","73223":"E","73224":"E","73227":"E","73230":"E","73231":"E","73232":"E","73234":"E","73235":"E","73237":"E","73241":"E","73242":"E","73244":"E","73247":"E","73248":"E","73250":"E","73252":"E","73253":"E","73255":"E","73256":"E","73257":"E","73258":"E","73259":"E","73261":"E","73262":"E","73266":"E","73267":"E","73268":"E","73270":"E","73272":"E","73277":"E","73278":"E","73280":"E","73283":"E","73284":"E","73285":"E","73287":"E","73289":"E","73290":"E","73292":"E","73294":"E","73296":"E","73297":"E","73298":"E","73302":"E","73303":"E","73304":"E","73305":"E","73306":"E","73307":"E","73308":"E","73311":"E","73312":"E","73315":"E","73316":"E","73317":"E","73318":"E","73320":"E","73321":"E","73322":"E","73323":"E","74002":"C2","74004":"C2","74006":"C2","74008":"C2","74009":"C2","74012":"C2","74015":"C2","74016":"C2","74021":"C2","74025":"C2","74029":"C2","74031":"C2","74035":"C2","74037":"C2","74038":"C2","74040":"C2","74043":"C2","74044":"C2","74046":"C2","74048":"C2","74050":"C2","74051":"C2","74052":"C2","74054":"C2","74055":"C2","74061":"C2","74065":"C2","74066":"C2","74068":"C2","74069":"C2","74070":"C2","74071":"C2","74074":"C2","74075":"C2","74077":"C2","74078":"C2","74082":"C2","74086":"C2","74088":"C2","74094":"C2","74095":"C2","74096":"C2","74097":"C2","74100":"C2","74101":"C2","74105":"C2","74107":"C2","74109":"C2","74117":"C2","74118":"C2","74121":"C2","74124":"C2","74126":"C2","74128":"C2","74130":"C2","74131":"C2","74133":"C2","74138":"C2","74139":"C2","74140":"C2","74141":"C2","74142":"C2","74144":"C2","74145":"C2","74150":"C2","74151":"C2","74153":"C2","74156":"C2","74158":"C2","74161":"C2","74165":"C2","74168":"C2","74170":"C2","74171":"C2","74177":"C2","74178":"C2","74180":"C2","74184":"C2","74185":"C2","74192":"C2","74193":"C2","74194":"C2","74195":"C2","74197":"C2","74199":"C2","74201":"C2","74211":"C2","74216":"C2","74220":"C2","74225":"C2","74226":"C2","74228":"C2","74229":"C2","74231":"C2","74233":"C2","74235":"C2","74243":"C2","74254":"C2","74255":"C2","74259":"C2","74260":"C2","74261":"C2","74262":"C2","74269":"C2","74274":"C2","74283":"C2","74285":"C2","74288":"C2","74289":"C2","74291":"C2","74292":"C2","74293":"C2","74296":"C2","74297":"C2","74298":"C2","74301":"C2","74305":"C2","74306":"C2","74309":"C2","74310":"C2","74313":"C2","74314":"C2","74315":"C2"};

// /!\ ZONES_DB ne sert plus QUE pour le vent et le sismique. La neige vient de la
// table ci-dessus, par code INSEE. Ses etiquettes de neige sont obsoletes.
const ZONES_DB = {
"paris": { neige: "A1", vent: "2", sismique: "1" },
"lyon": { neige: "A2", vent: "2", sismique: "1" },
"marseille": { neige: "A1", vent: "3", sismique: "2" },
"bordeaux": { neige: "A1", vent: "2", sismique: "2" },
"toulouse": { neige: "A2", vent: "2", sismique: "3" },
"nantes": { neige: "A1", vent: "2", sismique: "1" },
"strasbourg": { neige: "B1", vent: "1", sismique: "3" },
"lille": { neige: "A1", vent: "3", sismique: "1" },
"nice": { neige: "A2", vent: "3", sismique: "3" },
"grenoble": { neige: "B2", vent: "1", sismique: "4" },
"rennes": { neige: "A1", vent: "2", sismique: "1" },
"rouen": { neige: "A1", vent: "3", sismique: "1" },
"dijon": { neige: "B1", vent: "1", sismique: "2" },
"nancy": { neige: "B1", vent: "1", sismique: "2" },
"reims": { neige: "A2", vent: "2", sismique: "1" },
"toulon": { neige: "A1", vent: "3", sismique: "2" },
"brest": { neige: "A1", vent: "4", sismique: "1" },
"montpellier": { neige: "A1", vent: "3", sismique: "3" },
"bayonne": { neige: "A3", vent: "2", sismique: "3" },
"pau": { neige: "B1", vent: "2", sismique: "4" },
"chamonix": { neige: "C1", vent: "2", sismique: "4" },
"annecy": { neige: "C1", vent: "2", sismique: "4" },
"bruxelles": { neige: "A1", vent: "2", sismique: "0" },
"lausanne": { neige: "C1", vent: "2", sismique: "2" },
"geneve": { neige: "B2", vent: "2", sismique: "2" },
"luxembourg": { neige: "A2", vent: "2", sismique: "1" },
};

// ====== Interrupteur global mode clair (assombrit les couleurs codees en dur) ======
// Marque "important" des regles CSS du telephone (il faut passer devant les styles
// en ligne), ecrit sans le caractere lui-meme comme le reste du code ajoute.
const IMPORTANT_CSS = " " + String.fromCharCode(33) + "important";
// CLAVIER : Entree ou Espace sur une zone cliquable qui n est pas un vrai bouton.
function appuiClavier(e) {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); }
}
var MODE_CLAIR = false;
function cl(sombre, clair) { return MODE_CLAIR ? clair : sombre; }

// ====== Theme ARDOISE (aligne sur le site) ======
// Sombre = ardoise (slate), clair = celui du site. L'ambre ne sert qu'aux actions.
const themes = {
  dark: {
    bgRoot: "#0f172a",
    bgPage: "transparent",
    headerBg: "#0b1220",
    headerBorder: "#1e293b",
    cardBg: "#162032",
    cardBorder: "#263347",
    cardShadow: "0 1px 2px rgba(0, 0, 0, 0.25)",
    inputBg: "#0f172a",
    inputBorder: "#334155",
    btnSecBg: "#1e293b",
    btnSecBorder: "#334155",
    navBg: "#162032",
    navBorder: "#263347",
    navTabActive: "#334155",
    navTabActiveText: "#ffffff",
    navTabText: "#94a3b8",
    navTabHover: "#e2e8f0",
    textPrimary: "#f1f5f9",
    textSecondary: "#a3b1c4",
    textMuted: "#8391a7",
    textFaint: "#8391a7",
    gold: "#f59e0b",
    goldDark: "#d97706",
    btnPrimBg: "#f59e0b",
    btnPrimText: "#0f172a",
  },
  light: {
    bgRoot: "#e2e8f0",
    bgPage: "transparent",
    headerBg: "#ffffff",
    headerBorder: "#e2e8f0",
    cardBg: "#ffffff",
    cardBorder: "#e2e8f0",
    cardShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
    inputBg: "#ffffff",
    inputBorder: "#cbd5e1",
    btnSecBg: "#ffffff",
    btnSecBorder: "#cbd5e1",
    navBg: "#f1f5f9",
    navBorder: "#e2e8f0",
    navTabActive: "#0f172a",
    navTabActiveText: "#ffffff",
    navTabText: "#475569",
    navTabHover: "#0f172a",
    textPrimary: "#0f172a",
    textSecondary: "#475569",
    textMuted: "#58687d",
    textFaint: "#58687d",
    gold: "#b45309",
    goldDark: "#92400e",
    btnPrimBg: "#f59e0b",
    btnPrimText: "#0f172a",
  }
};
// ====================================================

function getZone(commune, altitude, zoneNeigeForcee, codeInsee, sismiqueOfficiel, zoneVentForcee) {
// RECHERCHE EXACTE. Avant : key.includes(k) || k.includes(key), dans les DEUX sens.
// "Nicey-sur-Aire" (Meuse) heritait donc des zones de NICE. Et surtout, toute commune
// absente de la table de 26 villes retombait EN SILENCE sur une zone de plaine :
// Rumilly recevait 0,68 kN/m2 la ou Annecy, a 18 km, en recoit 1,77. La charpente
// etait sous-dimensionnee sans la moindre alerte. On avoue desormais notre ignorance.
const brut = String(commune || "").toLowerCase().trim();
const sansCP = brut.replace(/\b\d{5}\b/g, " ");          // "annecy 74000" -> "annecy"
const key = sansCP.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
let zone = ZONES_DB[key] || null;
if (zone === null) {
  // Un seul mot de la saisie peut etre la ville : "lyon 3e arrondissement".
  const mots = key.split(" ");
  for (let i = 0; i < mots.length; i++) {
    if (ZONES_DB[mots[i]]) { zone = ZONES_DB[mots[i]]; break; }
  }
}
const communeInconnue = (zone === null);
if (communeInconnue) zone = { neige: "A2", vent: "2", sismique: "1" };

// ---- NEIGE : par CODE INSEE, plus par le nom de la commune ----
// Le code vient des suggestions d adresse (citycode). A defaut on retombe sur les deux
// premiers chiffres du code postal saisi, ce qui donne au moins le departement.
let dep = String(codeInsee || "").trim().slice(0, 2);
if (dep === "") {
  const cp = brut.match(/\b(\d{5})\b/);
  if (cp) dep = cp[1].slice(0, 2);
}
if (dep === "20") dep = "2A";                 // Corse : le code postal ne distingue pas 2A/2B
const inseeComplet = String(codeInsee || "").trim();
let zoneNeige = NEIGE_EXCEPTIONS[inseeComplet] || NEIGE_DEP[dep] || null;
const depMixte = NEIGE_MIXTES[dep] || "";     // ex "A2/C2" : zone la plus forte retenue
const neigeInconnue = (zoneNeige === null);
if (neigeInconnue) zoneNeige = "A2";

// Zone imposee a la main : elle gagne toujours.
const forcee = String(zoneNeigeForcee || "");
if ((forcee === "") === false) zoneNeige = forcee;
// ---- VENT : aucune source gratuite par commune. On garde l ancienne table pour les
// 26 villes connues, mais on DIT quand on ne sait pas, au lieu d inventer un 2.
const ventForce = String(zoneVentForcee || "");
const ventInconnu = (communeInconnue && (ventForce === ""));
const ventRetenu = (ventForce === "") ? zone.vent : ventForce;
// ---- SEISME : zonage officiel de l Etat, par code INSEE (API Georisques).
// S il a repondu, il fait foi ; sinon on avoue ne pas savoir.
const sisOff = String(sismiqueOfficiel || "");
const sismiqueInconnu = ((sisOff === "") && communeInconnue);
const sismiqueRetenu = (sisOff === "") ? zone.sismique : sisOff;
zone = { neige: zoneNeige, vent: ventRetenu, sismique: sismiqueRetenu };
const skBrutTable = NEIGE_SK[zone.neige];
const altNum = parseInt(altitude) || 200;
// Bareme de l annexe nationale, confirme par le cours de M. Gojon (page 2).
// L ancien tableau etait DECALE D UN CRAN : il donnait B1=0,65 et C1=1,40 la ou la norme
// dit 0,55 et 0,65, inventait une zone A3 et ignorait la zone E. Tous les devis sortis
// avant le 04/11/2026 sont concernes.
const skBrut = (skBrutTable === undefined) ? 0.45 : skBrutTable; // sk a 200 m, bareme officiel
// Correction d'altitude conforme au cours TCB (formulaire RDM p8) : dS = max(dS1, dS2)
let dS1 = 0, dS2 = 0;
if (altNum > 200 && altNum <= 500) { dS1 = altNum/1000 - 0.2; dS2 = 1.5*altNum/1000 - 0.3; }
else if (altNum <= 1000) { dS1 = 1.5*altNum/1000 - 0.45; dS2 = 3.5*altNum/1000 - 1.30; }
else if (altNum > 1000) { dS1 = 3.5*altNum/1000 - 2.45; dS2 = 7*altNum/1000 - 4.8; }
const dS = Math.max(0, dS1, dS2);
const skAltitude = skBrut + dS; // sk + dS (avant coef de forme mu)
// vb,0 de l annexe nationale : 22 / 24 / 26 / 28 m/s. L ancien tableau montait a 25, 28
// et 32, soit jusqu a 30 % de pression en trop sur les zones 2 a 4.
const vb0 = { "1": 22, "2": 24, "3": 26, "4": 28 }[zone.vent] || 22;
const qb = (1.25 * vb0 * vb0) / 2000;
const ag = { "0": 0, "1": 0.07, "2": 0.10, "3": 0.15, "4": 0.20 }[zone.sismique] || 0.07;
return {
  ...zone,
  // inconnue = la commune n est pas dans la table ET personne n a impose de zone.
  // Le formulaire doit le DIRE, pas laisser croire que 0,45 kN/m2 est un resultat.
  inconnue: (neigeInconnue && (forcee === "")),
  forcee: ((forcee === "") === false),
  depMixte: ((forcee === "") === false) ? "" : depMixte,
  ventInconnu: ventInconnu,
  ventForce: ((ventForce === "") === false),
  sismiqueInconnu: sismiqueInconnu,
  sismiqueOfficiel: ((sisOff === "") === false),
  sk: Math.round(skBrut * 100) / 100,            // sk brut 200m (pour calcul EC5 + mu)
  skAltitude: Math.round(skAltitude * 100) / 100, // sk + dS (pour affichages)
  altitude: altNum,
  dS: Math.round(dS * 100) / 100,
  qb: Math.round(qb * 100) / 100, ag
};
}

// ============================================================
// ============================================================
// GENERATEUR IFC (ISO-10303-21 / IFC4) depuis le metre 3D
// ============================================================
// Note conventions axes : Three.js Y=haut -> IFC Z=haut. Conversion (x,y,z)->(x,-z,y) SANS miroir ; nord scene (-Z) -> +Y IFC.
function genererIFC(metre, params) {
  const piecesBois = (metre || []).filter((p) => p.pos); // seulement pieces avec position
  let id = 0;
  const nextId = () => ++id;
  const lines = [];
  const E = (n, s) => { lines.push("#" + n + "=" + s); }; // ecrit une entite

  // Texte STEP : ASCII strict, apostrophes doublees (un accent brut invalide le fichier)
  const txt = (s) => String((s === undefined || s === null) ? "" : s)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/'/g, "''");
  // Texte STEP AVEC accents, pour les noms qui doivent tomber juste dans un autre logiciel.
  // ISO 10303-21 code un caractere non-ASCII par la marque X2, son code UTF-16 sur 4 chiffres
  // hexa, puis la marque X0 : cadwork ecrit Beton sous la forme B\X2\00E9\X0\ton. Un nom de
  // materiau desaccentue ne tombe sur aucune entree de sa liste et reste donc non affecte.
  const txtAcc = (s) => {
    const br = String((s === undefined || s === null) ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "''");
    let out = "";
    let i = 0;
    while (i < br.length) {
      const c = br.charCodeAt(i);
      if (c >= 32 && c <= 126) { out += br.charAt(i); i += 1; }
      else {
        let hex = "";
        while (i < br.length) {
          const d = br.charCodeAt(i);
          if (d >= 32 && d <= 126) break;
          hex += ("000" + d.toString(16).toUpperCase()).slice(-4);
          i += 1;
        }
        out += "\\X2\\" + hex + "\\X0\\";
      }
    }
    return out;
  };
  // Nombre STEP : toujours un point decimal, jamais NaN ni Infinity
  const num = (v, d) => {
    const x = Number(v);
    return (isFinite(x) ? x : 0).toFixed(d === undefined ? 4 : d);
  };

  // --- En-tete STEP ---
  const now = new Date();
  const stamp = now.toISOString().slice(0, 19);
  const header =
"ISO-10303-21;\n" +
"HEADER;\n" +
"FILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');\n" +
"FILE_NAME('devia.ifc','" + stamp + "',('DEVIA'),('DEVIA'),'DEVIA','DEVIA','');\n" +
"FILE_SCHEMA(('IFC4'));\n" +
"ENDSEC;\n" +
"DATA;\n";

  // --- Identifiants IFC : 22 caracteres base64 IFC, le PREMIER limite a 0-3 ---
  // (22 x 6 bits = 132 bits pour 128 bits d UUID : le premier caractere ne porte que 2 bits.
  //  Un GlobalId commencant au-dela de 3 est invalide et fait rejeter le fichier.)
  const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  const guid = () => {
    let s = "0123".charAt(Math.floor(Math.random() * 4));
    for (let i = 1; i < 22; i++) s += B64.charAt(Math.floor(Math.random() * 64));
    return s;
  };

  // --- Contexte de base ---
  const origin = nextId(); E(origin, "IFCCARTESIANPOINT((0.,0.,0.));");
  const dirZ = nextId(); E(dirZ, "IFCDIRECTION((0.,0.,1.));");
  const dirX = nextId(); E(dirX, "IFCDIRECTION((1.,0.,0.));");
  const axisPlacement = nextId(); E(axisPlacement, "IFCAXIS2PLACEMENT3D(#" + origin + ",#" + dirZ + ",#" + dirX + ");");

  const lenUnit = nextId(); E(lenUnit, "IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);");
  const areaUnit = nextId(); E(areaUnit, "IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);");
  const volUnit = nextId(); E(volUnit, "IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);");
  const angUnit = nextId(); E(angUnit, "IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);");
  const unitAssign = nextId(); E(unitAssign, "IFCUNITASSIGNMENT((#" + lenUnit + ",#" + areaUnit + ",#" + volUnit + ",#" + angUnit + "));");

  // --- Producteur du fichier : reclame par les importeurs stricts ---
  const person = nextId(); E(person, "IFCPERSON($,'DEVIA',$,$,$,$,$,$);");
  const orga = nextId(); E(orga, "IFCORGANIZATION($,'DEVIA',$,$,$);");
  const persOrg = nextId(); E(persOrg, "IFCPERSONANDORGANIZATION(#" + person + ",#" + orga + ",$);");
  const appli = nextId(); E(appli, "IFCAPPLICATION(#" + orga + ",'1.0','DEVIA Charpente','DEVIA');");
  const secs = Math.floor(now.getTime() / 1000);
  const owner = nextId();
  E(owner, "IFCOWNERHISTORY(#" + persOrg + ",#" + appli + ",$,.ADDED.," + secs + ",#" + persOrg + ",#" + appli + "," + secs + ");");

  const geomCtx = nextId(); E(geomCtx, "IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#" + axisPlacement + ",$);");
  // Sous-contexte 'Body' : sans lui, beaucoup d importeurs ignorent purement la geometrie
  const bodyCtx = nextId();
  E(bodyCtx, "IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#" + geomCtx + ",$,.MODEL_VIEW.,$);");

  // --- Hierarchie spatiale ---
  const project = nextId();
  const site = nextId();
  const building = nextId();
  const storey = nextId();
  E(project, "IFCPROJECT('" + guid() + "',#" + owner + ",'DEVIA Charpente',$,$,$,$,(#" + geomCtx + "),#" + unitAssign + ");");
  const sitePlc = nextId(); E(sitePlc, "IFCLOCALPLACEMENT($,#" + axisPlacement + ");");
  E(site, "IFCSITE('" + guid() + "',#" + owner + ",'Terrain',$,$,#" + sitePlc + ",$,$,.ELEMENT.,$,$,$,$,$);");
  const bldgPlc = nextId(); E(bldgPlc, "IFCLOCALPLACEMENT(#" + sitePlc + ",#" + axisPlacement + ");");
  E(building, "IFCBUILDING('" + guid() + "',#" + owner + ",'Batiment',$,$,#" + bldgPlc + ",$,$,.ELEMENT.,$,$,$);");
  const storeyPlc = nextId(); E(storeyPlc, "IFCLOCALPLACEMENT(#" + bldgPlc + ",#" + axisPlacement + ");");
  E(storey, "IFCBUILDINGSTOREY('" + guid() + "',#" + owner + ",'Niveau 0',$,$,#" + storeyPlc + ",$,$,.ELEMENT.,0.);");

  // Relations d'agregation
  const relAggProj = nextId(); E(relAggProj, "IFCRELAGGREGATES('" + guid() + "',#" + owner + ",$,$,#" + project + ",(#" + site + "));");
  const relAggSite = nextId(); E(relAggSite, "IFCRELAGGREGATES('" + guid() + "',#" + owner + ",$,$,#" + site + ",(#" + building + "));");
  const relAggBldg = nextId(); E(relAggBldg, "IFCRELAGGREGATES('" + guid() + "',#" + owner + ",$,$,#" + building + ",(#" + storey + "));");

  // --- Classe IFC d apres le role de la piece (un logiciel de charpente s en sert) ---
  const classeDe = (p) => {
    const n = String((p && p.nom) || "").toLowerCase();
    if (p && p.matiere === "couverture") return ["IFCSLAB", ".ROOF."];
    if (p && p.matiere === "beton") {
      if (n.indexOf("dalle") >= 0 || n.indexOf("plancher") >= 0) return ["IFCSLAB", ".FLOOR."];
      return ["IFCWALL", ".SOLIDWALL."];
    }
    if (n.indexOf("poteau") >= 0 || n.indexOf("montant") >= 0 || n.indexOf("poincon") >= 0 || n.indexOf("plot") >= 0) return ["IFCCOLUMN", ".COLUMN."];
    if (n.indexOf("panneau") >= 0 || n.indexOf("lame") >= 0 || n.indexOf("planche") >= 0 || n.indexOf("bandeau") >= 0) return ["IFCPLATE", ".SHEET."];
    if (n.indexOf("panne") >= 0 || n.indexOf("solive") >= 0 || n.indexOf("poutre") >= 0 || n.indexOf("muraillere") >= 0
      || n.indexOf("sabliere") >= 0 || n.indexOf("entrait") >= 0 || n.indexOf("lisse") >= 0 || n.indexOf("porteuse") >= 0
      || n.indexOf("faitage") >= 0 || n.indexOf("faitiere") >= 0) return ["IFCBEAM", ".BEAM."];
    return ["IFCMEMBER", ".MEMBER."];
  };

  // --- Une piece -> un element IFC ---
  const memberIds = [];
  const idsBois = [];
  const idsBeton = [];
  const idsCouv = [];
  piecesBois.forEach((p, iP) => {
    // --- Element maconne plan : UNE piece, contour reel et baies percees ---
    // murP = { contour, trous, ep, axe } pour les murs et les pignons.
    // tri = ancien format (triangle de pignon seul), garde en repli pour un metre deja en base.
    const planP = p.murP
      ? p.murP
      : ((p.tri && p.tri.b > 0.05 && p.tri.h > 0.05 && p.tri.ep > 0.01)
          ? {
              contour: (Array.isArray(p.tri.contour) && p.tri.contour.length >= 3)
                ? p.tri.contour
                : [[-p.tri.b / 2, 0], [p.tri.b / 2, 0], [0, p.tri.h]],
              trous: [], ep: p.tri.ep, axe: "x",
            }
          : null);
    if (planP && Array.isArray(planP.contour) && planP.contour.length >= 3 && planP.ep > 0.01) {
      const mRT = new THREE.Matrix4();
      if (p.quat) mRT.makeRotationFromQuaternion(new THREE.Quaternion(p.quat[0], p.quat[1], p.quat[2], p.quat[3]));
      else if (p.rot) mRT.makeRotationFromEuler(new THREE.Euler(p.rot[0] || 0, p.rot[1] || 0, p.rot[2] || 0, "XYZ"));
      const eT = mRT.elements;
      const axXl = [eT[0], eT[1], eT[2]];      // X local
      const axZl = [eT[8], eT[9], eT[10]];     // Z local
      // L epaisseur part selon la normale du mur : X local pour un pignon, Z local pour un
      // gouttereau. Le profil garde ainsi le meme repere que la forme dessinee a l ecran.
      const axNormale = (planP.axe === "z") ? axZl : axXl;
      const axProfX = (planP.axe === "z") ? axXl : [-axZl[0], -axZl[1], -axZl[2]];
      const dirT = (v) => {
        const n = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
        return "(" + num(v[0] / n, 6) + "," + num(v[1] / n, 6) + "," + num(v[2] / n, 6) + ")";
      };
      const vIfcT = (v) => [v[0], -v[2], v[1]];
      const courbe = (pts) => {
        const idsQ = pts.map((q) => {
          const idq = nextId();
          E(idq, "IFCCARTESIANPOINT((" + num(q[0]) + "," + num(q[1]) + "));");
          return idq;
        });
        const idp = nextId();
        E(idp, "IFCPOLYLINE((#" + idsQ.join(",#") + ",#" + idsQ[0] + "));");
        return idp;
      };
      const polyExt = courbe(planP.contour);
      const trousP = Array.isArray(planP.trous) ? planP.trous.filter((t) => Array.isArray(t) && t.length >= 3) : [];
      const profT = nextId();
      if (trousP.length > 0) {
        const idsIn = trousP.map((t) => courbe(t));
        E(profT, "IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#" + polyExt + ",(#" + idsIn.join(",#") + "));");
      } else {
        E(profT, "IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#" + polyExt + ");");
      }
      const posT = nextId(); E(posT, "IFCCARTESIANPOINT((" + num(p.pos[0]) + "," + num(-p.pos[2]) + "," + num(p.pos[1]) + "));");
      const dzT = nextId(); E(dzT, "IFCDIRECTION(" + dirT(vIfcT(axNormale)) + ");");
      const dxT = nextId(); E(dxT, "IFCDIRECTION(" + dirT(vIfcT(axProfX)) + ");");
      const axT = nextId(); E(axT, "IFCAXIS2PLACEMENT3D(#" + posT + ",#" + dzT + ",#" + dxT + ");");
      const plcT = nextId(); E(plcT, "IFCLOCALPLACEMENT(#" + storeyPlc + ",#" + axT + ");");
      const exPtT = nextId(); E(exPtT, "IFCCARTESIANPOINT((0.,0.," + num(-planP.ep / 2) + "));");
      const exAxT = nextId(); E(exAxT, "IFCAXIS2PLACEMENT3D(#" + exPtT + ",$,$);");
      const exDirT = nextId(); E(exDirT, "IFCDIRECTION((0.,0.,1.));");
      const solT = nextId(); E(solT, "IFCEXTRUDEDAREASOLID(#" + profT + ",#" + exAxT + ",#" + exDirT + "," + num(planP.ep) + ");");
      const repT = nextId(); E(repT, "IFCSHAPEREPRESENTATION(#" + bodyCtx + ",'Body','SweptSolid',(#" + solT + "));");
      const pdT = nextId(); E(pdT, "IFCPRODUCTDEFINITIONSHAPE($,$,(#" + repT + "));");
      const clsM = classeDe(p);
      const murT = nextId();
      E(murT, clsM[0] + "('" + guid() + "',#" + owner + ",'" + txt(p.nom || "Mur") + "',$,$,#" + plcT + ",#" + pdT + ",'" + (iP + 1) + "'," + clsM[1] + ");");
      memberIds.push(murT);
      idsBeton.push(murT);
      console.log("[DEVIA] IFC : " + (p.nom || "Mur") + " en une piece, " + planP.contour.length + " points et " + trousP.length + " baie(s) percee(s)");
      return;
    }
    // --- Piece bois usinee : on exporte son PROFIL REEL, pas un rectangle plein ---
    // profil = { pts: [[u, v], ...], len, axe:"x" } ; u suit l axe Y de la scene (hauteur),
    // v son axe Z, l extrusion suit X. Cadwork recoit ainsi le delardement des pannes.
    if (p.profil && Array.isArray(p.profil.pts) && p.profil.pts.length >= 3 && p.profil.len > 0.01) {
      const idsD = p.profil.pts.map((q) => {
        const idq = nextId();
        E(idq, "IFCCARTESIANPOINT((" + num(q[0]) + "," + num(q[1]) + "));");
        return idq;
      });
      const polyD = nextId(); E(polyD, "IFCPOLYLINE((#" + idsD.join(",#") + ",#" + idsD[0] + "));");
      const profD = nextId(); E(profD, "IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#" + polyD + ");");
      // Repere : Z local = X de la scene (axe long), X local = Y de la scene (hauteur).
      // Le Y local tombe alors sur le Z de la scene, comme les points du profil.
      const posD = nextId(); E(posD, "IFCCARTESIANPOINT((" + num(p.pos[0]) + "," + num(-p.pos[2]) + "," + num(p.pos[1]) + "));");
      const dzD = nextId(); E(dzD, "IFCDIRECTION((1.,0.,0.));");
      const dxD = nextId(); E(dxD, "IFCDIRECTION((0.,0.,1.));");
      const axD = nextId(); E(axD, "IFCAXIS2PLACEMENT3D(#" + posD + ",#" + dzD + ",#" + dxD + ");");
      const plcD = nextId(); E(plcD, "IFCLOCALPLACEMENT(#" + storeyPlc + ",#" + axD + ");");
      const exPtD = nextId(); E(exPtD, "IFCCARTESIANPOINT((0.,0.," + num(-p.profil.len / 2) + "));");
      const exAxD = nextId(); E(exAxD, "IFCAXIS2PLACEMENT3D(#" + exPtD + ",$,$);");
      const exDirD = nextId(); E(exDirD, "IFCDIRECTION((0.,0.,1.));");
      const solD = nextId(); E(solD, "IFCEXTRUDEDAREASOLID(#" + profD + ",#" + exAxD + ",#" + exDirD + "," + num(p.profil.len) + ");");
      const repD = nextId(); E(repD, "IFCSHAPEREPRESENTATION(#" + bodyCtx + ",'Body','SweptSolid',(#" + solD + "));");
      const pdD = nextId(); E(pdD, "IFCPRODUCTDEFINITIONSHAPE($,$,(#" + repD + "));");
      const clsD = classeDe(p);
      const memD = nextId();
      E(memD, clsD[0] + "('" + guid() + "',#" + owner + ",'" + txt(p.nom || "Piece") + "',$,$,#" + plcD + ",#" + pdD + ",'" + (iP + 1) + "'," + clsD[1] + ");");
      memberIds.push(memD);
      if (p.matiere === "beton") idsBeton.push(memD);
      else if (p.matiere === "couverture") idsCouv.push(memD);
      else idsBois.push(memD);
      return;
    }
    // --- Dimensions Three.js d'origine ---
    const sx = Math.abs(p.dimsBrutes[0]);
    const sy = Math.abs(p.dimsBrutes[1]);
    const sz = Math.abs(p.dimsBrutes[2]);

    // --- Repere local COMPLET de la piece : axe long + roulis de section conserves ---
    // Conversion Three (x,y,z) -> IFC (x,-z,y) : Y haut -> Z haut, nord scene (-Z) -> +Y IFC.
    // (l'ancienne conversion (x,z,y) inversait la chiralite : batiment exporte en MIROIR)
    const fmtDir = (v) => {
      const nrm = Math.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]) || 1;
      return "(" + num(v[0]/nrm, 6) + "," + num(v[1]/nrm, 6) + "," + num(v[2]/nrm, 6) + ")";
    };
    const toIfcVec = (v) => [v[0], -v[2], v[1]];
    // Matrice de rotation de la piece (quaternion prioritaire, sinon euler XYZ Three, sinon identite)
    const mRot = new THREE.Matrix4();
    if (p.quat) {
      mRot.makeRotationFromQuaternion(new THREE.Quaternion(p.quat[0], p.quat[1], p.quat[2], p.quat[3]));
    } else if (p.rot) {
      mRot.makeRotationFromEuler(new THREE.Euler(p.rot[0] || 0, p.rot[1] || 0, p.rot[2] || 0, "XYZ"));
    }
    const elm = mRot.elements; // colonne-major
    const axesLoc = [
      [elm[0], elm[1], elm[2]],   // axe X local exprime dans le repere Three
      [elm[4], elm[5], elm[6]],   // axe Y local
      [elm[8], elm[9], elm[10]],  // axe Z local
    ];
    // Axe long = plus grande dimension ; les 2 autres = la section
    const dims3 = [sx, sy, sz];
    let iLong = 0;
    if (dims3[1] > dims3[iLong]) iLong = 1;
    if (dims3[2] > dims3[iLong]) iLong = 2;
    const iX = (iLong + 1) % 3;
    const iY = (iLong + 2) % 3;
    const L = dims3[iLong];
    const w = dims3[iX];
    const h = dims3[iY];
    if ((L > 0.001 && w > 0.001 && h > 0.001) === false) return; // piece degeneree : jamais exportee
    // Placement IFC : Z local = axe long REEL de la piece, X local = axe de section REEL (roulis conserve)
    const axisZ = fmtDir(toIfcVec(axesLoc[iLong]));
    const refX = fmtDir(toIfcVec(axesLoc[iX]));
    // Position du centre, Three (x,y,z) -> IFC (x,-z,y)
    const px = p.pos[0], py = -p.pos[2], pz = p.pos[1];

    // profil rectangulaire centre
    const profCtrPt = nextId(); E(profCtrPt, "IFCCARTESIANPOINT((0.,0.));");
    const profDir = nextId(); E(profDir, "IFCDIRECTION((1.,0.));");
    const profPos = nextId(); E(profPos, "IFCAXIS2PLACEMENT2D(#" + profCtrPt + ",#" + profDir + ");");
    const prof = nextId(); E(prof, "IFCRECTANGLEPROFILEDEF(.AREA.,$,#" + profPos + "," + num(w) + "," + num(h) + ");");

    // placement de la piece : axe Z local = direction longue
    const ptPiece = nextId(); E(ptPiece, "IFCCARTESIANPOINT((" + num(px) + "," + num(py) + "," + num(pz) + "));");
    const dirZpiece = nextId(); E(dirZpiece, "IFCDIRECTION(" + axisZ + ");");
    const dirXpiece = nextId(); E(dirXpiece, "IFCDIRECTION(" + refX + ");");
    const axPiece = nextId(); E(axPiece, "IFCAXIS2PLACEMENT3D(#" + ptPiece + ",#" + dirZpiece + ",#" + dirXpiece + ");");
    const plcPiece = nextId(); E(plcPiece, "IFCLOCALPLACEMENT(#" + storeyPlc + ",#" + axPiece + ");");

    // extrusion : dans le repere local, on extrude selon Z local, centree (-L/2)
    const extrPt = nextId(); E(extrPt, "IFCCARTESIANPOINT((0.,0.," + num(-L/2) + "));");
    const extrAx = nextId(); E(extrAx, "IFCAXIS2PLACEMENT3D(#" + extrPt + ",$,$);");
    const extrDir = nextId(); E(extrDir, "IFCDIRECTION((0.,0.,1.));");
    const solid = nextId(); E(solid, "IFCEXTRUDEDAREASOLID(#" + prof + ",#" + extrAx + ",#" + extrDir + "," + num(L) + ");");

    const shapeRep = nextId(); E(shapeRep, "IFCSHAPEREPRESENTATION(#" + bodyCtx + ",'Body','SweptSolid',(#" + solid + "));");
    const prodDef = nextId(); E(prodDef, "IFCPRODUCTDEFINITIONSHAPE($,$,(#" + shapeRep + "));");

    const cls = classeDe(p);
    const member = nextId();
    E(member, cls[0] + "('" + guid() + "',#" + owner + ",'" + txt(p.nom || "Piece") + "',$,$,#" + plcPiece + ",#" + prodDef + ",'" + (iP + 1) + "'," + cls[1] + ");");
    memberIds.push(member);
    if (p.matiere === "beton") idsBeton.push(member);
    else if (p.matiere === "couverture") idsCouv.push(member);
    else idsBois.push(member);
  });

  // Rattacher tous les elements au niveau
  if (memberIds.length > 0) {
    const relContain = nextId();
    E(relContain, "IFCRELCONTAINEDINSPATIALSTRUCTURE('" + guid() + "',#" + owner + ",$,$,(#" + memberIds.join(",#") + "),#" + storey + ");");
  }
  // Chaque famille repart avec sa vraie matiere.
  // Un logiciel de charpente rapproche le materiau d un IFC de sa propre liste PAR LE NOM :
  // on donne donc la designation normalisee SEULE (classe de resistance pour le bois, classe
  // de beton pour la maconnerie) et jamais une phrase. L essence part dans Pset_MaterialWood.
  // Les noms viennent de la LISTE DE MATERIAUX cadwork, releves dans un IFC qu il a lui-meme
  // exporte : ce sont des noms francais accentues (Sapin, Beton, Chene) et PAS des classes de
  // resistance. La classe part dans Pset_MaterialWood, a sa vraie place.
  const MATERIAU_CW = { sapin: "Sapin", epicea: "Épicéa", douglas: "Douglas", chene: "Chêne", pin: "Pin", meleze: "Mélèze" };
  const BETON_CW = "Béton";
  if (idsBois.length > 0) {
    const essCle = String((params && params.essence) || "sapin").toLowerCase();
    const nomBois = MATERIAU_CW[essCle] || "Sapin";
    const matBois = nextId(); E(matBois, "IFCMATERIAL('" + txtAcc(nomBois) + "',$,'');");
    const relB = nextId();
    E(relB, "IFCRELASSOCIATESMATERIAL('" + guid() + "',#" + owner + ",$,$,(#" + idsBois.join(",#") + "),#" + matBois + ");");
    const pEsp = nextId(); E(pEsp, "IFCPROPERTYSINGLEVALUE('Species',$,IFCLABEL('" + txtAcc(nomBois) + "'),$);");
    const pCls = nextId(); E(pCls, "IFCPROPERTYSINGLEVALUE('StrengthGrade',$,IFCLABEL('C24'),$);");
    const mpB = nextId(); E(mpB, "IFCMATERIALPROPERTIES('Pset_MaterialWood',$,(#" + pEsp + ",#" + pCls + "),#" + matBois + ");");
    console.log("[DEVIA] IFC : materiau bois = " + nomBois + " (nom de la liste cadwork), classe C24");
  }
  if (idsBeton.length > 0) {
    const matBet = nextId(); E(matBet, "IFCMATERIAL('" + txtAcc(BETON_CW) + "',$,'');");
    const relC = nextId();
    E(relC, "IFCRELASSOCIATESMATERIAL('" + guid() + "',#" + owner + ",$,$,(#" + idsBeton.join(",#") + "),#" + matBet + ");");
  }
  if (idsCouv.length > 0) {
    const codeCv = String((params && params.couverture) || "tuile_terre");
    const infoCv = COUVERTURE_CW[codeCv] || COUVERTURE_CW.tuile_terre;
    const matCv = nextId(); E(matCv, "IFCMATERIAL('" + txtAcc(infoCv.nom) + "',$,'');");
    const relCv = nextId();
    E(relCv, "IFCRELASSOCIATESMATERIAL('" + guid() + "',#" + owner + ",$,$,(#" + idsCouv.join(",#") + "),#" + matCv + ");");
    console.log("[DEVIA] IFC : couverture = " + infoCv.nom + " (" + idsCouv.length + " pan(s))");
  }
  // --- Cadwork3dProperties : les noms de proprietes sont ceux releves dans son propre export,
  // soit Group et Sub group - avec l espace, Subgroup ne serait pas relu.
  // memberIds suit piecesBois element par element : pas besoin d un second registre.
  if (memberIds.length === piecesBois.length && memberIds.length > 0) {
    const familles = {};
    piecesBois.forEach((p, iF) => {
      const estBeton = p.matiere === "beton";
      const cle = (p.nom || "Piece") + "|" + (estBeton ? "b" : "w");
      if (familles[cle] === undefined) {
        familles[cle] = { nom: p.nom || "Piece", grp: estBeton ? "Maçonnerie" : "Charpente", ids: [] };
      }
      familles[cle].ids.push(memberIds[iF]);
    });
    const clesF = Object.keys(familles);
    clesF.forEach((cle) => {
      const f = familles[cle];
      const pG = nextId(); E(pG, "IFCPROPERTYSINGLEVALUE('Group',$,IFCLABEL('" + txtAcc(f.grp) + "'),$);");
      const pS = nextId(); E(pS, "IFCPROPERTYSINGLEVALUE('Sub group',$,IFCLABEL('" + txtAcc(f.nom) + "'),$);");
      const psF = nextId();
      E(psF, "IFCPROPERTYSET('" + guid() + "',#" + owner + ",'Cadwork3dProperties',$,(#" + pG + ",#" + pS + "));");
      const relF = nextId();
      E(relF, "IFCRELDEFINESBYPROPERTIES('" + guid() + "',#" + owner + ",$,$,(#" + f.ids.join(",#") + "),#" + psF + ");");
    });
    console.log("[DEVIA] IFC : " + clesF.length + " famille(s) rangees par Group / Sub group");
  }
  console.log("[DEVIA] IFC : " + idsBois.length + " piece(s) bois et " + idsBeton.length + " element(s) beton");

  const footer = "ENDSEC;\nEND-ISO-10303-21;\n";
  return header + lines.join("\n") + "\n" + footer;
}


// AGREGATION DU METRE (regroupe par type de piece + totaux)
// ============================================================
function agregerMetre(metre, densiteBois) {
  if (!metre || metre.length === 0) return { groupes: [], totalVolume: 0, totalPoids: 0, nbPieces: 0 };
  const map = {};
  const aLaPieceMap = {};
  metre.forEach((p) => {
    if (p.matiere === "acier" || (p.matiere === "beton" && p.nom === "Plot")) {
      const kP = p.matiere + "|" + p.nom;
      if (aLaPieceMap[kP] === undefined) aLaPieceMap[kP] = { nom: p.nom, matiere: p.matiere, nombre: 0, volume: 0 };
      aLaPieceMap[kP].nombre += 1;
      aLaPieceMap[kP].volume += p.volume;
    }
    if (p.matiere === "beton") return; // la maconnerie n est pas du bois : hors metre et hors EC5
    if (p.matiere === "acier") return; // sabots et quincaillerie : comptes a la piece, pas au m3
    if (p.matiere === "couverture") return; // la couverture est chiffree au m2, pas au volume de bois
    // cle = nom + section (pour distinguer p.ex. chevrons de sections differentes)
    const secKey = p.section[0] + "x" + p.section[1];
    const key = p.nom + "|" + secKey;
    if (!map[key]) {
      map[key] = {
        nom: p.nom,
        section: p.section,        // [mm, mm]
        nombre: 0,
        longueurTotale: 0,         // m
        longueurUnitMax: 0,        // m (plus longue piece du groupe)
        volume: 0,                 // m3
      };
    }
    map[key].nombre += 1;
    map[key].longueurTotale += p.longueur;
    map[key].longueurUnitMax = Math.max(map[key].longueurUnitMax, p.longueur);
    map[key].volume += p.volume;
  });
  const groupes = Object.values(map).map((g) => ({
    ...g,
    longueurMoy: g.longueurTotale / g.nombre,
    poids: g.volume * densiteBois,   // kg
  })).sort((a, b) => b.volume - a.volume);
  const totalVolume = groupes.reduce((s, g) => s + g.volume, 0);
  const totalPoids = groupes.reduce((s, g) => s + g.poids, 0);
  const nbPieces = groupes.reduce((s, g) => s + g.nombre, 0);
  return { groupes, totalVolume, totalPoids, nbPieces, portees: (metre && metre.portees) || null,
    aLaPiece: Object.values(aLaPieceMap) };
}

// ============================================================
// PANNEAU TECHNIQUE (metre + entraxes + assemblages) sous la 3D
// ============================================================
// Assemblages recommandes par type de piece (regles TYPES, a valider)
const ASSEMBLAGES = {
  "Panne": "Posee sur arbaletriers/poteaux. Assemblage par entaille (about) + echantignole de calage. Fixation tire-fond ou equerre.",
  "Chevron": "Cloue/visse sur pannes et sabliere. Entaille a mi-bois sur sabliere possible. Echantignole sur panne intermediaire.",
  "Sabliere": "Scellee/chevillee sur arase du mur. Assemblage d'angle a mi-bois ou tenon-mortaise. Ancrage par scellement chimique.",
  "Poteau": "Pied : sabot metallique sur platine chevillee. Tete : tenon-mortaise ou ferrure sur sabliere/panne.",
  "Faitage": "Assemblage des arbaletriers en tete : tenon-mortaise ou moise. Liaison par boulons traversants.",
  "Aretier": "Piece maitresse de croupe. Assemblage en tete sur faitage/poincon. Empannons rapportes par entaille sur l'aretier.",
  "Empannon": "Chevron court entaille sur l'aretier (coupe biaise) cote bas + sur sabliere. Cloue/visse.",
  "Empannon de croupe": "Identique empannon, sur le pan de croupe. Coupe d'onglet contre l'aretier.",
  "Liteau": "Cloue/agrafe perpendiculairement sur les chevrons. Entraxe selon pureau de la couverture.",
  "Echantignole": "Petit taquet cloue sur la panne, cale le chevron a la bonne pente.",
  "Divers": "Assemblage selon piece (voir plan d'execution).",
};

function PanneauTechnique({ data, params, zoneInfo, sectionMode = "conseillee" }) {
  // Moteur unique de sections : exactement le meme calcul que la 3D et le devis
  const secsRef = calculerSectionsCharpente(data, { ...params, dS: (zoneInfo && zoneInfo.dS) || 0 }, zoneInfo ? zoneInfo.sk : 0.45);
  if (!data || !data.groupes || data.groupes.length === 0) {
    return null;
  }
  const card = { background: "rgba(255,255,255,0.02)", border: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"), borderRadius: 8, padding: 16, marginTop: 12 };
  const stat = { flex: 1, minWidth: 120, background: cl("rgba(255,255,255,0.03)", "#f8fafc"), border: cl("1px solid rgba(148,163,184,0.16)", "1px solid #e2e8f0"), borderRadius: 8, padding: "12px 14px" };
  const statVal = { fontSize: 22, fontWeight: 700, color: cl("#f1f5f9", "#0f172a"), fontVariantNumeric: "tabular-nums" };
  const statLbl = { fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 2, textTransform: "uppercase", letterSpacing: "0.04em" };
  const th = { textAlign: "left", padding: "8px 10px", fontSize: 11, color: cl("#8391a7", "#58687d"), textTransform: "uppercase", letterSpacing: "0.03em", borderBottom: cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(0,0,0,0.10)") };
  const td = { padding: "9px 10px", fontSize: 13, color: cl("#e2e8f0", "#334155"), borderBottom: cl("1px solid rgba(255,255,255,0.04)", "1px solid rgba(15, 23, 42, 0.08)"), fontVariantNumeric: "tabular-nums" };

  const fmt = (n, d) => Number(n).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  // Pieces porteuses que le calcul EC5 aurait du dimensionner. Quand il ne trouve aucune
  // section du catalogue, le dessin garde sa section par defaut : on le dit au lieu de
  // l afficher comme un simple "-" (meme rendu qu un liteau jusqu ici).
  const PIECES_PORTEUSES_EC5 = ["Chevron", "Panne", "Panne faitiere", "Sabliere", "Arbaletrier", "Entrait",
    "Ferme", "Poteau", "Poincon", "Contrefiche", "Aretier", "Empannon", "Empannon de croupe",
    "Solive", "Solive balcon", "Porteuse", "Poutre porteuse", "Muraillere"];
  const sansSectionEC5 = (nom) => {
    const dm = secsRef[nom];
    return dm === undefined || dm.mini === undefined || dm.conseillee === undefined;
  };
  const piecesNonCalculees = [...new Set(data.groupes.map((g) => g.nom))]
    .filter((nom) => PIECES_PORTEUSES_EC5.indexOf(nom) >= 0 && sansSectionEC5(nom));

  return (
    <div>
      {/* Etiquettes / stats */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
        <div style={stat}><div style={statVal}>{fmt(data.totalVolume, 3)} m3</div><div style={statLbl}>Volume bois</div></div>
        <div style={stat}><div style={statVal}>{fmt(data.totalPoids, 0)} kg</div><div style={statLbl}>Poids estime</div></div>
        <div style={stat}><div style={statVal}>{data.nbPieces}</div><div style={statLbl}>Pieces</div></div>
        <div style={stat}><div style={statVal}>{data.groupes.length}</div><div style={statLbl}>Types differents</div></div>
      </div>

      {/* Tableau de metre */}
      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 600, color: cl("#f1f5f9", "#0f172a"), marginBottom: 10 }}>Metre detaille</div>
        {piecesNonCalculees.length > 0 ? (
          <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 6, fontSize: 12.5, lineHeight: 1.5,
            background: cl("rgba(245, 158, 11, 0.08)", "#fffbeb"), border: cl("1px solid rgba(245, 158, 11, 0.35)", "1px solid #fcd34d"),
            color: cl("#fde68a", "#92400e") }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>Section non calculée : {piecesNonCalculees.join(", ")}</div>
            <div>Le calcul EC5 de DEVIA ne trouve aucune section du catalogue qui tienne pour {piecesNonCalculees.length > 1 ? "ces pièces" : "cette pièce"}. La section dessinée n'est donc pas vérifiée par le calcul : faites-la valider avant exécution.</div>
          </div>
        ) : null}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Piece</th>
                <th style={th}>Section (mm)</th>
                <th style={{ ...th, textAlign: "right" }}>Nb</th>
                <th style={{ ...th, textAlign: "right" }}>Long. unit. (m)</th>
                <th style={{ ...th, textAlign: "right" }}>Long. tot. (m)</th>
                <th style={{ ...th, textAlign: "right" }}>Volume (m3)</th>
                <th style={{ ...th, textAlign: "right" }}>Poids (kg)</th>
                <th style={{ ...th, textAlign: "right" }}>Section EC5 (mini / conseillee)</th>
              </tr>
            </thead>
            <tbody>
              {data.groupes.map((g, i) => (
                <tr key={i}>
                  <td style={{ ...td, color: cl("#f1f5f9", "#0f172a"), fontWeight: 500 }}>{g.nom}</td>
                  <td style={td}>{g.section[0]} x {g.section[1]}</td>
                  <td style={{ ...td, textAlign: "right" }}>{g.nombre}</td>
                  <td style={{ ...td, textAlign: "right" }}>{fmt(g.longueurUnitMax, 2)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{fmt(g.longueurTotale, 2)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{fmt(g.volume, 3)}</td>
                  <td style={{ ...td, textAlign: "right", color: cl("#f59e0b", "#b45309") }}>{fmt(g.poids, 0)}</td>
                  <td style={{ ...td, textAlign: "right", fontSize: 12 }}>{(() => {
                    // Moteur unique : memes sections que la 3D et le devis (calculerSectionsCharpente)
                    const dim = secsRef[g.nom];
                    if (dim === undefined || dim.mini === undefined || dim.conseillee === undefined) return (piecesNonCalculees.indexOf(g.nom) >= 0 ? <span title="Aucune section du catalogue ne passe le calcul EC5 : section dessinee non verifiee, a faire valider" style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 700 }}>Non calculée</span> : <span style={{ color: cl("#8391a7", "#58687d") }}>-</span>);
                    const miniSel = sectionMode === "mini";
                    const consSel = miniSel ? false : true;
                    return (
                      <span>
                        <span style={{ color: miniSel ? cl("#60a5fa", "#2563eb") : cl("#8391a7", "#58687d"), fontWeight: miniSel ? 700 : 400 }}>{dim.mini.b}x{dim.mini.h} {dim.mini.classe}</span>
                        <span style={{ color: cl("#8391a7", "#58687d") }}> / </span>
                        <span style={{ color: consSel ? cl("#60a5fa", "#2563eb") : cl("#8391a7", "#58687d"), fontWeight: consSel ? 700 : 400 }}>{dim.conseillee.b}x{dim.conseillee.h} {dim.conseillee.classe}</span>
                      </span>
                    );
                  })()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(data.aLaPiece || []).length > 0 ? (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: cl("#f1f5f9", "#0f172a"), marginBottom: 6 }}>Quincaillerie et plots (a la piece)</div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                {data.aLaPiece.map((a, i) => (
                  <tr key={i}>
                    <td style={{ ...td, color: cl("#f1f5f9", "#0f172a"), fontWeight: 500 }}>{a.nom}</td>
                    <td style={td}>{a.matiere === "beton" ? "beton" : "acier"}</td>
                    <td style={{ ...td, textAlign: "right" }}>{a.nombre}</td>
                    <td style={{ ...td, textAlign: "right" }}>{a.matiere === "beton" ? fmt(a.volume, 3) + " m3" : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 8, fontStyle: "italic" }}>
          Essence : {data.essence || params.essence || "sapin"} - sections indicatives, a valider (DTU / Eurocode 5).<br/>
          Dimensionnement EC5 (flexion) : portee = longueur piece, entraxe et descente de charge selon hypotheses - <b>valeurs a valider par un professionnel</b>.
        </div>
      </div>

      {/* Hypotheses du calcul : de quoi relire les sections ci-dessus */}
      {secsRef && secsRef._hyp ? (
        <div style={card}>
          <div style={{ fontSize: 14, fontWeight: 600, color: cl("#f1f5f9", "#0f172a"), marginBottom: 10 }}>Hypotheses de calcul</div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {[
                ["Ouvrage", String(secsRef._hyp.type || "-") + " - " + fmt(secsRef._hyp.longueur, 2) + " x " + fmt(secsRef._hyp.largeur, 2) + " m"],
                ["Files d appui (fermes ou portiques)", String(secsRef._hyp.nbAppuis)],
                ["Portee de calcul des pannes", fmt(secsRef._hyp.entraxe, 2) + " m (entraxe des files)"],
                ["Charge permanente G", fmt(secsRef._hyp.G, 2) + " kN/m2"],
                ["Charge d exploitation Q", fmt(secsRef._hyp.Q, 2) + " kN/m2"],
                ["Charge de neige S", fmt(secsRef._hyp.S, 2) + " kN/m2 (sk = " + fmt(secsRef._hyp.sk, 2) + ")"],
                ["Combinaison ELU", "1,35 G + 1,5 Q + 0,5 S"],
              ].map((r, i) => (
                <tr key={i}>
                  <td style={{ ...td, color: cl("#a3b1c4", "#556378") }}>{r[0]}</td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{r[1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 8, fontStyle: "italic" }}>
            La panne est dimensionnee sur l entraxe ci-dessus, c est-a-dire entre deux files
            d appui consecutives. {String(secsRef._hyp.nbAppuis)} files = {String(Math.max(1, secsRef._hyp.nbAppuis - 1))} travee(s).
          </div>
        </div>
      ) : null}

      {/* Assemblages recommandes */}
      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 600, color: cl("#f1f5f9", "#0f172a"), marginBottom: 10 }}>Assemblages recommandes (types)</div>
        {data.groupes.map((g, i) => (
          <div key={i} style={{ display: "flex", gap: 12, padding: "8px 0", borderBottom: i < data.groupes.length - 1 ? cl("1px solid rgba(255,255,255,0.04)", "1px solid rgba(15, 23, 42, 0.08)") : "none" }}>
            <div style={{ minWidth: 130, fontSize: 13, fontWeight: 600, color: cl("#f59e0b", "#b45309") }}>{g.nom}</div>
            <div style={{ fontSize: 12.5, color: "#a2b0c3", lineHeight: 1.5 }}>{ASSEMBLAGES[g.nom] || ASSEMBLAGES["Divers"]}</div>
          </div>
        ))}
        <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 10, fontStyle: "italic" }}>
          Recommandations types a adapter au projet. A faire valider par un professionnel.
        </div>
      </div>
    </div>
  );
}

function Viewer3D({ params, onMetre }) {
  const mountRef = useRef(null);
  const onMetreRef = useRef(onMetre);
  const camStateRef = useRef(null); // memoire camera entre reconstructions (bascule technique/realiste)
  onMetreRef.current = onMetre;

  useEffect(() => {
    if (!mountRef.current) return;

    const w = mountRef.current.clientWidth;
    const h = mountRef.current.clientHeight;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(w, h);
    renderer.xr.enabled = true;                          // WebXR : le casque prend la camera
    renderer.xr.setReferenceSpaceType("local-floor");    // y = 0 est le sol reel du porteur
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    while (mountRef.current.firstChild) { mountRef.current.removeChild(mountRef.current.firstChild); }
    mountRef.current.appendChild(renderer.domElement);
    // BOUSSOLE HUD : pastille en haut a droite, l'aiguille suit la camera (nord = -Z monde)
    mountRef.current.style.position = "relative";
    const hudBoussole = document.createElement("div");
    hudBoussole.style.cssText = "position:absolute;bottom:14px;right:14px;width:58px;height:58px;border-radius:50%;background:rgba(15, 23, 42,0.72);border:1px solid rgba(245, 158, 11,0.45);display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:5;transform:perspective(160px) rotateX(48deg);transform-origin:center bottom;";
    const aiguilleBoussole = document.createElement("div");
    aiguilleBoussole.style.cssText = "display:flex;flex-direction:column;align-items:center;color:#f59e0b;font-family:Arial;font-weight:700;font-size:11px;line-height:1.1;transform-origin:center;";
    aiguilleBoussole.textContent = "N";
    const flecheBoussole = document.createElement("div");
    flecheBoussole.style.cssText = "width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:10px solid #f59e0b;margin-bottom:2px;";
    aiguilleBoussole.prepend(flecheBoussole);
    hudBoussole.appendChild(aiguilleBoussole);
    mountRef.current.appendChild(hudBoussole);

    const scene = new THREE.Scene();
    // near descendu de 0,10 a 0,04 pour que minDistance a 8 cm ne soit pas coupe par le
    // plan avant ; far monte a 500 pour accompagner le nouveau recul maximal.
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.04, 500);
    // Cle geometrique : si elle n'a pas change (ex: bascule technique/realiste), on restaure la camera
    const geoKey = JSON.stringify([params.longueur, params.largeur, params.hauteur, params.pente, params.type_projet, params.ouvrages || null]);
    const savedCam = (camStateRef.current && camStateRef.current.key === geoKey) ? camStateRef.current : null;
    if (savedCam) {
      camera.position.copy(savedCam.pos);
    } else {
      camera.position.set(12, 8, 12);
    }

    const lumAmb = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(lumAmb);
    const sun = new THREE.DirectionalLight(0xfff8e7, 1.2);
    sun.position.set(10, 20, 10);
    sun.castShadow = true;
    // Qualite et etendue des ombres (adaptees a une charpente jusqu'a ~20m)
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 60;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    // ===== FOND / AMBIANCE 3D =====
    const AMBIANCES = {
      noir:  { ciel: 0x000000, ambI: 0.45, sunI: 1.2,  sunC: 0xfff8e7 },
      blanc: { ciel: 0xf2f4f8, ambI: 0.6,  sunI: 1.1,  sunC: 0xffffff },
      soleil: { ciel: 0x8ec8ee, ambI: 0.6, sunI: 1.65, sunC: 0xfff2c8 },
      pluie: { ciel: 0x77828e, ambI: 0.55, sunI: 0.4,  sunC: 0xdde5ee, pluie: true },
      nuit:  { ciel: 0x070d1e, ambI: 0.16, sunI: 0.3,  sunC: 0xb8ccff, etoiles: true },
    };
    const amb3D = AMBIANCES[params.fond3D] || AMBIANCES.noir;
    scene.background = new THREE.Color(amb3D.ciel);
    lumAmb.intensity = amb3D.ambI;
    sun.intensity = amb3D.sunI;
    sun.color.set(amb3D.sunC);
    let pluiePts = null;
    let pluieToitMats = null;
    let t0Pluie = 0;
    if (amb3D.pluie) {
      const nG = 1400;
      const posG = new Float32Array(nG * 3);
      for (let iG = 0; iG < nG; iG++) {
        posG[iG * 3] = (Math.random() - 0.5) * 50;
        posG[iG * 3 + 1] = Math.random() * 30;
        posG[iG * 3 + 2] = (Math.random() - 0.5) * 50;
      }
      const geoP = new THREE.BufferGeometry();
      geoP.setAttribute("position", new THREE.BufferAttribute(posG, 3));
      pluiePts = new THREE.Points(geoP, new THREE.PointsMaterial({ color: 0xaec6dd, size: 0.09, transparent: true, opacity: 0.55 }));
      scene.add(pluiePts);
    }
    if (amb3D.etoiles) {
      const nE = 450;
      const posE = new Float32Array(nE * 3);
      for (let iE = 0; iE < nE; iE++) {
        const th = Math.random() * Math.PI * 2;
        const ph = Math.random() * Math.PI * 0.48;
        posE[iE * 3] = 90 * Math.sin(ph) * Math.cos(th);
        posE[iE * 3 + 1] = 90 * Math.cos(ph) + 2;
        posE[iE * 3 + 2] = 90 * Math.sin(ph) * Math.sin(th);
      }
      const geoE = new THREE.BufferGeometry();
      geoE.setAttribute("position", new THREE.BufferAttribute(posE, 3));
      scene.add(new THREE.Points(geoE, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 0.35, transparent: true, opacity: 0.8 })));
    }
    let metreVue = null;

    // Construction de la scene via fonction commune
    if (params.ouvrages && params.ouvrages.length > 1) {
      // ===== MODE MULTI-OUVRAGES : un THREE.Group par ouvrage, cote a cote le long de X =====
      const metresAll = [];
      const proprietairePiece = []; // groupe d'origine de chaque piece (bake IFC)
      let densiteRef = 450;
      // Helper : preBuild EC5 + build final d'un ouvrage dans un groupe
      const buildOuvrage = (o, extraOpts, decoupes) => {
        const oParams = { ...params, ...o };
        const tmpGrp = new THREE.Group();
        const pre = buildScene3D(tmpGrp, oParams, { couverture: oParams.couverture, mode: params.mode3D, ...(extraOpts || {}) });
        let secs = {};
        try {
          const agg = agregerMetre(pre.metre, pre.densiteBois || 450);
          secs = calculerSectionsCharpente(agg, oParams, params.sk);
        } catch (e) { secs = {}; }
        tmpGrp.traverse((obj) => { if (obj.isMesh && obj.geometry) obj.geometry.dispose(); });
        const grp = new THREE.Group();
        const res = buildScene3D(grp, oParams, {
          couverture: oParams.couverture, mode: params.mode3D,
          sections: secs, sectionMode: params.sectionMode || "conseillee",
          decoupesDebord: decoupes || null,
          ...(extraOpts || {}),
        });
        scene.add(grp);
        const iDebutMetre = metresAll.length;
        metresAll.push(...res.metre);
        for (let iP = iDebutMetre; iP < metresAll.length; iP++) proprietairePiece[iP] = grp;
        densiteRef = res.densiteBois || 450;
        return grp;
      };
      // ===== ASSEMBLAGE : fonction commune viewer / capture PDF =====
      assemblerOuvrages(params.ouvrages, buildOuvrage);
      // ===== BAKE IFC : coordonnees MONDE pour chaque piece du metre =====
      // Applique la transformation finale du groupe (rotation cardinale + accolage + recentrage)
      // a la position ET a l'orientation de chaque piece -> l'export IFC voit l'assemblage reel.
      metresAll.forEach((p, iP) => {
        const grpP = proprietairePiece[iP];
        if (grpP === undefined || p.pos === null || p.pos === undefined) return;
        grpP.updateMatrixWorld(true);
        const vPos = new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]).applyMatrix4(grpP.matrixWorld);
        p.pos = [vPos.x, vPos.y, vPos.z];
        const qGrp = new THREE.Quaternion();
        grpP.getWorldQuaternion(qGrp);
        const qPiece = new THREE.Quaternion();
        if (p.quat) qPiece.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
        else if (p.rot) qPiece.setFromEuler(new THREE.Euler(p.rot[0] || 0, p.rot[1] || 0, p.rot[2] || 0, "XYZ"));
        qGrp.multiply(qPiece);
        p.quat = [qGrp.x, qGrp.y, qGrp.z, qGrp.w];
        p.rot = null;
      });
      metreVue = metresAll;
      if (onMetreRef.current && metresAll.length) {
        onMetreRef.current(agregerMetre(metresAll, densiteRef), metresAll);
      }
    } else {
      // ===== MODE SOLO (flux inchange) =====
      // 1er passage : sans sections (pour obtenir le metre)
      const preBuild = buildScene3D(scene, params, { couverture: params.couverture, mode: params.mode3D });
      let sectionsEC5 = {};
      try {
        const agg = agregerMetre(preBuild.metre, preBuild.densiteBois || 450);
        sectionsEC5 = calculerSectionsCharpente(agg, params, params.sk);
      } catch (e) { sectionsEC5 = {}; }
      const toRemove = [];
      scene.traverse((o) => { if (o.isMesh) toRemove.push(o); });
      toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); if (o.geometry) o.geometry.dispose(); });
      const buildResultViewer = buildScene3D(scene, params, {
        couverture: params.couverture, mode: params.mode3D,
        sections: sectionsEC5, sectionMode: params.sectionMode || "conseillee",
      });
      metreVue = buildResultViewer.metre;
      if (onMetreRef.current && buildResultViewer.metre) {
        onMetreRef.current(agregerMetre(buildResultViewer.metre, buildResultViewer.densiteBois || 450), buildResultViewer.metre);
      }
    }
    // ===== VUE ECLATEE / RANGEE AU SOL =====
    const vueMode = params.vue3D || "assemble";
    if (vueMode === "explose") {
      const meshesE = [];
      scene.traverse((o) => { if (o.isMesh) meshesE.push(o); });
      if (meshesE.length > 0) {
        const bbAll = new THREE.Box3();
        meshesE.forEach((m) => { bbAll.expandByObject(m); });
        const centreE = bbAll.getCenter(new THREE.Vector3());
        centreE.y = 0; // on ecarte vers le haut et les cotes, jamais sous le sol
        const K = 0.5; // intensite de l'eclatement
        meshesE.forEach((m) => {
          const bbM = new THREE.Box3().setFromObject(m);
          const cM = bbM.getCenter(new THREE.Vector3());
          const dW = cM.clone().sub(centreE).multiplyScalar(K);
          const pW = m.getWorldPosition(new THREE.Vector3());
          const cible = pW.add(dW);
          if (m.parent) m.position.copy(m.parent.worldToLocal(cible));
        });
      }
    }
    if (vueMode === "sol" && metreVue && metreVue.length > 0) {
      const aVirer = [];
      scene.traverse((o) => { if (o.isMesh) aVirer.push(o); });
      aVirer.forEach((o) => { if (o.parent) o.parent.remove(o); if (o.geometry) o.geometry.dispose(); });
      const matSol = new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.85, metalness: 0.0 });
      const parNom = {};
      metreVue.forEach((p) => {
        if (p.matiere === "beton") return;
        if (p.matiere === "acier") return;
        const nomP = p.nom || "Piece";
        if (parNom[nomP] === undefined) parNom[nomP] = [];
        parNom[nomP].push(p);
      });
      let zCur = 0;
      let xMax = 0;
      Object.keys(parNom).forEach((nomP) => {
        parNom[nomP].forEach((p) => {
          const Lp = Math.max(0.1, p.longueur || 1);
          const bM = ((p.section && p.section[0]) || 100) / 1000;
          const hM = ((p.section && p.section[1]) || 100) / 1000;
          const ep = Math.min(bM, hM);
          const larg = Math.max(bM, hM);
          const meshP = new THREE.Mesh(new THREE.BoxGeometry(Lp, ep, larg), matSol);
          meshP.position.set(Lp / 2, ep / 2 + 0.001, zCur + larg / 2);
          meshP.castShadow = true;
          meshP.userData.boisDevia = true;
          scene.add(meshP);
          zCur += larg + 0.12;
          if (Lp > xMax) xMax = Lp;
        });
        zCur += 0.5; // espace entre familles de pieces
      });
      const dxS = xMax / 2;
      const dzS = zCur / 2;
      scene.traverse((o) => { if (o.isMesh) { o.position.x -= dxS; o.position.z -= dzS; } });
    }

    const H = params.hauteur || 3;
    const lg = params.largeur || 6;
    const pente = params.pente || 35;
    const typeProjet = params.type_projet || "charpente_trad";

        // SOL (commun à tous les types)
    // ===== ARETES DES BOIS =====
    // Deux pieces de meme teinte qui se touchent se fondent l une dans l autre : la charpente
    // parait molle et les sections paraissent plus maigres qu elles ne sont. Une arete sur
    // chaque piece lui rend son volume. Toutes les aretes sont empilees dans UNE geometrie
    // (coordonnees monde), donc un seul objet a dessiner : aucun cout d affichage notable.
    const ptsAretes = [];
    scene.updateMatrixWorld(true);
    scene.traverse((oA) => {
      if (oA.isMesh === true && oA.userData && oA.userData.boisDevia === true && oA.geometry) {
        const egA = new THREE.EdgesGeometry(oA.geometry, 25);
        const paA = egA.attributes.position;
        const vA = new THREE.Vector3();
        for (let iA = 0; iA < paA.count; iA++) {
          vA.set(paA.getX(iA), paA.getY(iA), paA.getZ(iA)).applyMatrix4(oA.matrixWorld);
          ptsAretes.push(vA.x, vA.y, vA.z);
        }
        egA.dispose();
      }
    });
    if (ptsAretes.length > 0) {
      const gAr = new THREE.BufferGeometry();
      gAr.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ptsAretes), 3));
      const arSombre = (params.mode3D === "realiste");
      scene.add(new THREE.LineSegments(gAr, new THREE.LineBasicMaterial({
        color: arSombre ? 0x4a3118 : 0x2e2114,
        transparent: true,
        opacity: arSombre ? 0.45 : 0.6,
      })));
      console.log("[DEVIA] Aretes des bois : " + Math.round(ptsAretes.length / 6) + " segments en un seul objet");
    }

    const listeSol = Array.isArray(params.ouvrages) ? params.ouvrages : [];
    // On ne se fie plus seulement aux parametres : on regarde ce qui a REELLEMENT ete dessine
    // sous le niveau zero. Un volume enterre arrive par des chemins differents (analyse de plan,
    // decomposition manuelle, rechargement d un projet) et la pose ne suit pas toujours.
    const SEUIL_FOUILLE = -0.5;
    const bbSous = new THREE.Box3();
    let aDuVolumeSous = false;
    scene.traverse((oS) => {
      if (oS.isMesh === true && oS.geometry) {
        const bbS = new THREE.Box3().setFromObject(oS);
        if (bbS.min.y < SEUIL_FOUILLE) { bbSous.union(bbS); aDuVolumeSous = true; }
      }
    });
    const aDuEnterre = aDuVolumeSous || listeSol.some(o => o && typeof o.pose === "number" && o.pose < -0.05) || (typeof params.pose === "number" && params.pose < -0.05);
    const profEnterre = aDuVolumeSous ? bbSous.min.y : 0;
    if (aDuVolumeSous) console.log("[DEVIA] Niveau enterre : fond de fouille a " + profEnterre.toFixed(2) + " m, terrain perce et translucide");
    if (aDuEnterre && aDuVolumeSous === false) console.log("[DEVIA] ATTENTION : pose negative annoncee mais rien n a ete dessine sous le sol");
    let geoSol = new THREE.PlaneGeometry(120, 120);
    if (aDuVolumeSous) {
      // Le sol est perce a l aplomb du volume enterre : le sous-sol passe DESSOUS la surface
      // au lieu de la traverser. ShapeGeometry vit dans le plan XY et subit rotation.x = -PI/2 :
      // un point (x, y) de la forme arrive en (x, 0, -y) dans le monde, d ou les -z ci-dessous.
      const JEU_F = 0.03;
      const x0 = bbSous.min.x - JEU_F, x1 = bbSous.max.x + JEU_F;
      const z0 = bbSous.min.z - JEU_F, z1 = bbSous.max.z + JEU_F;
      const forme = new THREE.Shape([
        new THREE.Vector2(-60, -60), new THREE.Vector2(60, -60),
        new THREE.Vector2(60, 60), new THREE.Vector2(-60, 60),
      ]);
      forme.holes.push(new THREE.Path([
        new THREE.Vector2(x0, -z1), new THREE.Vector2(x1, -z1),
        new THREE.Vector2(x1, -z0), new THREE.Vector2(x0, -z0),
      ]));
      geoSol = new THREE.ShapeGeometry(forme);
      console.log("[DEVIA] Fouille ouverte dans le terrain : " + (x1 - x0).toFixed(2) + " x " + (z1 - z0).toFixed(2) + " m");
    }
    const ground = new THREE.Mesh(
      geoSol,
      new THREE.MeshStandardMaterial({ color: 0x1a1f2e, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide, transparent: aDuEnterre, opacity: aDuEnterre ? 0.22 : 1, depthWrite: (aDuEnterre === false) })
    );
    ground.rotation.x = -Math.PI/2;
    ground.receiveShadow = true;
    scene.add(ground);
    if (aDuVolumeSous) {
      // Arete de fouille : sans ce trait, un terrain translucide ne laisse pas lire ou il s arrete.
      const yA = 0.004;
      const cF = [
        [bbSous.min.x, bbSous.min.z], [bbSous.max.x, bbSous.min.z],
        [bbSous.max.x, bbSous.max.z], [bbSous.min.x, bbSous.max.z],
      ];
      const ptsF = [];
      for (let iF = 0; iF < 4; iF++) {
        const a = cF[iF], b = cF[(iF + 1) % 4];
        ptsF.push(new THREE.Vector3(a[0], yA, a[1]), new THREE.Vector3(b[0], yA, b[1]));
      }
      scene.add(new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(ptsF),
        new THREE.LineBasicMaterial({ color: 0x8aa0c0, transparent: true, opacity: 0.6 })
      ));
      // Le fond de fouille ne recoit aucune lumiere du ciel : sans cet appoint, descendre
      // la camera sous le terrain ne montre qu un volume noir.
      const lumSous = new THREE.DirectionalLight(0xdce6f5, 0.35);
      lumSous.position.set(6, profEnterre - 8, 6);
      scene.add(lumSous);
    }

    // ============================================================
    // CAMERA INTERACTIVE (OrbitControls)
    // ============================================================

    // Centre cible de la camera (adapte selon type)
    const yCentre = typeProjet === "carport"
      ? H + (lg * Math.tan((pente * Math.PI) / 180)) / 2
      : H/2 + (lg/2 * Math.tan((pente * Math.PI) / 180)) / 2;

    // Configuration OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    if (savedCam) {
      controls.target.copy(savedCam.target);
    } else {
      // Avec une fouille, le centre d orbite descend d autant : sinon le sous-sol sort du champ
      // par le bas des qu on tourne autour du batiment.
      controls.target.set(0, yCentre + profEnterre / 2, 0);
    }
    controls.enableDamping = true;          // mouvement fluide
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.8;
    controls.panSpeed = 0.5;
    // CAMERA SANS LIMITE. Avant : maxPolarAngle = PI/2.1, soit 85,7 deg, la camera butait
    // sur l horizon et on ne pouvait jamais regarder la charpente par en dessous.
    // OrbitControls borne lui-meme phi a [EPS, PI-EPS] (makeSafe), 0 et PI sont donc surs.
    controls.minDistance = 0.08;            // 8 cm : on vient au nu d un assemblage
    controls.maxDistance = document.fullscreenElement ? 300 : 200;
    controls.minPolarAngle = 0;             // plein zenith
    controls.maxPolarAngle = Math.PI;       // plein nadir : on passe sous le batiment
    controls.autoRotate = false;            // CAO : pas de rotation automatique
    controls.zoomToCursor = true;           // CAO : la molette zoome vers le point pointe (style Cadwork)
    controls.screenSpacePanning = true;     // pan dans le plan ecran (plus naturel en CAO)
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,             // clic gauche : orbite
      MIDDLE: THREE.MOUSE.PAN,              // clic molette : deplacement lateral (style CAO)
      RIGHT: THREE.MOUSE.PAN                // clic droit : deplacement aussi
    };
    camera.lookAt(0, yCentre, 0);
    controls.update();

    // DOUBLE-CLIC : recentrer l'orbite sur le point clique (raycasting, style Cadwork)
    const raycaster = new THREE.Raycaster();
    const handleDblClick = (ev) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(scene.children, true);
      const hit = hits.find(h => h.object.isMesh);
      if (hit) {
        // glisse le target vers le point clique (recentrage doux)
        controls.target.copy(hit.point);
        controls.update();
      }
    };
    renderer.domElement.addEventListener("dblclick", handleDblClick);

    // ============================================================
    // CASQUE VR (WebXR) - teste sur Meta Quest 2
    // Le casque pilote la camera : impossible de la deplacer a la main. On la met donc dans
    // un CHARIOT qui, lui, se deplace. La tete bouge dans le chariot, le chariot avance.
    // Le modele est deja en METRES, l unite de WebXR : rien a convertir, echelle 1:1.
    // ============================================================
    const UP_VR = new THREE.Vector3(0, 1, 0);
    const chariot = new THREE.Group();
    scene.add(chariot);
    const LbatVR = params.longueur || 8;
    let camHorsVR = null;

    // Anneau de visee pose au sol pendant la teleportation
    const anneauTp = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.30, 32),
      new THREE.MeshBasicMaterial({ color: 0xf0c040, transparent: true, opacity: 0.9,
                                    side: THREE.DoubleSide, depthTest: false })
    );
    anneauTp.rotation.x = -Math.PI / 2;
    anneauTp.renderOrder = 999;
    anneauTp.visible = false;
    scene.add(anneauTp);

    // Les manettes sont filles du chariot, sinon elles restent plantees a l origine du monde
    const manettesVR = [];
    for (let iM = 0; iM < 2; iM++) {
      const mtVR = renderer.xr.getController(iM);
      const traitVR = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: 0xf0c040, transparent: true, opacity: 0.55 })
      );
      traitVR.scale.z = 5;
      traitVR.visible = false;
      mtVR.add(traitVR);
      chariot.add(mtVR);
      manettesVR.push({ objet: mtVR, trait: traitVR });
    }

    const posDepartVR = () => {
      chariot.position.set(-(LbatVR / 2) - 5, 0, 0);   // dehors, 5 m devant le pignon gauche
      chariot.rotation.set(0, -Math.PI / 2, 0);        // regard vers +X, donc vers le batiment
    };

    const dirVR = new THREE.Vector3(), droiteVR = new THREE.Vector3(), teteVR = new THREE.Vector3();
    const planSolVR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ptTpVR = new THREE.Vector3();
    const matMVR = new THREE.Matrix4();
    const rayVR = new THREE.Ray();
    const gachettePrecVR = [false, false];
    let tPrecVR = 0;
    let cranFaitVR = false;
    const VITESSE_VR = 1.6;        // m/s, l allure d un homme qui marche dans un chantier
    const PORTEE_TP_VR = 30;       // m, au-dela la visee ne vaut rien

    const majVR = (tMs) => {
      const sessVR = renderer.xr.getSession();
      if (sessVR === null || sessVR === undefined) return;
      const dtVR = tPrecVR > 0 ? Math.min(0.1, (tMs - tPrecVR) / 1000) : 0;
      tPrecVR = tMs;

      camera.getWorldDirection(dirVR);
      dirVR.y = 0;
      if (dirVR.lengthSq() < 0.000001) dirVR.set(0, 0, -1);
      dirVR.normalize();
      droiteVR.crossVectors(dirVR, UP_VR).normalize();

      let viseActiveVR = false;
      let iS = 0;
      for (const srcVR of sessVR.inputSources) {
        const gpVR = srcVR.gamepad;
        if (gpVR === undefined || gpVR === null || iS > 1) { iS++; continue; }
        const axVR = gpVR.axes || [];
        const axXVR = axVR.length > 2 ? axVR[2] : (axVR[0] || 0);
        const axYVR = axVR.length > 3 ? axVR[3] : (axVR[1] || 0);

        if (srcVR.handedness === "right") {
          // ROTATION PAR CRANS de 30 deg. Les crans, pas la rotation continue : c est la
          // rotation continue qui donne la nausee, pas la marche.
          // On pivote autour de la TETE et non du chariot, sinon on se sent projete de cote.
          if (Math.abs(axXVR) > 0.7) {
            if (cranFaitVR === false) {
              const angVR = axXVR > 0 ? -Math.PI / 6 : Math.PI / 6;
              camera.getWorldPosition(teteVR);
              chariot.position.sub(teteVR);
              chariot.position.applyAxisAngle(UP_VR, angVR);
              chariot.position.add(teteVR);
              chariot.rotation.y += angVR;
              cranFaitVR = true;
            }
          } else {
            cranFaitVR = false;
          }
        } else {
          // MARCHE dans la direction du REGARD, a hauteur constante. Zone morte a 0,15 :
          // un joystick au repos n envoie jamais exactement zero.
          const avVR = Math.abs(axYVR) > 0.15 ? -axYVR : 0;
          const laVR = Math.abs(axXVR) > 0.15 ? axXVR : 0;
          if (Math.abs(avVR) + Math.abs(laVR) > 0) {
            chariot.position.addScaledVector(dirVR, avVR * VITESSE_VR * dtVR);
            chariot.position.addScaledVector(droiteVR, laVR * VITESSE_VR * dtVR);
          }
        }

        // TELEPORTATION : gachette de n importe quelle manette. On vise, on relache, on y est.
        const mVR = manettesVR[iS];
        const presseVR = (gpVR.buttons && gpVR.buttons[0]) ? gpVR.buttons[0].pressed : false;
        if (mVR) {
          if (presseVR === true) {
            matMVR.identity().extractRotation(mVR.objet.matrixWorld);
            rayVR.origin.setFromMatrixPosition(mVR.objet.matrixWorld);
            rayVR.direction.set(0, 0, -1).applyMatrix4(matMVR).normalize();
            const toucheVR = rayVR.intersectPlane(planSolVR, ptTpVR);
            const distVR = toucheVR ? rayVR.origin.distanceTo(ptTpVR) : 0;
            if (toucheVR && distVR < PORTEE_TP_VR) {
              anneauTp.position.set(ptTpVR.x, 0.02, ptTpVR.z);
              anneauTp.visible = true;
              viseActiveVR = true;
              mVR.trait.visible = true;
              mVR.trait.scale.z = distVR;
            } else {
              mVR.trait.visible = false;
            }
          } else {
            // Relachement : on deplace le chariot pour que la TETE arrive sur l anneau
            if (gachettePrecVR[iS] === true && anneauTp.visible === true) {
              camera.getWorldPosition(teteVR);
              chariot.position.x += anneauTp.position.x - teteVR.x;
              chariot.position.z += anneauTp.position.z - teteVR.z;
            }
            mVR.trait.visible = false;
          }
          gachettePrecVR[iS] = presseVR;
        }
        iS++;
      }
      if (viseActiveVR === false) anneauTp.visible = false;
    };

    renderer.xr.addEventListener("sessionstart", () => {
      camHorsVR = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
      controls.enabled = false;
      hudBoussole.style.display = "none";
      camera.position.set(0, 0, 0);
      camera.quaternion.identity();
      chariot.add(camera);
      posDepartVR();
      tPrecVR = 0;
      cranFaitVR = false;
      console.log("[DEVIA] VR : entree dans la scene, depart a " + chariot.position.x.toFixed(1) + " m du centre");
    });
    renderer.xr.addEventListener("sessionend", () => {
      chariot.remove(camera);
      if (camHorsVR) {
        camera.position.copy(camHorsVR.pos);
        camera.quaternion.copy(camHorsVR.quat);
      }
      controls.enabled = true;
      hudBoussole.style.display = "";
      anneauTp.visible = false;
      manettesVR.forEach((mF) => { mF.trait.visible = false; });
    });

    // Bouton d entree. On ne l affiche QUE si un casque repond : laisse a lui-meme, three
    // pose un bouton "VR NOT SUPPORTED" que TOUS les clients verraient au bas de la 3D.
    let btnVR = null;
    let vrAnnule = false;
    if (navigator.xr && navigator.xr.isSessionSupported) {
      navigator.xr.isSessionSupported("immersive-vr").then((dispoVR) => {
        if (dispoVR === true && vrAnnule === false && mountRef.current) {
          btnVR = VRButton.createButton(renderer);
          btnVR.style.bottom = "14px";
          btnVR.style.zIndex = "6";
          mountRef.current.appendChild(btnVR);
        }
      }).catch(() => {});
    }

    // Boucle de rendu. setAnimationLoop remplace requestAnimationFrame : c est la seule
    // boucle que le casque sait piloter, il impose sa cadence (72 images/s sur Quest 2).
    const animate = (tAnim) => {
      if (renderer.xr.isPresenting === true) {
        majVR(tAnim || 0);
      } else {
        controls.update();
        // Le terrain est un plan opaque : des que la camera passe dessous il bouche tout.
        // On l efface alors, sinon liberer l angle ne donnerait qu un ecran noir.
        ground.visible = camera.position.y > 0.02;
        const azimB = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
        aiguilleBoussole.style.transform = "rotate(" + (azimB * 180 / Math.PI) + "deg)";
      }
      if (pluiePts) {
        if (pluieToitMats === null) {
          pluieToitMats = [];
          const dejaVu = new Set();
          scene.traverse((o) => {
            if (o.isMesh && o.material && o.material.userData && o.material.userData.estCouverture === true) {
              if (dejaVu.has(o.material.uuid) === false) {
                dejaVu.add(o.material.uuid);
                pluieToitMats.push({ mat: o.material, base: o.material.color.clone() });
              }
            }
          });
          t0Pluie = performance.now();
        }
        const tHum = Math.max(0, Math.min(1, (performance.now() - t0Pluie - 10000) / 4000));
        pluieToitMats.forEach((eT) => { eT.mat.color.copy(eT.base).multiplyScalar(1 - 0.45 * tHum); });
        const arrP = pluiePts.geometry.attributes.position;
        for (let iG = 0; iG < arrP.count; iG++) {
          let yP = arrP.getY(iG) - 0.35;
          if (yP < 0) yP = 30;
          arrP.setY(iG, yP);
        }
        arrP.needsUpdate = true;
      }
      renderer.render(scene, camera);
    };
    renderer.setAnimationLoop(animate);

    // Gestion du resize
    const handleResize = () => {
      if (!mountRef.current) return;
      const newW = mountRef.current.clientWidth;
      const newH = mountRef.current.clientHeight;
      camera.aspect = newW / newH;
      camera.updateProjectionMatrix();
      renderer.setSize(newW, newH);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      camStateRef.current = { key: geoKey, pos: camera.position.clone(), target: controls.target.clone() };
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("dblclick", handleDblClick);
      controls.dispose();
      renderer.setAnimationLoop(null);
      vrAnnule = true;
      if (btnVR) btnVR.remove();
      renderer.dispose();
      hudBoussole.remove();
      if (mountRef.current && renderer.domElement.parentNode === mountRef.current)
        mountRef.current.removeChild(renderer.domElement);
    };
  }, [params.longueur, params.largeur, params.hauteur, params.pente, params.type_projet, params.couverture, params.mode3D, params.fond3D, params.vue3D, params.sectionMode, params.sk, params.dS, JSON.stringify(params.ouvrages || null)]);

  return <div ref={mountRef} style={{ width: "100%", height: "100%", borderRadius: 6 }} />;
}

const QUESTIONS = {
type: {
label: "Type de structure",
options: [
{ val: "fermette", label: "Fermette industrielle", icon: "factory" },
{ val: "traditionnelle", label: "Charpente traditionnelle", icon: "tree-log" },
{ val: "monopente", label: "Monopente", icon: "ruler" },
{ val: "carport", label: "Carport (abri voiture)", icon: "ruler" },
{ val: "hangar", label: "Hangar / Batiment agricole", icon: "factory" },
{ val: "appentis", label: "Appentis (accole a un mur)", icon: "home" },
{ val: "4_pans", label: "Toit 4 pans (croupe)", icon: "home" },
{ val: "terrasse", label: "Terrasse bois", icon: "ruler" },
{ val: "etage", label: "Etage sur solivage (plancher)", icon: "home" },
{ val: "balcon", label: "Balcon bois (porte-a-faux)", icon: "home" },
{ val: "garde_corps", label: "Garde-corps bois", icon: "ruler" },
],
},
couverture: {
label: "Type de couverture",
options: [
{ val: "tuile_terre", label: "Tuile terre cuite", icon: "circle-brown" },
{ val: "tuile_beton", label: "Tuile béton", icon: "square" },
{ val: "ardoise", label: "Ardoise naturelle", icon: "square" },
{ val: "bac_acier", label: "Bac acier", icon: "ruler" },
],
},
essence: {
label: "Essence du bois",
options: [
{ val: "sapin", label: "Sapin / Épicéa", icon: "tree-conifer" },
{ val: "pin", label: "Pin Maritime", icon: "tree-leaf" },
{ val: "douglas", label: "Douglas", icon: "tree-conifer" },
{ val: "chene", label: "Chene", icon: "tree-leaf" },
],
},
combles: {
label: "Utilisation des combles",
options: [
{ val: "perdus", label: "Combles perdus", icon: "box" },
{ val: "amenageables", label: "Amenageables", icon: "home" },
{ val: "amenages", label: "Amenages", icon: "sofa" },
],
},
};

// Mapping des identifiants vers des SVG (style line icons, stroke 2px)
function renderIcon(name, size = 20, color = cl("#f1f5f9", "#0f172a")) {
  const stroke = color;
  const sw = "2";
  const svgs = {
    "factory": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M2 20a2 2 0 002 2h16a2 2 0 002-2V8l-7 5V8l-7 5V4a2 2 0 00-2-2H4a2 2 0 00-2 2z"/></svg>,
    "sparkles": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z"/><path d="M5 18l.75 2.25L8 21l-2.25.75L5 24l-.75-2.25L2 21l2.25-.75L5 18z"/></svg>,
    "gear": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
    "circle-brown": <svg width={size} height={size} viewBox="0 0 24 24" fill="#b45309" stroke="#b45309" strokeWidth={sw}><circle cx="12" cy="12" r="9"/></svg>,
    "square": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>,
    "ruler": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M16 2l6 6L8 22l-6-6L16 2z"/><path d="M7.5 10.5l2 2"/><path d="M10.5 7.5l2 2"/><path d="M13.5 4.5l2 2"/></svg>,
    "tree-log": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="6" rx="9" ry="3"/><path d="M3 6v12c0 1.66 4.03 3 9 3s9-1.34 9-3V6"/><line x1="12" y1="9" x2="12" y2="9.01"/><line x1="9" y1="8.5" x2="9" y2="8.51"/><line x1="15" y1="8.5" x2="15" y2="8.51"/></svg>,
    "tree-conifer": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l4 6h-2l3 5h-2l3 5H6l3-5H7l3-5H8l4-6z"/><line x1="12" y1="18" x2="12" y2="22"/></svg>,
    "tree-leaf": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M12 22V12"/><path d="M12 12c-3 0-7-2-7-7 0 0 4-1 7 4 3-5 7-4 7-4 0 5-4 7-7 7z"/></svg>,
    "box": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>,
    "home": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
    "sofa": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M20 9V7a2 2 0 00-2-2H6a2 2 0 00-2 2v2"/><path d="M2 11v5a2 2 0 002 2h16a2 2 0 002-2v-5a2 2 0 00-4 0v3H6v-3a2 2 0 00-4 0z"/><line x1="6" y1="18" x2="6" y2="20"/><line x1="18" y1="18" x2="18" y2="20"/></svg>,
    "help-circle": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
    "paperclip": <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/></svg>,
  };
  return svgs[name] || null;
}

function QuestionsScreen({ detected, onValidate }) {
const [answers, setAnswers] = useState({});
const missing = Object.keys(QUESTIONS).filter(k => !detected[k]);
const allAnswered = missing.every(k => answers[k]);
return (
<div style={{ padding: 24, maxWidth: 600, margin: "0 auto" }}>
<div style={{ textAlign: "center", marginBottom: 28 }}>
<div style={{ marginBottom: 8, display: "flex", justifyContent: "center" }}>{renderIcon("help-circle", 40, "#f59e0b")}</div>
<div style={{ fontSize: 20, fontWeight: 700, color: cl("#f1f5f9", "#0f172a") }}>Quelques precisions</div>
<div style={{ color: cl("#8391a7", "#58687d"), fontSize: 14, marginTop: 4 }}>Pour un devis precis, quelques informations manquantes</div>
</div>
{missing.map(key => (
<div key={key} style={{ marginBottom: 20 }}>
<div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, marginBottom: 10, textTransform: "uppercase", letterSpacing: 1 }}>{QUESTIONS[key].label}</div>
<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
{QUESTIONS[key].options.map(opt => (
<button key={opt.val} onClick={() => setAnswers(prev => ({ ...prev, [key]: opt.val }))}
style={{
background: answers[key] === opt.val ? "#f59e0b18" : cl("#162032", "#ffffff"),
border: answers[key] === opt.val ? "1px solid #f59e0b" : cl("1px solid #263347", "1px solid #e2e8f0"),
borderRadius: 6, padding: "12px 10px", cursor: "pointer",
color: answers[key] === opt.val ? cl("#f59e0b", "#b45309") : cl("#f1f5f9", "#0f172a"),
textAlign: "left", display: "flex", alignItems: "center", gap: 8, fontSize: 14,
}}>
<span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 20, height: 20 }}>{renderIcon(opt.icon, 18, cl("#f1f5f9", "#0f172a"))}</span>{opt.label}
</button>
))}
</div>
</div>
))}
<button onClick={() => onValidate({ ...detected, ...answers })} disabled={!allAnswered}
style={{
width: "100%", padding: 14, borderRadius: 6, border: "none",
background: allAnswered ? "#f59e0b" : "#334155",
color: allAnswered ? "#000" : cl("#8391a7", "#58687d"),
fontWeight: 700, fontSize: 15, cursor: allAnswered ? "pointer" : "not-allowed", marginTop: 8,
}}>
Générer le devis
</button>
</div>
);
}

function FeuilleCalcTable({ devisData, zoneData }) {
const largeur = devisData.largeur || 6;
const sk = zoneData ? (zoneData.skAltitude != null ? zoneData.skAltitude : zoneData.sk) : 0.65;
const qb = zoneData ? zoneData.qb : 0.39;
const ag = zoneData ? zoneData.ag : 0.07;
const q_neige = sk * 0.8;
const q_vent = qb * 1.5 * 0.8;
const q_totale = q_neige + q_vent * 0.6 + 0.35 + 0.15;
const portee = largeur / 2;
const moment = (q_totale * portee * portee) / 8;
const section_requise = Math.sqrt((moment * 1000000 * 6) / 24) / 10;
const section_choisie = Math.ceil(section_requise / 25) * 25;
const rows = [
{ cat: "Charges permanentes", item: "Couverture", val: "0.35 kN/m2", ok: true },
{ cat: "Charges permanentes", item: "Charpente propre", val: "0.15 kN/m2", ok: true },
{ cat: "Charges climatiques", item: "Neige sk", val: sk.toFixed(2) + " kN/m2", ok: true },
{ cat: "Charges climatiques", item: "Neige appliquee", val: q_neige.toFixed(2) + " kN/m2", ok: true },
{ cat: "Charges climatiques", item: "Vent qb", val: qb.toFixed(2) + " kN/m2", ok: true },
{ cat: "Charges climatiques", item: "Vent applique", val: q_vent.toFixed(2) + " kN/m2", ok: true },
{ cat: "Combinaisons ELU", item: "Charge totale", val: q_totale.toFixed(2) + " kN/m2", ok: true },
{ cat: "Verification EC5", item: "Portee de calcul", val: portee.toFixed(2) + " m", ok: true },
{ cat: "Verification EC5", item: "Moment flechissant", val: moment.toFixed(2) + " kN.m", ok: true },
{ cat: "Verification EC5", item: "Section requise", val: section_requise.toFixed(0) + " mm", ok: true },
{ cat: "Verification EC5", item: "Section choisie", val: section_choisie + "x" + section_choisie + " mm", ok: section_choisie >= section_requise },
{ cat: "Sismique", item: "Acceleration ag", val: ag + " g", ok: ag < 0.15 },
{ cat: "Assemblages", item: "Connecteurs", val: "Simpson Strong-Tie", ok: true },
{ cat: "Assemblages", item: "Visserie inox A4", val: "8x120 mm / 300 mm", ok: true },
];
let lastCat = "";
return (
<div style={{ fontFamily: "monospace", fontSize: 13 }}>
<div style={{ marginBottom: 16, padding: 12, background: "#f59e0b18", borderRadius: 6, border: "1px solid #f59e0b" }}>
<span style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 700 }}>Note : </span>
<span style={{ color: cl("#8391a7", "#58687d") }}>Calculs preliminaires EN 1990/1991/1995. A valider par un bureau d etudes.</span>
</div>
<table style={{ width: "100%", borderCollapse: "collapse" }}>
<thead>
<tr style={{ background: cl("#334155", "#f1f5f9") }}>
{["Categorie", "Parametre", "Valeur", "Statut"].map(h => (
<th key={h} style={{ padding: "8px 12px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 11, textTransform: "uppercase" }}>{h}</th>
))}
</tr>
</thead>
<tbody>
{rows.map((r, i) => {
const showCat = r.cat !== lastCat;
lastCat = r.cat;
return (
<tr key={i} style={{ borderBottom: cl("1px solid #1e293b", "1px solid #e2e8f0"), background: i % 2 === 0 ? "transparent" : cl("#0f172a", "#f8fafc") }}>
<td style={{ padding: "7px 12px", color: showCat ? cl("#60a5fa", "#2563eb") : "transparent", fontSize: 12, fontWeight: 600 }}>{r.cat}</td>
<td style={{ padding: "7px 12px", color: cl("#f1f5f9", "#0f172a") }}>{r.item}</td>
<td style={{ padding: "7px 12px", color: cl("#f59e0b", "#b45309") }}>{r.val}</td>
<td style={{ padding: "7px 12px", color: r.ok ? cl("#10b981", "#047857") : "#ef4444", fontSize: 16 }}>{r.ok ? "OK" : "!!"}</td>
</tr>
);
})}
</tbody>
</table>
<div style={{ marginTop: 16, padding: 12, background: cl("#162032", "#ffffff"), borderRadius: 6, border: "1px solid #10b981" }}>
<span style={{ color: cl("#10b981", "#047857"), fontWeight: 700 }}>Conclusion : </span>
<span style={{ color: cl("#f1f5f9", "#0f172a") }}>Section {section_choisie}x{section_choisie} mm en C24 - espacement fermes 2.0 m.</span>
</div>
</div>
);
}

function Badge({ children, color }) {
return (
<span style={{ background: color + "22", color: color, border: "1px solid " + color + "44", borderRadius: 4, padding: "2px 8px", fontSize: 12, fontWeight: 600 }}>
{children}
</span>
);
}

// ====== Détection intelligente du type de materiau ======
const MATERIAL_TYPES = {
  bois_structure: {
    label: "Bois structure",
    color: cl("#94a3b8", "#58687d"),
    keywords: ["panne", "chevron", "sabliere", "poteau", "ferme", "arbalétrier", "lambourde", "solive", "poutre", "muraille", "entrait", "blochet", "jambette", "contrefiche", "echantignole"],
    showDimensions: true,
    suggestedUnits: ["ml", "m3", "u"],
    defaultUnit: "ml",
    placeholder: "Ex: 75x175 mm"
  },
  bois_ossature: {
    label: "Bois ossature",
    color: cl("#94a3b8", "#58687d"),
    keywords: ["ossature", "montant", "traverse", "osb", "lamellé-collé", "lamellecolle", "kvh", "bois lamelle", "agglomere", "contreplaque"],
    showDimensions: true,
    suggestedUnits: ["ml", "m2", "u"],
    defaultUnit: "ml",
    placeholder: "Ex: 45x95 mm"
  },
  couverture: {
    label: "Couverture",
    color: cl("#60a5fa", "#2563eb"),
    keywords: ["tuile", "ardoise", "volige", "liteau", "fait", "ecran sous-toiture", "ecran sous toiture", "membrane", "bac acier", "shingle", "zinc", "cuivre", "noue", "rive", "gouttiere", "descente"],
    showDimensions: false,
    suggestedUnits: ["m2", "u", "ml"],
    defaultUnit: "m2",
    placeholder: ""
  },
  visserie: {
    label: "Visserie / fixations",
    color: cl("#fbbf24", "#b45309"),
    keywords: ["vis", "clou", "boulon", "ecrou", "rondelle", "equerre", "sabot", "etrier", "tirefond", "agrafe", "cheville", "scellement", "broche", "pointe"],
    showDimensions: true,
    suggestedUnits: ["u", "kg", "forfait"],
    defaultUnit: "u",
    placeholder: "Ex: 5x80 mm"
  },
  outillage: {
    label: "Outillage",
    color: cl("#fb923c", "#c2410c"),
    keywords: ["marteau", "scie", "perceuse", "visseuse", "niveau", "metre", "decametre", "rabot", "ciseau", "burin", "pied de biche", "echelle", "echafaudage", "tronconneuse", "ponceuse", "meuleuse", "cordeau", "outils"],
    showDimensions: false,
    suggestedUnits: ["u", "forfait"],
    defaultUnit: "u",
    placeholder: ""
  },
  isolation: {
    label: "Isolation",
    color: cl("#10b981", "#047857"),
    keywords: ["laine", "isolant", "ouate", "polystyrene", "panneau isolant", "chanvre", "lin", "fibre de bois", "fibralith", "knauf", "rockwool", "isover", "soufflage"],
    showDimensions: true,
    suggestedUnits: ["m2", "m3", "u"],
    defaultUnit: "m2",
    placeholder: "Ex: 200mm ep, R=5"
  },
  quincaillerie: {
    label: "Quincaillerie",
    color: cl("#94a3b8", "#58687d"),
    keywords: ["charniere", "gond", "poignee", "serrure", "verrou", "cremone", "fermeture", "loquet", "espagnolette"],
    showDimensions: false,
    suggestedUnits: ["u", "forfait"],
    defaultUnit: "u",
    placeholder: ""
  },
  epi: {
    label: "EPI / Sécurité",
    color: "#ef4444",
    keywords: ["casque", "harnais", "gants", "chaussures securite", "lunettes", "masque", "protection", "antichute", "longe", "baudrier", "epi"],
    showDimensions: false,
    suggestedUnits: ["u", "forfait"],
    defaultUnit: "u",
    placeholder: ""
  },
  autre: {
    label: "Autre",
    color: cl("#8391a7", "#58687d"),
    keywords: [],
    showDimensions: true,
    suggestedUnits: ["u", "ml", "m2", "m3", "kg", "h", "forfait"],
    defaultUnit: "u",
    placeholder: ""
  }
};

function detectMateriauType(designation) {
  if (!designation || designation.trim().length < 2) return "autre";
  const text = designation.toLowerCase().trim();
  let bestMatch = { type: "autre", score: 0 };
  for (const [type, config] of Object.entries(MATERIAL_TYPES)) {
    if (type === "autre") continue;
    let score = 0;
    for (const keyword of config.keywords) {
      if (text.includes(keyword)) {
        score += keyword.length > 4 ? 2 : 1;
      }
    }
    if (score > bestMatch.score) {
      bestMatch = { type, score };
    }
  }
  return bestMatch.type;
}

// Mapping : type détecté -> categorie sauvegardee en BDD
function typeToCategorie(type) {
  const mapping = {
    bois_structure: "Charpente",
    bois_ossature: "Charpente",
    couverture: "Couverture",
    isolation: "Isolation",
    visserie: "Quincaillerie",
    quincaillerie: "Quincaillerie",
    outillage: "Outillage",
    epi: "Outillage",
    autre: "Autre"
  };
  return mapping[type] || "Autre";
}

// Mapping inverse : categorie BDD -> type (pour le mode edition)
function categorieToType(categorie) {
  const reverseMap = {
    "Charpente": "bois_structure",
    "Bardage": "bois_ossature",
    "Couverture": "couverture",
    "Isolation": "isolation",
    "Quincaillerie": "quincaillerie",
    "Outillage": "outillage"
  };
  return reverseMap[categorie] || null;
}
// ====================================================

function DeviaMain() {
  const { user } = useAuth();
  const { license } = useLicense();

const [activeTab, setActiveTab] = useState("devis");
const [prompt, setPrompt] = useState("");
const [formType, setFormType] = useState("");
const [formCouverture, setFormCouverture] = useState("");
const [formEssence, setFormEssence] = useState("");
const [formFinition, setFormFinition] = useState(""); // rabote / brut / traite (apparait si essence choisie)
const [formCombles, setFormCombles] = useState("");
const [formMurs, setFormMurs] = useState(""); // "" = beton existant (defaut) / "ossature_bois"
const [formFinitionMur, setFormFinitionMur] = useState(""); // aspect de la maconnerie (voir FINITIONS_MUR)
const [formPignon, setFormPignon] = useState("plein"); // plein | egout | aucun
const [formCarportPans, setFormCarportPans] = useState("1"); // carport : 1 pan (defaut historique) | 2 | 4
const [formCarportFaitage, setFormCarportFaitage] = useState("33"); // carport 2 pans : position du faitage en pour cent de la largeur
const [formCarportCroupe, setFormCarportCroupe] = useState("100"); // carport 4 pans : croupe avant en pour cent de la croupe standard
const [formHauteurRef, setFormHauteurRef] = useState("sabliere"); // la hauteur saisie se lit a la sabliere ou au faitage
const [formDebordCotes, setFormDebordCotes] = useState("1111"); // depasse de toiture : avant / arriere / gauche / droite
const [formZoneNeige, setFormZoneNeige] = useState(""); // "" = selon la commune, sinon A1..E imposee a la main
const [formZoneVent, setFormZoneVent] = useState(""); // "" = selon la commune, sinon 1..4 imposee a la main
const [sismiqueOfficiel, setSismiqueOfficiel] = useState(""); // zone sismique renvoyee par Georisques
const [argilesNiveau, setArgilesNiveau] = useState("");   // retrait-gonflement des argiles (Georisques)
const [radonClasse, setRadonClasse] = useState("");       // potentiel radon communal (Georisques)
const [formAppuis, setFormAppuis] = useState("poteaux");
// La terrasse partage le parametre "appuis" avec l etage, mais pas ses valeurs :
// un etat separe evite qu un select se retrouve sur une option qui n existe pas chez lui.
const [formTerrasseAppui, setFormTerrasseAppui] = useState("ossature");
// ===== ANALYSE DE TERRAIN =====
const [formTerrainOuvert, setFormTerrainOuvert] = useState(false);
const [formSiteExpo, setFormSiteExpo] = useState("normal");
const [formSurfaceDispo, setFormSurfaceDispo] = useState("");
const [formNotesTerrain, setFormNotesTerrain] = useState("");
const [formOrientation, setFormOrientation] = useState("");
const [formRemede, setFormRemede] = useState(""); // plancher trop porteur : "" / "porteuse" / "dense" // plancher : "poteaux" (autoporte) / "murs" (sur murs porteurs)
const [formSolaire, setFormSolaire] = useState(""); // "" = aucun / "3" / "6" / "9" (kWc)
const [formLongueur, setFormLongueur] = useState("");
const [formLargeur, setFormLargeur] = useState("");
const [formHauteur, setFormHauteur] = useState("");
const [formPente, setFormPente] = useState("");
const [formGroupe, setFormGroupe] = useState(""); // id du groupe choisi pour ce devis ("" = aucun)
const [formSousType, setFormSousType] = useState(""); // type de l'ouvrage en cours (mode Structure personnalisee)
const [formStructures, setFormStructures] = useState([]); // liste des ouvrages ajoutes (mode custom)
const [formCustomError, setFormCustomError] = useState(""); // erreur de coherence multi-ouvrages
const [formPenteUnite, setFormPenteUnite] = useState("deg"); // "deg" ou "pourcent" - formPente reste TOUJOURS en degres
const [formDebord, setFormDebord] = useState(""); // depasse de toiture en cm (vide = 0)
const [formDelardement, setFormDelardement] = useState("15"); // delardement des pannes en mm
const [formDebordPanne, setFormDebordPanne] = useState("60"); // queue de panne au pignon, en cm
const [nomProjet, setNomProjet] = useState("");
const [is3DFullscreen, setIs3DFullscreen] = useState(false);
const viewer3DContainerRef = useRef(null);
useEffect(() => {
  const onFsChange = () => setIs3DFullscreen(!!document.fullscreenElement);
  document.addEventListener("fullscreenchange", onFsChange);
  document.addEventListener("webkitfullscreenchange", onFsChange);
  return () => {
    document.removeEventListener("fullscreenchange", onFsChange);
    document.removeEventListener("webkitfullscreenchange", onFsChange);
  };
}, []);
const toggle3DFullscreen = () => {
  const el = viewer3DContainerRef.current;
  if (!el) return;
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  } else {
    (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
  }
};
const [commune, setCommune] = useState("");
  const [typeTravaux, setTypeTravaux] = useState("neuf");
  const [addressData, setAddressData] = useState(null); // lat/lng/nom officiel pour modif #6
  const [searchProjects, setSearchProjects] = useState("");
  const [groupes, setGroupes] = useState([]);
  const [selectedGroupe, setSelectedGroupe] = useState("all"); // "all" ou un UUID de groupe
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupError, setGroupError] = useState(null);
  const [editingGroupId, setEditingGroupId] = useState(null); // null = creation, sinon UUID
  const [openMenuGroupId, setOpenMenuGroupId] = useState(null); // pour le menu '...'
  const [deleteConfirmGroup, setDeleteConfirmGroup] = useState(null); // objet groupe ou null
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [openProjectGroupDropdown, setOpenProjectGroupDropdown] = useState(null); // id du projet dont le dropdown est ouvert
  const [hoverProject, setHoverProject] = useState(null); // { projet, y } pour le tooltip resume au survol
  const hoverTimerRef = useRef(null); // delai d'apparition du tooltip
  const [pendingAssignProjectId, setPendingAssignProjectId] = useState(null); // si on créé un groupe depuis une card, on assigne apres
  const [openProjectMenuId, setOpenProjectMenuId] = useState(null);
  const [renameProjectModal, setRenameProjectModal] = useState(null);
  const [renameProjectName, setRenameProjectName] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [renameError, setRenameError] = useState(null);
  const [showInfosEntreprise, setShowInfosEntreprise] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(null);
  // Formule de la licence : la case du suivi personnalise ne s affiche qu en formule
  // personnalisee. Colonne absente ou lecture impossible : la case reste cachee.
  const [formuleLicence, setFormuleLicence] = useState(null);
  const [avatarHover, setAvatarHover] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarFileInputRef = useRef(null);
  const [usageLogs, setUsageLogs] = useState([]);

  // Relecture de l historique de consommation. Depuis le 30/10 les lignes viennent de la
  // passerelle : elle en ecrit une par appel IA, avec les jetons que renvoie Anthropic.
  // Le compteur du tableau de bord devient donc le vrai, et il compte aussi les analyses
  // qui echouent en route - elles coutent de l argent sans rien produire.
  const rechargerUsageLogs = async () => {
    try {
      const { data: infos } = await supabase.auth.getUser();
      const idCompte = (infos && infos.user && infos.user.id) || "";
      if (idCompte === "") return;
      const { data } = await supabase
        .from("usage_logs")
        .select("*")
        .eq("user_id", idCompte)
        .order("created_at", { ascending: false });
      if (data) setUsageLogs(data);
    } catch (eRelecture) {
      console.error("Erreur rechargerUsageLogs:", eRelecture);
    }
  };
  const [themeMode, setThemeMode] = useState(() => {
    try {
      return localStorage.getItem("devia_theme") || "light";
    } catch (e) {
      return "light";
    }
  });

  // Persistance du theme
  useEffect(() => {
    try {
      localStorage.setItem("devia_theme", themeMode);
    } catch (e) {}
  }, [themeMode]);

  // Styles dynamiques selon le theme
  const t = themes[themeMode] || themes.dark;
  MODE_CLAIR = themeMode === "light";
  const cardStyle = {
    background: t.cardBg,
    border: "1px solid " + t.cardBorder,
    borderRadius: 10,
    padding: 24,
    marginBottom: 16,
    boxShadow: t.cardShadow
  };
  const inputStyle = {
    width: "100%",
    background: t.inputBg,
    border: "1px solid " + t.inputBorder,
    borderRadius: 6,
    padding: "11px 14px",
    color: t.textPrimary,
    fontSize: 14,
    outline: "none",
    boxSizing: "border-box",
    fontFamily: "inherit",
    transition: "border-color 0.15s, background 0.15s"
  };
  const btnPrimary = {
    background: t.btnPrimBg,
    color: t.btnPrimText,
    border: "1px solid " + t.btnPrimBg,
    borderRadius: 6,
    padding: "10px 20px",
    cursor: "pointer",
    fontSize: 14,
    fontWeight: 600,
    letterSpacing: "0.01em",
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.2)",
    transition: "background 0.15s, box-shadow 0.15s"
  };
  const btnSecondary = {
    background: t.btnSecBg,
    color: t.textPrimary,
    border: "1px solid " + t.btnSecBorder,
    borderRadius: 6,
    padding: "10px 20px",
    cursor: "pointer",
    fontSize: 14,
    fontWeight: 500,
    letterSpacing: "0.01em",
    transition: "background 0.15s, border-color 0.15s"
  };
  const [extractingAddress, setExtractingAddress] = useState(false); // indicateur visuel
  const [communeSuggestions, setCommuneSuggestions] = useState([]); // liste de communes homonymes a proposer
  const [communeChoisie, setCommuneChoisie] = useState(false); // true quand l'user a clique une suggestion (evite re-recherche)
  const [rechercheAdresse, setRechercheAdresse] = useState(false); // true = saisie en cours, on ne reproche rien a l utilisateur
const [geocodagePanne, setGeocodagePanne] = useState(false);      // true = aucun service d adresse ne repond
const [altitude, setAltitude] = useState("200");
const altitudeManuelle = useRef(false); // true = saisie par l'utilisateur (ne pas ecraser) / false = auto-remplie
const [files, setFiles] = useState([]);
const [analyseFichier, setAnalyseFichier] = useState(""); // "" | "encours" | "ok" | "erreur"
const [analyseErreur, setAnalyseErreur] = useState(""); // detail technique du dernier echec d'analyse
const [analyseResume, setAnalyseResume] = useState(""); // resume visible de la decomposition detectee
const [analyseEmpreinte, setAnalyseEmpreinte] = useState(""); // empreinte du dernier fichier analyse
const [analyseVerdict, setAnalyseVerdict] = useState(null); // verdict du verificateur deterministe
const [editionVolumes, setEditionVolumes] = useState(null); // copie editable de la decomposition
const [editeurOuvert, setEditeurOuvert] = useState(false); // pop-up decomposition manuelle
const [volumeSel, setVolumeSel] = useState(0); // volume selectionne dans le schema
const [modeToutEditer, setModeToutEditer] = useState(false); // onglet Tout editer
const analyseJRef = useRef(null); // dernier JSON d'analyse (pour sauvegarder les corrections)
const [verrouActif, setVerrouActif] = useState(false); // dossier fige par les corrections utilisateur
const [lectureAncienne, setLectureAncienne] = useState(null); // lecture memorisee avant une relecture
const [lectureCandidate, setLectureCandidate] = useState(null); // nouvelle lecture proposee, en attente de ton choix
const analyseVersionRef = useRef(""); // version de prompt du dernier cache
const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [loadingProgress, setLoadingProgress] = useState(0);
const [result, setResult] = useState(null);
const [error, setError] = useState(null);
const [view3DParams, setView3DParams] = useState({ longueur: 8, largeur: 6, hauteur: 3, pente: 35 });
const [activeResultTab, setActiveResultTab] = useState("devis");
const [ouvrageActif, setOuvrageActif] = useState(-1); // -1 = tous les ouvrages (mode multi)
  const [mode3D, setMode3D] = useState("technique"); // "technique" | "realiste"
  const [fond3D, setFond3D] = useState("noir"); // noir | blanc | soleil | pluie | nuit
  const [vue3D, setVue3D] = useState("assemble"); // assemble | explose | sol
  const GRAPHES_DEFAUT = { devisJour: true, devisCumul: true, montants: true, tokens: true, co2: true, communes: true, types: true, couvertures: true };
  const [graphesActifs, setGraphesActifs] = useState(() => { try { const s = localStorage.getItem("devia_graphes_compte"); if (s) return { ...GRAPHES_DEFAUT, ...JSON.parse(s) }; } catch (e) {} return { ...GRAPHES_DEFAUT }; });
  const basculerGraphe = (id) => setGraphesActifs(prev => { const nx = { ...prev, [id]: prev[id] === true ? false : true }; try { localStorage.setItem("devia_graphes_compte", JSON.stringify(nx)); } catch (e) {} return nx; });
  const [metreData, setMetreData] = useState(null);
  const [metreBrut, setMetreBrut] = useState(null);
  const [sectionMode, setSectionMode] = useState("conseillee"); // "mini" | "conseillee"
const [showQuestions, setShowQuestions] = useState(false);
const [detectedParams, setDetectedParams] = useState({});
const [projects, setProjects] = useState([]);
  const [marchePrix, setMarchePrix] = useState([]);
  const [catalogueEntreprise, setCatalogueEntreprise] = useState([]);
  const [activeCatalogTab, setActiveCatalogTab] = useState("marche");
  const [loadingCatalogues, setLoadingCatalogues] = useState(false);
  const [showAddCatalogModal, setShowAddCatalogModal] = useState(false);
  // CLAVIER : Echap ferme la fenetre ouverte, comme un clic a cote (memes garde-fous :
  // rien ne se ferme pendant un enregistrement).
  useEffect(() => {
    const surEchap = (e) => {
      if ((e.key === "Escape") === false) return;
      const fonds = document.querySelectorAll('[data-echap="fermer"]');
      if (fonds.length > 0) fonds[fonds.length - 1].click();
    };
    window.addEventListener("keydown", surEchap);
    return () => window.removeEventListener("keydown", surEchap);
  }, []);
  const [catalogForm, setCatalogForm] = useState({
    categorie: "Charpente",
    categorieAutre: "",
    designation: "",
    dimensions: "",
    unite: "ml",
    prix_ht: "",
    notes: "",
  });
  const [detectedType, setDetectedType] = useState("autre");
  const [typeOverride, setTypeOverride] = useState(null);
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [catalogFormError, setCatalogFormError] = useState(null);
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [editingCatalogId, setEditingCatalogId] = useState(null);
  const [catalogChoice, setCatalogChoice] = useState("marche");
  const [completeWithMarket, setCompleteWithMarket] = useState(true);

  // Charge les projets de l'utilisateur depuis Supabase au demarrage
  useEffect(() => {
    const loadProjects = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data, error } = await supabase
          .from("projects")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });
        if (error) {
          console.error("Erreur chargement projets:", error);
          return;
        }
        if (data) {
          const formatted = data.map(p => ({
            id: p.id,
            nom: p.nom,
            commune: p.commune || "",
            date: p.created_at ? p.created_at.split("T")[0] : "",
            ttc: p.total_ttc || 0,
            dims: (p.longueur || "?") + "x" + (p.largeur || "?") + "m",
            devis_data: p.devis_data,
            zone_data: p.zone_data,
            groupe_id: p.groupe_id || null,
            tokens_in: p.tokens_in || 0,
            tokens_out: p.tokens_out || 0,
            created_at: p.created_at,
          }));
          setProjects(formatted);
        }
      } catch (e) {
        console.error("Erreur loadProjects:", e);
      }
    };
    loadProjects();

    // Chargement des groupes
    const loadGroupes = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data, error } = await supabase
          .from("groupes_projets")
          .select("*")
          .eq("user_id", user.id)
          .order("nom", { ascending: true });
        if (error) {
          console.error("Erreur chargement groupes:", error);
          return;
        }
        if (data) setGroupes(data);
      } catch (e) {
        console.error("Erreur loadGroupes:", e);
      }
    };
    loadGroupes();

    // Chargement de l'historique de consommation
    const loadUsageLogs = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data, error } = await supabase
          .from("usage_logs")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });
        if (error) {
          console.error("Erreur chargement usage_logs:", error);
          return;
        }
        if (data) setUsageLogs(data);
      } catch (e) {
        console.error("Erreur loadUsageLogs:", e);
      }
    };
    loadUsageLogs();

    // Chargement du profil (avatar)
    const loadProfile = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data, error } = await supabase
          .from("profiles")
          .select("avatar_url")
          .eq("user_id", user.id)
          .maybeSingle();
        if (error) {
          console.error("Erreur chargement profile:", error);
          return;
        }
        if (data && data.avatar_url) setAvatarUrl(data.avatar_url);
      } catch (e) {
        console.error("Erreur loadProfile:", e);
      }
    };
    loadProfile();

    const loadFormule = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user === null) return;
        const { data, error } = await supabase
          .from("licenses")
          .select("formule")
          .eq("user_id", user.id)
          .maybeSingle();
        if (error || data === null) return;
        setFormuleLicence(data.formule || null);
      } catch (e) {
        console.warn("[DEVIA] formule de licence illisible", e);
      }
    };
    loadFormule();
  }, []);

  // Ferme le menu '...' au clic externe
  useEffect(() => {
    if (!openMenuGroupId) return;
    const handleClickOutside = () => setOpenMenuGroupId(null);
    const timer = setTimeout(() => {
      document.addEventListener("click", handleClickOutside);
    }, 50);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", handleClickOutside);
    };
  }, [openMenuGroupId]);

  // Ferme le dropdown 'groupe du projet' au clic externe
  useEffect(() => {
    if (!openProjectGroupDropdown) return;
    const handleClickOutside = () => setOpenProjectGroupDropdown(null);
    const timer = setTimeout(() => {
      document.addEventListener("click", handleClickOutside);
    }, 50);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", handleClickOutside);
    };
  }, [openProjectGroupDropdown]);

  // Ferme le menu '...' projet au clic externe
  useEffect(() => {
    if (!openProjectMenuId) return;
    const handleClickOutside = () => setOpenProjectMenuId(null);
    const timer = setTimeout(() => {
      document.addEventListener("click", handleClickOutside);
    }, 50);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", handleClickOutside);
    };
  }, [openProjectMenuId]);

  // Charge les 2 catalogues depuis Supabase
  useEffect(() => {
    const loadCatalogues = async () => {
      setLoadingCatalogues(true);
      try {
        // Catalogue marché DEVIA (lecture seule, accessible à tous)
        const { data: marcheData, error: marcheError } = await supabase
          .from("marche_prix")
          .select("*")
          .eq("actif", true)
          .order("categorie")
          .order("designation");
        if (marcheError) {
          console.error("Erreur chargement marche_prix:", marcheError);
        } else if (marcheData) {
          setMarchePrix(marcheData);
        }

        // Catalogue entreprise (perso a l'utilisateur)
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: persoData, error: persoError } = await supabase
            .from("catalogue_entreprise")
            .select("*")
            .eq("user_id", user.id)
            .eq("actif", true)
            .order("categorie")
            .order("designation");
          if (persoError) {
            console.error("Erreur chargement catalogue_entreprise:", persoError);
          } else if (persoData) {
            setCatalogueEntreprise(persoData);
          }
        }
      } catch (e) {
        console.error("Erreur loadCatalogues:", e);
      } finally {
        setLoadingCatalogues(false);
      }
    };
    loadCatalogues();
  }, []);

const [params, setParams] = useState({
entreprise: "", siret: "", adresse: "",
tauxHoraire: 55, tva: 20, marge: 25,
mentions: "Devis valable 30 jours.",
});
const [paramsLoaded, setParamsLoaded] = useState(false);
const [paramsSaving, setParamsSaving] = useState(false);
const [paramsSavedAt, setParamsSavedAt] = useState(null);
const paramsSaveTimerRef = useRef(null);
const fileInputRef = useRef(null);

  // Lit un File en base64 (sans le prefixe data:)
  const fileToBase64 = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = () => rej(new Error("Lecture fichier impossible"));
    r.readAsDataURL(file);
  });

  // Construit les blocs multimodaux Anthropic pour une liste de File.
  // Fichier lourd (plus de 3 Mo) : upload Supabase Storage + URL signee,
  // pour rester sous la limite serveur de 4,5 Mo (sinon HTTP 413).
  const SEUIL_FICHIER_LOURD = 3 * 1024 * 1024;
  const uploadFichierLourd = async (f) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user === null || user === undefined) throw new Error("Fichier de plus de 3 Mo : connexion requise (stockage securise du plan)");
    const ext = ((f.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin").slice(0, 8);
    const chemin = user.id + "/plan_" + Date.now() + "_" + Math.floor(Math.random() * 100000) + "." + ext;
    const { error: upErr } = await supabase.storage.from("plans").upload(chemin, f, { cacheControl: "0" });
    if (upErr) throw new Error("Upload du plan impossible : " + (upErr.message || "erreur stockage") + " - le bucket prive plans existe-t-il ?");
    const { data: signed, error: signErr } = await supabase.storage.from("plans").createSignedUrl(chemin, 600);
    if (signErr) throw new Error("URL signee impossible : " + (signErr.message || "erreur stockage"));
    const urlOk = signed && typeof signed.signedUrl === "string";
    if (urlOk === false) throw new Error("URL signee impossible : reponse stockage vide");
    return signed.signedUrl;
  };
  // Rend des pages du PDF en images JPEG (base64) pretes pour l analyse.
  // nums vide = toutes les pages. largeurMax en pixels sur le grand cote.
  const [analyseHauteursDeduites, setAnalyseHauteursDeduites] = useState([]);
  const [analyseManqueBas, setAnalyseManqueBas] = useState(false);
  const rendrePagesImages = async (buf, nums, largeurMax, qualite) => {
    const doc = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
    const total = doc.numPages;
    let liste = (Array.isArray(nums) && nums.length > 0) ? nums.slice() : [];
    if (liste.length === 0) { for (let i = 1; i <= total; i++) { liste.push(i); } }
    liste = liste.filter(n => n >= 1 && n <= total).slice(0, 20);
    const out = [];
    for (const n of liste) {
      const page = await doc.getPage(n);
      const v1 = page.getViewport({ scale: 1 });
      const grand = Math.max(v1.width, v1.height);
      const sc = Math.min(4, Math.max(0.5, largeurMax / grand));
      const vp = page.getViewport({ scale: sc });
      const cv = document.createElement("canvas");
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const durl = cv.toDataURL("image/jpeg", qualite);
      out.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: durl.slice(durl.indexOf(",") + 1) } });
      cv.width = 0; cv.height = 0;
    }
    try { await doc.destroy(); } catch (eD) {}
    return out;
  };
  const buildFileBlocks = async (fileList) => {
    const blocks = [];
    for (const f of fileList) {
      const estPdf = f.type === "application/pdf";
      const estImage = f.type.startsWith("image/");
      if (estPdf === false && estImage === false) continue;
      if (f.size > SEUIL_FICHIER_LOURD) {
        const url = await uploadFichierLourd(f);
        console.log("[DEVIA] Fichier lourd envoye par URL signee : " + f.name + " (" + Math.round(f.size / 1048576 * 10) / 10 + " Mo)");
        if (estPdf) blocks.push({ type: "document", source: { type: "url", url: url } });
        else blocks.push({ type: "image", source: { type: "url", url: url } });
      } else {
        const b64 = await fileToBase64(f);
        if (estPdf) blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } });
        else blocks.push({ type: "image", source: { type: "base64", media_type: f.type, data: b64 } });
      }
    }
    return blocks;
  };

  // VERIFICATEUR DETERMINISTE : rejoue le placement en 2D et controle la coherence.
  // Code pur, zero IA, zero cout. Toute lecture est jugee par lui avant d'etre crue.
  const verifierDecomposition = (vols) => {
    const erreurs = [];
    const rects = [];
    const TYPESV = ["traditionnelle", "fermette", "monopente", "carport", "hangar", "appentis", "4_pans", "terrasse", "etage", "balcon", "garde_corps", "sas"];
    vols.forEach((v, i) => {
      const n = "V" + (i + 1);
      if (TYPESV.includes(v.type) === false) erreurs.push(n + " : type inconnu (" + v.type + ")");
      if ((v.longueur > 0.2 && v.longueur < 60) === false) erreurs.push(n + " : longueur invalide ou illisible");
      if ((v.largeur > 0.2 && v.largeur < 60) === false) erreurs.push(n + " : largeur invalide ou illisible");
      if (v.hauteur === undefined || v.hauteur === null) erreurs.push(n + " : hauteur manquante (cote non lue sur les coupes)");
    });
    const demi = (v, q) => q % 2 === 1 ? { hx: (v.largeur || 6) / 2, hz: (v.longueur || 8) / 2 } : { hx: (v.longueur || 8) / 2, hz: (v.largeur || 6) / 2 };
    vols.forEach((v, i) => { if (v.pos === undefined) rects[i] = { x: 0, z: 0, q: v.faitageCardinal === "nord_sud" ? 1 : 0 }; });
    let garde = 0;
    let resteAPlacer = true;
    while (resteAPlacer && garde < 12) {
      garde += 1;
      resteAPlacer = false;
      vols.forEach((v, i) => {
        if (rects[i] === undefined && v.pos) {
          const iRef = (v.pos.contre || 1) - 1;
          const R = rects[iRef];
          if (R === undefined || iRef === i) { resteAPlacer = true; return; }
          const vRef = vols[iRef];
          const q = v.faitageCardinal === "nord_sud" ? 1 : (v.faitageCardinal === "est_ouest" ? 0 : ((v.pos.faitage === "perpendiculaire") ? (R.q + 1) % 4 : R.q));
          const dR = demi(vRef, R.q);
          const dA = demi(v, q);
          const dec = v.pos.decalage || 0;
          let x = R.x, z = R.z;
          const fc = v.pos.facade;
          if (fc) {
            if (fc === "est") x = R.x + dR.hx + dA.hx + 0.2;
            else if (fc === "ouest") x = R.x - dR.hx - dA.hx - 0.2;
            else if (fc === "sud") z = R.z + dR.hz + dA.hz + 0.2;
            else z = R.z - dR.hz - dA.hz - 0.2;
            const al = v.pos.alignement;
            if (fc === "est" || fc === "ouest") {
              if (al === "sud") z = R.z + (dR.hz - dA.hz);
              else if (al === "nord") z = R.z - (dR.hz - dA.hz);
              else z = R.z + dec;
            } else {
              if (al === "est") x = R.x + (dR.hx - dA.hx);
              else if (al === "ouest") x = R.x - (dR.hx - dA.hx);
              else x = R.x + dec;
            }
          } else if (v.pos.cote === "pignon_droit") { x = R.x + dR.hx + dA.hx + 0.2; z = R.z + dec; }
          else if (v.pos.cote === "pignon_gauche") { x = R.x - dR.hx - dA.hx - 0.2; z = R.z + dec; }
          else if (v.pos.cote === "gouttereau_avant") { z = R.z + dR.hz + dA.hz + 0.2; x = R.x + dec; }
          else { z = R.z - dR.hz - dA.hz - 0.2; x = R.x + dec; }
          rects[i] = { x: x, z: z, q: q };
        }
      });
    }
    vols.forEach((v, i) => { if (rects[i] === undefined) erreurs.push("V" + (i + 1) + " : position impossible a resoudre (reference circulaire ou manquante)"); });
    for (let a = 0; a < vols.length; a++) {
      for (let b = a + 1; b < vols.length; b++) {
        if (rects[a] === undefined || rects[b] === undefined) continue;
        const da = demi(vols[a], rects[a].q);
        const db = demi(vols[b], rects[b].q);
        const ox = Math.min(rects[a].x + da.hx, rects[b].x + db.hx) - Math.max(rects[a].x - da.hx, rects[b].x - db.hx);
        const oz = Math.min(rects[a].z + da.hz, rects[b].z + db.hz) - Math.max(rects[a].z - da.hz, rects[b].z - db.hz);
        const ecartPose = Math.abs((vols[a].pose || 0) - (vols[b].pose || 0));
        if (ox > 0.05 && oz > 0.05 && ecartPose < 0.5) erreurs.push("V" + (a + 1) + " et V" + (b + 1) + " se chevauchent (" + ox.toFixed(2) + " x " + oz.toFixed(2) + " m) : positions incoherentes - si l un est pose sur l autre, donne-lui une hauteur de pose");
      }
    }
    vols.forEach((v, i) => {
      const pV = v.pose || 0;
      if (pV > 0.4 && rects[i]) {
        let porte = false;
        vols.forEach((w, k) => {
          if (k === i || rects[k] === undefined) return;
          const dv = demi(v, rects[i].q);
          const dw = demi(w, rects[k].q);
          const oxP = Math.min(rects[i].x + dv.hx, rects[k].x + dw.hx) - Math.max(rects[i].x - dv.hx, rects[k].x - dw.hx);
          const ozP = Math.min(rects[i].z + dv.hz, rects[k].z + dw.hz) - Math.max(rects[i].z - dv.hz, rects[k].z - dw.hz);
          const hautW = (w.pose || 0) + (w.hauteur || 0);
          if (oxP > 0.05 && ozP > 0.05 && hautW >= pV - 0.6) { porte = true; }
        });
        if (porte === false) { erreurs.push("V" + (i + 1) + " est pose a " + pV + " m de haut sans volume porteur sous son emprise"); }
      }
    });
    vols.forEach((v, i) => {
      if (v.type === "sas" && v.pos && v.hauteur) {
        const iRef = (v.pos.contre || 1) - 1;
        const hRef = (vols[iRef] && vols[iRef].hauteur) || null;
        if (hRef && v.hauteur > hRef) erreurs.push("V" + (i + 1) + " (sas) plus haut que son voisin V" + (iRef + 1) + " : hauteurs incoherentes");
      }
    });
    return { ok: erreurs.length === 0, erreurs: erreurs };
  };

  // EDITEUR DE DECOMPOSITION : les valeurs saisies par l'utilisateur font foi
  const miniInp = { background: "rgba(255,255,255,0.05)", border: cl("1px solid rgba(255,255,255,0.14)", "1px solid rgba(15, 23, 42, 0.14)"), borderRadius: 6, color: cl("#f1f5f9", "#0f172a"), fontSize: 11.5, padding: "3px 6px" };
  const majVolume = (i, champ, val) => {
    setEditionVolumes(prev => prev.map((v, k) => k === i ? { ...v, [champ]: val === "" ? undefined : val } : v));
  };
  const majPos = (i, champ, val) => {
    setEditionVolumes(prev => prev.map((v, k) => k === i ? { ...v, pos: { ...(v.pos || {}), [champ]: val } } : v));
  };
  const numVal = (x, d) => { const p = parseFloat(String(x).replace(",", ".")); return isNaN(p) ? d : p; };
  // Placement 2D pour le schema du pop-up (miroir du verificateur)
  const calculerRects2D = (vols) => {
    const rects = [];
    const demi2 = (v, q) => q % 2 === 1 ? { hx: (v.largeur || 6) / 2, hz: (v.longueur || 8) / 2 } : { hx: (v.longueur || 8) / 2, hz: (v.largeur || 6) / 2 };
    vols.forEach((v, i) => { if (v.pos === undefined) { const q0 = v.faitageCardinal === "nord_sud" ? 1 : 0; const d0 = demi2(v, q0); rects[i] = { x: 0, z: 0, q: q0, hx: d0.hx, hz: d0.hz }; } });
    let garde2 = 0;
    let reste2 = true;
    while (reste2 && garde2 < 12) {
      garde2 += 1;
      reste2 = false;
      vols.forEach((v, i) => {
        if (rects[i] === undefined && v.pos) {
          const iRef = (v.pos.contre || 1) - 1;
          const R = rects[iRef];
          if (R === undefined || iRef === i) { reste2 = true; return; }
          const q = v.faitageCardinal === "nord_sud" ? 1 : (v.faitageCardinal === "est_ouest" ? 0 : ((v.pos.faitage === "perpendiculaire") ? (R.q + 1) % 4 : R.q));
          const dA = demi2(v, q);
          const dec = v.pos.decalage || 0;
          let x = R.x, z = R.z;
          const fc = v.pos.facade;
          if (fc) {
            if (fc === "est") x = R.x + R.hx + dA.hx + 0.2;
            else if (fc === "ouest") x = R.x - R.hx - dA.hx - 0.2;
            else if (fc === "sud") z = R.z + R.hz + dA.hz + 0.2;
            else z = R.z - R.hz - dA.hz - 0.2;
            const al = v.pos.alignement;
            if (fc === "est" || fc === "ouest") {
              if (al === "sud") z = R.z + (R.hz - dA.hz);
              else if (al === "nord") z = R.z - (R.hz - dA.hz);
              else z = R.z + dec;
            } else {
              if (al === "est") x = R.x + (R.hx - dA.hx);
              else if (al === "ouest") x = R.x - (R.hx - dA.hx);
              else x = R.x + dec;
            }
          } else if (v.pos.cote === "pignon_droit") { x = R.x + R.hx + dA.hx + 0.2; z = R.z + dec; }
          else if (v.pos.cote === "pignon_gauche") { x = R.x - R.hx - dA.hx - 0.2; z = R.z + dec; }
          else if (v.pos.cote === "gouttereau_avant") { z = R.z + R.hz + dA.hz + 0.2; x = R.x + dec; }
          else { z = R.z - R.hz - dA.hz - 0.2; x = R.x + dec; }
          rects[i] = { x: x, z: z, q: q, hx: dA.hx, hz: dA.hz };
        }
      });
    }
    return vols.map((v, i) => rects[i] || null);
  };
  // Une ligne d'edition d'un volume (utilisee par le schema ET l'onglet Tout editer)
  const ligneVolume = (v, i) => (
    <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6, fontSize: 11.5, color: cl("#e2e8f0", "#334155") }}>
      <span style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 700, width: 24 }}>V{i + 1}</span>
      <select value={v.type} onChange={e => majVolume(i, "type", e.target.value)} style={{ ...miniInp, cursor: "pointer" }}>{["traditionnelle", "fermette", "monopente", "carport", "hangar", "appentis", "4_pans", "terrasse", "etage", "balcon", "garde_corps", "sas"].map(t => <option key={t} value={t}>{t}</option>)}</select>
      <input value={v.longueur === undefined ? "" : v.longueur} onChange={e => majVolume(i, "longueur", e.target.value)} style={{ ...miniInp, width: 52 }} />
      <span>x</span>
      <input value={v.largeur === undefined ? "" : v.largeur} onChange={e => majVolume(i, "largeur", e.target.value)} style={{ ...miniInp, width: 52 }} />
      <span>m, h</span>
      <input value={v.hauteur === undefined ? "" : v.hauteur} onChange={e => majVolume(i, "hauteur", e.target.value)} style={{ ...miniInp, width: 46 }} />
      <span>dep.</span>
      <input value={v.debord === undefined || v.debord === "" ? "" : Math.round((parseFloat(v.debord) || 0) * 100)} onChange={e => majVolume(i, "debord", e.target.value === "" ? "" : String((parseFloat(e.target.value) || 0) / 100))} style={{ ...miniInp, width: 44 }} />
      <span>cm</span>
      <span>pose</span>
      <input value={v.pose === undefined || v.pose === "" ? "" : v.pose} onChange={e => majVolume(i, "pose", e.target.value)} style={{ ...miniInp, width: 44 }} title="hauteur de pose en metres (0 = au sol, valeur negative = niveau enterre, ex -2.6 pour un sous-sol)" />
      <span>m</span>
      <select value={v.faitageCardinal || ""} onChange={e => majVolume(i, "faitageCardinal", e.target.value)} style={{ ...miniInp, cursor: "pointer" }}><option value="">faitage ?</option><option value="est_ouest">faitage est-ouest</option><option value="nord_sud">faitage nord-sud</option></select>
      {i > 0 && v.pos ? (
        <>
          <span>contre</span>
          <select value={v.pos.contre} onChange={e => majPos(i, "contre", e.target.value)} style={{ ...miniInp, cursor: "pointer" }}>{editionVolumes.map((x, k) => k === i ? null : <option key={k} value={k + 1}>V{k + 1}</option>)}</select>
          <select value={v.pos.facade || ""} onChange={e => majPos(i, "facade", e.target.value)} style={{ ...miniInp, cursor: "pointer" }}><option value="">facade ?</option><option value="nord">facade nord</option><option value="sud">facade sud</option><option value="est">facade est</option><option value="ouest">facade ouest</option></select>
          <select value={v.pos.alignement || ""} onChange={e => majPos(i, "alignement", e.target.value)} style={{ ...miniInp, cursor: "pointer" }}><option value="">centre / decalage</option>{(v.pos.facade === "est" || v.pos.facade === "ouest") ? (<><option value="nord">aligne nord</option><option value="sud">aligne sud</option></>) : (<><option value="est">aligne est</option><option value="ouest">aligne ouest</option></>)}</select>
          <span>dec.</span>
          <input value={v.pos.decalage === undefined ? 0 : v.pos.decalage} onChange={e => majPos(i, "decalage", e.target.value)} style={{ ...miniInp, width: 46 }} />
        </>
      ) : null}
      <button type="button" onClick={() => supprimerVolume(i)} title="supprimer ce volume" style={{ ...miniInp, cursor: "pointer", color: "#e05252", borderColor: "rgba(224,82,82,0.4)", fontWeight: 700, padding: "2px 7px" }}>suppr</button>
    </div>
  );
  const ajouterVolume = (modele) => {
    setEditionVolumes(prev => {
      const liste = Array.isArray(prev) ? prev : [];
      const base0 = liste.length > 0 ? liste[0] : null;
      if (modele === "enterre") {
        console.log("[DEVIA] Volume ajoute a la main : niveau enterre");
        return liste.concat([{ type: "etage", longueur: base0 ? base0.longueur : 8, largeur: base0 ? base0.largeur : 6, hauteur: 2.6, pose: -2.6, appuis: "murs", desc: "niveau enterre (sous-sol)" }]);
      }
      const nv = { type: "traditionnelle", longueur: 6, largeur: 4, hauteur: 2.5, pente: 35, desc: "volume ajoute a la main" };
      if (liste.length > 0) nv.pos = { contre: 1, cote: "pignon_droit", facade: null, alignement: null, decalage: 0, faitage: "parallele" };
      console.log("[DEVIA] Volume ajoute a la main");
      return liste.concat([nv]);
    });
    setModeToutEditer(true);
  };
  const supprimerVolume = (idx) => {
    setEditionVolumes(prev => {
      const liste = Array.isArray(prev) ? prev : [];
      if (liste.length <= 1) return liste;
      const reste = liste.filter((x, k) => (k === idx) === false);
      return reste.map((v, k) => {
        if (k === 0) { const v0 = { ...v }; delete v0.pos; return v0; }
        if (v.pos === undefined || v.pos === null) return v;
        let c = parseInt(v.pos.contre, 10) || 1;
        if (c === idx + 1) c = 1;
        else if (c > idx + 1) c = c - 1;
        if (c === k + 1) c = 1;
        return { ...v, pos: { ...v.pos, contre: c } };
      });
    });
    setVolumeSel(0);
  };
  const enregistrerCorrections = async () => {
    if (editionVolumes === null) return;
    const num = (x, d) => { const p = parseFloat(String(x).replace(",", ".")); return isNaN(p) ? d : p; };
    const LTC = { fermette: "fermette industrielle", traditionnelle: "charpente traditionnelle", monopente: "monopente", carport: "carport abri voiture", terrasse: "terrasse bois exterieure", etage: "plancher d'etage sur solivage bois", balcon: "balcon bois en porte-a-faux", garde_corps: "garde-corps bois (rambarde)", hangar: "hangar agricole", appentis: "appentis accole a un mur", "4_pans": "toit 4 pans avec croupe", sas: "sas de liaison a toit plat" };
    const structs2 = editionVolumes.map((v, i) => {
      const base = {
        type: v.type,
        longueur: num(v.longueur, 0), largeur: num(v.largeur, 0),
        hauteur: (v.hauteur === undefined || v.hauteur === "") ? undefined : num(v.hauteur, undefined),
        pente: v.pente, couverture: v.couverture, essence: v.essence, finition: v.finition || undefined,
        debord: (v.debord === undefined || v.debord === "") ? undefined : (num(v.debord, 0) || undefined),
        faitageCardinal: v.faitageCardinal || undefined,
        pose: (v.pose === undefined || v.pose === "") ? undefined : num(v.pose, 0),
        appuis: v.appuis || undefined,
      };
      if (i > 0 && v.pos) {
        base.pos = { contre: parseInt(v.pos.contre, 10) || 1, cote: v.pos.cote || "pignon_gauche", facade: v.pos.facade || null, alignement: v.pos.alignement || null, decalage: num(v.pos.decalage, 0), faitage: v.pos.faitage || "parallele" };
      }
      const p2 = [LTC[base.type] || base.type, base.longueur + "x" + base.largeur + "m"];
      if (base.hauteur) p2.push("hauteur " + base.hauteur + "m");
      if (base.pente) p2.push("pente " + base.pente + " degres");
      if (base.pos && base.pos.facade) p2.push("accole facade " + base.pos.facade + " de l'ouvrage " + base.pos.contre + (base.pos.alignement ? ", aligne " + base.pos.alignement : ""));
      base.desc = p2.join(", ");
      return base;
    });
    const verdict2 = verifierDecomposition(structs2);
    setAnalyseVerdict(verdict2);
    if (verdict2.ok === false) { console.warn("[DEVIA] Corrections refusees par le verificateur :", verdict2.erreurs.join(" | ")); return; }
    setFormType("custom");
    setFormStructures(structs2);
    setEditionVolumes(structs2.map(s => ({ ...s, pos: s.pos ? { ...s.pos } : undefined })));
    setAnalyseResume(structs2.map((s, k) => "V" + (k + 1) + " " + s.desc).join(" | "));
    try {
      const jBase = analyseJRef.current || {};
      const j2 = { ...jBase, corrige_par_utilisateur: true, ouvrages: structs2.map(s => ({ type: s.type, longueur: s.longueur, largeur: s.largeur, hauteur_murs: s.hauteur || null, pente_valeur: s.pente || null, pente_unite: s.pente ? "degres" : null, couverture: s.couverture || null, contre: s.pos ? s.pos.contre : null, cote: s.pos ? s.pos.cote : null, facade: s.pos ? s.pos.facade : null, alignement: s.pos ? s.pos.alignement : null, decalage_m: s.pos ? s.pos.decalage : null, faitage: s.pos ? s.pos.faitage : null, faitage_cardinal: s.faitageCardinal || null, debord_toiture_cm: s.debord ? Math.round(s.debord * 100) : null, pose_hauteur_m: s.pose || null, desc: s.desc })) };
      const { data: { user: uCor } } = await supabase.auth.getUser();
      if (uCor && analyseEmpreinte) {
        await supabase.from("analyses_plans").upsert({ user_id: uCor.id, empreinte: analyseEmpreinte, version: analyseVersionRef.current || "manuel", resultat: j2 }, { onConflict: "user_id,empreinte,version" });
        await supabase.from("analyses_plans").upsert({ user_id: uCor.id, empreinte: analyseEmpreinte, version: "corrections", resultat: j2 }, { onConflict: "user_id,empreinte,version" });
        console.log("[DEVIA] Corrections enregistrees ET verrouillees (elles survivront aux re-analyses et mises a jour)");
        setVerrouActif(true);
        console.log("[DEVIA] Corrections enregistrees : lecture de reference du fichier mise a jour");
      }
      analyseJRef.current = j2;
    } catch (eCor) { console.warn("[DEVIA] Sauvegarde des corrections impossible", eCor); }
  };

  // Analyse du plan : extrait les caracteristiques et pre-remplit le formulaire
  const analyserFichiers = async (fileList, forcer) => {
    if (!fileList || fileList.length === 0) return;
    setAnalyseFichier("encours");
    setAnalyseErreur("");
    setAnalyseResume("");
    setAnalyseVerdict(null);
    try {
      let blocks = [];
      const sysAnalyse = "Tu analyses des plans/photos de projets de charpente bois. Reponds UNIQUEMENT avec un objet JSON, sans markdown : " +
        '{"type":"traditionnelle|fermette|monopente|carport|hangar|appentis|4_pans|terrasse|etage|balcon|garde_corps|sas|null",' +
        '"longueur":num_ou_null,"largeur":num_ou_null,' +
        '"hauteur_murs":num_ou_null,"hauteur_faitage":num_ou_null,' +
        '"pente_valeur":num_ou_null,"pente_unite":"degres|pourcent|null",' +
        '"couverture":"tuile_terre|tuile_beton|ardoise|bac_acier|zinc|shingle|fibrociment|null",' +
        '"murs":"ossature_bois|null",' +
        '"commune":"ville_ou_adresse_du_chantier_ou_null","combles":"perdus|amenageables|habitables|null",' +
        '"essence":"sapin|epicea|douglas|chene|meleze|null",' +
        '"nom_projet":"nom_court_du_projet_ou_null","notes":"resume 1 phrase de ce que montre le plan",' +
        '"ouvrages":null_ou_[{"type":"meme_liste_que_le_champ_type","longueur":num,"largeur":num,"hauteur_murs":num_ou_null,"hauteur_faitage":num_ou_null,"pente_valeur":num_ou_null,"pente_unite":"degres|pourcent|null","couverture":"meme_liste_que_couverture_ou_null","contre":num_ou_null,"cote":"pignon_gauche|pignon_droit|gouttereau_avant|gouttereau_arriere|null","facade":"nord|sud|est|ouest|null","alignement":"nord|sud|est|ouest|centre|null","faitage_cardinal":"est_ouest|nord_sud|null","decalage_m":num_ou_null,"faitage":"parallele|perpendiculaire|null","debord_toiture_cm":num_ou_null,"pose_hauteur_m":num_ou_null,"src":"vues sources des chiffres (ex plan toitures + coupe A)","desc":"role et position du volume en une phrase"}]}. ' +
        "COMMUNE : cherche dans le cartouche du plan (adresse du chantier, ville du maitre d'ouvrage, lieu-dit) - recopie ville et code postal si lisibles. " +
        "NOM_PROJET : compose un nom court et parlant, ex 'Charpente 2 pans - Annecy' ou le nom du client si visible au cartouche. " +
        "COMBLES : si le plan montre un amenagement sous toiture (chambres, plancher, fenetres de toit) mets amenageables/habitables, si la charpente est encombree (fermettes en W) mets perdus. " +
        "REGLE PENTE (tres important) : recopie la valeur de pente TELLE QU'ECRITE sur le plan dans pente_valeur, et indique l'unite dans pente_unite : 'pourcent' si le plan ecrit % (ex: 50%), 'degres' si le plan ecrit deg ou un petit rond (ex: 35). En France les plans notent souvent la pente en POURCENTAGE : ne convertis JAMAIS toi-meme, recopie la valeur brute avec son unite. " +
        "HAUTEUR DE CHAQUE VOLUME (tres important) : aucun volume ne doit repartir sans aucune hauteur. Si la coupe donne l'egout de ce volume, remplis hauteur_murs. Si elle ne donne que le point le plus haut, remplis hauteur_faitage et laisse hauteur_murs a null : le moteur convertit lui-meme l'egout a partir de la pente et de la largeur. Ne remplis les deux a null que si AUCUNE cote de ce volume ne figure au dossier. REGLES DE LECTURE DES HAUTEURS (tres important) : hauteur_murs = hauteur a l'egout / sabliere / sous la toiture (le haut des murs verticaux). hauteur_faitage = hauteur TOTALE du batiment au sommet du toit. " +
        "Une cote unique prise au point le plus haut du batiment est presque toujours la hauteur au FAITAGE, pas la hauteur des murs. Ne confonds JAMAIS les deux : si le plan ne montre qu'une hauteur totale, remplis hauteur_faitage et laisse hauteur_murs a null. " +
        "REGLE DECOMPOSITION (tres important) : si l'emprise du batiment n'est PAS un simple rectangle (plusieurs volumes accoles, plan en L ou en T, maison plus garage, corps principal plus extension ou liaison), remplis EN PLUS le champ ouvrages : un element par volume rectangulaire simple, chacun avec son type choisi dans la meme liste que le champ type, ses dimensions lues sur le plan, et une desc d'une phrase donnant son role et sa position par rapport au premier volume (ex : garage accole au pignon ouest du corps principal). Le PREMIER element du tableau = le volume principal (le plus grand ou le plus haut). DIMENSIONS OBLIGATOIRES : CHAQUE element du tableau DOIT avoir longueur et largeur en metres, lues ou deduites des plans cotes, jamais null ni zero - un volume sans dimensions serait ecarte du montage ; pour un sas, longueur et largeur se mesurent entre les deux volumes relies. REFERENCES : les numeros contre pointent vers des elements de TON tableau (1 = premier element) ; avant de repondre, verifie que chaque contre pointe vers un element qui existe. REGLE MULTI-FAITAGES (tres important) : un batiment d'habitation en L, en T ou compose de plusieurs corps = un volume PAR faitage visible sur le plan de toitures. Chaque corps a ses propres cotes (plan de masse ou de toitures) et sa propre hauteur_murs lue sur SA coupe - un corps a etage est plus haut qu'un corps en rez-de-chaussee. Ne fusionne jamais deux corps de faitages differents en un seul rectangle. INTERDICTION DU DOUBLE COMPTAGE : ne cree JAMAIS un volume pour l emprise TOTALE du batiment EN PLUS de ses sous-volumes - les volumes se PARTAGENT l emprise, chaque metre carre n appartient qu a UN SEUL volume (un batiment de 7.3 en deux corps = un volume de 3.8 plus un volume de 3.5, PAS un volume de 7.3 plus un de 3.5). Cas typique du batiment en L : corps principal, plus corps secondaire ACCOLE EN GOUTTEREAU (sur le long cote) avec un decalage_m, chacun avec sa hauteur lue sur sa coupe. Ne cree un element que pour les volumes qui portent une charpente ou une structure bois a chiffrer : ignore les terrasses dallees et les piscines - SAUF un niveau enterre, qui fait exception (voir NIVEAU ENTERRE plus bas). NIVEAU ENTERRE (tres important) : si le dossier comporte un plan de niveau R-1, un sous-sol, un garage en dessous ou un niveau semi-enterre - une coupe ou le terrain naturel passe au-dessus du plancher bas suffit a le prouver - cree UN VOLUME DE PLUS pour ce niveau : type etage, longueur et largeur = son emprise lue sur le plan R-1, hauteur_murs = sa hauteur sous plafond, et pose_hauteur_m = MOINS cette hauteur (2.60 m sous plafond donne pose_hauteur_m = -2.6). Ce volume se place sous celui du rez-de-chaussee, qui lui reste a pose_hauteur_m null : les deux partagent la meme emprise, c est normal et ce n est PAS un double comptage. Ce volume compte meme si ses murs sont en maconnerie, parce que son plancher haut porte le rez-de-chaussee et se chiffre en bois. Un plan de niveau nomme R-1, sous-sol, garage ou cave dans l inventaire des vues est la preuve suffisante : ne l ignore jamais. AIGUILLAGE DES TYPES (tres important) : choisis le type d'apres la CONSTRUCTION reelle, pas d'apres l'usage. Un garage FERME (murs, portes) couvert en 2 pans = type traditionnelle, desc precisant garage ferme - le type carport est reserve aux abris OUVERTS sur poteaux, sans murs. Un volume d'habitation secondaire en 2 pans = type traditionnelle aussi. Un sas ou une liaison a TOIT PLAT = type sas (liaison fermee, solivage porteur entre les deux volumes voisins) ; pour un sas, hauteur_murs = hauteur du toit plat lue sur les coupes. CONTROLE SAS : cette hauteur est FORCEMENT inferieure a la hauteur des murs des deux volumes relies (le toit plat passe sous leurs egouts) ; si ta lecture donne plus, tu as pris une cote de faitage ou d acrotere - reprends la coupe et donne la sous-face reelle du toit plat. Meme logique pour un garage ou une annexe : sa hauteur de murs est en general inferieure a celle du corps d habitation - verifie chaque hauteur sur SA coupe avant de repondre. Un seul pan incline adosse a un mur = type appentis. TERRASSE : une terrasse bois BASSE = type terrasse, avec hauteur_murs = hauteur du PLATELAGE au-dessus du sol (0.3 si plain-pied) - JAMAIS une hauteur de mur ; une terrasse COUVERTE (toit sur poteaux) = type carport. POSE EN HAUTEUR OU EN PROFONDEUR : pose_hauteur_m = altitude de POSE du volume par rapport au terrain fini (0 ou null = pose au sol). Elle peut etre NEGATIVE : un sous-sol, un R-1, un niveau semi-enterre ou un garage en dessous se code avec pose_hauteur_m negatif egal a la profondeur de son plancher sous le terrain (ex un R-1 de 2.6 m de hauteur entierement enterre : pose_hauteur_m = -2.6). Un dossier qui montre un plan R-1 ou une coupe ou le terrain passe au-dessus du plancher bas a donc un volume de plus, avec sa propre hauteur et une pose negative. Un volume enterre partage l emprise du volume qui est au-dessus : c est normal et ce n est pas un double comptage ; un volume pose SUR un autre (appentis sur terrasse, etage sur rez-de-chaussee) a pose_hauteur_m = hauteur du volume porteur ; deux volumes ne peuvent occuper la meme emprise QUE si leurs poses different. Recopie pour CHAQUE volume sa pente et sa couverture telles que donnees par le plan (elles peuvent differer d'un volume a l'autre). POSITIONS (tres important) : pour chaque volume secondaire, renseigne son accolement : contre = numero du volume de reference dans le tableau (1 = volume principal), cote = ou il se colle vu du volume de reference (pignon_gauche et pignon_droit = les petits cotes, gouttereau_avant et gouttereau_arriere = les longs cotes), decalage_m = glissement en metres du centre du volume le long de ce mur par rapport au centre du mur (0 = centre), faitage = sens de son faitage par rapport a celui du volume de reference. Lis ces informations sur le plan de masse ou le plan de toitures. Le volume principal a contre, cote, decalage_m et faitage a null. Si deux volumes sont relies par une liaison (sas), chaine les accolements : la liaison contre le volume principal, le volume suivant contre la liaison. REGLE D'ALIGNEMENT : quand trois volumes s'enchainent en ligne sur le plan de masse (principal, liaison, second volume), le second volume s'accole a la liaison sur le cote OPPOSE a celui ou la liaison touche le principal - la chaine continue dans la meme direction (ex : liaison contre V1 pignon_gauche, donc V3 contre V2 pignon_gauche aussi). Un gouttereau se choisit quand le plan de masse montre le volume sur le long cote - cas typique : batiment en L. Pour choisir un cote, compare les positions des emprises sur le plan de masse. VERIFICATION FINALE : reconstruis mentalement la disposition a partir de tes contre, cote et decalage, compare-la au plan de masse, et corrige avant de repondre si ca ne correspond pas. Si le batiment est un simple rectangle, mets ouvrages a null et remplis seulement les champs simples. " +
        "REGLE COTES (tres important) : recopie les cotes ECRITES sur le plan (plan de masse, plan de toitures, coupes) - ne mesure jamais a l'oeil, n'estime jamais, n'arrondis jamais. Cherche la cote ecrite la plus proche de chaque volume avant de conclure. Si une dimension n'est vraiment pas cotee, mets null plutot que d'inventer. Deux analyses du meme plan doivent donner exactement les memes chiffres. " +
        "REGLE DEPASSE DE TOITURE (tres important) : cherche pour CHAQUE volume son depasse de toiture (debord du toit au-dela des murs), note sur le plan de toitures ou les coupes, et recopie-le en CENTIMETRES dans debord_toiture_cm (une cote 0.80 m donne 80, une cote 120 donne 120). Mets null si non lisible, n'invente jamais. GARDE-FOU CONTOUR : sur un plan de toitures le contour dessine INCLUT les depasses (contour = murs plus 2 fois le depasse) ; les cotes d'emprise des murs (longueur, largeur) viennent des plans d'etage ou du plan de masse - ne recopie jamais une cote de contour de toiture comme cote de murs. " +
        "PROTOCOLE DE LECTURE CROISEE (tres important, dans l'ordre) : " +
        "1. Inventorie les vues du dossier : plan de masse, plan de toitures, coupes, facades, plans d'etage. " +
        "2. Identifie chaque volume sur le plan de toitures : un faitage dessine = un volume ; note le SENS de chaque faitage (parallele ou perpendiculaire a celui du volume principal) d'apres les lignes de faite. " +
        "3. Pour CHAQUE volume : longueur et largeur = cotes ecrites du plan de toitures ou de masse ; hauteur_murs = la coupe qui traverse CE volume (un corps a etage est plus haut qu'un corps en rez-de-chaussee) ; decalage_m = mesure sur les cotes du plan de masse (0 uniquement si les volumes sont reellement centres l'un sur l'autre). " +
        "4. Renseigne pour chaque volume le champ src : d'ou viennent ses chiffres. " +
        "5. COHERENCE avant de repondre : les emprises des volumes additionnees doivent redonner l'emprise totale ; les hauteurs doivent correspondre aux coupes ; tes accolements reconstitues mentalement doivent reproduire le plan de masse. Corrige avant de repondre. " +
        "Mets null quand l'info n'est pas lisible sur le document. Les dimensions en metres.";
      // CACHE D'ANALYSE : empreinte des fichiers + version du prompt
      const bufs = [];
      for (const f of fileList) bufs.push(new Uint8Array(await f.arrayBuffer()));
      const totalOctets = bufs.reduce((a, b) => a + b.length, 0);
      const concat = new Uint8Array(totalOctets);
      { let off = 0; for (const b of bufs) { concat.set(b, off); off += b.length; } }
      const dig = await crypto.subtle.digest("SHA-256", concat);
      const empreinte = Array.from(new Uint8Array(dig)).map(x => x.toString(16).padStart(2, "0")).join("");
      setAnalyseEmpreinte(empreinte);
      let vh = 5381;
      for (let vi = 0; vi < sysAnalyse.length; vi++) { vh = ((vh * 33) ^ sysAnalyse.charCodeAt(vi)) >>> 0; }
      const versionPrompt = vh.toString(36) + "-p7v19";
      let jCache = null;
      let ancienJ = null;
      const { data: { user: uCache } } = await supabase.auth.getUser();
      if (uCache) {
        // Memoire attachee au FICHIER : toutes les lectures de cette empreinte,
        // quelle que soit la version des prompts. Priorite aux corrections, puis
        // choix deterministe (tri des versions, la premiere gagne toujours).
        const { data: lignes } = await supabase.from("analyses_plans").select("version, resultat").eq("empreinte", empreinte);
        const dispo = Array.isArray(lignes) ? lignes.filter(x => x && x.resultat) : [];
        const corr = dispo.find(x => x.version === "corrections");
        const tri = dispo.filter(x => x.version !== "corrections").slice().sort((a, b) => String(a.version).localeCompare(String(b.version)));
        ancienJ = corr ? corr.resultat : (tri.length > 0 ? tri[0].resultat : null);
        if (forcer === true) {
          setVerrouActif(false);
          console.log("[DEVIA] Relecture demandee : l ancienne lecture est conservee jusqu a ton choix");
        } else if (corr) {
          jCache = corr.resultat;
          console.log("[DEVIA] Corrections utilisateur servies (dossier verrouille par tes corrections)");
          setVerrouActif(true);
        } else if (ancienJ) {
          jCache = ancienJ;
          console.log("[DEVIA] Lecture memorisee servie : ce plan ne sera plus relu, resultat identique a chaque fois");
          setVerrouActif(false);
        } else {
          setVerrouActif(false);
        }
      }
      let j = null;
      let pagesNiveauBas = [];
      let compteurPasse = 0;
      const NOMS_PASSES = ["1 inventaire", "1B orientation", "2A geometrie", "2A-2 niveaux", "2B hauteurs", "3 synthese", "4 confrontation"];
      const appelAnalyse = async (sysTxt, contenu, effortNiveau, modele) => {
        compteurPasse += 1;
        const etiquette = "Passe " + (NOMS_PASSES[compteurPasse - 1] || String(compteurPasse));
        const corpsPour = (rapide) => {
          const obj = {
            model: modele || "claude-sonnet-5",
            max_tokens: rapide ? 12000 : 32000,
            output_config: { effort: rapide ? "low" : effortNiveau },
            system: sysTxt,
            messages: [{ role: "user", content: contenu }],
          };
          if (rapide === false) obj.thinking = { type: "adaptive" };
          return JSON.stringify(obj);
        };
        const tDebut = Date.now();
        let rep = null;
        let brut2 = "";
        let rapide = false;
        for (let essai = 1; essai <= 3; essai++) {
          const corpsTxt = corpsPour(rapide);
          if (essai === 1) console.log("[DEVIA] " + etiquette + " : envoi de " + Math.round(corpsTxt.length / 1000) + " ko");
          try {
            rep = await fetch("/api/chat", {
              method: "POST",
              headers: await enTetesIA(),
              body: corpsTxt,
            });
            brut2 = await rep.text();
          } catch (eRes) {
            const secE = Math.round((Date.now() - tDebut) / 1000);
            console.warn("[DEVIA] " + etiquette + " : connexion perdue apres " + secE + " s (essai " + essai + " sur 3)", eRes);
            if (essai === 3) throw new Error(etiquette + " : connexion perdue apres " + secE + " s");
            rapide = true;
            await new Promise(r => setTimeout(r, 2000));
            continue;
          }
          const secR = Math.round((Date.now() - tDebut) / 1000);
          if ((rep.status === 504 || rep.status === 502) && essai < 3) {
            console.warn("[DEVIA] " + etiquette + " : coupee par l hebergeur apres " + secR + " s - nouvelle tentative en lecture rapide");
            rapide = true;
            continue;
          }
          console.log("[DEVIA] " + etiquette + " : reponse recue en " + secR + " s" + (rapide ? " (lecture rapide)" : ""));
          break;
        }
        if (rep.status === 413) throw new Error(etiquette + " : dossier trop lourd - relance l analyse, le lot sera reduit");
        if (rep.status === 504 || rep.status === 502) throw new Error(etiquette + " : l hebergeur a coupe la passe (trop longue) - relance l analyse");
        if (rep.ok === false) throw new Error(etiquette + " - HTTP " + rep.status + " : " + brut2.slice(0, 200));
        let dat = null;
        try { dat = JSON.parse(brut2); } catch (pe) { throw new Error("Reponse serveur illisible : " + brut2.slice(0, 200)); }
        if (dat && dat.error) throw new Error("API analyse : " + (dat.error.message || JSON.stringify(dat.error)));
        if (dat && dat.stop_reason === "max_tokens") console.warn("[DEVIA] Analyse : reponse tronquee (max_tokens)");
        const tb2 = (dat.content && Array.isArray(dat.content)) ? dat.content.find(b => b && b.type === "text" && b.text) : null;
        const texteFinal = (tb2 && tb2.text) ? tb2.text.replace(/\x60\x60\x60json|\x60\x60\x60/g, "").trim() : "";
        if (texteFinal === "") throw new Error("Passe d'analyse vide (stop_reason " + ((dat && dat.stop_reason) || "inconnu") + ") - relance l'analyse");
        return texteFinal;
      };
      if (jCache === null) {
      // Les pages sont rendues en images ICI : aucun fichier ne part au stockage.
      const unPdf = fileList.length === 1 && fileList[0].type === "application/pdf";
      if (unPdf) {
        try {
          blocks = await rendrePagesImages(bufs[0], null, 1300, 0.55);
          console.log("[DEVIA] Dossier rendu en " + blocks.length + " image(s) legere(s) pour l inventaire");
        } catch (eImg) { console.warn("[DEVIA] Rendu des pages impossible, envoi du fichier", eImg); blocks = []; }
      }
      if (blocks.length === 0) { blocks = await buildFileBlocks(fileList); }
      if (blocks.length === 0) { setAnalyseFichier(""); return; }
      // PASSE 1 : inventaire structure des vues du dossier (JSON)
      const invBrut = await appelAnalyse(
        "Tu inventories un dossier de permis de construire. Reponds UNIQUEMENT avec un JSON valide, sans aucun texte autour, au format : {\"pages\":[{\"page\":1,\"type\":\"plan_de_masse|plan_de_situation|plan_de_toitures|coupe|facade|plan_etage|notice|cartouche|perspective|autre\",\"titre\":\"titre lu sur la page\",\"echelle\":\"1/100 ou null\",\"contenu\":\"une phrase\"}],\"nord_visible_pages\":[numeros des pages ou une fleche du nord est visible]}",
        [...blocks, { type: "text", text: "Inventorie les vues de ce dossier." }],
        "medium");
      let pagesInv = [];
      let nordPages = [];
      try {
        const mInv = invBrut.match(/\{[\s\S]*\}/);
        const objInv = mInv ? JSON.parse(mInv[0]) : null;
        if (objInv && Array.isArray(objInv.pages)) { pagesInv = objInv.pages; }
        if (objInv && Array.isArray(objInv.nord_visible_pages)) { nordPages = objInv.nord_visible_pages; }
      } catch (e) { pagesInv = []; }
      const carteDossier = pagesInv.length > 0
        ? pagesInv.map((p) => {
            const ech = p.echelle === null || p.echelle === undefined || p.echelle === "null" ? "" : ", " + p.echelle;
            return "page " + p.page + " = " + (p.titre || p.type || "?") + " (" + (p.type || "?") + ech + ")";
          }).join(" ; ")
        : invBrut;
      const pagesPour = (types) => {
        const nums = pagesInv.filter((p) => types.indexOf(p.type) >= 0).map((p) => p.page);
        return nums.length > 0 ? " PAGES A UTILISER EN PRIORITE : " + nums.join(", ") + "." : "";
      };
      const inv = carteDossier;
      const RX_BAS = /(r\s*[-\u2013]\s*1|sous[\s-]?sol|soussol|niveau\s*[-\u2013]\s*1|\bcave\b|\bcaves\b|semi[\s-]?enterre|infrastructure)/i;
      pagesNiveauBas = pagesInv.filter((p) => RX_BAS.test(String(p.titre || "") + " " + String(p.contenu || ""))).map((p) => p.page);
      const indiceBas = pagesNiveauBas.length > 0
        ? " NIVEAU BAS CONFIRME PAR LE LOGICIEL : le dossier comporte un plan de niveau BAS en page(s) " + pagesNiveauBas.join(", ") + " (R-1, sous-sol, cave ou niveau semi-enterre). Ce niveau EXISTE, ce n est pas a discuter : donne son emprise lue sur ce plan et sa hauteur sous plafond lue sur la coupe, et dis explicitement s il est enterre, semi-enterre ou de plain-pied."
        : "";
      if (pagesNiveauBas.length > 0) console.log("[DEVIA] Niveau bas repere par le logiciel : page(s) " + pagesNiveauBas.join(", "));
      const typesPresents = pagesInv.map((p) => p.type).filter((t) => typeof t === "string");
      const vuesAbsentes = (types) => {
        const manque = types.filter((t) => typesPresents.indexOf(t) < 0);
        if (manque.length === 0) return "";
        return " VUES ABSENTES DE CE DOSSIER : " + manque.join(", ") + ". Elles n existent pas ici : ne les reclame pas, ne dis pas qu elles manquent, et ne refuse pas de conclure. Travaille avec les pages transmises et cite la page de chaque chiffre.";
      };
      console.log("[DEVIA] Passe 1 (inventaire) : " + inv.slice(0, 250));
      console.log("[DEVIA] Types de vues presents : " + typesPresents.join(", "));

      // ===== PAGES EN HAUTE DEFINITION : chaque passe recoit SES pages =====
      const BUDGET_PASSE = 3000000;
      const poidsBloc = (b) => (b && b.source && typeof b.source.data === "string") ? b.source.data.length : 0;
      const sommeBlocs = (arr) => arr.reduce((s, b) => s + poidsBloc(b), 0);
      const blocsPour = async (types) => {
        try {
          const unPdf2 = fileList.length === 1 && fileList[0].type === "application/pdf";
          if (unPdf2 === false) return blocks;
          const rangs = pagesInv
            .filter(p => types.indexOf(p.type) >= 0)
            .map(p => ({ n: parseInt(p.page, 10), r: types.indexOf(p.type), t: (typeof p.titre === "string" && p.titre.length > 0) ? p.titre : (p.type || "vue") }))
            .filter(x => isNaN(x.n) === false);
          rangs.sort((a, b) => (a.r === b.r ? a.n - b.n : a.r - b.r));
          const nums = rangs.map(x => x.n);
          if (nums.length === 0) { console.log("[DEVIA] Aucune page identifiee pour " + types.join(", ") + " : dossier complet conserve"); return blocks; }
          let imgs = await rendrePagesImages(bufs[0], nums, 2400, 0.85);
          if (imgs.length === 0) return blocks;
          if (sommeBlocs(imgs) > BUDGET_PASSE) {
            const imgs2 = await rendrePagesImages(bufs[0], nums, 2400, 0.62);
            if (imgs2.length === imgs.length) {
              imgs = imgs2;
              console.log("[DEVIA] Lot lourd pour " + types.join(", ") + " : compression renforcee, definition inchangee (2400 px)");
            }
          }
          const gardes = [];
          const pagesGardees = [];
          const pagesEcartees = [];
          let cumul = 0;
          for (let iB = 0; iB < imgs.length; iB++) {
            if (cumul + poidsBloc(imgs[iB]) <= BUDGET_PASSE) {
              gardes.push({ type: "text", text: "PAGE " + nums[iB] + " - " + rangs[iB].t });
              gardes.push(imgs[iB]);
              pagesGardees.push(nums[iB]);
              cumul = cumul + poidsBloc(imgs[iB]);
            } else { pagesEcartees.push(nums[iB]); }
          }
          if (pagesGardees.length === 0) { console.warn("[DEVIA] Pages trop lourdes pour " + types.join(", ") + " : pages legeres conservees"); return blocks; }
          if (pagesEcartees.length > 0) console.warn("[DEVIA] Budget atteint : page(s) " + pagesEcartees.join(", ") + " ecartee(s) de " + types.join(", "));
          console.log("[DEVIA] " + pagesGardees.length + " page(s) en haute definition pour " + types.join(", ") + " (pages " + pagesGardees.join(", ") + ", " + Math.round(cumul / 1000) + " ko)");
          return gardes;
        } catch (eB) { console.warn("[DEVIA] Haute definition impossible, pages legeres conservees", eB); return blocks; }
      };
      const blocsOrientation = await blocsPour(["plan_de_masse", "plan_de_situation", "plan_de_toitures", "facade"]);
      const blocsGeo = await blocsPour(["plan_de_toitures", "plan_de_masse", "plan_etage"]);
      const blocsNiveaux = await blocsPour(["coupe", "plan_etage"]);
      const blocsHauteurs = await blocsPour(["coupe", "notice", "cartouche", "facade", "perspective", "autre"]);
      const blocsFacades = await blocsPour(["facade"]);

      // PASSE 1B : orientation du batiment (source de verite pour les cardinaux)
      const orient = await appelAnalyse(
        "Tu etablis l ORIENTATION d un batiment a partir d un dossier de permis. Croise TROIS sources : 1) la fleche du nord sur le plan de masse ou de situation" + (nordPages.length > 0 ? " (fleche visible pages " + nordPages.join(", ") + ")" : "") + ", 2) les titres des facades (Facade Nord, Facade Sud-Est...), 3) la silhouette des volumes visibles sur chaque facade. Reponds UNIQUEMENT avec un JSON valide : {\"nord\":{\"page_fleche\":numero_ou_null,\"orientation_fleche\":\"haut|bas|gauche|droite|angle\",\"confiance\":\"haute|moyenne|basse\"},\"facades\":[{\"page\":numero,\"titre\":\"Facade Nord\",\"cardinal\":\"nord|sud|est|ouest\",\"volumes_visibles\":\"description courte\"}],\"coherence\":\"ok|conflit\",\"detail\":\"une phrase\"}. Si aucune fleche du nord est visible, deduis les cardinaux depuis les titres des facades seuls et mets confiance basse. N INVENTE JAMAIS : null vaut mieux que faux. CARTE DU DOSSIER : " + carteDossier + pagesPour(["plan_de_masse", "plan_de_situation", "plan_de_toitures", "facade"]) + vuesAbsentes(["plan_de_masse", "plan_de_toitures"]),
        [...blocsOrientation, { type: "text", text: "Etablis l orientation du batiment et le cardinal de chaque facade." }],
        "high", "claude-fable-5");
      console.log("[DEVIA] Passe 1B (orientation) : " + orient.slice(0, 250));
      // PASSE 2A : geometrie des volumes (plan de toitures + plan de masse), effort maximal
      const geo = await appelAnalyse(
        "Tu lis la GEOMETRIE d'un dossier de construction. En te concentrant sur le plan de toitures et le plan de masse QUAND ILS EXISTENT, et sinon sur les plans d etage et les COUPES transmis (une coupe donne l emprise, les niveaux et les decrochements), fais la liste des volumes batis : un faitage dessine = un volume, une toiture plate de liaison = un volume aussi. Pour CHAQUE volume : ses cotes d'emprise ECRITES sur le plan (jamais estimees, jamais arrondies), le sens de son faitage par rapport a celui du volume principal (parallele ou perpendiculaire), contre quel volume il s'accole, sur quel cote (pignon = petit cote, gouttereau = long cote), et le DECALAGE : un volume accole est rarement centre - s'il est aligne sur un bord du volume de reference (bords affleurants sur le plan), decalage = (longueur du mur de reference moins longueur du volume) / 2, signe positif vers la droite ou l'avant ; mets 0 UNIQUEMENT si le volume est visiblement centre sur le mur. ORIENTATION CARDINALE (prioritaire) : repere la fleche du NORD dessinee sur le plan de masse ou le plan de toitures, puis donne pour chaque volume accole la FACADE cardinale du volume de reference contre laquelle il se colle (nord, sud, est ou ouest) et son ALIGNEMENT (aligne sur le bord est, ouest, nord ou sud du mur, ou centre). Verifie ces facades contre les noms des facades du dossier (facade nord, sud, est, ouest) quand elles existent. Donne aussi pour CHAQUE volume le sens cardinal de son faitage : est_ouest ou nord_sud (toit plat : null). Donne aussi pour CHAQUE volume son DEPASSE DE TOITURE (debord du toit au-dela des murs) tel qu'ecrit sur le plan de toitures ou les coupes, avec son unite. ATTENTION : le contour dessine du plan de toitures inclut les depasses (contour = murs plus 2 fois le depasse) - les cotes d'emprise des murs viennent des plans d'etage ou du plan de masse, ne confonds jamais les deux. Cite la page d'ou vient chaque chiffre. Reponds en texte structure, un paragraphe par volume. ORIENTATION ETABLIE (source de verite pour les cardinaux - ne la recalcule pas, appuie toi dessus et signale seulement une contradiction) : " + orient + " INVENTAIRE DES VUES : " + inv + pagesPour(["plan_de_toitures", "plan_de_masse", "plan_etage"]) + vuesAbsentes(["plan_de_toitures", "plan_de_masse"]),
        [...blocsGeo, { type: "text", text: "Lis la geometrie des volumes." }],
        "medium", "claude-fable-5");
      console.log("[DEVIA] Passe 2A (geometrie) : " + geo.slice(0, 300));
      // PASSE 2A-2 : les NIVEAUX du batiment, lus sur les coupes (passe courte et ciblee)
      const niveaux = await appelAnalyse(
        "Tu lis les NIVEAUX d un batiment sur ses COUPES et ses plans de niveaux. Donne, pour CHAQUE niveau (sous-sol ou R-1, rez-de-chaussee, etage, mezzanine, combles) : son nom tel qu il est ecrit, son emprise si elle est cotee, sa hauteur sous plafond, et s il est ENTERRE, SEMI-ENTERRE ou hors sol - une coupe ou le terrain naturel remonte au-dessus du plancher bas prouve l enterrement. Un niveau enterre ne porte aucun faitage et ne se voit pas sur un plan de toitures : il se lit ici, et il compte comme un volume a part entiere. Donne ensuite les DECROCHEMENTS DE TOITURE visibles en coupe : deux pans paralleles decales en hauteur, une bande verticale vitree entre deux pans, un corps plus haut que son voisin - precise de combien et dans quel sens. Reponds en texte structure, un paragraphe par niveau, en citant la page de chaque chiffre. INVENTAIRE DES VUES : " + inv + pagesPour(["coupe", "plan_etage"]) + indiceBas,
        [...blocsNiveaux, { type: "text", text: "Lis les niveaux du batiment et les decrochements de toiture." }],
        "medium");
      console.log("[DEVIA] Passe 2A-2 (niveaux) : " + niveaux.slice(0, 300));
      // PASSE 2B : hauteurs et infos generales (coupes + notice + cartouche)
      const hauts = await appelAnalyse(
        "Tu lis un dossier de permis de construire. En te concentrant sur les COUPES et les FACADES transmises, puis sur la notice et le cartouche QUAND ILS EXISTENT, donne : la hauteur de chaque volume (egout et faitage, en precisant de quel volume il s'agit - un corps a etage est plus haut qu'un corps en rez-de-chaussee ; un sas a toit plat est plus BAS que ses deux voisins, sa hauteur = celle de sa toiture plate ; CHAQUE volume doit repartir avec une hauteur d'egout, le volume principal aussi), la pente de toiture telle qu'ecrite avec son unite, la couverture, la commune du chantier, les combles, et ce que la notice dit de la composition des volumes. ATTENTION COTES NGF : une cote NGF (ex 1335.09) est une ALTITUDE ABSOLUE en metres au-dessus du niveau de la mer, PAS une hauteur - une hauteur se calcule par DIFFERENCE entre deux cotes NGF (ex egout moins terrain fini) ; ne recopie JAMAIS une cote NGF comme hauteur. Cite la page de chaque info. Reponds en texte structure. INVENTAIRE DES VUES : " + inv + pagesPour(["coupe", "notice", "cartouche", "facade", "perspective", "autre"]) + vuesAbsentes(["notice", "cartouche"]) + indiceBas,
        [...blocsHauteurs, { type: "text", text: "Lis les hauteurs et les infos generales." }],
        "medium");
      console.log("[DEVIA] Passe 2B (hauteurs) : " + hauts.slice(0, 300));
      // PASSE 3 : synthese -> JSON final, uniquement depuis les lectures
      const syn = await appelAnalyse(
        sysAnalyse + indiceBas + " SYNTHESE FINALE : construis le JSON UNIQUEMENT a partir des lectures fournies (geometrie, niveaux, puis hauteurs et infos). Tout niveau declare ENTERRE ou SEMI-ENTERRE dans la lecture des niveaux DOIT ressortir comme un volume de type etage avec pose_hauteur_m negatif. Si les lectures mentionnent un niveau R-1, un sous-sol, une cave ou un garage enterre, il DOIT ressortir comme un volume de type etage avec un pose_hauteur_m negatif : ne le laisse jamais de cote. Ne reinvente aucun chiffre : si une valeur manque dans les lectures, mets null. EXCEPTION OBLIGATOIRE : hauteur_murs du PREMIER volume (le principal) ne doit JAMAIS etre null - prends son egout dans la lecture hauteurs ; si la lecture ne donne que son faitage, convertis : egout = faitage moins (largeur divisee par 2) multipliee par tangente de la pente. Fais de meme pour chaque volume dont l'egout figure dans les lectures.",
        [{ type: "text", text: "ORIENTATION ETABLIE :\n" + orient + "\n\nLECTURE GEOMETRIE :\n" + geo + "\n\nLECTURE DES NIVEAUX :\n" + niveaux + "\n\nLECTURE HAUTEURS ET INFOS :\n" + hauts }],
        "medium");
      const m = syn.match(/\{[\s\S]*\}/);
      if (m === null) throw new Error("synthese illisible - debut : " + (syn ? syn.slice(0, 180) : "reponse vide"));
      j = JSON.parse(m[0]);
      // PASSE 4 : confrontation du montage avec les facades du dossier
      if (Array.isArray(j.ouvrages) && j.ouvrages.length >= 2) {
        try {
          const conf = await appelAnalyse(
            "Tu confrontes un montage de volumes a des dessins de FACADES. MONTAGE DEDUIT DU DOSSIER (volumes numerotes a partir de 1) : " + JSON.stringify(j.ouvrages.map((o, ci) => ({ volume: ci + 1, type: o.type, longueur: o.longueur, largeur: o.largeur, hauteur_murs: o.hauteur_murs, contre: o.contre, cote: o.cote, facade: o.facade, alignement: o.alignement, decalage_m: o.decalage_m, faitage: o.faitage, desc: o.desc }))) + ". ORIENTATION ETABLIE : " + orient + " REGLE DE LECTURE : face a une facade nord, l est est a gauche ; face a une facade sud, l est est a droite ; face a une facade est, le nord est a droite ; face a une facade ouest, le nord est a gauche. TRAVAIL : pour CHAQUE facade nommee du dossier, compte les volumes visibles, leur ordre gauche-droite et leurs hauteurs relatives, puis verifie que le montage les reproduit (bon cote, bon alignement, bonnes hauteurs relatives). Reponds UNIQUEMENT avec un JSON valide : {\"verdict\":\"ok|corrections\",\"corrections\":[{\"volume\":numero,\"champ\":\"cote|facade|alignement|decalage_m|faitage|hauteur_murs\",\"valeur\":\"nouvelle valeur\",\"preuve\":\"facade et page qui le montrent\"}],\"resume\":\"une phrase\"}. Ne corrige que ce que les facades PROUVENT ; en cas de doute, ne corrige pas." + pagesPour(["facade"]),
            [...blocsFacades, { type: "text", text: "Confronte ce montage aux facades du dossier." }],
            "high", "claude-fable-5");
          console.log("[DEVIA] Passe 4 (confrontation facades) : " + conf.slice(0, 250));
          const mc = conf.match(/\{[\s\S]*\}/);
          const jc = mc ? JSON.parse(mc[0]) : null;
          if (jc && jc.verdict === "corrections" && Array.isArray(jc.corrections)) {
            jc.corrections.forEach((c) => {
              const cible = j.ouvrages[(c.volume || 0) - 1];
              const champsOk = ["cote", "facade", "alignement", "decalage_m", "faitage", "hauteur_murs"];
              if (cible && champsOk.includes(c.champ)) {
                const numerique = c.champ === "decalage_m" || c.champ === "hauteur_murs";
                const vNum = numerique ? parseFloat(c.valeur) : c.valeur;
                const vOk = numerique ? isNaN(vNum) === false : true;
                if (vOk) {
                  console.log("[DEVIA] Confrontation : V" + c.volume + " " + c.champ + " -> " + c.valeur + " (" + (c.preuve || "sans preuve") + ")");
                  cible[c.champ] = vNum;
                }
              }
            });
          }
        } catch (eConf) { console.warn("[DEVIA] Passe 4 (confrontation) ignoree :", eConf); }
      }
      if (uCache && (forcer !== true || ancienJ === null)) {
        try {
          await supabase.from("analyses_plans").upsert({ user_id: uCache.id, empreinte: empreinte, version: versionPrompt, resultat: j }, { onConflict: "user_id,empreinte,version" });
          console.log("[DEVIA] Analyse mise en cache (" + empreinte.slice(0, 8) + ", v" + versionPrompt + ")");
        } catch (eCache) { console.warn("[DEVIA] Cache analyse : stockage impossible", eCache); }
      }
      } else {
        j = jCache;
        console.log("[DEVIA] Analyse servie par le cache (" + empreinte.slice(0, 8) + ")");
      }
      if (forcer === true && ancienJ) {
        // Nouvelle lecture obtenue : on ne remplace RIEN, on te propose le choix
        setLectureAncienne(ancienJ);
        setLectureCandidate(j);
        setAnalyseFichier("choix");
        console.log("[DEVIA] Nouvelle lecture prete : en attente de ton choix (ancienne conservee)");
        return;
      }
      analyseJRef.current = j;
      analyseVersionRef.current = versionPrompt;
      // DECOMPOSITION : plan complexe -> liste d'ouvrages -> mode multi pre-rempli
      const TYPES_DECOMP = ["traditionnelle", "fermette", "monopente", "carport", "hangar", "appentis", "4_pans", "terrasse", "etage", "balcon", "garde_corps", "sas"];
      const LT_DECOMP = { fermette: "fermette industrielle", traditionnelle: "charpente traditionnelle", monopente: "monopente", carport: "carport abri voiture", terrasse: "terrasse bois exterieure", etage: "plancher d'etage sur solivage bois", balcon: "balcon bois en porte-a-faux", garde_corps: "garde-corps bois (rambarde)", hangar: "hangar agricole", appentis: "appentis accole a un mur", "4_pans": "toit 4 pans avec croupe", sas: "sas de liaison a toit plat" };
      const bruts = Array.isArray(j.ouvrages) ? j.ouvrages : [];
      const gardes = [];
      const nouvNum = {};
      bruts.forEach((o, idx) => {
        if (o && TYPES_DECOMP.includes(o.type) && o.longueur > 0 && o.largeur > 0) {
          gardes.push(o);
          nouvNum[idx + 1] = gardes.length;
        } else if (o) {
          console.warn("[DEVIA] Decomposition : volume " + (idx + 1) + " ecarte (type inconnu ou dimensions manquantes) : type=" + o.type + " longueur=" + o.longueur + " largeur=" + o.largeur);
        }
      });
      const decomp = gardes.map((o, idx) => {
        let oc = null;
        if (o.contre) {
          if (nouvNum[o.contre] === undefined) {
            console.warn("[DEVIA] Decomposition : accroche contre V" + o.contre + " perdue, rattachee au volume principal");
            oc = 1;
          } else {
            oc = nouvNum[o.contre];
          }
        }
        if (idx === 0 && oc) {
          console.warn("[DEVIA] Decomposition : le volume principal etait accroche, il est repose libre");
          return { ...o, contre: null, cote: null, facade: null, alignement: null, decalage_m: null, faitage: null };
        }
        if (idx > 0 && oc === idx + 1) {
          console.warn("[DEVIA] Decomposition : V" + (idx + 1) + " accroche a lui-meme, rattache au volume principal");
          oc = 1;
        }
        if (oc) { return { ...o, contre: oc }; }
        return o;
      });
      if (decomp.length >= 2) {
        const structs = decomp.map(o => {
          const pDeg = o.pente_valeur
            ? (o.pente_unite === "pourcent" ? Math.round(Math.atan(o.pente_valeur / 100) * 180 / Math.PI * 10) / 10 : o.pente_valeur)
            : undefined;
          const sansToit = ["terrasse", "etage", "balcon", "garde_corps", "sas"].includes(o.type);
          const p2 = [LT_DECOMP[o.type] || o.type, o.longueur + "x" + o.largeur + "m"];
          if (o.hauteur_murs) p2.push("hauteur " + o.hauteur_murs + "m");
          if (pDeg && sansToit === false) p2.push("pente " + pDeg + " degres");
          if (o.desc) p2.push(String(o.desc));
          return {
            type: o.type,
            faitageCardinal: o.faitage_cardinal || undefined,
            longueur: o.longueur, largeur: o.largeur,
            hauteur: o.hauteur_murs || undefined,
            faitageH: (typeof o.hauteur_faitage === "number" && o.hauteur_faitage > 0) ? o.hauteur_faitage : undefined,
            pente: (pDeg && sansToit === false) ? pDeg : undefined,
            couverture: (sansToit === false && o.couverture) || undefined,
            debord: (typeof o.debord_toiture_cm === "number" && o.debord_toiture_cm > 0) ? Math.round(o.debord_toiture_cm) / 100 : undefined,
            pos: (o.contre && o.cote) ? { contre: o.contre, cote: o.cote, facade: o.facade || null, alignement: o.alignement || null, decalage: (typeof o.decalage_m === "number" ? o.decalage_m : 0), faitage: o.faitage || "parallele" } : undefined,
            pose: (typeof o.pose_hauteur_m === "number" && Math.abs(o.pose_hauteur_m) > 0.01) ? o.pose_hauteur_m : undefined,
            appuis: (typeof o.pose_hauteur_m === "number" && o.pose_hauteur_m < -0.05) ? "murs" : undefined,
            desc: p2.join(", "),
          };
        });
        console.log("[DEVIA] Decomposition plan : " + structs.length + " ouvrages detectes");
        console.log("[DEVIA] Positions extraites : " + structs.map((s, k) => "V" + (k + 1) + (s.pos ? " contre V" + s.pos.contre + " cote " + s.pos.cote + " decalage " + s.pos.decalage + "m faitage " + s.pos.faitage : " libre")).join(" | "));
        setAnalyseResume(structs.map((s, k) => "V" + (k + 1) + " " + (LT_DECOMP[s.type] || s.type) + " " + s.longueur + "x" + s.largeur + "m" + (s.hauteur ? " h" + s.hauteur + "m" : " h?") + (s.debord ? " depasse " + Math.round(s.debord * 100) + "cm" : "") + (s.pos ? " - contre V" + s.pos.contre + ", " + (s.pos.facade ? "FACADE " + s.pos.facade + (s.pos.alignement ? " aligne " + s.pos.alignement : "") + ", " : "") + String(s.pos.cote).replace("_", " ") + ", faitage " + (s.pos.faitage || "?") + ", decalage " + (s.pos.decalage || 0) + "m" : "")).join(" | "));
        const completerHauteurs = (liste) => {
          const notes = [];
          for (let tour = 0; tour < 2; tour++) {
            for (let iH = 0; iH < liste.length; iH++) {
              const s = liste[iH];
              if (typeof s.hauteur === "number" && s.hauteur > 0) continue;
              if (typeof s.faitageH === "number" && s.faitageH > 0 && typeof s.pente === "number" && s.pente > 0 && s.largeur > 0) {
                const eg = Math.round((s.faitageH - (s.largeur / 2) * Math.tan(s.pente * Math.PI / 180)) * 100) / 100;
                if (eg > 1 && eg < s.faitageH) {
                  s.hauteur = eg;
                  notes.push("V" + (iH + 1) + " : egout " + eg + " m calcule depuis le faitage " + s.faitageH + " m et la pente " + s.pente + " deg");
                  continue;
                }
              }
              const numPorteur = (s.pos && s.pos.contre) ? s.pos.contre : 0;
              const porteur = numPorteur > 0 ? liste[numPorteur - 1] : null;
              if (s.type === "sas") {
                const hv = [];
                if (porteur && typeof porteur.hauteur === "number" && porteur.hauteur > 0) hv.push(porteur.hauteur);
                liste.forEach((a, k) => { if (a.pos && a.pos.contre === iH + 1 && typeof a.hauteur === "number" && a.hauteur > 0) hv.push(a.hauteur); });
                if (hv.length > 0) {
                  const hs = Math.round((Math.min.apply(null, hv) - 0.3) * 100) / 100;
                  if (hs > 1.8) {
                    s.hauteur = hs;
                    notes.push("V" + (iH + 1) + " (sas) : toit plat pose 30 cm sous l egout du volume le plus bas (" + hs + " m)");
                    continue;
                  }
                }
              }
              if (tour === 1 && porteur && typeof porteur.hauteur === "number" && porteur.hauteur > 0) {
                s.hauteur = porteur.hauteur;
                notes.push("V" + (iH + 1) + " : hauteur reprise du volume porteur V" + numPorteur + " (" + porteur.hauteur + " m) - A VERIFIER");
              }
            }
          }
          return notes;
        };
        const aEnterre = structs.some(s => typeof s.pose === "number" && s.pose < -0.05);
        const manqueBas = pagesNiveauBas.length > 0 && aEnterre === false;
        setAnalyseManqueBas(manqueBas);
        if (manqueBas) console.warn("[DEVIA] Plan de niveau bas page(s) " + pagesNiveauBas.join(", ") + " mais aucun volume enterre monte");
        const notesH = completerHauteurs(structs);
        if (notesH.length > 0) {
          notesH.forEach(t => console.warn("[DEVIA] Hauteur deduite - " + t));
          setAnalyseHauteursDeduites(notesH);
        } else { setAnalyseHauteursDeduites([]); }
        const verdictDecomp = verifierDecomposition(structs);
        setAnalyseVerdict(verdictDecomp);
        if (verdictDecomp.ok) console.log("[DEVIA] Verificateur : decomposition CONFORME");
        else { console.warn("[DEVIA] Verificateur : NON CONFORME -", verdictDecomp.erreurs.join(" | ")); setEditeurOuvert(true); setVolumeSel(0); }
        setEditionVolumes(structs.map(s => ({ ...s, pos: s.pos ? { ...s.pos } : undefined })));
        setFormType("custom");
        setFormStructures(structs);
        // Neutralise les champs mono-ouvrage : le code existant ci-dessous s'ignore alors tout seul
        j.type = null; j.longueur = null; j.largeur = null;
        j.hauteur_murs = null; j.hauteur_faitage = null;
        j.pente_valeur = null; j.pente = null; j.combles = null; j.murs = null;
      }
      if (j.type) setFormType(j.type);
      if (j.longueur) setFormLongueur(String(j.longueur));
      if (j.largeur) setFormLargeur(String(j.largeur));
      // Pente convertie AVANT la hauteur (la conversion faitage->murs en a besoin)
      const penteDegPourCalc = j.pente_valeur
        ? (j.pente_unite === "pourcent" ? Math.atan(j.pente_valeur / 100) * 180 / Math.PI : j.pente_valeur)
        : (j.pente || null);
      // Hauteur : priorite aux murs ; sinon conversion depuis le faitage (H_murs = H_faitage - fleche du toit)
      if (j.hauteur_murs) {
        setFormHauteur(String(j.hauteur_murs));
      } else if (j.hauteur_faitage && j.largeur && penteDegPourCalc) {
        const t2 = ["monopente", "appentis", "carport"].includes(j.type) ? 1 : 2; // 1 pan = largeur entiere, 2 pans = demi-largeur
        const fleche = (j.largeur / t2) * Math.tan((penteDegPourCalc * Math.PI) / 180);
        const hMurs = Math.round((j.hauteur_faitage - fleche) * 100) / 100;
        if (hMurs > 0.5) setFormHauteur(String(hMurs));
      } else if (j.hauteur_faitage) {
        // Sans largeur/pente on ne peut pas convertir : on note l'info dans les precisions
        setPrompt(prev => (prev ? prev + ". " : "") + "Hauteur au faitage relevee sur le plan : " + j.hauteur_faitage + " m (hauteur des murs a preciser)");
      }
      // Pente : conversion pourcentage -> degres si necessaire (notre unite interne = degres)
      let penteDeg = null;
      if (j.pente_valeur) {
        if (j.pente_unite === "pourcent") {
          penteDeg = Math.round(Math.atan(j.pente_valeur / 100) * 180 / Math.PI * 10) / 10;
        } else {
          penteDeg = j.pente_valeur;
        }
      } else if (j.pente) {
        penteDeg = j.pente; // compat ancien format
      }
      if (penteDeg) setFormPente(String(penteDeg));
      if (j.couverture) setFormCouverture(j.couverture);
      if (j.murs === "ossature_bois") setFormMurs("ossature_bois");
      if (j.combles && ["perdus", "amenageables", "habitables"].includes(j.combles)) setFormCombles(j.combles);
      if (j.essence && ["sapin", "epicea", "douglas", "chene", "meleze"].includes(j.essence)) setFormEssence(j.essence);
      if (j.nom_projet) setNomProjet(prev => prev ? prev : j.nom_projet);
      // Commune du cartouche : geocodage puis resolution comme un clic sur suggestion (declenche l'altitude)
      if (j.commune) {
        (async () => {
          try {
            const rC = await fetchBAN("q=" + encodeURIComponent(j.commune) + "&type=municipality&limit=1");
            if (rC && rC.ok) {
              const dC = await rC.json();
              const f = dC.features && dC.features[0];
              if (f && f.properties) {
                const s = {
                  ville: f.properties.city || f.properties.name,
                  codePostal: f.properties.postcode || "",
                  lat: f.geometry.coordinates[1],
                  lng: f.geometry.coordinates[0],
                  type: f.properties.type,
                  citycode: f.properties.citycode,
                };
                setCommuneChoisie(true);
                setCommune(s.ville + (s.codePostal ? " " + s.codePostal : ""));
                setAddressData(s);
                setCommuneSuggestions([]);
              }
            }
          } catch (e) { console.warn("[DEVIA] Commune du plan:", e); }
        })();
      }
      if (j.notes) setPrompt(prev => prev ? prev : ("D'apres le plan : " + j.notes));
      setAnalyseFichier("ok");
    } catch (e) {
      console.warn("[DEVIA] Analyse fichier:", e);
      setAnalyseErreur(e && e.message ? String(e.message) : "erreur inconnue");
      setAnalyseFichier("erreur");
    } finally {
      // NETTOYAGE DU STOCKAGE : les plans televerses ont fini leur office
      // (la lecture est terminee, le lien signe expire). On vide le dossier.
      try {
        const { data: { user: uPurge } } = await supabase.auth.getUser();
        if (uPurge) {
          const { data: restes } = await supabase.storage.from("plans").list(uPurge.id, { limit: 200 });
          if (Array.isArray(restes) && restes.length > 0) {
            const chemins = restes.map(r => uPurge.id + "/" + r.name);
            const { error: eRm } = await supabase.storage.from("plans").remove(chemins);
            if (eRm) console.warn("[DEVIA] Nettoyage du stockage impossible", eRm);
            else console.log("[DEVIA] Stockage nettoye : " + chemins.length + " plan(s) temporaire(s) supprime(s)");
          }
        }
      } catch (ePurge) { console.warn("[DEVIA] Nettoyage du stockage impossible", ePurge); }
    }
  };

// Charger les params depuis Supabase au demarrage
useEffect(() => {
  const loadParams = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setParamsLoaded(true); return; }
      const { data, error } = await supabase
        .from("profiles")
        .select("params")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) {
        console.error("Erreur chargement params :", error);
        setParamsLoaded(true);
        return;
      }
      if (data && data.params && Object.keys(data.params).length > 0) {
        setParams(prev => ({ ...prev, ...data.params }));
      }
      setParamsLoaded(true);
    } catch (e) {
      console.error("Erreur loadParams :", e);
      setParamsLoaded(true);
    }
  };
  loadParams();
}, []);

// Sauvegarde automatique des params dans Supabase avec debounce
useEffect(() => {
  if (!paramsLoaded) return; // Ne pas sauvegarder pendant le chargement initial
  if (paramsSaveTimerRef.current) clearTimeout(paramsSaveTimerRef.current);
  paramsSaveTimerRef.current = setTimeout(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setParamsSaving(true);
      const { error } = await supabase
        .from("profiles")
        .upsert({
          user_id: user.id,
          params: params,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
      if (error) {
        console.error("Erreur sauvegarde params :", error);
        setParamsSaving(false);
        return;
      }
      setParamsSavedAt(new Date());
      setTimeout(() => setParamsSaving(false), 300);
    } catch (e) {
      console.error("Erreur saveParams :", e);
      setParamsSaving(false);
    }
  }, 800); // Debounce 800ms
  return () => {
    if (paramsSaveTimerRef.current) clearTimeout(paramsSaveTimerRef.current);
  };
}, [params, paramsLoaded]);

const detectParams = (text) => {
const out = {};
if (/fermette|industriel/i.test(text)) out.type = "fermette";
else if (/traditionn/i.test(text)) out.type = "traditionnelle";
else if (/lamell/i.test(text)) out.type = "lamelle";
else if (/metal/i.test(text)) out.type = "metalique";
if (/tuile.*terre|terre.*cuite/i.test(text)) out.couverture = "tuile_terre";
else if (/tuile.*beton/i.test(text)) out.couverture = "tuile_beton";
else if (/ardoise/i.test(text)) out.couverture = "ardoise";
else if (/bac.*acier/i.test(text)) out.couverture = "bac_acier";
if (/sapin|épicéa/i.test(text)) out.essence = "sapin";
else if (/douglas/i.test(text)) out.essence = "douglas";
else if (/chene/i.test(text)) out.essence = "chene";
else if (/pin/i.test(text)) out.essence = "pin";
if (/perdus/i.test(text)) out.combles = "perdus";
else if (/amenages/i.test(text)) out.combles = "amenages";
else if (/amenageable/i.test(text)) out.combles = "amenageables";
const dims = text.match(/(\d+)[x](\d+)/);
if (dims) { out.longueur = parseInt(dims[1]); out.largeur = parseInt(dims[2]); }
const surf = text.match(/(\d+)\s*m2/);
if (surf) out.surface = parseInt(surf[1]);
const pt = text.match(/(\d+)\s*deg/);
if (pt) out.pente = parseInt(pt[1]);
return out;
};

// Extraction d'adresse via API gouv.fr (limite 50 req/sec, gratuit, pas de cle)
  // Auto-extraction de l'adresse depuis le prompt (debounce 1s)
  useEffect(() => {
    if (!prompt || prompt.trim().length < 10) {
      console.log("[DEVIA] Prompt trop court, pas d'extraction");
      return;
    }
    if (commune && commune.trim() !== "") {
      console.log("[DEVIA] Localisation déjà remplie, pas d'extraction");
      return;
    }

    if (prompt && prompt.indexOf("D'apres le plan") === 0) {
      console.log("[DEVIA] Description issue du plan : extraction adresse ignoree (commune lue sur le cartouche)");
      return;
    }
    console.log("[DEVIA] Debounce demarre, attente 1s avant extraction...");
    const timer = setTimeout(async () => {
      console.log("[DEVIA] Lancement extraction adresse pour:", prompt);
      setExtractingAddress(true);
      const extracted = await extractAddressFromPrompt(prompt);
      console.log("[DEVIA] Resultat extraction:", extracted);
      if (extracted && (!commune || commune.trim() === "")) {
        // On utilise le label complet (adresse complete si l'user en a tape une, sinon juste la ville)
        const valeurChamp = extracted.label || extracted.ville;
        console.log("[DEVIA] Remplissage du champ Localisation avec:", valeurChamp);
        setCommune(valeurChamp);
        setAddressData(extracted);
      }
      setExtractingAddress(false);
    }, 1000);

    return () => clearTimeout(timer);
  }, [prompt]);

  // Auto-recherche villes ET adresses quand l'utilisateur SAISIT la localisation (debounce 350ms)
  // -> propose une liste de suggestions (gestion des homonymes) au lieu de choisir直接
  useEffect(() => {
    const brut = (commune || "").trim();
    // CHAMP VIDE : on remet tout a zero (adresse, altitude, zones imposees)
    if (brut === "") {
      setCommuneSuggestions([]);
      setRechercheAdresse(false);
      if (addressData) {
        setAddressData(null);
        setSismiqueOfficiel("");
        setFormZoneNeige("");
        setFormZoneVent("");
        altitudeManuelle.current = false;
        setAltitude("200");
        console.log("[DEVIA] Localisation effacee : adresse, altitude et zones remises a zero");
      }
      return;
    }
    // Si l'utilisateur vient de cliquer une suggestion, on ne relance pas la recherche
    if (communeChoisie) { setCommuneChoisie(false); setRechercheAdresse(false); return; }
    // Si addressData correspond deja exactement, pas de recherche
    if (addressData && addressData.label === commune) { setRechercheAdresse(false); return; }
    // L API adresse demande 3 caracteres, et un numero seul (12, 1250) ne se cherche pas.
    // Dans ces deux cas on attend la suite SANS rien afficher et SANS rien reprocher.
    const numeroSeul = /^[0-9]{1,4}$/.test(brut);
    if (brut.length < 3 || numeroSeul === true) {
      setCommuneSuggestions([]);
      setRechercheAdresse(true);
      return;
    }
    setRechercheAdresse(true);
    const timer = setTimeout(async () => {
      const q = brut;
      try {
        // Deux requetes en parallele : les communes (gestion des homonymes) ET les
        // adresses completes, pour que la recherche trouve au fur et a mesure de la frappe.
        const reponses = await Promise.all([
          fetchBAN("q=" + encodeURIComponent(q) + "&type=municipality&limit=5"),
          fetchBAN("q=" + encodeURIComponent(q) + "&limit=8")
        ]);
        // Les deux hotes muets : c est le service qui est a terre, pas la saisie.
        setGeocodagePanne(reponses[0] === null && reponses[1] === null);
        const lire = async (rep) => {
          if (rep === null) return [];
          if (rep.ok === false) return [];
          try {
            const j = await rep.json();
            return (j && j.features) ? j.features : [];
          } catch (err) { return []; }
        };
        const featsVilles = await lire(reponses[0]);
        const featsAdresses = await lire(reponses[1]);
        const seen = new Set();
        const suggestions = [];
        const ajouter = (feat) => {
          const p = feat && feat.properties;
          if (p === undefined || p === null) return;
          if (p.score && p.score < 0.2) return;
          const estVille = (p.type === "municipality");
          // Les adresses d une meme commune partagent le citycode : on les distingue par leur id.
          const cle = estVille ? ("C:" + (p.citycode || p.label)) : ("A:" + (p.id || p.label));
          if (seen.has(cle)) return;
          seen.add(cle);
          suggestions.push({
            label: p.label,
            ville: p.city || p.name,
            codePostal: p.postcode || "",
            citycode: p.citycode || "",
            type: p.type || "",
            context: p.context || "", // ex: "74, Haute-Savoie, Auvergne-Rhone-Alpes"
            lat: feat.geometry.coordinates[1],
            lng: feat.geometry.coordinates[0],
            score: p.score
          });
        };
        for (const f of featsVilles) ajouter(f);
        for (const f of featsAdresses) ajouter(f);
        // Tri par pertinence ; a score egal la commune passe devant l adresse.
        suggestions.sort((a, b) => {
          const sa = (a.score || 0) + ((a.type === "municipality") ? 0.001 : 0);
          const sb = (b.score || 0) + ((b.type === "municipality") ? 0.001 : 0);
          return sb - sa;
        });
        const liste = suggestions.slice(0, 10);
        console.log("[DEVIA] Recherche adresse \"" + q + "\" -> " + liste.length + " resultat(s)",
          liste.map(x => (x.type || "?") + " | " + x.label));
        if (liste.length === 0) { setCommuneSuggestions([]); return; }
        // On affiche TOUJOURS la liste : c est elle qui montre ce qui a ete trouve.
        setCommuneSuggestions(liste);
        // On retient deja la meilleure piste si elle est franche, pour que les zones
        // soient calculees sans attendre le clic.
        const meilleure = liste[0];
        const franche = ((liste.length === 1) || ((meilleure.score || 0) >= 0.8));
        const codeActuel = (addressData && addressData.citycode) || "";
        const dejaBon = (meilleure.citycode === codeActuel);
        if (franche === true && dejaBon === false) setAddressData(meilleure);
      } catch (e) {
        console.warn("[DEVIA] Erreur recherche communes:", e);
      } finally {
        setRechercheAdresse(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [commune]);

  // ZONE SISMIQUE OFFICIELLE : API Georisques de l Etat, gratuite, sans cle, par code INSEE.
  // C est le seul des trois zonages disponible en donnee publique ; on ne le devine plus.
  useEffect(() => {
    const code = (addressData && addressData.citycode) || "";
    if (code === "") { setSismiqueOfficiel(""); return; }
    let annule = false;
    (async () => {
      try {
        const r = await fetch("https://georisques.gouv.fr/api/v1/zonage_sismique?code_insee=" + encodeURIComponent(code));
        if (r.ok === false) return;
        const j = await r.json();
        const z = (j && j.data && j.data[0] && j.data[0].code_zone) || "";
        if (annule === false && z !== "") {
          setSismiqueOfficiel(String(z));
          console.log("[DEVIA] Zone sismique officielle (Georisques) :", z);
        }
      } catch (e) {
        console.warn("[DEVIA] Georisques injoignable, zone sismique non confirmee", e);
      }
    })();
    return () => { annule = true; };
  }, [addressData]);

  // ARGILES ET RADON : la meme API Georisques, toujours sans cle.
  // Le retrait-gonflement des argiles decide des fondations (plots, semelles, hors-gel),
  // le radon concerne le vide sanitaire et la ventilation d un sous-sol.
  // VERIFIE LE 13/11 depuis un navigateur, sur Rumilly :
  //   - radon?code_insee=74225 -> data[0].classe_potentiel = "1". Ca marchait deja.
  //   - argiles?code_insee=...  -> 404 "no Route matched". CETTE ROUTE N EXISTE PAS :
  //     les argiles n ont jamais pu s afficher.
  //   - rga?latlon=5.94,45.86   -> {"codeExposition":"2","exposition":"Exposition moyenne"}
  //     Le retrait-gonflement se lit PAR POINT, pas par commune - normal, il varie
  //     d une parcelle a l autre - et l ordre est LONGITUDE puis latitude : dans l autre
  //     sens Georisques repond 200 avec un corps vide.
  useEffect(() => {
    const code = (addressData && addressData.citycode) || "";
    if (code === "") { setArgilesNiveau(""); setRadonClasse(""); return; }
    let annule = false;
    const premier = (obj, cles) => {
      if (obj === null || obj === undefined) return "";
      for (const c of cles) {
        const v = obj[c];
        if (v !== undefined && v !== null && String(v) !== "") return String(v);
      }
      return "";
    };
    const interroger = async (requete, cles, poser, libelle) => {
      try {
        const r = await fetch("https://georisques.gouv.fr/api/v1/" + requete);
        if (r.ok === false) return;
        // Un point hors de toute zone renvoie 200 avec un corps VIDE : json() lancerait
        // une exception et on afficherait a tort "Georisques injoignable".
        const txt = await r.text();
        if (txt.trim() === "") { if (annule === false) poser(""); return; }
        const j = JSON.parse(txt);
        const d = (j && j.data && j.data[0]) ? j.data[0] : j;
        const v = premier(d, cles);
        if (annule === false) {
          poser(v);
          if (v === "") console.log("[DEVIA] " + libelle + " : champ non reconnu, reponse brute =", j);
          else console.log("[DEVIA] " + libelle + " (Georisques) :", v);
        }
      } catch (e) {
        console.warn("[DEVIA] Georisques injoignable pour " + libelle, e);
      }
    };
    const latA = addressData && addressData.lat, lngA = addressData && addressData.lng;
    if (typeof latA === "number" && typeof lngA === "number") {
      // "Exposition moyenne" -> "moyenne" : se lit "Argiles : moyenne" dans le volet
      // et "argiles moyenne" dans le resume du bouton.
      interroger("rga?latlon=" + lngA + "," + latA, ["exposition", "codeExposition"],
        (v) => setArgilesNiveau(String(v).replace(/^Exposition\s+/i, "").toLowerCase()),
        "Retrait-gonflement des argiles");
    } else {
      setArgilesNiveau("");
    }
    interroger("radon?code_insee=" + encodeURIComponent(code), ["classe_potentiel"],
      setRadonClasse, "Potentiel radon");
    return () => { annule = true; };
  }, [addressData]);

  // Auto-remplissage de l'altitude quand addressData est mis a jour
  useEffect(() => {
    if (!addressData || !addressData.lat || !addressData.lng) return;
    // On n'ecrase l'altitude QUE si elle n'a pas ete saisie manuellement par l'utilisateur
    // (une altitude auto-remplie par une commune precedente doit etre remplacee par la nouvelle)
    if (altitudeManuelle.current && altitude && altitude.trim() !== "") {
      console.log("[DEVIA] Altitude saisie manuellement, pas de remplissage auto");
      return;
    }

    const fetchAltitude = async () => {
      try {
        let latAlt = addressData.lat, lngAlt = addressData.lng;
        // REGLE : adresse complete avec NUMERO saisie par l'utilisateur -> altitude du point exact du chantier.
        // Ville seule ou rue sans numero -> altitude du CENTRE de la commune (reference stable).
        if (addressData.type !== "housenumber" && addressData.citycode) {
          try {
            const urlC = "https://geo.api.gouv.fr/communes/" + addressData.citycode + "?fields=centre,mairie";
            const respC = await fetch(urlC);
            if (respC.ok) {
              const dataC = await respC.json();
              // MAIRIE en priorite : c'est le bourg reel. Le champ "centre" est le barycentre GEOMETRIQUE
              // de la commune (a Chamonix il tombe en pleine montagne a 1817m !)
              const pt = (dataC && dataC.mairie && dataC.mairie.coordinates) ? dataC.mairie
                : (dataC && dataC.centre && dataC.centre.coordinates) ? dataC.centre : null;
              if (pt) {
                lngAlt = pt.coordinates[0];
                latAlt = pt.coordinates[1];
                console.log("[DEVIA] Altitude basee sur la mairie/bourg de la commune", addressData.citycode);
              }
            }
          } catch (e) { console.warn("[DEVIA] Erreur centre commune:", e); }
        }
        console.log("[DEVIA] Recuperation altitude pour:", latAlt, lngAlt);
        const url = "https://api.open-meteo.com/v1/elevation?latitude=" + latAlt + "&longitude=" + lngAlt;
        const resp = await fetch(url);
        if (!resp.ok) {
          console.warn("[DEVIA] API altitude HTTP", resp.status);
          return;
        }
        const data = await resp.json();
        if (!data.elevation || !data.elevation.length) {
          console.warn("[DEVIA] API altitude pas de valeur");
          return;
        }
        const alt = Math.round(data.elevation[0]);
        console.log("[DEVIA] Altitude recuperee:", alt, "m");
        setAltitude(String(alt));
      } catch (e) {
        console.warn("[DEVIA] Erreur API altitude:", e);
      }
    };

    fetchAltitude();
  }, [addressData]);

  // Helper : extrait les morceaux du texte qui RESSEMBLENT à une adresse
  const extractAddressCandidates = (text) => {
    const candidates = [];

    // 1. Code postal (5 chiffres) eventuellement suivi d'une ville
    //    Ex: "75001 Paris" / "69001" / "13008"
    const cpMatch = text.match(/\b(\d{5})\s*([A-ZA-zÀ-ÿ][a-zà-ÿ\-\s']{2,30})?/);
    if (cpMatch) {
      candidates.push(cpMatch[0].trim());
    }

    // 2. Numéro + voie + reste : "12 rue Merciere Lyon" / "5 avenue Foch Paris"
    const adresseMatch = text.match(/\b(\d{1,4})\s+(rue|avenue|av\.?|boulevard|bd\.?|place|impasse|chemin|route|allee|all\.?|quai)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\-\s']{2,60})/i);
    if (adresseMatch) {
      candidates.push(adresseMatch[0].trim());
    }

    // 3. Noms propres : mots avec majuscule (probables villes)
    //    Ex: "Lyon", "Saint-Tropez", "La Croix-Valmer"
    //    On capture le mot + d'eventuels mots suivants commencant aussi par majuscule (Saint-Tropez, etc.)
    const mots = text.split(/[\s,;.()\[\]]+/);
    const motsAvecMaj = mots.filter(m => /^[A-ZÀ-Ÿ][a-zà-ÿ\-']{2,}/.test(m));
    // On garde les noms propres qui ne sont pas des matériaux/types connus
    const blacklist = new Set([
      // Types de constructions
      "Carport", "Charpente", "Garage", "Maison", "Toiture", "Abri", "Pergola",
      "Hangar", "Veranda", "Extension", "Ossature", "Cabanon", "Atelier",
      // Matériaux
      "Sapin", "Douglas", "Chene", "Pin", "Épicéa", "Melèze", "Mélèze",
      "Ardoise", "Tuile", "Bardeau", "Bac", "Acier", "Zinc", "Cuivre", "Plomb",
      "Beton", "Terre", "Cuite", "Lauze", "Shingle",
      // Types de charpente
      "Traditionnelle", "Fermette", "Industriel", "Industrielle", "Metalique", "Metallique",
      "Lamelle", "Lamellee", "Colle", "Massif", "Bois",
      // Etat travaux
      "Neuve", "Neuf", "Rénovation", "Refection", "Combles", "Perdus",
      "Amenagees", "Amenageables",
      // Adjectifs courants (faux positifs)
      "Petit", "Petite", "Grand", "Grande", "Nouveau", "Nouvelle",
      "Vieux", "Vieille", "Ancien", "Ancienne", "Beau", "Belle", "Bel",
      "Premier", "Premiere", "Second", "Seconde",
      // Autres
      "Pente", "Pentes", "Toit", "Faite", "Faitage", "Pignon", "Pignons",
      "Sablieres", "Sabliere", "Chevrons", "Chevron", "Pannes", "Panne",
      "Liteaux", "Liteau", "Arbalétriers", "Arbalétrier"
    ]);
    motsAvecMaj.forEach(m => {
      if (!blacklist.has(m)) candidates.push(m);
    });

    return candidates;
  };

  const extractAddressFromPrompt = async (text) => {
    if (!text || text.trim().length < 3) return null;

    // On pre-extrait les candidats (codes postaux, noms propres, adresses)
    const candidates = extractAddressCandidates(text);
    console.log("[DEVIA] Candidats extraits:", candidates);

    // Si pas de candidats, on essaie quand meme avec tout le texte en derniere chance
    const queries = candidates.length > 0 ? candidates : [text];

    // Pour chaque candidat, on interroge l'API jusqu'a trouver un match
    for (const query of queries) {
      try {
        // 1ere tentative : on PRIORISE les communes (type=municipality) pour eviter
        //    qu'un lieu-dit homonyme soit choisi (ex: "Chambery" -> lieu-dit du 49 au lieu de la ville 73)
        const isLikelyAddress = /\d{1,4}\s+(rue|avenue|av|boulevard|bd|place|impasse|chemin|route|allee|quai)/i.test(query);
        let data = null;
        if (!isLikelyAddress) {
          // requete commune d'abord
          const respMuni = await fetchBAN("q=" + encodeURIComponent(query) + "&type=municipality&limit=1");
          if (respMuni && respMuni.ok) {
            const dataMuni = await respMuni.json();
            if (dataMuni.features && dataMuni.features.length > 0) {
              data = dataMuni;
            }
          }
        }
        // 2eme tentative (fallback) : recherche generale si pas de commune trouvee ou si c'est une adresse complete
        if (!data) {
          const resp = await fetchBAN("q=" + encodeURIComponent(query) + "&limit=1");
          if (resp === null || resp.ok === false) continue;
          data = await resp.json();
        }
        if (!data.features || data.features.length === 0) {
          console.log("[DEVIA] Pas de feature pour:", query);
          continue;
        }
        const feat = data.features[0];
        console.log("[DEVIA] Query:", query, "-> Score:", feat.properties.score, "Label:", feat.properties.label);

        // Seuil adaptatif : 0.85 pour 1 mot seul, 0.5 pour plusieurs mots
        const motsCandidat = query.trim().split(/\s+/).length;
        const seuilMin = motsCandidat === 1 ? 0.85 : 0.5;
        if (!feat.properties.score || feat.properties.score < seuilMin) {
          console.log("[DEVIA] Score", feat.properties.score, "<", seuilMin, "pour:", query, "(", motsCandidat, "mot(s)) -> rejete");
          continue;
        }

        return {
          label: feat.properties.label,
          ville: feat.properties.city || feat.properties.name,
          codePostal: feat.properties.postcode || "",
          citycode: feat.properties.citycode || "",
          type: feat.properties.type || "",
          lat: feat.geometry.coordinates[1],
          lng: feat.geometry.coordinates[0],
          score: feat.properties.score
        };
      } catch (e) {
        console.warn("[DEVIA] Erreur API pour", query, ":", e);
        continue;
      }
    }

    console.log("[DEVIA] Aucun candidat n'a donne un resultat exploitable");
    return null;
  };

  const handleCreateGroup = async () => {
    const nom = newGroupName.trim();
    if (!nom) {
      setGroupError("Le nom est obligatoire");
      return;
    }
    if (nom.length > 50) {
      setGroupError("Le nom est trop long (50 caracteres maximum)");
      return;
    }
    setSavingGroup(true);
    setGroupError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setGroupError("Vous devez etre connecte");
        setSavingGroup(false);
        return;
      }

      if (editingGroupId) {
        // Mode EDITION
        const { error } = await supabase
          .from("groupes_projets")
          .update({ nom, updated_at: new Date().toISOString() })
          .eq("id", editingGroupId)
          .eq("user_id", user.id);
        if (error) {
          console.error("Erreur edition groupe:", error);
          setGroupError("Erreur : " + (error.message || "echec de la modification"));
          setSavingGroup(false);
          return;
        }
        // Met a jour le groupe dans la liste
        setGroupes(prev => prev.map(g => g.id === editingGroupId ? { ...g, nom } : g).sort((a, b) => a.nom.localeCompare(b.nom)));
      } else {
        // Mode CREATION
        const { data, error } = await supabase
          .from("groupes_projets")
          .insert([{ user_id: user.id, nom }])
          .select()
          .single();
        if (error) {
          console.error("Erreur creation groupe:", error);
          setGroupError("Erreur : " + (error.message || "echec de la creation"));
          setSavingGroup(false);
          return;
        }
        setGroupes(prev => [...prev, data].sort((a, b) => a.nom.localeCompare(b.nom)));
        setSelectedGroupe(data.id);
        // Si on creait depuis une card projet, on assigne le projet à ce nouveau groupe
        if (pendingAssignProjectId) {
          await assignProjectToGroup(pendingAssignProjectId, data.id);
          setPendingAssignProjectId(null);
        }
      }

      // Reset modale
      setShowGroupModal(false);
      setNewGroupName("");
      setEditingGroupId(null);
      setSavingGroup(false);
    } catch (e) {
      console.error("Erreur handleCreateGroup:", e);
      setGroupError("Erreur inattendue");
      setSavingGroup(false);
    }
  };

  // Suppression d'un groupe (les projets reviennent a 'Sans groupe')
  const handleRenameProject = async () => {
    if (!renameProjectModal) return;
    const newName = renameProjectName.trim();
    if (!newName) { setRenameError("Le nom est obligatoire"); return; }
    if (newName.length > 120) { setRenameError("Le nom est trop long (120 caracteres maximum)"); return; }
    setSavingRename(true);
    setRenameError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setRenameError("Vous devez etre connecte"); setSavingRename(false); return; }
      const { error } = await supabase
        .from("projects")
        .update({ nom: newName, updated_at: new Date().toISOString() })
        .eq("id", renameProjectModal.id)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erreur renommage projet:", error);
        setRenameError("Erreur : " + (error.message || "echec du renommage"));
        setSavingRename(false);
        return;
      }
      setProjects(prev => prev.map(p => p.id === renameProjectModal.id ? { ...p, nom: newName } : p));
      setRenameProjectModal(null);
      setRenameProjectName("");
      setSavingRename(false);
    } catch (e) {
      console.error("Erreur handleRenameProject:", e);
      setRenameError("Erreur inattendue");
      setSavingRename(false);
    }
  };

  const handleAvatarUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    // Validation
    if (!file.type.startsWith("image/")) {
      alert("Veuillez selectionner une image");
      return;
    }
    if (file.size > 2097152) {
      alert("L'image est trop grande (2 Mo maximum)");
      return;
    }

    setUploadingAvatar(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        alert("Vous devez etre connecte");
        setUploadingAvatar(false);
        return;
      }

      // Supprimer les anciens avatars de l'utilisateur
      const { data: existingFiles } = await supabase.storage
        .from("avatars")
        .list(user.id + "/");
      if (existingFiles && existingFiles.length > 0) {
        const pathsToRemove = existingFiles.map(f => user.id + "/" + f.name);
        await supabase.storage.from("avatars").remove(pathsToRemove);
      }

      // Upload nouveau fichier
      const ext = file.name.split(".").pop().toLowerCase();
      const filePath = user.id + "/avatar." + ext;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, { upsert: true, cacheControl: "0" });

      if (uploadError) {
        console.error("Erreur upload avatar:", uploadError);
        alert("Erreur lors de l'upload");
        setUploadingAvatar(false);
        return;
      }

      // Recuperer l'URL publique
      const { data: { publicUrl } } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      // Ajouter cachebuster pour forcer le refresh
      const publicUrlWithBuster = publicUrl + "?t=" + Date.now();

      // Update profile
      const { error: updateError } = await supabase
        .from("profiles")
        .upsert({ user_id: user.id, avatar_url: publicUrlWithBuster, updated_at: new Date().toISOString() }, { onConflict: "user_id" });

      if (updateError) {
        console.error("Erreur update profile:", updateError);
        alert("Photo uploadee mais erreur de sauvegarde");
        setUploadingAvatar(false);
        return;
      }

      setAvatarUrl(publicUrlWithBuster);
      setUploadingAvatar(false);
    } catch (e) {
      console.error("Erreur handleAvatarUpload:", e);
      alert("Erreur inattendue");
      setUploadingAvatar(false);
    }
  };

  const handleAvatarDelete = async () => {
    if (!confirm("Supprimer la photo de profil ?")) return;
    setUploadingAvatar(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Supprimer du Storage
      const { data: existingFiles } = await supabase.storage
        .from("avatars")
        .list(user.id + "/");
      if (existingFiles && existingFiles.length > 0) {
        const pathsToRemove = existingFiles.map(f => user.id + "/" + f.name);
        await supabase.storage.from("avatars").remove(pathsToRemove);
      }

      // Update profile (avatar_url = null)
      await supabase
        .from("profiles")
        .upsert({ user_id: user.id, avatar_url: null, updated_at: new Date().toISOString() }, { onConflict: "user_id" });

      setAvatarUrl(null);
      setUploadingAvatar(false);
    } catch (e) {
      console.error("Erreur handleAvatarDelete:", e);
      setUploadingAvatar(false);
    }
  };

  const assignProjectToGroup = async (projectId, groupeId) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase
        .from("projects")
        .update({ groupe_id: groupeId, updated_at: new Date().toISOString() })
        .eq("id", projectId)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erreur assignation groupe:", error);
        return;
      }
      // Met a jour l'etat local
      setProjects(prev => prev.map(p => p.id === projectId ? { ...p, groupe_id: groupeId } : p));
      setOpenProjectGroupDropdown(null);
    } catch (e) {
      console.error("Erreur assignProjectToGroup:", e);
    }
  };

  const handleDeleteGroup = async () => {
    if (!deleteConfirmGroup) return;
    setDeletingGroup(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setDeletingGroup(false);
        return;
      }
      const { error } = await supabase
        .from("groupes_projets")
        .delete()
        .eq("id", deleteConfirmGroup.id)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erreur suppression groupe:", error);
        alert("Erreur lors de la suppression du groupe");
        setDeletingGroup(false);
        return;
      }
      // Retire le groupe de la liste
      setGroupes(prev => prev.filter(g => g.id !== deleteConfirmGroup.id));
      // Si c'etait le groupe selectionne, retour a 'Tous'
      if (selectedGroupe === deleteConfirmGroup.id) setSelectedGroupe("all");
      // Met a jour les projets : ceux qui etaient dans ce groupe -> groupe_id null
      setProjects(prev => prev.map(p => p.groupe_id === deleteConfirmGroup.id ? { ...p, groupe_id: null } : p));
      setDeleteConfirmGroup(null);
      setDeletingGroup(false);
    } catch (e) {
      console.error("Erreur handleDeleteGroup:", e);
      setDeletingGroup(false);
    }
  };

// ===== BRIQUES REUTILISABLES DE GENERATION (solo + multi-ouvrages) =====
  const buildDeviaPrompt = (fp) => {
    const zoneInfo = getZone(commune, altitude, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent);
    // Construction de la liste de prix selon le choix utilisateur
    let prixList = [];
    let catalogSource = "marche";
    if (catalogChoice === "marche") {
      prixList = marchePrix;
      catalogSource = "marche";
    } else if (catalogChoice === "perso") {
      if (completeWithMarket) {
        // Catalogue perso prioritaire, complete par marche pour les manquants
        prixList = [...catalogueEntreprise];
        const designationsPerso = new Set(catalogueEntreprise.map(p => (p.designation + "|" + (p.dimensions || "")).toLowerCase()));
        marchePrix.forEach(m => {
          const key = (m.designation + "|" + (m.dimensions || "")).toLowerCase();
          if (!designationsPerso.has(key)) {
            prixList.push(m);
          }
        });
        catalogSource = "perso+marche";
      } else {
        prixList = catalogueEntreprise;
        catalogSource = "perso";
      }
    }

    // Format compact pour le prompt (economiser les tokens)
    const prixListText = prixList.length > 0
      ? prixList.map(p => `- ${p.categorie} | ${p.designation} | ${p.dimensions || "-"} | ${p.unite} | ${Number(p.prix_ht).toFixed(2)} EUR`).join("\n")
      : "Aucun catalogue fourni - estimé les prix toi-meme.";

    const systemPrompt = "Tu es DEVIA, expert charpente bois. Genere un devis professionnel EN FRANCAIS. " +
"DETECTION DU TYPE DE PROJET : analyse la description et choisis 1 valeur pour type_projet : " +
"'carport' (carport, abri voiture, auvent ouvert sans murs, structure sur poteaux, toit 1 pan), " +
"'charpente_trad' (charpente traditionnelle de maison, toit 2 pans avec murs), " +
"'monopente' (batiment ferme avec murs et toit a 1 SEULE pente, atelier, garage), " +
"'hangar' (hangar agricole, batiment industriel, grand volume couvert, poteaux + 2 pans sans murs), " +
"'appentis' (toit 1 pan ACCOLE a un mur existant, terrasse couverte, abri a bois contre une maison), " +
"'4_pans' (toit en croupe a 4 pentes, maison pavillon, toit avec aretiers), " +
"'terrasse' (terrasse bois exterieure, plancher exterieur sur plots ou poteaux, deck, SANS toit), " +
"'etage' (plancher d'etage interieur, solivage, mezzanine, plancher bois porteur dans un batiment), " +
"'sas_liaison' (sas de liaison a TOIT PLAT entre deux batiments accoles : genere UNIQUEMENT 2 murailleres fixees aux murs voisins, des solives entre elles entraxe 50 cm, panneau de toiture et etancheite, visserie et fixations - PAS de pannes, PAS de chevrons, PAS de fermes, PAS de couverture tuiles), " +
"'balcon' (balcon bois en porte-a-faux fixe a une facade, avancee exterieure en console), " +
"'garde_corps' (garde-corps seul, rambarde, balustrade bois, remplacement de garde-corps existant), " +
"'abri' (abri jardin, abri petit volume), " +
"'autre' (si rien ne correspond clairement). " +
"IMPORTANT : si la description mentionne 'monopente' ou '1 seule pente' avec des murs, utilise 'monopente'. Si elle mentionne 'accole', 'contre un mur', 'contre la maison', utilise 'appentis'. " +
"\n\nCATALOGUE DE PRIX A UTILISER (source: " + catalogSource + ") :\n" + prixListText + "\n\n" +
(catalogSource === "perso" ?
  // MODE STRICT : que le catalogue perso, pas d'invention
  "REGLES PRIX (MODE STRICT - CATALOGUE PERSO UNIQUEMENT) : " +
  "1) INTERDICTION ABSOLUE d'inventer un prix ou de creer un poste pour un matériau qui n'est PAS dans le catalogue ci-dessus. " +
  "2) Tu DOIS uniquement creer des postes correspondant aux materiaux LISTES dans le catalogue. " +
  "3) Le prix unitaire HT doit correspondre EXACTEMENT au prix du catalogue. " +
  "4) Si tu n'as pas assez de materiaux pour faire un devis complet (par exemple, pas de tuiles, pas de fixations), ne genere QUE les postes pour lesquels tu as un matériau dans le catalogue. " +
  "5) Le devis sera donc PARTIEL. C'est ok et voulu. " +
  "6) Adapte les quantites au projet decrit. " +
  "7) Dans le tableau 'notes' du JSON, AJOUTE en premiere note : 'Devis partiel : seuls les materiaux de votre catalogue sont inclus. Les postes manquants doivent etre completes manuellement ou en activant l option Compléter avec marche.' " +
  "8) Genere entre 3 et 8 postes (selon le nombre de materiaux disponibles). "
  :
  // MODE NORMAL : avec complement marche
  "REGLES PRIX : 1) Pour chaque poste de devis, utilise EN PRIORITE un matériau du catalogue ci-dessus si disponible. " +
  "2) Le prix unitaire HT doit correspondre exactement au prix du catalogue. " +
  "3) Si un matériau necessaire n'existe pas dans le catalogue, estimé le prix au mieux mais signale-le dans les notes. " +
  "4) Adapte les quantites au projet decrit. "
) +
"Type=" + (fp.type || "traditionnelle") + ", Couverture=" + (fp.couverture || "tuile_terre") + ", Essence=" + (fp.essence || "sapin") + ", Combles=" + (fp.combles || "perdus") + ". " +
"Commune=" + commune + ", Altitude=" + altitude + "m, Zone neige=" + zoneInfo.neige + " sk=" + (zoneInfo.skAltitude != null ? zoneInfo.skAltitude : zoneInfo.sk) + "kN/m2, Vent=" + zoneInfo.vent + " qb=" + zoneInfo.qb + "kN/m2. " +
(fp.longueur ? "Dimensions=" + fp.longueur + "x" + fp.largeur + "m. " : "") +
(fp.pente ? "Pente=" + fp.pente + "deg. " : "") +
(fp.debord ? "DepasseToiture=" + fp.debord + "m (rallonge la couverture en egout et en rives). " : "") +
"Reponds UNIQUEMENT avec un objet JSON valide, sans markdown, sans backticks, sans texte avant ou apres. Format exact : " +
'{"projet":{"description":"texte","commune":"' + commune + '","longueur":10,"largeur":8,"hauteur":3,"pente":35,"surface":80,' +
'"type":"' + (fp.type || "traditionnelle") + '","couverture":"' + (fp.couverture || "tuile_terre") + '",' +
'"essence":"' + (fp.essence || "sapin") + '","combles":"' + (fp.combles || "perdus") + '",' +
'"type_projet":"carport_OU_charpente_trad_OU_monopente_OU_hangar_OU_appentis_OU_4_pans_OU_abri_OU_sas_liaison_OU_autre"},' +
'"postes":[{"categorie":"Etude|Charpente|Couverture|Etancheite|Quincaillerie|Bardage|Pose","designation":"Exemple","unite":"ml","quantite":10,"prixUnitaireHT":45,"totalHT":450}],' +
"REGLE CATEGORIES : chaque poste porte une categorie parmi Etude, Charpente, Couverture, Etancheite, Quincaillerie, Bardage, Pose. Repartis finement : ecran sous-toiture et membranes en Etancheite, sabots/connecteurs/visserie en Quincaillerie, main d'oeuvre en Pose, calculs et plans en Etude. " +
"STOCK BOIS FOURNISSEUR (longueurs commerciales) : contrecolle C24 jusqu'a 13,00 m - lamelle-colle GL24H 8,00/10,00/12,50 m - KVH C24 jusqu'a 13,00 m - ossature 5,10/6,00 m - poutre en I jusqu'a 13,00 m - poutre meleze etuve C20 jusqu'a 10,00 m - massif brut VAHC 4,00/5,00/6,00 m - LVL S jusqu'a 13,50 m. Une panne peut donc etre d'une seule piece jusqu'a 13 m en contrecolle ; au-dela, prevois un poste de raboutage. Quand le metre fournit une reference stock pour une piece, recopie-la dans la designation du poste. " +
'"totaux":{"totalHT":12000,"tva":2400,"totalTTC":14400},"temps_fabrication_h":24,"temps_pose_h":16,"notes":["Note 1"]}. ' +
"Genere 12 a 18 postes realistes avec prix marche francais 2024. " +
"ESTIMATION TEMPS : Tu DOIS aussi estimer le temps de fabrication en atelier (debit, assemblage des pieces) et le temps de pose sur chantier (montage de la charpente) en HEURES. " +
"Base tes estimations sur la complexite du projet, la surface, le type de charpente, le nombre de pieces. " +
"Pour une charpente traditionnelle standard : compter environ 0.8-1.2h de fabrication par m2 + 0.5-0.8h de pose par m2. " +
"Pour un carport simple : 0.4-0.6h fabrication par m2 + 0.3-0.5h pose par m2. Pour une monopente (atelier/garage avec 1 pente) : 0.5-0.7h fabrication par m2 + 0.4-0.6h pose par m2. Pour un hangar (batiment agricole, grande portee, poteaux + 2 pans) : 0.3-0.5h fabrication par m2 + 0.25-0.4h pose par m2. Pour un appentis (toit accole a mur existant, terrasse couverte, abri a bois) : 0.4-0.6h fabrication par m2 + 0.35-0.5h pose par m2. Pour un toit 4 pans / croupe (plus complexe, aretiers) : 1.0-1.4h fabrication par m2 + 0.6-0.9h pose par m2. " +
"Ajuste selon les specificites (pente forte, combles amenages, essence difficile = +20%). " +
"AJOUTE ces 2 valeurs dans le JSON apres totaux : \"temps_fabrication_h\":XX, \"temps_pose_h\":XX (entiers). " +
"IMPORTANT: Reponds UNIQUEMENT avec le JSON, rien d autre.";
    return { systemPrompt, catalogSource };
  };

  const callDeviaIA = async (systemPrompt, userContent, modele) => {
    // L hebergeur coupe une fonction au-dela de son temps autorise : si la generation depasse,
    // on relance aussitot en mode rapide plutot que de rendre la main a l utilisateur.
    const corpsDevis = (rapide) => {
      const obj = {
        model: modele || "claude-sonnet-5",
        max_tokens: rapide ? 12000 : 20000,
        output_config: { effort: rapide ? "low" : "medium" },
        system: systemPrompt,
        messages: [{ role: "user", content: userContent }],
      };
      if (rapide === false) obj.thinking = { type: "adaptive" };
      return JSON.stringify(obj);
    };
    const tDevis = Date.now();
    let response = null;
    let rapideD = false;
    for (let essaiD = 1; essaiD <= 3; essaiD++) {
      try {
        response = await fetch("/api/chat", {
          method: "POST",
          headers: await enTetesIA(),
          body: corpsDevis(rapideD),
        });
      } catch (eNetD) {
        const secN = Math.round((Date.now() - tDevis) / 1000);
        console.warn("[DEVIA] Devis : connexion perdue apres " + secN + " s (essai " + essaiD + " sur 3)", eNetD);
        if (essaiD === 3) throw new Error("Connexion perdue pendant la generation du devis (" + secN + " s) - relance la generation");
        rapideD = true;
        await new Promise(r => setTimeout(r, 2000));
        continue;
      }
      if ((response.status === 504 || response.status === 502) && essaiD < 3) {
        console.warn("[DEVIA] Devis : coupe par l hebergeur apres " + Math.round((Date.now() - tDevis) / 1000) + " s - nouvelle tentative en mode rapide");
        rapideD = true;
        continue;
      }
      break;
    }
    console.log("[DEVIA] Devis : reponse en " + Math.round((Date.now() - tDevis) / 1000) + " s" + (rapideD ? " (mode rapide)" : ""));
    if (response.status === 504 || response.status === 502) {
      throw new Error("La generation a depasse le temps autorise par l hebergeur, meme en mode rapide. Relance la generation.");
    }
    if (!response.ok) {
      const errText = await response.text();
      throw new Error("Erreur serveur " + response.status + " : " + errText.substring(0, 150));
    }
    const data = await response.json();
    if (data && data.type === "error" && data.error) {
      const et = data.error.type || "";
      if (et === "overloaded_error") throw new Error("Les serveurs sont temporairement surcharges. Reessaie dans quelques instants.");
      if (et === "rate_limit_error") throw new Error("Trop de demandes en peu de temps. Patiente un instant avant de reessayer.");
      throw new Error("Erreur du service IA : " + (data.error.message || et || "inconnue") + ". Reessaie dans un moment.");
    }
    const textBlock = (data.content && Array.isArray(data.content))
      ? data.content.find(b => b && b.type === "text" && b.text)
      : null;
    if (!textBlock && data.stop_reason === "max_tokens") {
      throw new Error("Le modele a epuise son budget de generation. Reessaie - si ca persiste, contacte le support.");
    }
    const text = (textBlock && textBlock.text) ? textBlock.text : "";
    if (!text) throw new Error("Reponse vide du serveur. Vérifié la cle API dans Vercel.");
    const clean = text.replace(/\x60\x60\x60json|\x60\x60\x60/g, "").trim();
    // Extraction equilibree : du premier { jusqu'a l'accolade fermante correspondante
    const start = clean.indexOf("{");
    if (start < 0) throw new Error("Reponse inattendue : " + clean.substring(0, 120));
    let depth = 0, end = -1, inStr = false, esc = false;
    for (let i = start; i < clean.length; i++) {
      const ch = clean[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) {
      throw new Error("Le devis genere est incomplet (reponse tronquee). Reessaie - si ca persiste, simplifie le plan ou la description.");
    }
    const parsed = JSON.parse(clean.substring(start, end + 1));
    return { parsed, data };
  };

  // ===== GENERATION MULTI-OUVRAGES : 1 appel IA par structure, fusion cote code =====
  const handleGenerateMulti = async (structures) => {
    if (!structures || structures.length === 0) return;
    setShowQuestions(false);
    setLoading(true);
    setLoadingStep(0);
    setLoadingProgress(3);
    setError(null);

    try {
      const devisParOuvrage = [];
      let tokensInTotal = 0, tokensOutTotal = 0;
      let catalogSourceGlobal = "marche";

      for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        setLoadingStep(Math.min(4, i + 1));
        setLoadingProgress(Math.round(5 + (i / structures.length) * 85));
        ajusterProlongements(structures);
        const fp = {
          type: s.type, couverture: s.couverture, essence: s.essence, finition: s.finition,
          combles: s.combles, longueur: s.longueur, largeur: s.largeur, hauteur: s.hauteur,
          pente: s.pente, debord: s.debord, description: s.desc,
        };
        const { systemPrompt, catalogSource } = buildDeviaPrompt(fp);
        catalogSourceGlobal = catalogSource;
        let contenuOuvrage = fp.description || "Genere un devis pour cet ouvrage.";
        try {
          const ziO = getZone(commune, altitude, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent);
          const texteMetreO = metreTexteDepuisParams({ ...fp, sk: ziO ? ziO.sk : undefined, dS: ziO ? ziO.dS : undefined, altitude: altitude });
          if (texteMetreO) contenuOuvrage += "\n\n" + texteMetreO;
        } catch (eMO) { console.warn("[DEVIA] Metre moteur indisponible (ouvrage)", eMO); }
        const { parsed, data } = await callDeviaIA(systemPrompt, contenuOuvrage);
        tokensInTotal += (data.usage && data.usage.input_tokens) || 0;
        tokensOutTotal += (data.usage && data.usage.output_tokens) || 0;
        // Harmonisation par ouvrage : sections des designations = moteur unique (conseillees)
        const ziH = getZone(commune, altitude, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent);
        harmoniserSectionsDevis(parsed, ziH ? ziH.sk : 0.45, ziH ? ziH.dS : 0, fp);
        devisParOuvrage.push(parsed);
      }

      setLoadingProgress(92);

      // ===== FUSION DETERMINISTE =====
      const postesFusion = [];
      const notesFusion = [];
      let htTotal = 0, tvaTotal = 0, ttcTotal = 0, fabTotal = 0, poseTotal = 0;
      devisParOuvrage.forEach((d, i) => {
        const num = i + 1;
        const label = "Ouvrage " + num + " - ";
        (d.postes || []).forEach(p => {
          postesFusion.push({ ...p, designation: label + (p.designation || "") });
        });
        const sousHT = (d.postes || []).reduce((acc, p) => acc + (Number(p.totalHT) || 0), 0);
        notesFusion.push("Ouvrage " + num + " (" + ((d.projet && d.projet.description) || structures[i].desc) + ") : sous-total HT " + sousHT.toFixed(2) + " EUR");
        if (d.totaux) {
          htTotal += Number(d.totaux.totalHT) || 0;
          tvaTotal += Number(d.totaux.tva) || 0;
          ttcTotal += Number(d.totaux.totalTTC) || 0;
        }
        fabTotal += Number(d.temps_fabrication_h) || 0;
        poseTotal += Number(d.temps_pose_h) || 0;
        (d.notes || []).forEach(n => notesFusion.push("Ouvrage " + num + " : " + n));
      });

      const p1 = devisParOuvrage[0].projet || {};
      const fusion = {
        projet: { ...p1, description: "Projet multi-ouvrages (" + structures.length + " structures) : " + structures.map((s, i) => "Ouvrage " + (i + 1) + " = " + (LABELS_TYPE[s.type] || s.type)).join(", ") },
        postes: postesFusion,
        totaux: { totalHT: Math.round(htTotal * 100) / 100, tva: Math.round(tvaTotal * 100) / 100, totalTTC: Math.round(ttcTotal * 100) / 100 },
        temps_fabrication_h: fabTotal,
        temps_pose_h: poseTotal,
        notes: notesFusion,
        _ouvrages: devisParOuvrage,
        _catalogSource: catalogSourceGlobal,
      };

      const TYPE_TO_PROJET = { traditionnelle: "charpente_trad", fermette: "charpente_trad", monopente: "monopente", carport: "carport", hangar: "hangar", appentis: "appentis", "4_pans": "4_pans", terrasse: "terrasse", etage: "etage", balcon: "balcon", sas: "sas_liaison" };
      const ouvrages3D = structures.map((s, i) => ({
        longueur: s.longueur, largeur: s.largeur, hauteur: s.hauteur, pente: s.pente,
        couverture: s.couverture, essence: s.essence, finition: s.finition || undefined, murs: s.murs, pignon: s.pignon || undefined, appuis: s.appuis || undefined, remede: s.remede || undefined, debord: s.debord || undefined,
        carport_pans: s.carport_pans || undefined, carport_faitage: s.carport_faitage || undefined, carport_croupe: s.carport_croupe || undefined, debord_cotes: s.debord_cotes || undefined,
        pos: s.pos || undefined,
        pose: s.pose || undefined,
        faitageCardinal: s.faitageCardinal || undefined,
        type_projet: TYPE_TO_PROJET[s.type] || ((devisParOuvrage[i] && devisParOuvrage[i].projet && devisParOuvrage[i].projet.type_projet) || "charpente_trad"),
      }));
      fusion._ouvrages3D = ouvrages3D; // persiste dans devis_data (rechargement 3D multi)
      if (formDelardement === "") { fusion._delardement = undefined; } else { fusion._delardement = parseFloat(formDelardement); }
      if (formDebordPanne === "") { fusion._debordPanne = undefined; } else { fusion._debordPanne = parseFloat(formDebordPanne); }
      if (formFinitionMur) fusion._finitionMur = formFinitionMur;
      if (formCarportPans) fusion._carportPans = formCarportPans;
      if (formCarportFaitage) fusion._carportFaitage = formCarportFaitage;
      if (formCarportCroupe) fusion._carportCroupe = formCarportCroupe;
      if (formDebordCotes) fusion._debordCotes = formDebordCotes;
      if (zoneInfo) { fusion._sk = zoneInfo.sk; fusion._dS = zoneInfo.dS; }
      setResult(fusion);
      setView3DParams({
        longueur: p1.longueur || structures[0].longueur || 10,
        largeur: p1.largeur || structures[0].largeur || 8,
        hauteur: p1.hauteur || structures[0].hauteur || 3,
        pente: p1.pente || structures[0].pente || 35,
        type_projet: p1.type_projet || "autre",
        couverture: p1.couverture || structures[0].couverture || "tuile_terre",
        carport_pans: (structures[0] && structures[0].carport_pans) || undefined,
        carport_faitage: (structures[0] && structures[0].carport_faitage) || undefined,
        carport_croupe: (structures[0] && structures[0].carport_croupe) || undefined,
        debord_cotes: formDebordCotes || undefined,
        ouvrages: ouvrages3D,
        finition_mur: formFinitionMur || undefined,
        delardement: formDelardement === "" ? undefined : parseFloat(formDelardement),
        debord_panne: formDebordPanne === "" ? undefined : parseFloat(formDebordPanne),
        sk: zoneInfo ? zoneInfo.sk : undefined,
        dS: zoneInfo ? zoneInfo.dS : undefined,
      });

      // Sauvegarde Supabase (projet fusionne)
      (async () => {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const newProject = {
              user_id: user.id,
              nom: nomProjet.trim() || fusion.projet.description || "Projet multi-ouvrages",
              commune: p1.commune || commune,
              longueur: p1.longueur || null, largeur: p1.largeur || null,
              hauteur: p1.hauteur || null, pente: p1.pente || null, surface: p1.surface || null,
              type_charpente: "multi",
              groupe_id: formGroupe || null,
              total_ttc: fusion.totaux.totalTTC, total_ht: fusion.totaux.totalHT,
              devis_data: fusion,
              tokens_in: tokensInTotal, tokens_out: tokensOutTotal,
            };
            const { data: inserted, error: insertError } = await supabase.from("projects").insert(newProject).select().single();
            if (!insertError && inserted) {
              // La consommation est desormais ecrite par la passerelle, une ligne par appel IA
              // avec le usage reel d Anthropic. Le navigateur ne fait plus que relire.
              rechargerUsageLogs();
              setProjects(prev => [{
                id: inserted.id, nom: inserted.nom, commune: inserted.commune || "",
                date: inserted.created_at ? inserted.created_at.split("T")[0] : "",
                ttc: inserted.total_ttc || 0,
                dims: structures.length + " ouvrages",
                devis_data: inserted.devis_data,
              }, ...prev]);
            }
          }
        } catch (e) { console.error("Erreur sauvegarde multi:", e); }
      })();

      setLoadingProgress(100);
      setActiveResultTab("devis");
    } catch (e) {
      setError("Erreur (generation multi-ouvrages) : " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (finalParams) => {
setShowQuestions(false);
setLoading(true);
setLoadingStep(0);
setLoadingProgress(0);
setError(null);

// Simulation de progression par etapes
// Etape 0: Analyse de la demande (0-1.5s)
// Etape 1: Calcul de la zone climatique (1.5-3s)
// Etape 2: Génération du modele 3D (3-5s)
// Etape 3: Création du devis IA (5-7s)
// Etape 4: Finalisation (7s+ jusqu'a la fin de l'API)
const stepTimers = [];
stepTimers.push(setTimeout(() => { setLoadingStep(1); setLoadingProgress(20); }, 1500));
stepTimers.push(setTimeout(() => { setLoadingStep(2); setLoadingProgress(40); }, 3000));
stepTimers.push(setTimeout(() => { setLoadingStep(3); setLoadingProgress(65); }, 5000));
stepTimers.push(setTimeout(() => { setLoadingStep(4); setLoadingProgress(85); }, 7000));
// Garde une référence pour nettoyer si necessaire
window._deviaStepTimers = stepTimers;
setLoadingProgress(5);
const zoneInfo = getZone(commune, altitude, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent);
const { systemPrompt, catalogSource } = buildDeviaPrompt(finalParams);
try {
let userContent = finalParams.description || prompt || "Genere un devis pour ce projet de charpente.";
try {
  const texteMetre = metreTexteDepuisParams({ ...finalParams, sk: zoneInfo ? zoneInfo.sk : undefined, dS: zoneInfo ? zoneInfo.dS : undefined, altitude: altitude });
  if (texteMetre) userContent += "\n\n" + texteMetre;
} catch (eM) { console.warn("[DEVIA] Metre moteur indisponible pour la generation", eM); }
if (files && files.length > 0) {
  try {
    const fileBlocks = await buildFileBlocks(files);
    if (fileBlocks.length > 0) {
      userContent = [...fileBlocks, { type: "text", text: userContent }];
    }
  } catch (e) { console.warn("[DEVIA] Jointure fichiers:", e); }
}
const { parsed, data } = await callDeviaIA(systemPrompt, userContent);

  if (finalParams.carport_pans) parsed._carportPans = finalParams.carport_pans;
  if (finalParams.carport_faitage) parsed._carportFaitage = finalParams.carport_faitage;
  if (finalParams.carport_croupe) parsed._carportCroupe = finalParams.carport_croupe;
  if (finalParams.debord_cotes) parsed._debordCotes = finalParams.debord_cotes;
  if (finalParams.murs) parsed._murs = finalParams.murs;
  if (finalParams.finition_mur) parsed._finitionMur = finalParams.finition_mur;
  if (finalParams.pignon) parsed._pignon = finalParams.pignon;
  if (finalParams.appuis) parsed._appuis = finalParams.appuis;
  if (finalParams.remede) parsed._remede = finalParams.remede;
  if (finalParams.solaire) parsed._solaire = finalParams.solaire;
  if (finalParams.debord) parsed._debord = finalParams.debord;
  if (typeof finalParams.delardement === "number") parsed._delardement = finalParams.delardement;
  if (typeof finalParams.debord_panne === "number") parsed._debordPanne = finalParams.debord_panne;
  if (finalParams.essence) parsed._essence = finalParams.essence;
  if (finalParams.finition) parsed._finition = finalParams.finition;
  if (zoneInfo) { parsed._sk = zoneInfo.sk; parsed._dS = zoneInfo.dS; }
  // Harmonisation : sections des designations = tableau Calcul (conseillees)
  harmoniserSectionsDevis(parsed, zoneInfo ? zoneInfo.sk : 0.45, zoneInfo ? zoneInfo.dS : 0, finalParams);
  setResult({ ...parsed, _catalogSource: catalogSource });
  if (parsed.projet) {
    const p = parsed.projet;
    setView3DParams({
        longueur: p.longueur || 10,
        largeur: p.largeur || 8,
        hauteur: p.hauteur || 3,
        pente: p.pente || 35,
        type_projet: p.type_projet || "autre",
        couverture: p.couverture || "tuile_terre",
        carport_pans: finalParams.carport_pans || undefined,
        carport_faitage: finalParams.carport_faitage || undefined,
        carport_croupe: finalParams.carport_croupe || undefined,
        debord_cotes: finalParams.debord_cotes || undefined,
        murs: finalParams.murs || undefined,
        finition_mur: finalParams.finition_mur || undefined,
        pignon: finalParams.pignon || undefined,
        appuis: finalParams.appuis || undefined,
        remede: finalParams.remede || undefined,
        solaire: finalParams.solaire || undefined,
        debord: finalParams.debord || undefined,
        delardement: finalParams.delardement,
        debord_panne: finalParams.debord_panne,
        essence: finalParams.essence || undefined,
        finition: finalParams.finition || undefined,
        sk: zoneInfo ? zoneInfo.sk : undefined,
        dS: zoneInfo ? zoneInfo.dS : undefined
      });
      console.log("[DEVIA] Type de projet détecté par l'IA :", p.type_projet || "non specifie");
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        const totalTTC = parsed.totaux ? parsed.totaux.totalTTC : 0;
        const totalHT = parsed.totaux ? parsed.totaux.totalHT : 0;
        if (user) {
          const newProject = {
            user_id: user.id,
            nom: nomProjet.trim() || p.description || "Nouveau projet",
            commune: p.commune || commune,
            longueur: p.longueur || null,
            largeur: p.largeur || null,
            hauteur: p.hauteur || null,
            pente: p.pente || null,
            surface: p.surface || null,
            type_charpente: p.type || null,
            groupe_id: formGroupe || null,
            total_ttc: totalTTC,
            total_ht: totalHT,
            devis_data: parsed,
            tokens_in: (data.usage && data.usage.input_tokens) || 0,
            tokens_out: (data.usage && data.usage.output_tokens) || 0,
          };
          const tokensIn = (data.usage && data.usage.input_tokens) || 0;
          const tokensOut = (data.usage && data.usage.output_tokens) || 0;

          const { data: inserted, error: insertError } = await supabase
            .from("projects")
            .insert(newProject)
            .select()
            .single();
          if (insertError) {
            console.error("Erreur sauvegarde projet:", insertError);
            setProjects(prev => [{ id: Date.now(), nom: nomProjet.trim() || p.description || "Nouveau projet", commune: p.commune || commune, date: new Date().toISOString().split("T")[0], ttc: totalTTC, dims: (p.longueur || "?") + "x" + (p.largeur || "?") + "m" }, ...prev]);
          } else if (inserted) {
            // La consommation est desormais ecrite par la passerelle, une ligne par appel IA
            // avec le usage reel d Anthropic. Le navigateur ne fait plus que relire.
            rechargerUsageLogs();
            setProjects(prev => [{
              id: inserted.id,
              nom: inserted.nom,
              commune: inserted.commune || "",
              date: inserted.created_at ? inserted.created_at.split("T")[0] : "",
              ttc: inserted.total_ttc || 0,
              dims: (inserted.longueur || "?") + "x" + (inserted.largeur || "?") + "m",
              devis_data: inserted.devis_data,
            }, ...prev]);
          }
        } else {
          setProjects(prev => [{ id: Date.now(), nom: nomProjet.trim() || p.description || "Nouveau projet", commune: p.commune || commune, date: new Date().toISOString().split("T")[0], ttc: totalTTC, dims: (p.longueur || "?") + "x" + (p.largeur || "?") + "m" }, ...prev]);
        }
      } catch (e) {
        console.error("Erreur sauvegarde:", e);
      }
    })();
  }
  setActiveResultTab("devis");
} catch (e) {
  setError("Erreur : " + e.message);
} finally {
  setLoading(false);
}

};

const loadProjectDetails = (project) => {
    if (!project.devis_data) {
      setError("Donnees du devis non disponibles pour ce projet.");
      return;
    }
    setOuvrageActif(-1);
    setResult(project.devis_data);
    if (project.devis_data.projet) {
      const p = project.devis_data.projet;
      setView3DParams({
        longueur: p.longueur || 10,
        largeur: p.largeur || 8,
        hauteur: p.hauteur || 3,
        pente: p.pente || 35,
        type_projet: p.type_projet || "autre",
        couverture: p.couverture || "tuile_terre",
        carport_pans: project.devis_data._carportPans || undefined,
        carport_faitage: project.devis_data._carportFaitage || undefined,
        carport_croupe: project.devis_data._carportCroupe || undefined,
        debord_cotes: project.devis_data._debordCotes || undefined,
        murs: project.devis_data._murs || undefined,
        finition_mur: project.devis_data._finitionMur || undefined,
        pignon: project.devis_data._pignon || undefined,
        appuis: project.devis_data._appuis || undefined,
        remede: project.devis_data._remede || undefined,
        solaire: project.devis_data._solaire || undefined,
        debord: project.devis_data._debord || undefined,
        delardement: project.devis_data._delardement,
        debord_panne: project.devis_data._debordPanne,
        essence: project.devis_data._essence || undefined,
        finition: project.devis_data._finition || undefined,
        ouvrages: project.devis_data._ouvrages3D || undefined,
        sk: project.devis_data._sk,
        dS: project.devis_data._dS,
      });
    }
    setActiveResultTab("devis");
    setActiveTab("devis");
    setError(null);
  };

  const deleteProject = async (projectId, projectNom) => {
    const confirmed = window.confirm("Supprimer le projet \"" + projectNom + "\" ? Cette action est irreversible.");
    if (!confirmed) return;
    try {
      const { error } = await supabase.from("projects").delete().eq("id", projectId);
      if (error) {
        console.error("Erreur suppression:", error);
        alert("Erreur lors de la suppression : " + error.message);
        return;
      }
      setProjects(prev => prev.filter(p => p.id !== projectId));
    } catch (e) {
      console.error("Erreur deleteProject:", e);
      alert("Erreur lors de la suppression");
    }
  };

  const resetCatalogForm = () => {
    setCatalogForm({
      categorie: "Charpente",
      categorieAutre: "",
      designation: "",
      dimensions: "",
      unite: "ml",
      prix_ht: "",
      notes: "",
    });
    setCatalogFormError(null);
    setEditingCatalogId(null);
    setDetectedType("autre");
    setTypeOverride(null);
    setShowTypeMenu(false);
  };

  // Re-detection du type quand designation change (utile en mode edition)
  useEffect(() => {
    if (catalogForm.designation && catalogForm.designation.trim().length >= 2) {
      setDetectedType(detectMateriauType(catalogForm.designation));
    }
  }, [catalogForm.designation]);

  // Auto-suggestion de l'unite selon le type detecte
  useEffect(() => {
    const activeType = typeOverride || detectedType;
    const config = MATERIAL_TYPES[activeType];
    if (!config) return;
    if (!editingCatalogId && !config.suggestedUnits.includes(catalogForm.unite)) {
      setCatalogForm(prev => ({ ...prev, unite: config.defaultUnit }));
    }
  }, [detectedType, typeOverride]);

  // Fermeture du menu type au clic externe
  useEffect(() => {
    if (!showTypeMenu) return;
    const handleClickOutside = () => setShowTypeMenu(false);
    const timer = setTimeout(() => {
      document.addEventListener("click", handleClickOutside);
    }, 50);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", handleClickOutside);
    };
  }, [showTypeMenu]);

  const openEditCatalogModal = (material) => {
    const isStandardCat = ["Charpente", "Bardage", "Couverture", "Isolation", "Quincaillerie", "Outillage"].includes(material.categorie);
    // Pre-remplir le typeOverride depuis la categorie BDD
    const typeFromCat = categorieToType(material.categorie);
    if (typeFromCat) {
      setTypeOverride(typeFromCat);
    }
    setCatalogForm({
      categorie: isStandardCat ? material.categorie : "Autre",
      categorieAutre: isStandardCat ? "" : material.categorie,
      designation: material.designation || "",
      dimensions: material.dimensions || "",
      unite: material.unite || "ml",
      prix_ht: material.prix_ht ? String(material.prix_ht) : "",
      notes: material.notes || "",
    });
    setEditingCatalogId(material.id);
    setCatalogFormError(null);
    setShowAddCatalogModal(true);
  };

  const handleDeleteMaterial = async (material) => {
    const confirmed = window.confirm("Supprimer le matériau \"" + material.designation + "\" ? Cette action est irreversible.");
    if (!confirmed) return;
    try {
      const { error } = await supabase
        .from("catalogue_entreprise")
        .delete()
        .eq("id", material.id);
      if (error) {
        console.error("Erreur suppression catalogue:", error);
        alert("Erreur lors de la suppression : " + error.message);
        return;
      }
      setCatalogueEntreprise(prev => prev.filter(m => m.id !== material.id));
    } catch (e) {
      console.error("Erreur handleDeleteMaterial:", e);
      alert("Erreur inattendue lors de la suppression.");
    }
  };

  const handleAddMaterial = async () => {
    setCatalogFormError(null);

    // Validations
    // Categorie calculee automatiquement depuis le type détecté (ou override)
    const activeType = typeOverride || detectedType;
    const categorieFinal = typeToCategorie(activeType);
    if (!categorieFinal) {
      setCatalogFormError("La categorie est obligatoire.");
      return;
    }
    if (!catalogForm.designation.trim()) {
      setCatalogFormError("La designation est obligatoire.");
      return;
    }
    const prixHt = parseFloat(catalogForm.prix_ht);
    if (isNaN(prixHt) || prixHt < 0) {
      setCatalogFormError("Le prix HT doit etre un nombre positif.");
      return;
    }
    if (!catalogForm.unite) {
      setCatalogFormError("L'unite est obligatoire.");
      return;
    }

    setSavingCatalog(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setCatalogFormError("Vous devez etre connecte.");
        setSavingCatalog(false);
        return;
      }
      const newRow = {
        user_id: user.id,
        categorie: categorieFinal,
        designation: catalogForm.designation.trim(),
        dimensions: catalogForm.dimensions.trim() || null,
        unite: catalogForm.unite,
        prix_ht: prixHt,
        notes: catalogForm.notes.trim() || null,
      };
      if (editingCatalogId) {
        // MODE MODIFICATION
        const { data: updated, error } = await supabase
          .from("catalogue_entreprise")
          .update(newRow)
          .eq("id", editingCatalogId)
          .select()
          .single();
        if (error) {
          console.error("Erreur update catalogue:", error);
          setCatalogFormError("Erreur : " + error.message);
          setSavingCatalog(false);
          return;
        }
        // Mise a jour locale
        setCatalogueEntreprise(prev => prev.map(m => m.id === editingCatalogId ? updated : m));
      } else {
        // MODE AJOUT
        const { data: inserted, error } = await supabase
          .from("catalogue_entreprise")
          .insert(newRow)
          .select()
          .single();
        if (error) {
          console.error("Erreur insertion catalogue:", error);
          setCatalogFormError("Erreur : " + error.message);
          setSavingCatalog(false);
          return;
        }
        setCatalogueEntreprise(prev => [inserted, ...prev]);
      }
      setShowAddCatalogModal(false);
      resetCatalogForm();
    } catch (e) {
      console.error("Erreur handleAddMaterial:", e);
      setCatalogFormError("Erreur inattendue : " + e.message);
    } finally {
      setSavingCatalog(false);
    }
  };

  // Libelles lisibles pour construire un prompt propre a partir du formulaire structure
  const LABELS_TYPE = { fermette: "fermette industrielle", traditionnelle: "charpente traditionnelle", lamelle: "lamelle-colle", metalique: "charpente metallique", monopente: "monopente", carport: "carport abri voiture", terrasse: "terrasse bois exterieure", etage: "plancher d'etage sur solivage bois", balcon: "balcon bois en porte-a-faux", garde_corps: "garde-corps bois (rambarde)", hangar: "hangar agricole", appentis: "appentis accole a un mur", "4_pans": "toit 4 pans avec croupe", sas: "sas de liaison a toit plat" };
  const LABELS_COUV = { tuile_terre: "tuile terre cuite", tuile_beton: "tuile beton", ardoise: "ardoise", bac_acier: "bac acier" };
  const LABELS_ESS = { sapin: "sapin/epicea", pin: "pin maritime", douglas: "douglas", chene: "chene" };
  const LABELS_COMB = { perdus: "combles perdus", amenageables: "combles amenageables", amenages: "combles amenages" };

  const handleSubmit = () => {
    // MODE STRUCTURE PERSONNALISEE : description combinee multi-ouvrages
    if (formType === "custom") {
      if (formStructures.length === 0) return;
      // Phase 3 : generation individuelle par ouvrage + fusion cote code
      const structs = prompt.trim()
        ? formStructures.map((s, i) => i === 0 ? { ...s, desc: s.desc + ". Precisions generales : " + prompt.trim() } : s)
        : formStructures;
      handleGenerateMulti(structs);
      return;
    }
    // Construit les params directement depuis le formulaire structure
    const params = {
      type: formType || undefined,
      murs: formMurs || undefined,
      finition_mur: formFinitionMur || undefined,
      pignon: formPignon || undefined,
      carport_pans: formCarportPans || undefined,
      carport_faitage: formCarportFaitage || undefined,
      carport_croupe: formCarportCroupe || undefined,
      debord_cotes: formDebordCotes || undefined,
      appuis: (((formType === "custom" ? formSousType : formType) === "terrasse")
        ? formTerrasseAppui : formAppuis) || undefined,
      site_expo: formSiteExpo || undefined,
      surface_dispo: formSurfaceDispo || undefined,
      orientation: formOrientation || undefined,
      remede: formRemede || undefined,
      solaire: formSolaire || undefined,
      couverture: formCouverture || undefined,
      essence: formEssence || undefined,
      finition: formFinition || undefined,
      combles: formCombles || undefined,
      longueur: formLongueur ? parseFloat(formLongueur) : undefined,
      largeur: formLargeur ? parseFloat(formLargeur) : undefined,
      hauteur: formHauteur ? parseFloat(formHauteur) : undefined,
      pente: formPente ? parseFloat(formPente) : undefined,
      debord: formDebord ? parseFloat(formDebord) / 100 : undefined,
      delardement: formDelardement === "" ? undefined : parseFloat(formDelardement),
      debord_panne: formDebordPanne === "" ? undefined : parseFloat(formDebordPanne),
    };
    // Construit aussi une description textuelle propre (pour l'IA de generation)
    const parts = [];
    if (formType) parts.push(LABELS_TYPE[formType] || formType);
    if (formLongueur && formLargeur) parts.push(formLongueur + "x" + formLargeur + "m");
    if (formDebord) parts.push("depasse de toiture " + formDebord + " cm");
    if (formHauteur) parts.push("hauteur " + formHauteur + "m");
    const isSansToit = ["terrasse","etage","balcon","garde_corps"].includes(formType);
    if (formPente && !isSansToit) parts.push("pente " + formPente + " degres");
    if (formCouverture && !isSansToit) parts.push("couverture " + (LABELS_COUV[formCouverture] || formCouverture));
    if (formEssence) {
      const LABELS_FIN = { rabote: "rabote", brut: "brut de sciage", traite: "traite autoclave" };
      let essTxt = "essence " + (LABELS_ESS[formEssence] || formEssence);
      if (formFinition) essTxt += " " + (LABELS_FIN[formFinition] || formFinition);
      parts.push(essTxt);
    }
    if (formCombles && !isSansToit) parts.push(LABELS_COMB[formCombles] || formCombles);
    if (formSolaire && !isSansToit) {
      const sol = SOLAIRE_KWC[formSolaire];
      parts.push("INSTALLATION SOLAIRE " + formSolaire + " kWc en SURIMPOSITION sur un pan (" + sol.nb + " panneaux, " + sol.surface + " m2, charge structurelle 25 kg/m2) : chiffrer les panneaux photovoltaiques, rails de fixation, pattes d'ancrage sur chevrons, visserie etancheite, pose et mise en service. VERIFIER le renforcement eventuel de la charpente sous la zone equipee");
    }
    if (formMurs === "ossature_bois" && !isSansToit) {
      parts.push("MURS A OSSATURE BOIS (lisses basse et haute, montants 45x145 entraxe 60cm, entretoises, panneaux OSB de contreventement, pare-pluie) : CHIFFRER les murs ossature bois en plus de la charpente (postes bois ossature, OSB, visserie, pare-pluie)");
    }
    // Terrasse surelevee : garde-corps obligatoire des 1m de hauteur de chute
    if (formType === "garde_corps") {
      parts.push("Garde-corps hauteur 1,00 m conforme NF P01-012 (habitation), barreaudage vertical espacement <= 11 cm, effort horizontal 0,6 kN/ml. Note : porter a 1,10 m pour les lieux de travail (Code du travail R4323-59)");
    }
    if (formType === "balcon") {
      parts.push("PREVOIR imperativement un poste garde-corps peripherique (obligatoire pour un balcon, norme NF P01-012, hauteur 1m minimum)");
    }
    if (formType === "terrasse" && parseFloat(formHauteur) >= 1) {
      parts.push("PREVOIR un poste garde-corps peripherique en bois (obligatoire : hauteur de chute superieure a 1m, norme NF P01-012, hauteur 1m minimum)");
    }
    let desc = parts.join(", ");
    if (prompt.trim()) desc += ". " + prompt.trim();
    if (files && files.length > 0) {
      desc += ". UN PLAN EST JOINT A CE MESSAGE : analyse-le en DETAIL et chiffre CHAQUE element visible ou cote sur le plan (formes, decrochements, longueurs, ouvertures, debords, niveaux, specificites) meme s'ils ne sont pas mentionnes ci-dessus. Le plan fait FOI en cas de difference avec les valeurs du formulaire.";
    }
    params.description = desc;
    handleGenerate(params);
  };

const typeEffectif = formType === "custom" ? formSousType : formType;
const zoneInfo = commune ? getZone(commune, altitude, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent) : null;
// === DEVIA Design System v2 - Liquid Glass ===
// Cards translucides avec backdrop-filter, bordures ultra-fines, plus d'espace
// Les styles cardStyle/inputStyle/btnPrimary/btnSecondary
// sont definis dynamiquement DANS DeviaMain selon themeMode (voir themes plus haut)

return (
<div style={{ minHeight: "100vh", background: t.bgRoot, color: t.textPrimary, fontFamily: "Inter, sans-serif", transition: "background 0.3s, color 0.3s" , overflowX: "hidden"}}>
<style>{`
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-feature-settings: "ss01", "cv11"; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; letter-spacing: -0.005em; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes fadeInUp { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
    /* Windows dessine la liste deroulante avec les couleurs du select lui-meme.
       Un fond translucide y devient blanc : sans couleurs opaques posees ici,
       le texte clair se retrouve blanc sur blanc et les choix sont invisibles. */
    select option, select optgroup {
      background-color: ${themeMode === "light" ? "#ffffff" : "#1e293b"};
      color: ${themeMode === "light" ? "#0f172a" : "#f1f5f9"};
    }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(148,163,184,0.35); border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(148,163,184,0.55); }
    input:focus, select:focus, textarea:focus { border-color: #f59e0b !important; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.15); }
    button:active { transform: none; }
    .devia-page { animation: fadeInUp 0.35s ease-out; }
    .devia-bg-noise { background-image: none; }
    /* Clavier : l element qui a le focus se voit (contour ambre). */
    button:focus-visible, [role="button"]:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid #f59e0b${IMPORTANT_CSS}; outline-offset: 2px; }
    /* Telephone : en-tete sur deux lignes, onglets qui defilent au doigt */
    @media (max-width: 720px) {
      .devia-entete { flex-wrap: wrap; height: auto${IMPORTANT_CSS}; padding: 10px 14px${IMPORTANT_CSS}; row-gap: 10px; }
      .devia-entete-sous-titre { display: none${IMPORTANT_CSS}; }
      .devia-entete-droite { width: 100%; gap: 10px${IMPORTANT_CSS}; }
      .devia-nav { flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
      .devia-nav::-webkit-scrollbar { display: none; }
      .devia-nav button { padding: 7px 11px${IMPORTANT_CSS}; white-space: nowrap; flex-shrink: 0; }
      .devia-page { padding: 20px 12px${IMPORTANT_CSS}; }
      .devia-tableau { overflow-x: auto${IMPORTANT_CSS}; }
      .devia-tableau table { min-width: 640px; }
      .devia-grille-4 { grid-template-columns: repeat(2, 1fr)${IMPORTANT_CSS}; }
    }
  `}</style>

  <header className="devia-entete" style={{
    background: t.headerBg,
    borderBottom: "1px solid " + t.headerBorder,
    padding: "0 28px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    height: 64,
    position: "sticky",
    top: 0,
    zIndex: 100,
    transition: "background 0.3s, border-color 0.3s"
  }}>
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <img
        src="/logo-devia.jpeg"
        alt="DEVIA"
        style={{
          width: 32,
          height: 32,
          borderRadius: 6,
          objectFit: "cover",
          boxShadow: "0 2px 8px rgba(0,0,0,0.3)"
        }}
      />
      <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: "-0.01em" }}>DEVIA</span>
      <span className="devia-entete-sous-titre" style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, fontWeight: 500, marginLeft: 4, paddingLeft: 12, borderLeft: cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(0,0,0,0.10)") }}>Devis charpente IA</span>
    </div>
    <div className="devia-entete-droite" style={{ display: "flex", alignItems: "center", gap: 14 }}>
    <nav className="devia-nav" style={{
      display: "flex",
      gap: 2,
      background: t.navBg,
      border: "1px solid " + t.navBorder,
      borderRadius: 6,
      padding: 4
    }}>
      {[{ id: "devis", label: "Devis" }, { id: "projets", label: "Projets" }, { id: "catalogue", label: "Catalogue" }, { id: "parametres", label: "Paramètres" }, { id: "compte", label: "Compte" }].map(tab => (
        <button key={tab.id} onClick={() => setActiveTab(tab.id)}
          style={{
            background: activeTab === tab.id ? t.navTabActive : "transparent",
            border: "none",
            color: activeTab === tab.id ? t.navTabActiveText : t.navTabText,
            borderRadius: 6,
            padding: "7px 16px",
            cursor: "pointer",
            fontSize: 13,
            fontWeight: activeTab === tab.id ? 600 : 500,
            letterSpacing: "-0.005em",
            transition: "all 0.15s",
            boxShadow: activeTab === tab.id ? "0 1px 0 rgba(255,255,255,0.06) inset" : "none"
          }}
          onMouseEnter={(e) => { if (activeTab !== tab.id) e.currentTarget.style.color = t.navTabHover; }}
          onMouseLeave={(e) => { if (activeTab !== tab.id) e.currentTarget.style.color = t.navTabText; }}>
          {tab.label}
        </button>
      ))}
    </nav>
    {user && <UserMenu user={user} license={license} avatarUrl={avatarUrl} />}
    </div>
  </header>

  <main className="devia-page devia-bg-noise" style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 20px" }}>

    {activeTab === "devis" && (
      <div>
        {showQuestions ? (
          <div style={cardStyle}><QuestionsScreen detected={detectedParams} onValidate={handleGenerate} /></div>
        ) : !result ? (
          <div>
            <div style={{ marginBottom: 20, paddingTop: 4 }}>
              <p style={{ color: cl("#8391a7", "#58687d"), fontSize: 14, lineHeight: 1.55 }}>Décrivez votre projet en langage naturel. DEVIA génère un devis professionnel et une visualisation 3D.</p>
            </div>

            {/* Toggle Neuf / Rénovation */}
            <div style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 20,
              padding: "14px 18px",
              background: themeMode === "light" ? "rgba(0, 0, 0, 0.03)" : cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
              border: themeMode === "light" ? "1px solid rgba(0, 0, 0, 0.08)" : cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
              borderRadius: 8
            }}>
              <div>
                <div style={{ color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 3 }}>
                  Type de travaux
                </div>
                <div style={{ color: themeMode === "light" ? "#0f172a" : cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500 }}>
                  {typeTravaux === "neuf" ? "Construction neuve" : "Rénovation"}
                </div>
              </div>
              <div style={{
                display: "inline-flex",
                gap: 2,
                background: themeMode === "light" ? "rgba(0,0,0,0.05)" : cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"),
                border: themeMode === "light" ? "1px solid rgba(0,0,0,0.08)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"),
                borderRadius: 6,
                padding: 4
              }}>
                {[
                  { id: "neuf", label: "Neuf", color: cl("#f59e0b", "#b45309") },
                  { id: "renovation", label: "Rénovation", color: cl("#10b981", "#047857") }
                ].map(t => (
                  <button key={t.id} type="button" onClick={() => setTypeTravaux(t.id)}
                    style={{
                      background: typeTravaux === t.id ? (themeMode === "light" ? "#0f172a" : cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)")) : "transparent",
                      border: "none",
                      color: typeTravaux === t.id ? "#ffffff" : (themeMode === "light" ? "#475569" : cl("#8391a7", "#58687d")),
                      borderRadius: 6,
                      padding: "7px 16px",
                      cursor: "pointer",
                      fontSize: 13,
                      fontWeight: typeTravaux === t.id ? 600 : 500,
                      letterSpacing: "-0.005em",
                      transition: "all 0.15s",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      boxShadow: typeTravaux === t.id ? "0 1px 0 rgba(255,255,255,0.06) inset" : "none"
                    }}
                    onMouseEnter={(e) => { if (typeTravaux !== t.id) e.currentTarget.style.color = themeMode === "light" ? "#0f172a" : cl("#e2e8f0", "#334155"); }}
                    onMouseLeave={(e) => { if (typeTravaux !== t.id) e.currentTarget.style.color = themeMode === "light" ? "#475569" : cl("#8391a7", "#64748b"); }}>
                    <span style={{
                      width: 6, height: 6, borderRadius: "50%",
                      background: typeTravaux === t.id ? t.color : (themeMode === "light" ? "#c4cfdc" : "#344256"),
                      transition: "background 0.15s"
                    }}></span>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  Nom du projet <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(optionnel)</span>
                </label>
                <input
                  type="text"
                  value={nomProjet}
                  onChange={e => setNomProjet(e.target.value)}
                  placeholder="Ex: Maison Dupont, Chantier Lyon - M. Martin..."
                  maxLength={120}
                  style={inputStyle}
                />
              </div>
              {/* Groupe (categorie) */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  Groupe <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(optionnel)</span>
                </label>
                <select value={formGroupe} onChange={e => setFormGroupe(e.target.value)}
                  style={{ ...inputStyle, cursor: "pointer", appearance: "none", WebkitAppearance: "none",
                    backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%237a7d92' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                    backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", paddingRight: 36 }}>
                  <option value="">Aucun groupe</option>
                  {groupes.map(g => (
                    <option key={g.id} value={g.id}>{g.nom}</option>
                  ))}
                </select>
                {groupes.length === 0 && (
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 6 }}>Cree des groupes dans l'onglet Projets pour ranger tes devis.</div>
                )}
              </div>
              {/* ===== ANALYSE DE TERRAIN ===== */}
              <div style={{ marginBottom: 18 }}>
                <button type="button" onClick={() => setFormTerrainOuvert(formTerrainOuvert === false)}
                  style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
                    gap: 12, textAlign: "left",
                    padding: "10px 12px", borderRadius: 6, cursor: "pointer",
                    background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"),
                    color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"),
                    fontSize: 11, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block" }}>Analyse de terrain</span>
                    {/* Le resume vit DANS le bouton : ferme, il tient sur une ligne. */}
                    {formTerrainOuvert ? null : (
                      <span style={{ display: "block", marginTop: 3, fontSize: 10, fontWeight: 400,
                        letterSpacing: "normal", textTransform: "none", lineHeight: 1.5,
                        color: commune ? cl("#a3b1c4", "#556378") : cl("#8391a7", "#58687d"),
                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {commune ? (
                          commune + (altitude ? (", " + altitude + " m") : "") +
                          (zoneInfo ? (" \u00b7 neige " + (zoneInfo.neige || "-") + " " +
                            (zoneInfo.skAltitude != null ? zoneInfo.skAltitude : zoneInfo.sk) + " kN/m2") : "") +
                          (zoneInfo ? (" \u00b7 vent " + (zoneInfo.vent || "-")) : "") +
                          ((sismiqueOfficiel || (zoneInfo && zoneInfo.sismique))
                            ? (" \u00b7 sismique " + (sismiqueOfficiel ? sismiqueOfficiel : zoneInfo.sismique)) : "") +
                          (argilesNiveau ? (" \u00b7 argiles " + argilesNiveau) : "") +
                          (formSiteExpo === "balaye" ? " \u00b7 site balaye"
                            : (formSiteExpo === "abrite" ? " \u00b7 site abrite" : ""))
                        ) : "Donnees a renseigner"}
                      </span>
                    )}
                  </span>
                  <span style={{ fontSize: 13, flexShrink: 0 }}>{formTerrainOuvert ? "\u2212" : "+"}</span>
                </button>
                {formTerrainOuvert ? (
                  <div style={{ marginTop: 10, padding: "12px", borderRadius: 6,
                    background: cl("rgba(255,255,255,0.02)", "rgba(0,0,0,0.02)"),
                    border: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.08)") }}>

                    {/* Les vrais champs du site, deplaces ici depuis le bas du formulaire */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
                      <div>
                        <label style={{ display: "block", color: cl("#8391a7", "#58687d"), fontSize: 13, marginBottom: 6 }}>Localisation</label>
                        <input value={commune} onChange={e => setCommune(e.target.value)} placeholder="Tape une ville ou une adresse — la recherche se fait en direct" style={inputStyle} />
                        {/* Liste de suggestions de communes (gestion homonymes) */}
                        {communeSuggestions.length > 0 && (
                          <div style={{ marginTop: 6, background: cl("#0f172a", "#ffffff"), border: cl("1px solid #334155", "1px solid #cbd5e1"), borderRadius: 6, overflow: "hidden" }}>
                            {communeSuggestions.map((s, i) => (
                              <button key={i} type="button"
                                onClick={() => {
                                  setCommuneChoisie(true);
                                  // Adresse complete -> on garde la rue dans le champ ; commune -> "Ville CP"
                                  const estVilleSug = (s.type === "municipality");
                                  setCommune(estVilleSug ? (s.ville + (s.codePostal ? " " + s.codePostal : "")) : s.label);
                                  setAddressData(s);
                                  setCommuneSuggestions([]);
                                }}
                                style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 12px", cursor: "pointer",
                                  background: "transparent", border: "none", borderBottom: i < communeSuggestions.length - 1 ? cl("1px solid rgba(255,255,255,0.05)", "1px solid rgba(15, 23, 42, 0.10)") : "none",
                                  color: cl("#e2e8f0", "#334155"), fontSize: 13 }}
                                onMouseEnter={e => e.currentTarget.style.background = "rgba(245, 158, 11,0.08)"}
                                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                                <span style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 600 }}>{s.type === "municipality" ? (s.ville || s.label) : s.label}</span>
                                <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11 }}>
                                  {" — "}
                                  {s.type === "municipality" ? (s.context || "") : ((s.codePostal ? s.codePostal + " " : "") + (s.ville || ""))}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <label style={{ display: "block", color: cl("#8391a7", "#58687d"), fontSize: 13, marginBottom: 6 }}>Altitude (m)</label>
                        <input value={altitude} onChange={e => { setAltitude(e.target.value); altitudeManuelle.current = true; }} type="number" placeholder="200" style={inputStyle} />
                      </div>
                    </div>
                    {zoneInfo && zoneInfo.inconnue === true && addressData && rechercheAdresse === false && communeSuggestions.length === 0 ? (
                      <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 6, background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.45)", color: themeMode === "light" ? "#9b1c1c" : "#fca5a5", fontSize: 12, lineHeight: 1.5 }}>
                        Commune non localisee : choisis-la dans la liste de suggestions pour que DEVIA
                        trouve sa zone de neige, ou impose la zone ci-dessous.
                      </div>
                    ) : null}
                    {geocodagePanne === true ? (
                      <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 6, background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.45)", color: themeMode === "light" ? "#92400e" : "#fbbf24", fontSize: 12, lineHeight: 1.5 }}>
                        Le service national d adresses (Geoplateforme de l IGN) ne repond pas en ce
                        moment{" "}: la recherche est indisponible, ce n est pas ta saisie. DEVIA
                        retente tout seul toutes les 30 secondes. En attendant, tape la commune a la
                        main et impose l altitude et les zones plus bas{" "}: le devis reste calculable,
                        seules les zones automatiques manquent.
                      </div>
                    ) : null}
                    {geocodagePanne === false && (commune || "").trim().length >= 3 && rechercheAdresse === false && communeSuggestions.length === 0 && (addressData ? false : true) ? (
                      <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 6, background: themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.03)", border: themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(15, 23, 42, 0.14)"), color: cl("#a3b1c4", "#556378"), fontSize: 12, lineHeight: 1.5 }}>
                        Aucune adresse trouvee pour le moment. Continue a taper le numero, la rue et la
                        ville : la recherche se fait a chaque frappe.
                      </div>
                    ) : null}
                    {zoneInfo && zoneInfo.depMixte ? (
                      <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 6, background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.45)", color: themeMode === "light" ? "#92400e" : "#fbbf24", fontSize: 12, lineHeight: 1.5 }}>
                        Ce departement compte plusieurs zones de neige (<strong>{zoneInfo.depMixte}</strong>) et le
                        decoupage par cantons n est pas detaille dans la source. DEVIA retient la
                        <strong> plus forte</strong> par securite. Si tu sais que le chantier est en zone basse,
                        impose-la ci-dessous : tu economiseras du bois.
                      </div>
                    ) : null}
                    <div style={{ marginBottom: 14 }}>
                      <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Zone de neige</label>
                      <select value={formZoneNeige} onChange={e => setFormZoneNeige(e.target.value)}
                        style={{ ...inputStyle, cursor: "pointer" }}>
                        <option value="">Selon la commune (automatique)</option>
                        <option value="A1">A1 - 0,45 kN/m2</option>
                        <option value="A2">A2 - 0,45 kN/m2</option>
                        <option value="B1">B1 - 0,55 kN/m2</option>
                        <option value="B2">B2 - 0,55 kN/m2</option>
                        <option value="C1">C1 - 0,65 kN/m2</option>
                        <option value="C2">C2 - 0,65 kN/m2</option>
                        <option value="D">D - 0,90 kN/m2</option>
                        <option value="E">E - 1,40 kN/m2</option>
                      </select>
                    </div>
                    <div style={{ marginBottom: 14 }}>
                      <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Zone de vent</label>
                      <select value={formZoneVent} onChange={e => setFormZoneVent(e.target.value)}
                        style={{ ...inputStyle, cursor: "pointer" }}>
                        <option value="">Selon la commune (automatique)</option>
                        <option value="1">1 - 22 m/s (interieur des terres)</option>
                        <option value="2">2 - 24 m/s</option>
                        <option value="3">3 - 26 m/s</option>
                        <option value="4">4 - 28 m/s (littoral, Corse)</option>
                      </select>
                    </div>
                    {zoneInfo && (addressData || formZoneNeige || formZoneVent) && (
                      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                        <Badge color="#60a5fa">Neige {zoneInfo.neige} - {zoneInfo.skAltitude != null ? zoneInfo.skAltitude : zoneInfo.sk} kN/m2</Badge>
                        <Badge color="#94a3b8">Vent {zoneInfo.vent} - {zoneInfo.qb} kN/m2</Badge>
                        <Badge color="#f97316">Sismique {zoneInfo.sismique} - {zoneInfo.ag}g</Badge>
                        {zoneInfo.inconnue === true ? <Badge color="#ef4444">Commune non localisee - neige SUPPOSEE</Badge> : null}
                        {zoneInfo.forcee === true ? <Badge color="#22c55e">Neige imposee a la main</Badge> : null}
                        {zoneInfo.sismiqueOfficiel === true ? <Badge color="#22c55e">Sismique officiel (Georisques)</Badge> : null}
                        {zoneInfo.sismiqueInconnu === true ? <Badge color="#ef4444">Sismique SUPPOSE</Badge> : null}
                        {zoneInfo.ventInconnu === true ? <Badge color="#ef4444">Vent SUPPOSE - a verifier</Badge> : null}
                        {zoneInfo.ventForce === true ? <Badge color="#22c55e">Vent impose a la main</Badge> : null}
                      </div>
                    )}

                    {/* Argiles et radon : Georisques les renvoie seuls, on les affiche ici.
                        Leur affichage avait disparu en meme temps que l ancien releve statique. */}
                    <div style={{ fontSize: 11, lineHeight: 1.7, color: cl("#c7d1de", "#334155"), marginBottom: 6 }}>
                      <div>Argiles{" "}: {argilesNiveau ? argilesNiveau : (commune ? "non renvoye par Georisques" : "donnee a renseigner")}</div>
                      <div>Radon{" "}: {radonClasse ? ("classe " + radonClasse) : (commune ? "non renvoye par Georisques" : "donnee a renseigner")}</div>
                    </div>
                    {argilesNiveau ? (
                      <div style={{ color: "#f59e0b", fontSize: 10, marginBottom: 14, lineHeight: 1.45 }}>
                        Le retrait-gonflement conditionne les fondations{" "}: plots, semelles, profondeur hors-gel. DEVIA ne les calcule pas.
                      </div>
                    ) : <div style={{ marginBottom: 14 }} />}

                    {/* Environnement : c est le seul champ qui change le calcul */}
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Environnement du site</label>
                    <select value={formSiteExpo} onChange={e => setFormSiteExpo(e.target.value)}
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 6, background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"), color: cl("#f1f5f9", "#0f172a"), fontSize: 13, cursor: "pointer" }}>
                      <option value="normal">Normal - ni degage ni protege</option>
                      <option value="balaye">Balaye par le vent - plateau, crete, rien autour</option>
                      <option value="abrite">Abrite - creux, entoure d arbres ou de batiments plus hauts</option>
                    </select>
                    <div style={{ color: formSiteExpo === "normal" ? cl("#a3b1c4", "#556378") : cl("#4ade80", "#15803d"), fontSize: 10, marginTop: 5, lineHeight: 1.45 }}>
                      {formSiteExpo === "balaye"
                        ? "Ce = 0,8 : le vent chasse la neige, la charge baisse de 20 pour cent."
                        : (formSiteExpo === "abrite"
                          ? "Ce = 1,2 : la neige s accumule, la charge monte de 20 pour cent."
                          : "Ce = 1,0. Ce reglage agit directement sur la charge de neige (EN 1991-1-3 par. 5.2).")}
                    </div>

                    {/* Surface disponible */}
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginTop: 14, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Surface disponible</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <input value={formSurfaceDispo} onChange={e => setFormSurfaceDispo(e.target.value)} type="number" placeholder="0" style={{ ...inputStyle, maxWidth: 120 }} />
                      <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>m2</span>
                    </div>
                    {(() => {
                      const sd = parseFloat(String(formSurfaceDispo || "").replace(",", "."));
                      const lo = parseFloat(String(formLongueur || "").replace(",", "."));
                      const la = parseFloat(String(formLargeur || "").replace(",", "."));
                      if (isNaN(sd) || sd <= 0 || isNaN(lo) || isNaN(la)) return null;
                      const emprise = lo * la;
                      if (emprise <= sd) return (
                        <div style={{ color: cl("#4ade80", "#15803d"), fontSize: 10, marginTop: 5 }}>
                          Emprise {Math.round(emprise * 10) / 10} m2, ca rentre.
                        </div>
                      );
                      return (
                        <div style={{ color: cl("#f87171", "#b91c1c"), fontSize: 10, marginTop: 5, lineHeight: 1.45 }}>
                          Emprise {Math.round(emprise * 10) / 10} m2 pour {sd} m2 disponibles{" "}: l ouvrage ne rentre pas.
                        </div>
                      );
                    })()}

                    {/* Orientation du batiment */}
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginTop: 14, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Orientation de la facade</label>
                    <select value={formOrientation} onChange={e => setFormOrientation(e.target.value)}
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 6, background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"), color: cl("#f1f5f9", "#0f172a"), fontSize: 13, cursor: "pointer" }}>
                      <option value="">Non renseignee</option>
                      <option value="N">Nord</option>
                      <option value="NE">Nord-Est</option>
                      <option value="E">Est</option>
                      <option value="SE">Sud-Est</option>
                      <option value="S">Sud</option>
                      <option value="SO">Sud-Ouest</option>
                      <option value="O">Ouest</option>
                      <option value="NO">Nord-Ouest</option>
                    </select>
                    {(() => {
                      if (formOrientation === "") return null;
                      const bon = ["S", "SE", "SO"].indexOf(formOrientation) >= 0;
                      const moyen = ["E", "O"].indexOf(formOrientation) >= 0;
                      if (formSolaire === "" || formSolaire === undefined) {
                        return (
                          <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 10, marginTop: 5 }}>
                            Sert au reperage sur plan. Elle devient utile des que tu coches des panneaux solaires.
                          </div>
                        );
                      }
                      return (
                        <div style={{ color: bon ? cl("#4ade80", "#15803d") : (moyen ? "#f59e0b" : cl("#f87171", "#b91c1c")), fontSize: 10, marginTop: 5, lineHeight: 1.45 }}>
                          {bon
                            ? "Bonne exposition pour les panneaux solaires."
                            : (moyen
                              ? "Exposition moyenne pour les panneaux : rendement reduit."
                              : "Mauvaise exposition : des panneaux au nord ne produiront quasiment rien.")}
                        </div>
                      );
                    })()}

                    {/* Notes libres */}
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginTop: 14, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Notes de terrain</label>
                    <textarea value={formNotesTerrain} onChange={e => setFormNotesTerrain(e.target.value)} rows={3}
                      placeholder="Acces chantier, grue possible, pente du terrain, nature du sol..."
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 6, background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"), color: cl("#f1f5f9", "#0f172a"), fontSize: 12, resize: "vertical", fontFamily: "inherit" }} />
                  </div>
                ) : null}
              </div>              {/* Type de structure (menu deroulant) */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  Type de structure <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span>
                </label>
                <select value={formType} onChange={e => setFormType(e.target.value)}
                  style={{ ...inputStyle, cursor: "pointer", appearance: "none", WebkitAppearance: "none",
                    color: formType ? cl("#f1f5f9", "#0f172a") : cl("#8391a7", "#58687d"),
                    backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%237a7d92' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                    backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", paddingRight: 36 }}>
                  <option value="">Choisir un type de structure...</option>
                  {QUESTIONS.type.options.map(opt => (
                    <option key={opt.val} value={opt.val}>{opt.label}</option>
                  ))}
                  <option value="custom">Structure personnalisee (plusieurs ouvrages)</option>
                </select>
              </div>
              {/* MODE STRUCTURE PERSONNALISEE : sous-type + liste des ouvrages */}
              {formType === "custom" && (
                <div style={{ marginBottom: 18, padding: 14, background: "rgba(245, 158, 11,0.04)", border: "1px solid rgba(245, 158, 11,0.18)", borderRadius: 8 }}>
                  <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                    Ouvrage n°{formStructures.length + 1} — type
                  </label>
                  <select value={formSousType} onChange={e => setFormSousType(e.target.value)}
                    style={{ ...inputStyle, cursor: "pointer", appearance: "none", WebkitAppearance: "none",
                      color: formSousType ? cl("#f1f5f9", "#0f172a") : cl("#8391a7", "#58687d"),
                      backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%237a7d92' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                      backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", paddingRight: 36 }}>
                    <option value="">Type de cet ouvrage...</option>
                    {QUESTIONS.type.options.map(opt => (
                      <option key={opt.val} value={opt.val}>{opt.label}</option>
                    ))}
                  </select>
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 8 }}>
                    Configure les champs ci-dessous (dimensions, essence...) puis ajoute l'ouvrage a la liste.
                  </div>
                  <button type="button"
                    disabled={!formSousType || !formLongueur || !formLargeur}
                    onClick={() => {
                      // REGLE METIER : un balcon exige un etage (murs du batiment assez hauts)
                      if (formSousType === "balcon") {
                        const porteur = formStructures.find(s => ["traditionnelle","fermette","monopente","4_pans"].includes(s.type));
                        const hBalc = parseFloat(formHauteur) || 2.5;
                        if (porteur && hBalc + 2.0 > (porteur.hauteur || 3)) {
                          setFormCustomError("Balcon impossible : le batiment principal (murs " + porteur.hauteur + "m) n'a pas d'etage a cette hauteur. Il faut au moins " + (hBalc + 2.0).toFixed(1) + "m de murs (balcon a " + hBalc + "m + 2m de porte-fenetre), ou baisser la hauteur du balcon.");
                          return;
                        }
                      }
                      setFormCustomError("");
                      const LABELS_FIN2 = { rabote: "rabote", brut: "brut de sciage", traite: "traite autoclave" };
                      const sansToit = ["terrasse","etage","balcon","garde_corps"].includes(formSousType);
                      const p2 = [];
                      p2.push(LABELS_TYPE[formSousType] || formSousType);
                      p2.push(formLongueur + "x" + formLargeur + "m");
                      if (formHauteur) p2.push("hauteur " + formHauteur + "m");
                      if (formPente && !sansToit) p2.push("pente " + formPente + " degres");
                      if (formCouverture && !sansToit) p2.push("couverture " + (LABELS_COUV[formCouverture] || formCouverture));
                      if (formEssence) p2.push("essence " + (LABELS_ESS[formEssence] || formEssence) + (formFinition ? " " + (LABELS_FIN2[formFinition] || formFinition) : ""));
                      if (formCombles && !sansToit) p2.push(LABELS_COMB[formCombles] || formCombles);
                      if (formMurs === "ossature_bois" && !sansToit) p2.push("murs a ossature bois 45x145 (chiffrer les murs)");
                      if (formSousType === "balcon") p2.push("avec garde-corps peripherique reglementaire NF P01-012");
                      const structure = {
                        type: formSousType,
                        murs: formMurs || undefined,
                        pignon: formPignon || undefined,
                        carport_pans: formCarportPans || undefined,
                        carport_faitage: formCarportFaitage || undefined,
                        carport_croupe: formCarportCroupe || undefined,
                        debord_cotes: formDebordCotes || undefined,
                        appuis: (((formType === "custom" ? formSousType : formType) === "terrasse")
                          ? formTerrasseAppui : formAppuis) || undefined,
                        site_expo: formSiteExpo || undefined,
                        surface_dispo: formSurfaceDispo || undefined,
                        orientation: formOrientation || undefined,
                        remede: formRemede || undefined,
                        longueur: parseFloat(formLongueur), largeur: parseFloat(formLargeur),
                        hauteur: formHauteur ? parseFloat(formHauteur) : undefined,
                        pente: (formPente && !sansToit) ? parseFloat(formPente) : undefined,
                        couverture: (!sansToit && formCouverture) || undefined,
                        essence: formEssence || undefined, finition: formFinition || undefined,
                        combles: (!sansToit && formCombles) || undefined,
                        desc: p2.join(", ")
                      };
                      setFormStructures(prev => [...prev, structure]);
                      setFormSousType(""); setFormLongueur(""); setFormLargeur(""); setFormHauteur("");
                      setFormPente(""); setFormCouverture(""); setFormCombles("");
                    }}
                    style={{ marginTop: 10, width: "100%", padding: "10px 14px", borderRadius: 6, cursor: "pointer",
                      background: (!formSousType || !formLongueur || !formLargeur) ? cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)") : "rgba(245, 158, 11,0.12)",
                      border: "1px solid " + ((!formSousType || !formLongueur || !formLargeur) ? cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)") : "rgba(245, 158, 11,0.5)"),
                      color: (!formSousType || !formLongueur || !formLargeur) ? cl("#8391a7", "#58687d") : cl("#f59e0b", "#b45309"),
                      fontSize: 13, fontWeight: 600 }}>
                    + Ajouter cette structure
                  </button>
                  {formCustomError && (
                    <div style={{ marginTop: 8, padding: "8px 10px", background: "rgba(224,82,82,0.08)", border: "1px solid rgba(224,82,82,0.3)", borderRadius: 6, color: "#e05252", fontSize: 12, lineHeight: 1.5 }}>{formCustomError}</div>
                  )}
                  {formStructures.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      {formStructures.map((s, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 10px", background: cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"), border: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"), borderRadius: 6, marginBottom: 6 }}>
                          <div style={{ fontSize: 12.5, color: cl("#e2e8f0", "#334155"), minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <span style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 700 }}>{i + 1}.</span> {s.desc}
                          </div>
                          <button type="button" onClick={() => setFormStructures(prev => prev.filter((_, j) => j !== i))}
                            style={{ background: "transparent", border: "none", color: "#e05252", cursor: "pointer", fontSize: 15, flexShrink: 0 }}>×</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {/* Dimensions */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Dimensions</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <div>
                    <input value={formLongueur} onChange={e => setFormLongueur(e.target.value)} type="number" placeholder="Longueur" style={inputStyle} />
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 4, textAlign: "center" }}>{typeEffectif === "balcon" ? "Largeur le long du mur (m)" : "Longueur (m)"}</div>
                  </div>
                  <div style={{ display: typeEffectif === "garde_corps" ? "none" : undefined }}>
                    <input value={formLargeur} onChange={e => setFormLargeur(e.target.value)} type="number" placeholder="Largeur" style={inputStyle} />
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 4, textAlign: "center" }}>{typeEffectif === "balcon" ? "Profondeur / avancee (m)" : "Largeur (m)"}</div>
                  </div>
                  <div style={{ display: typeEffectif === "garde_corps" ? "none" : undefined }}>
                    {(() => {
                      // formHauteur est TOUJOURS stocke a la sabliere (hauteur des murs).
                      // Si l utilisateur veut saisir au faitage, on convertit a la volee :
                      // fleche = demi-largeur (ou largeur entiere en monopente) fois tangente.
                      const sansToitH = ["terrasse", "etage", "balcon", "garde_corps"].includes(typeEffectif);
                      const unPan = (["monopente", "appentis"].includes(typeEffectif))
                        || ((typeEffectif === "carport") && (formCarportPans === "1"));
                      const lgH = parseFloat(formLargeur), pH = parseFloat(formPente);
                      const flecheOk = ((isNaN(lgH) === false) && (isNaN(pH) === false) && (pH > 0) && (sansToitH === false));
                      const fleche = flecheOk ? ((lgH / (unPan ? 1 : 2)) * Math.tan((pH * Math.PI) / 180)) : 0;
                      const auFait = ((formHauteurRef === "faitage") && flecheOk);
                      const arrH = (v) => Math.round(v * 1000) / 1000;
                      const valH = (formHauteur === "") ? "" : (auFait ? String(arrH(parseFloat(formHauteur) + fleche)) : formHauteur);
                      const onH = (v) => {
                        if (v === "") { setFormHauteur(""); return; }
                        const nH = parseFloat(v);
                        if (isNaN(nH)) return;
                        setFormHauteur(auFait ? String(arrH(nH - fleche)) : String(nH));
                      };
                      const btnH = (actif) => ({
                        flex: 1, padding: "5px 4px", borderRadius: 6, cursor: "pointer", fontSize: 10,
                        fontWeight: actif ? 700 : 500, border: "none",
                        background: actif ? "rgba(245, 158, 11,0.15)" : "transparent",
                        color: actif ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d"),
                      });
                      return (
                        <div>
                          <input value={valH} onChange={e => onH(e.target.value)} type="number" step="any" placeholder="Hauteur" style={inputStyle} />
                          {sansToitH ? (
                            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 4, textAlign: "center" }}>{typeEffectif === "terrasse" ? "Hauteur du platelage (m)" : typeEffectif === "etage" ? "Hauteur sous plancher (m)" : typeEffectif === "balcon" ? "Hauteur du plancher (m)" : "Hauteur (m)"}</div>
                          ) : (
                            <div style={{ display: "flex", gap: 2, marginTop: 4, background: cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.03)"), borderRadius: 6, padding: 2 }}>
                              <button type="button" onClick={() => setFormHauteurRef("sabliere")} style={btnH(formHauteurRef === "sabliere")}>a la sabliere</button>
                              <button type="button" onClick={() => setFormHauteurRef("faitage")} style={btnH(auFait)}>au faitage</button>
                            </div>
                          )}
                          {(formHauteurRef === "faitage") && (flecheOk === false) && (sansToitH === false) ? (
                            <div style={{ color: "#f59e0b", fontSize: 10, marginTop: 3, textAlign: "center" }}>Renseigne largeur et pente</div>
                          ) : null}
                        </div>
                      );
                    })()}
                {typeEffectif === "terrasse" ? (
                  <div style={{ marginTop: 10 }}>
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>La terrasse repose sur</label>
                    <select value={formTerrasseAppui} onChange={e => setFormTerrasseAppui(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: 6, background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"), color: cl("#f1f5f9", "#0f172a"), fontSize: 13, cursor: "pointer" }}>
                      <option value="ossature">une ossature bois complete (plots, poteaux, moises, solives)</option>
                      <option value="dalle">une dalle beton existante (lambourdes de 45 et lames)</option>
                    </select>
                    <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 10, marginTop: 5, lineHeight: 1.45 }}>
                      {formTerrasseAppui === "dalle"
                        ? "Lambourdes de 45 mm posees a plat sur le beton, cadre coupe a l onglet dans les angles. La dalle n est pas chiffree en bois."
                        : "Plots beton, poteaux, poutres moisees boulonnees de part et d autre du poteau, solives en travers dans des sabots. Les entraxes sont calcules."}
                    </div>
                  </div>
                ) : null}
                {typeEffectif === "etage" ? (
                  <div style={{ marginTop: 10 }}>
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Le plancher porte sur</label>
                    <select value={formAppuis} onChange={e => setFormAppuis(e.target.value)} style={{ width: "100%", padding: "9px 12px", borderRadius: 6, background: cl("#1e293b", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.10)", "1px solid rgba(0,0,0,0.14)"), color: cl("#f1f5f9", "#0f172a"), fontSize: 13, cursor: "pointer" }}>
                      <option value="poteaux">des poteaux bois (plancher autoporte, mezzanine)</option>
                      <option value="murs">les murs porteurs (sous-sol, murs existants) - sans poteaux</option>
                    </select>
                    {(() => {
                      const lgP = parseFloat(String(formLargeur || "").replace(",", "."));
                      if (isNaN(lgP) || lgP <= 0) return null;
                      const porteeBrute = Math.max(0.5, lgP - 0.24);
                      const porteeEff = formRemede === "porteuse" ? porteeBrute / 2 : porteeBrute;
                      const entraxeEff = formRemede === "dense" ? 0.4 : 0.5;
                      let dimP = null;
                      try {
                        const zP = getZone(commune || "", altitude || 200, formZoneNeige, (addressData && addressData.citycode) || "", sismiqueOfficiel, formZoneVent);
                        const chP = ec5DescenteCharge(formCouverture || "tuile_terre", zP ? zP.sk : 0.45, 0, zP ? zP.dS : 0, false);
                        dimP = dimensionnerPiece("Solive", { portee: porteeEff, entraxe: entraxeEff, G: chP.G, Q: chP.Q, S: chP.S, classeService: 2, dureeVariable: "moyen", typeBatiment: "courant", altitude: parseFloat(altitude) || 200, console: false });
                      } catch (eP) { dimP = null; }
                      if (dimP && formRemede === "") return null;
                      if (dimP) {
                        return (
                          <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "rgba(126,201,126,0.10)", border: "1px solid rgba(126,201,126,0.4)", color: cl("#7ec97e", "#15803d"), fontSize: 11.5, lineHeight: 1.5 }}>
                            {formRemede === "porteuse" ? "Poutre porteuse au milieu : les solives portent en deux travees de " + porteeEff.toFixed(2) + " m, le calcul passe." : "Solivage resserre a 40 cm : le calcul passe."}
                            <button type="button" onClick={() => setFormRemede("")} style={{ marginLeft: 8, padding: "2px 8px", borderRadius: 6, cursor: "pointer", background: "transparent", border: "1px solid rgba(126,201,126,0.5)", color: cl("#7ec97e", "#15803d"), fontSize: 11 }}>annuler</button>
                          </div>
                        );
                      }
                      return (
                        <div style={{ marginTop: 8, padding: "9px 11px", borderRadius: 6, background: "rgba(224,82,82,0.08)", border: "1px solid rgba(224,82,82,0.45)" }}>
                          <div style={{ color: "#e05252", fontSize: 11.5, fontWeight: 700, lineHeight: 1.5 }}>Portee trop grande : {porteeBrute.toFixed(2)} m entre appuis, aucune section de solive ne tient le calcul.</div>
                          <div style={{ color: cl("#b4c0d0", "#556378"), fontSize: 11, lineHeight: 1.5, marginTop: 3 }}>Choisis le remede :</div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                            <button type="button" onClick={() => setFormRemede("porteuse")} style={{ padding: "5px 12px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.12)", border: "1px solid rgba(245, 158, 11,0.5)", color: cl("#f59e0b", "#b45309"), fontSize: 11.5, fontWeight: 700 }}>Poutre porteuse au milieu</button>
                            <button type="button" onClick={() => setFormRemede("dense")} style={{ padding: "5px 12px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.12)", border: "1px solid rgba(245, 158, 11,0.5)", color: cl("#f59e0b", "#b45309"), fontSize: 11.5, fontWeight: 700 }}>Solives plus rapprochees (40 cm)</button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : null}
                  </div>
                </div>
              </div>
              {/* Pente */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Pente du toit</label>
                {(() => {
                  // formPente est TOUJOURS stocke en degres. On affiche selon l'unite choisie.
                  // Plus d arrondi au degre : la valeur saisie est conservee telle quelle,
                  // y compris les decimales (31,5 degres ou 68 pour cent restent exacts).
                  const arr2 = (v) => Math.round(v * 100) / 100;
                  const degToPct = (d) => arr2(Math.tan(d * Math.PI / 180) * 100);
                  const pctToDeg = (p) => arr2(Math.atan(p / 100) * 180 / Math.PI);
                  const isPct = formPenteUnite === "pourcent";
                  // valeur affichee dans le champ selon l'unite
                  const valAffichee = formPente === "" ? "" : (isPct ? String(degToPct(parseFloat(formPente))) : formPente);
                  // quand l'utilisateur tape, on reconvertit en degres pour le stockage
                  const onInput = (v) => {
                    if (v === "") { setFormPente(""); return; }
                    const num = parseFloat(v);
                    if (isNaN(num)) return;
                    setFormPente(isPct ? String(pctToDeg(num)) : String(num));
                  };
                  const raccourcis = isPct ? [20, 40, 60, 80, 100] : [20, 30, 35, 40, 45];
                  return (
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <input value={valAffichee} onChange={e => onInput(e.target.value)} type="number" step="any" placeholder={isPct ? "70" : "35"} style={{ ...inputStyle, maxWidth: 100 }} />
                      {/* Toggle deg / pourcent */}
                      <div style={{ display: "flex", border: cl("1px solid rgba(255,255,255,0.1)", "1px solid rgba(15, 23, 42, 0.14)"), borderRadius: 6, overflow: "hidden" }}>
                        <button type="button" onClick={() => setFormPenteUnite("deg")}
                          style={{ padding: "7px 12px", cursor: "pointer", border: "none", fontSize: 13, fontWeight: 600,
                            background: !isPct ? "rgba(245, 158, 11,0.15)" : "transparent", color: !isPct ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d") }}>°</button>
                        <button type="button" onClick={() => setFormPenteUnite("pourcent")}
                          style={{ padding: "7px 12px", cursor: "pointer", border: "none", fontSize: 13, fontWeight: 600,
                            background: isPct ? "rgba(245, 158, 11,0.15)" : "transparent", color: isPct ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d") }}>%</button>
                      </div>
                      {/* Equivalence affichee */}
                      {formPente !== "" && (
                        <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>
                          = {isPct ? formPente + "°" : degToPct(parseFloat(formPente)) + "%"}
                        </span>
                      )}
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {raccourcis.map(p => {
                          const degVal = isPct ? pctToDeg(p) : p;
                          const actif = formPente === String(degVal);
                          return (
                            <button key={p} type="button" onClick={() => setFormPente(String(degVal))}
                              style={{ background: actif ? "rgba(245, 158, 11,0.12)" : cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"), border: actif ? "1px solid rgba(245, 158, 11,0.5)" : cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(0,0,0,0.10)"), borderRadius: 6, padding: "6px 11px", cursor: "pointer", color: actif ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d"), fontSize: 12, fontWeight: 600 }}>{p}{isPct ? "%" : "°"}</button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Depasse de toiture */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Depasse de toiture</label>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input value={formDebord} onChange={e => setFormDebord(e.target.value)} type="number" placeholder="0" style={{ ...inputStyle, maxWidth: 100 }} />
                  <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>cm</span>
                </div>
                {/* Sur quels cotes la depasse s applique : toujours visibles, sinon on
                    ne sait pas que le reglage existe tant qu on n a rien saisi. */}
                {true ? (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginBottom: 6 }}>Sur quels cotes ?</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6 }}>
                      {[
                        { i: 0, label: "Avant" },
                        { i: 1, label: "Arriere" },
                        { i: 2, label: "Gauche" },
                        { i: 3, label: "Droite" }
                      ].map((c) => {
                        const actif = (String(formDebordCotes || "1111").charAt(c.i) === "1");
                        const bascule = () => {
                          const t = String(formDebordCotes || "1111").split("");
                          while (t.length < 4) t.push("1");
                          t[c.i] = actif ? "0" : "1";
                          setFormDebordCotes(t.join(""));
                        };
                        return (
                          <button key={c.i} type="button" onClick={bascule}
                            style={{ background: actif ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: actif ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "8px 4px", cursor: "pointer", color: actif ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "center", fontSize: 11, fontWeight: 500 }}>
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ marginTop: 6, color: cl("#8391a7", "#58687d"), fontSize: 10, lineHeight: 1.5 }}>
                      Avant = la facade, le pignon ou se trouve la porte. Gauche et droite
                      se lisent en se tenant dehors, face a cette facade. Decoche le cote
                      adosse a un mur.
                    </div>
                  </div>
                ) : null}
              </div>
              {/* Delardement des pannes */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Delardement</label>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input value={formDelardement} onChange={e => setFormDelardement(e.target.value)} type="number" placeholder="15" style={{ ...inputStyle, maxWidth: 100 }} />
                  <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>mm (plat coupe sur le dessus des pannes)</span>
                </div>
              </div>
              {/* Debord de panne */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Debord de panne</label>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input value={formDebordPanne} onChange={e => setFormDebordPanne(e.target.value)} type="number" placeholder="60" style={{ ...inputStyle, maxWidth: 100 }} />
                  <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>cm (queue de panne de chaque cote, au pignon)</span>
                </div>
              </div>
              {/* Couverture */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Type de couverture</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {QUESTIONS.couverture.options.map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormCouverture(opt.val)}
                      style={{ background: formCouverture === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formCouverture === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 12px", cursor: "pointer", color: formCouverture === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "left", display: "flex", alignItems: "center", gap: 9, fontSize: 13, fontWeight: 500, transition: "all 0.15s" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 18, height: 18, flexShrink: 0 }}>{renderIcon(opt.icon, 17, formCouverture === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")))}</span>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Essence */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Essence du bois</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {QUESTIONS.essence.options.map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormEssence(opt.val)}
                      style={{ background: formEssence === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formEssence === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 12px", cursor: "pointer", color: formEssence === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "left", display: "flex", alignItems: "center", gap: 9, fontSize: 13, fontWeight: 500, transition: "all 0.15s" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 18, height: 18, flexShrink: 0 }}>{renderIcon(opt.icon, 17, formEssence === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")))}</span>
                      {opt.label}
                    </button>
                  ))}
                </div>
                {/* Sous-menu finition : apparait quand une essence est choisie */}
                {formEssence && (
                  <div style={{ marginTop: 10 }}>
                    <select value={formFinition} onChange={e => setFormFinition(e.target.value)}
                      style={{ ...inputStyle, cursor: "pointer", appearance: "none", WebkitAppearance: "none",
                        backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%237a7d92' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                        backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", paddingRight: 36 }}>
                      <option value="">Finition (optionnel)</option>
                      <option value="rabote">Rabote</option>
                      <option value="brut">Brut de sciage</option>
                      <option value="traite">Traite autoclave</option>
                    </select>
                  </div>
                )}
              </div>
              {/* Combles */}
              <div style={{ marginBottom: 18, display: ["terrasse","etage","balcon","garde_corps"].includes(typeEffectif) ? "none" : undefined }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Utilisation des combles</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  {QUESTIONS.combles.options.map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormCombles(opt.val)}
                      style={{ background: formCombles === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formCombles === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 10px", cursor: "pointer", color: formCombles === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "left", display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, flexShrink: 0 }}>{renderIcon(opt.icon, 15, formCombles === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")))}</span>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Carport : forme du toit. 1 pan reste le defaut : les devis deja
                  enregistres doivent garder la forme sous laquelle ils ont ete chiffres. */}
              <div style={{ marginBottom: 18, display: typeEffectif === "carport" ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Forme du toit</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  {[
                    { val: "1", label: "1 pan" },
                    { val: "2", label: "2 pans" },
                    { val: "4", label: "4 pans" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormCarportPans(opt.val)}
                      style={{ background: formCarportPans === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formCarportPans === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 10px", cursor: "pointer", color: formCarportPans === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "center", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Carport 2 pans : le faitage n est pas au milieu */}
              <div style={{ marginBottom: 18, display: ((typeEffectif === "carport") && (formCarportPans === "2")) ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Position du faitage <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(depuis la facade avant)</span></label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8 }}>
                  {[
                    { val: "25", label: "25 %" },
                    { val: "33", label: "33 %" },
                    { val: "40", label: "40 %" },
                    { val: "50", label: "50 %" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormCarportFaitage(opt.val)}
                      style={{ background: formCarportFaitage === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formCarportFaitage === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 8px", cursor: "pointer", color: formCarportFaitage === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "center", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ marginTop: 8, color: cl("#8391a7", "#58687d"), fontSize: 11, lineHeight: 1.5 }}>
                  50 pour cent donne un toit symetrique. En dessous, le pan avant est plus court
                  et son egout remonte : la pente reste la meme des deux cotes.
                </div>
              </div>
              {/* Carport 4 pans : les deux croupes ne sont pas egales */}
              <div style={{ marginBottom: 18, display: ((typeEffectif === "carport") && (formCarportPans === "4")) ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Croupe avant <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(en % de la croupe standard)</span></label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  {[
                    { val: "50", label: "50 %" },
                    { val: "70", label: "70 %" },
                    { val: "100", label: "100 %" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormCarportCroupe(opt.val)}
                      style={{ background: formCarportCroupe === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formCarportCroupe === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 8px", cursor: "pointer", color: formCarportCroupe === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "center", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div style={{ marginTop: 8, color: cl("#8391a7", "#58687d"), fontSize: 11, lineHeight: 1.5 }}>
                  La croupe standard a son recul egal a la demi-largeur, soit l aretier a
                  45 degres. 100 pour cent des deux cotes donne le pavillon symetrique ;
                  en dessous, la croupe avant se raccourcit et son pan se redresse.
                </div>
              </div>
              {/* Type de murs */}
              <div style={{ marginBottom: 18, display: ["traditionnelle","fermette","4_pans","monopente"].includes(typeEffectif) ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Type de murs</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {[
                    { val: "", label: "Beton / maconnerie existante" },
                    { val: "ossature_bois", label: "Ossature bois (45x145)" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormMurs(opt.val)}
                      style={{ background: formMurs === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formMurs === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 10px", cursor: "pointer", color: formMurs === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "left", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                {/* Finition de la maconnerie : sans objet sur une ossature bois */}
                {formMurs === "ossature_bois" ? null : (
                  <div style={{ marginTop: 10 }}>
                    <select value={formFinitionMur} onChange={e => setFormFinitionMur(e.target.value)}
                      style={{ ...inputStyle, cursor: "pointer", appearance: "none", WebkitAppearance: "none",
                        backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='%237a7d92' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                        backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center", paddingRight: 36 }}>
                      <option value="">Beton apparent (par defaut)</option>
                      <option value="crepi">Crepi</option>
                      <option value="enduit">Enduit lisse</option>
                      <option value="brique">Brique</option>
                      <option value="pierre">Pierre apparente</option>
                    </select>
                  </div>
                )}
              </div>
              {/* Mur de pignon */}
              <div style={{ marginBottom: 18, display: ["traditionnelle","fermette","4_pans"].includes(typeEffectif) ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Mur de pignon</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {[
                    { val: "plein", label: "Mur pignon beton" },
                    { val: "egout", label: "Mur pignon avec ferme apparente" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormPignon(opt.val)}
                      style={{ background: formPignon === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formPignon === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 10px", cursor: "pointer", color: formPignon === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "left", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Panneaux solaires */}
              <div style={{ marginBottom: 18, display: ["traditionnelle","fermette","monopente","4_pans","hangar"].includes(typeEffectif) ? undefined : "none" }}>
                <label style={{ display: "block", color: themeMode === "light" ? "#475569" : cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Panneaux solaires (surimposition)</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8 }}>
                  {[
                    { val: "", label: "Aucun" },
                    { val: "3", label: "3 kWc (6 pan.)" },
                    { val: "6", label: "6 kWc (12 pan.)" },
                    { val: "9", label: "9 kWc (18 pan.)" }
                  ].map(opt => (
                    <button key={opt.val} type="button" onClick={() => setFormSolaire(opt.val)}
                      style={{ background: formSolaire === opt.val ? (themeMode === "light" ? "rgba(180, 83, 9,0.12)" : "rgba(245, 158, 11,0.09)") : (themeMode === "light" ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.02)"), border: formSolaire === opt.val ? (themeMode === "light" ? "1px solid rgba(180, 83, 9,0.55)" : "1px solid rgba(245, 158, 11,0.5)") : (themeMode === "light" ? "1px solid rgba(0,0,0,0.10)" : cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)")), borderRadius: 6, padding: "11px 8px", cursor: "pointer", color: formSolaire === opt.val ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#334155" : cl("#e2e8f0", "#334155")), textAlign: "center", fontSize: 12, fontWeight: 500, transition: "all 0.15s" }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Precisions libres */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Precisions <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(optionnel)</span></label>
                <textarea value={prompt} onChange={e => setPrompt(e.target.value)}
                  placeholder="Details supplementaires : debord de toit, contraintes particulieres, finitions..."
                  rows={2} style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }} />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 12, marginBottom: 8, fontWeight: 500, letterSpacing: "0.02em", textTransform: "uppercase" }}>Documents <span style={{ color: cl("#8391a7", "#58687d"), textTransform: "none", fontWeight: 400 }}>(max 5)</span></label>
                <div role="button" tabIndex={0} onKeyDown={appuiClavier} onClick={() => fileInputRef.current && fileInputRef.current.click()}
                  style={{ border: "2px dashed #1e293b", borderRadius: 6, padding: 20, textAlign: "center", cursor: "pointer", color: cl("#8391a7", "#58687d") }}>
                  <div style={{ marginBottom: 6, display: "flex", justifyContent: "center" }}>{renderIcon("paperclip", 24, cl("#8391a7", "#64748b"))}</div>
                  <div style={{ fontSize: 13 }}>Cliquez pour ajouter des fichiers</div>
                  <div style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.45, color: cl("#8391a7", "#58687d") }}>
                    Plan net, cotes et écritures lisibles : DEVIA lit les chiffres écrits sur le document.
                  </div>
                  {files.length > 0 && (
                    <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                      {files.map((f, i) => <Badge key={i} color="#60a5fa">{f.name}</Badge>)}
                    </div>
                  )}
                </div>
                <input ref={fileInputRef} type="file" multiple accept="image/*,.pdf"
                  onChange={e => {
                    const nouveaux = Array.from(e.target.files || []);
                    setFiles(prev => [...prev, ...nouveaux].slice(0, 5));
                    if (nouveaux.length > 0) analyserFichiers(nouveaux);
                    e.target.value = "";
                  }}
                  style={{ display: "none" }} />
                {analyseFichier === "encours" && (
                  <div style={{ marginTop: 8, color: cl("#f59e0b", "#b45309"), fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ display: "inline-block", width: 11, height: 11, border: "2px solid rgba(245, 158, 11,0.3)", borderTopColor: "#f59e0b", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                    Analyse du plan en cours...
                  </div>
                )}
                {analyseFichier === "ok" && (
                  <div style={{ marginTop: 8, padding: "10px 12px", background: "rgba(74,222,128,0.07)", border: "1px solid rgba(74,222,128,0.3)", borderRadius: 6 }}>
                    <div style={{ color: cl("#4ade80", "#15803d"), fontSize: 12, marginBottom: 8 }}>
                      {analyseVerdict && analyseVerdict.ok === false ? "Plan analyse, mais la decomposition a un probleme : corrige-la plus bas avant de generer." : (commune.trim() ? "Plan analyse, champs pre-remplis. Tout est pret." : "Plan analyse, champs pre-remplis. Renseigne la commune puis genere.")}
                    </div>
                    <button type="button"
                      disabled={loading || !formType || !formLongueur || !commune.trim()}
                      onClick={handleSubmit}
                      style={{
                        width: "100%", padding: "10px 14px", borderRadius: 6,
                        cursor: (loading || !formType || !formLongueur || !commune.trim()) ? "not-allowed" : "pointer",
                        background: (loading || !formType || !formLongueur || !commune.trim()) ? cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)") : "rgba(245, 158, 11,0.14)",
                        border: "1px solid " + ((loading || !formType || !formLongueur || !commune.trim()) ? cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)") : "rgba(245, 158, 11,0.55)"),
                        color: (loading || !formType || !formLongueur || !commune.trim()) ? cl("#8391a7", "#58687d") : (analyseVerdict && analyseVerdict.ok === false ? "#e05252" : cl("#f59e0b", "#b45309")),
                        fontSize: 13, fontWeight: 700
                      }}>
                      {analyseVerdict && analyseVerdict.ok === false ? "Generer quand meme (analyse non conforme)" : "Generer le devis depuis ce plan"}
                    </button>
                  </div>
                )}
                {analyseFichier === "choix" && lectureCandidate ? (
                  <div style={{ marginTop: 8, padding: "10px 12px", background: "rgba(245, 158, 11,0.06)", border: "1px solid rgba(245, 158, 11,0.35)", borderRadius: 6 }}>
                    <div style={{ color: cl("#f59e0b", "#b45309"), fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>Deux lectures de ce plan - laquelle garde-t-on ?</div>
                    {[["Lecture actuelle (celle qui est en place)", lectureAncienne], ["Nouvelle lecture", lectureCandidate]].map((duo, di) => (
                      <div key={di} style={{ marginBottom: 8 }}>
                        <div style={{ color: cl("#e2e8f0", "#334155"), fontSize: 11.5, fontWeight: 700 }}>{duo[0]}</div>
                        <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 11, lineHeight: 1.5 }}>{(duo[1] && Array.isArray(duo[1].ouvrages) && duo[1].ouvrages.length > 0) ? duo[1].ouvrages.map((o, k) => "V" + (k + 1) + " " + (o.type || "?") + " " + (o.longueur || "?") + "x" + (o.largeur || "?") + "m" + (o.hauteur_murs ? " h" + o.hauteur_murs : "")).join(" | ") : "ouvrage simple (pas de decomposition)"}</div>
                      </div>
                    ))}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                      <button type="button" onClick={() => { setLectureCandidate(null); setLectureAncienne(null); analyserFichiers(files); }} style={{ padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(126,201,126,0.12)", border: "1px solid rgba(126,201,126,0.45)", color: cl("#7ec97e", "#15803d"), fontSize: 12, fontWeight: 700 }}>Garder la lecture actuelle</button>
                      <button type="button" onClick={async () => {
                        try {
                          const { data: { user: uAd } } = await supabase.auth.getUser();
                          if (uAd && analyseEmpreinte) await supabase.from("analyses_plans").upsert({ user_id: uAd.id, empreinte: analyseEmpreinte, version: "adoptee", resultat: lectureCandidate }, { onConflict: "user_id,empreinte,version" });
                        } catch (eAd) { console.warn("[DEVIA] Adoption impossible", eAd); }
                        setLectureCandidate(null); setLectureAncienne(null); analyserFichiers(files);
                      }} style={{ padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.12)", border: "1px solid rgba(245, 158, 11,0.5)", color: cl("#f59e0b", "#b45309"), fontSize: 12, fontWeight: 700 }}>Adopter la nouvelle lecture</button>
                    </div>
                  </div>
                ) : null}
                {analyseFichier === "erreur" && (
                  <div style={{ marginTop: 8, color: "#e05252", fontSize: 12 }}>
                    Analyse du plan impossible - remplis les champs manuellement (le fichier sera quand meme joint au devis).
                    {analyseErreur ? <div style={{ marginTop: 4, color: "#b4c0d0", fontSize: 11 }}>Detail technique : {analyseErreur}</div> : null}
                  </div>
                )}
                {analyseResume ? (
                  <div style={{ marginTop: 8, padding: "8px 10px", background: "rgba(245, 158, 11,0.06)", border: "1px solid rgba(245, 158, 11,0.25)", borderRadius: 6, color: "#f59e0b", fontSize: 11.5, lineHeight: 1.5 }}>
                    Decomposition du plan : {analyseResume}
                    {verrouActif ? (
                      <div style={{ marginTop: 6, padding: "5px 9px", borderRadius: 6, background: "rgba(126,201,126,0.10)", border: "1px solid rgba(126,201,126,0.45)", color: cl("#7ec97e", "#15803d"), fontSize: 11, fontWeight: 700 }}>DOSSIER VERROUILLE - tes corrections sont figees, ce plan ressortira identique a chaque relance</div>
                    ) : (
                      <div style={{ marginTop: 6, color: cl("#a3b1c4", "#556378"), fontSize: 10.5, lineHeight: 1.5 }}>Non verrouille : ouvre la decomposition manuelle, verifie les valeurs et clique "Verifier et enregistrer" pour figer ce dossier definitivement.</div>
                    )}
                    <button type="button" onClick={async () => {
                      try {
                        if (analyseEmpreinte) await supabase.from("analyses_plans").delete().eq("empreinte", analyseEmpreinte).neq("version", "corrections");
                      } catch (eDel) { console.warn("[DEVIA] Purge cache impossible", eDel); }
                      analyserFichiers(files, true);
                    }} style={{ marginTop: 6, padding: "4px 10px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.10)", border: "1px solid rgba(245, 158, 11,0.4)", color: cl("#f59e0b", "#b45309"), fontSize: 11, fontWeight: 600, display: "block" }}>
                      Demander une nouvelle lecture (tu compareras avant de remplacer)
                    </button>
                    {analyseManqueBas ? (
                      <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "rgba(245, 158, 11,0.07)", border: "1px solid rgba(245, 158, 11,0.35)" }}>
                        <div style={{ color: cl("#f59e0b", "#b45309"), fontSize: 11.5, fontWeight: 700 }}>NIVEAU BAS NON MONTE</div>
                        <div style={{ marginTop: 4, color: cl("#b4c0d0", "#556378"), fontSize: 11, lineHeight: 1.5 }}>Le dossier contient un plan de niveau bas (R-1, sous-sol ou cave) mais aucun volume enterre n a ete monte. Ajoute-le, puis regle son emprise et sa hauteur sur le plan.</div>
                        <button type="button" onClick={() => { ajouterVolume("enterre"); setEditeurOuvert(true); }} style={{ marginTop: 6, padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.12)", border: "1px solid rgba(245, 158, 11,0.5)", color: cl("#f59e0b", "#b45309"), fontSize: 11.5, fontWeight: 700, display: "block" }}>Ajouter le niveau enterre</button>
                      </div>
                    ) : null}
                    {analyseHauteursDeduites.length > 0 ? (
                      <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "rgba(245, 158, 11,0.07)", border: "1px solid rgba(245, 158, 11,0.35)" }}>
                        <div style={{ color: cl("#f59e0b", "#b45309"), fontSize: 11.5, fontWeight: 700 }}>HAUTEURS DEDUITES ({analyseHauteursDeduites.length})</div>
                        {analyseHauteursDeduites.map((t, k) => (<div key={k} style={{ marginTop: 3, color: cl("#b4c0d0", "#556378"), fontSize: 11, lineHeight: 1.5 }}>{t}</div>))}
                        <div style={{ marginTop: 4, color: cl("#a3b1c4", "#627288"), fontSize: 10.5, lineHeight: 1.5 }}>Le dossier ne cotait pas ces hauteurs : elles sont calculees depuis le faitage ou reprises du volume porteur. Verifie-les dans la decomposition.</div>
                      </div>
                    ) : null}
                    {analyseVerdict ? (analyseVerdict.ok ? (
                      <div style={{ marginTop: 6, color: cl("#7ec97e", "#15803d"), fontSize: 11, fontWeight: 600 }}>Controles geometriques : conformes</div>
                    ) : (
                      <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "rgba(224,82,82,0.08)", border: "1px solid rgba(224,82,82,0.45)" }}>
                        <div style={{ color: "#e05252", fontSize: 11.5, lineHeight: 1.5, fontWeight: 700 }}>ANALYSE NON CONFORME - {analyseVerdict.erreurs.join(" | ")}</div>
                        <div style={{ marginTop: 4, color: cl("#b4c0d0", "#556378"), fontSize: 11, lineHeight: 1.5 }}>Le 3D risque de sortir faux : corrige la decomposition avant de generer le devis.</div>
                        <button type="button" onClick={() => { setEditeurOuvert(true); setVolumeSel(0); }} style={{ marginTop: 6, padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(224,82,82,0.12)", border: "1px solid rgba(224,82,82,0.5)", color: "#e05252", fontSize: 11.5, fontWeight: 700, display: "block" }}>Corriger la decomposition</button>
                      </div>
                    )) : null}
                  </div>
                ) : null}
                <button type="button" onClick={() => {
                  // Sans analyse de plan, l editeur n avait aucun volume a montrer : il etait
                  // donc inaccessible depuis le formulaire. On l amorce ici avec ce qui est saisi.
                  const vide = (editionVolumes === null) || (editionVolumes === undefined) || (editionVolumes.length === 0);
                  if (vide) {
                    const num0 = (x, d) => { const p = parseFloat(String(x === undefined || x === null ? "" : x).replace(",", ".")); return isNaN(p) ? d : p; };
                    const t0 = (formType === "custom" ? formSousType : formType) || "traditionnelle";
                    const depart = (Array.isArray(formStructures) && formStructures.length > 0)
                      ? formStructures.map(s => ({ ...s }))
                      : [{
                          type: t0,
                          longueur: num0(formLongueur, 8),
                          largeur: num0(formLargeur, 6),
                          hauteur: formHauteur ? num0(formHauteur, 3) : undefined,
                          pente: formPente ? num0(formPente, 35) : undefined,
                          couverture: formCouverture || undefined,
                          desc: "volume principal",
                        }];
                    setEditionVolumes(depart);
                    console.log("[DEVIA] Decomposition manuelle ouverte depuis le formulaire : " + depart.length + " volume(s)");
                  }
                  setVolumeSel(0);
                  setModeToutEditer(true);
                  setEditeurOuvert(true);
                }} style={{ marginTop: 8, padding: "8px 16px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.10)", border: "1px solid rgba(245, 158, 11,0.45)", color: cl("#f59e0b", "#b45309"), fontSize: 12.5, fontWeight: 700 }}>
                  Decomposition manuelle
                </button>
                {editeurOuvert && editionVolumes ? (
                  <div data-echap="fermer" onClick={() => setEditeurOuvert(false)} style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42,0.75)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
                    <div onClick={e => e.stopPropagation()} style={{ width: "min(880px, 94vw)", maxHeight: "88vh", overflowY: "auto", background: cl("#162032", "#ffffff"), border: cl("1px solid rgba(255,255,255,0.12)", "1px solid rgba(0,0,0,0.12)"), borderRadius: 10, padding: 20 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                        <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 15, fontWeight: 700 }}>Decomposition manuelle</div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button type="button" onClick={() => setModeToutEditer(false)} style={{ ...miniInp, cursor: "pointer", fontWeight: 600, color: modeToutEditer ? cl("#a3b1c4", "#556378") : cl("#f59e0b", "#b45309"), borderColor: modeToutEditer ? "rgba(255,255,255,0.14)" : "rgba(245, 158, 11,0.5)" }}>Schema</button>
                          <button type="button" onClick={() => setModeToutEditer(true)} style={{ ...miniInp, cursor: "pointer", fontWeight: 600, color: modeToutEditer ? cl("#f59e0b", "#b45309") : cl("#a3b1c4", "#556378"), borderColor: modeToutEditer ? "rgba(245, 158, 11,0.5)" : "rgba(255,255,255,0.14)" }}>Tout editer</button>
                          <button type="button" onClick={() => setEditeurOuvert(false)} style={{ ...miniInp, cursor: "pointer", fontWeight: 700 }}>Fermer</button>
                        </div>
                      </div>
                      {modeToutEditer ? (
                        <div>
                          {editionVolumes.map((v, i) => ligneVolume(v, i))}
                          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                            <button type="button" onClick={() => ajouterVolume("simple")} style={{ ...miniInp, cursor: "pointer", fontWeight: 700, color: cl("#f59e0b", "#b45309"), borderColor: "rgba(245, 158, 11,0.5)" }}>+ Ajouter un volume</button>
                            <button type="button" onClick={() => ajouterVolume("enterre")} style={{ ...miniInp, cursor: "pointer", fontWeight: 700, color: cl("#f59e0b", "#b45309"), borderColor: "rgba(245, 158, 11,0.5)" }}>+ Ajouter un niveau enterre (sous-sol)</button>
                          </div>
                          <div style={{ marginTop: 6, color: cl("#a3b1c4", "#627288"), fontSize: 10.5, lineHeight: 1.5 }}>Un volume ajoute a la main se regle comme les autres ; un niveau enterre se place sous le volume principal, avec une pose negative.</div>
                        </div>
                      ) : (
                        <div>
                          {(() => {
                            const volsNum = editionVolumes.map(v => ({ ...v, longueur: numVal(v.longueur, 6), largeur: numVal(v.largeur, 4), pos: v.pos ? { ...v.pos, contre: parseInt(v.pos.contre, 10) || 1, decalage: numVal(v.pos.decalage, 0) } : undefined }));
                            const rects = calculerRects2D(volsNum);
                            const places2 = rects.filter(r => r).length;
                            if (places2 === 0) return <div style={{ color: "#e05252", fontSize: 12, marginBottom: 8 }}>Schema impossible : positions non resolubles</div>;
                            let minX = 9999, maxX = -9999, minZ = 9999, maxZ = -9999;
                            rects.forEach((r) => { if (r) { minX = Math.min(minX, r.x - r.hx); maxX = Math.max(maxX, r.x + r.hx); minZ = Math.min(minZ, r.z - r.hz); maxZ = Math.max(maxZ, r.z + r.hz); } });
                            const pad = 2.4;
                            return (
                              <svg viewBox={(minX - pad) + " " + (minZ - pad) + " " + (maxX - minX + 2 * pad) + " " + (maxZ - minZ + 2 * pad)} style={{ width: "100%", maxHeight: 300, background: "rgba(255,255,255,0.02)", borderRadius: 6, marginBottom: 10 }}>
                                {rects.map((r, i) => r ? (
                                  <g key={i} onClick={() => setVolumeSel(i)} style={{ cursor: "pointer" }}>
                                    <rect x={r.x - r.hx} y={r.z - r.hz} width={2 * r.hx} height={2 * r.hz} fill={volumeSel === i ? "rgba(245, 158, 11,0.22)" : cl("rgba(255,255,255,0.06)", "rgba(0,0,0,0.09)")} stroke={volumeSel === i ? "#f59e0b" : "rgba(255,255,255,0.4)"} strokeWidth="0.12" />
                                    <text x={r.x} y={r.z} textAnchor="middle" dominantBaseline="middle" fill={volumeSel === i ? "#f59e0b" : cl("#e2e8f0", "#334155")} fontSize="0.9" fontWeight="700">V{i + 1}</text>
                                    <text x={r.x} y={r.z + 1.2} textAnchor="middle" fill="#a3b1c4" fontSize="0.6">{(2 * r.hx).toFixed(1)} x {(2 * r.hz).toFixed(1)}</text>
                                  </g>
                                ) : null)}
                                <g>
                                  <line x1={minX - 1.2} y1={minZ + 0.8} x2={minX - 1.2} y2={minZ - 0.6} stroke="#f59e0b" strokeWidth="0.12" />
                                  <polygon points={(minX - 1.45) + "," + (minZ - 0.5) + " " + (minX - 0.95) + "," + (minZ - 0.5) + " " + (minX - 1.2) + "," + (minZ - 1.1)} fill="#f59e0b" />
                                  <text x={minX - 1.2} y={minZ - 1.5} textAnchor="middle" fill="#f59e0b" fontSize="0.8" fontWeight="700">N</text>
                                </g>
                              </svg>
                            );
                          })()}
                          <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 6 }}>Clique une structure du schema pour l'editer :</div>
                          {editionVolumes[volumeSel] ? ligneVolume(editionVolumes[volumeSel], volumeSel) : null}
                        </div>
                      )}
                      <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                        <button type="button" onClick={() => setEditionVolumes(prev => [...prev, { type: "traditionnelle", longueur: "", largeur: "", hauteur: "", pos: { contre: 1, cote: "pignon_gauche", facade: "", alignement: "", decalage: 0, faitage: "parallele" } }])} style={{ padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(245, 158, 11,0.10)", border: "1px solid rgba(245, 158, 11,0.4)", color: cl("#f59e0b", "#b45309"), fontSize: 12, fontWeight: 700 }}>Ajouter un volume</button>
                        {editionVolumes.length > 1 ? (
                          <button type="button" onClick={() => setEditionVolumes(prev => prev.slice(0, -1))} style={{ padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(224,82,82,0.08)", border: "1px solid rgba(224,82,82,0.35)", color: "#e05252", fontSize: 12, fontWeight: 700 }}>Supprimer le dernier</button>
                        ) : null}
                        <button type="button" onClick={enregistrerCorrections} style={{ padding: "6px 14px", borderRadius: 6, cursor: "pointer", background: "rgba(126,201,126,0.12)", border: "1px solid rgba(126,201,126,0.45)", color: cl("#7ec97e", "#15803d"), fontSize: 12, fontWeight: 700 }}>Verifier et enregistrer</button>
                      </div>
                      {analyseVerdict ? (analyseVerdict.ok ? (
                        <div style={{ marginTop: 8, color: cl("#7ec97e", "#15803d"), fontSize: 11.5, fontWeight: 600 }}>Controles geometriques : conformes</div>
                      ) : (
                        <div style={{ marginTop: 8, color: "#e05252", fontSize: 11.5, lineHeight: 1.5, fontWeight: 600 }}>NON CONFORME - {analyseVerdict.erreurs.join(" | ")}</div>
                      )) : null}
                    </div>
                  </div>
                ) : null}
              </div>
              {error && (
                <div style={{ background: "#ef444420", border: "1px solid #ef4444", borderRadius: 6, padding: 12, marginBottom: 16, color: "#ef4444", fontSize: 14 }}>
                  {error}
                </div>
              )}
              {/* Selecteur de catalogue - v2 cards elegantes */}
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 12, marginBottom: 12, fontWeight: 500, letterSpacing: "0.02em", textTransform: "uppercase" }}>Catalogue a utiliser pour ce devis</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  {/* Card MARCHE */}
                  <div role="button" tabIndex={0} aria-pressed={catalogChoice === "marche"} onKeyDown={appuiClavier} onClick={() => setCatalogChoice("marche")}
                    style={{
                      position: "relative",
                      padding: 16,
                      borderRadius: 8,
                      background: catalogChoice === "marche" ? "rgba(245, 158, 11, 0.06)" : cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
                      border: catalogChoice === "marche" ? "1px solid rgba(245, 158, 11, 0.45)" : cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                      cursor: "pointer",
                      transition: "all 0.18s",
                      boxShadow: catalogChoice === "marche" ? "0 0 0 3px rgba(245, 158, 11, 0.08), inset 0 0 0 1px rgba(245, 158, 11, 0.1)" : "none"
                    }}
                    onMouseEnter={(e) => { if (catalogChoice !== "marche") { e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)"; e.currentTarget.style.background = "rgba(255, 255, 255, 0.035)"; } }}
                    onMouseLeave={(e) => { if (catalogChoice !== "marche") { e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"); } }}>
                    <div style={{ display: "flex", alignItems: "start", gap: 10, marginBottom: 6 }}>
                      <div style={{
                        width: 32, height: 32, borderRadius: 6,
                        background: catalogChoice === "marche" ? "rgba(245, 158, 11, 0.25)" : cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                        transition: "background 0.18s"
                      }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={catalogChoice === "marche" ? "#f59e0b" : cl("#8391a7", "#64748b")} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                        </svg>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: catalogChoice === "marche" ? cl("#f1f5f9", "#162032") : cl("#e2e8f0", "#334155") }}>Marché DEVIA</div>
                          {catalogChoice === "marche" && (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: "auto" }}>
                              <path d="M20 6L9 17l-5-5"/>
                            </svg>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 2 }}>{marchePrix.length} materiaux du marche</div>
                      </div>
                    </div>
                  </div>
                  {/* Card PERSO */}
                  <div role="button" tabIndex={0} aria-pressed={catalogChoice === "perso"} onKeyDown={appuiClavier} onClick={() => setCatalogChoice("perso")}
                    style={{
                      position: "relative",
                      padding: 16,
                      borderRadius: 8,
                      background: catalogChoice === "perso" ? "rgba(16, 185, 129, 0.06)" : cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
                      border: catalogChoice === "perso" ? "1px solid rgba(16, 185, 129, 0.45)" : cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                      cursor: "pointer",
                      transition: "all 0.18s",
                      boxShadow: catalogChoice === "perso" ? "0 0 0 3px rgba(16, 185, 129, 0.08), inset 0 0 0 1px rgba(16, 185, 129, 0.1)" : "none"
                    }}
                    onMouseEnter={(e) => { if (catalogChoice !== "perso") { e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)"; e.currentTarget.style.background = "rgba(255, 255, 255, 0.035)"; } }}
                    onMouseLeave={(e) => { if (catalogChoice !== "perso") { e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"); } }}>
                    <div style={{ display: "flex", alignItems: "start", gap: 10, marginBottom: 6 }}>
                      <div style={{
                        width: 32, height: 32, borderRadius: 6,
                        background: catalogChoice === "perso" ? "rgba(16, 185, 129, 0.25)" : cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                        transition: "background 0.18s"
                      }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={catalogChoice === "perso" ? "#10b981" : cl("#8391a7", "#64748b")} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: catalogChoice === "perso" ? cl("#f1f5f9", "#162032") : cl("#e2e8f0", "#334155") }}>Mon catalogue</div>
                          {catalogChoice === "perso" && (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: "auto" }}>
                              <path d="M20 6L9 17l-5-5"/>
                            </svg>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d"), marginTop: 2 }}>{catalogueEntreprise.length} materiaux personnels</div>
                      </div>
                    </div>
                  </div>
                </div>
                {catalogChoice === "perso" && (
                  <label style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 14px",
                    marginTop: 10,
                    fontSize: 13,
                    cursor: "pointer",
                    background: "rgba(245, 158, 11, 0.04)",
                    border: "1px solid rgba(245, 158, 11, 0.18)",
                    borderRadius: 6,
                    color: completeWithMarket ? cl("#f1f5f9", "#0f172a") : cl("#a3b1c4", "#556378"),
                    transition: "all 0.15s"
                  }}>
                    <input type="checkbox" checked={completeWithMarket}
                      onChange={(e) => setCompleteWithMarket(e.target.checked)}
                      style={{ accentColor: "#f59e0b", width: 16, height: 16, cursor: "pointer" }} />
                    <span>Completer les materiaux manquants avec les prix marche DEVIA</span>
                  </label>
                )}
              </div>

              <button onClick={handleSubmit} disabled={loading || (formType === "custom" ? formStructures.length === 0 : (!formType || !formLongueur || (formType !== "garde_corps" && !formLargeur))) || !commune.trim()}
                style={{
                  ...btnPrimary,
                  width: "100%",
                  padding: "16px 24px",
                  fontSize: 15,
                  fontWeight: 700,
                  letterSpacing: "0.01em",
                  marginTop: 8,
                  opacity: loading || (formType === "custom" ? formStructures.length === 0 : (!formType || !formLongueur || (formType !== "garde_corps" && !formLargeur))) || !commune.trim() ? 0.45 : 1,
                  cursor: loading || (formType === "custom" ? formStructures.length === 0 : (!formType || !formLongueur || (formType !== "garde_corps" && !formLargeur))) || !commune.trim() ? "not-allowed" : "pointer",
                  boxShadow: loading || (formType === "custom" ? formStructures.length === 0 : (!formType || !formLongueur || (formType !== "garde_corps" && !formLargeur))) || !commune.trim() ? "none" : "none",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10
                }}
                onMouseEnter={(e) => { if (!loading && (formType === "custom" ? formStructures.length > 0 : (formType && formLongueur && (formType === "garde_corps" || formLargeur))) && commune.trim()) { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = "none"; } }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = loading || (formType === "custom" ? formStructures.length === 0 : (!formType || !formLongueur || (formType !== "garde_corps" && !formLargeur))) || !commune.trim() ? "none" : "none"; }}>
                {loading ? (
                  <>
                    <span style={{ display: "inline-block", width: 14, height: 14, border: "2px solid rgba(15, 23, 42,0.25)", borderTopColor: "#0f172a", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                    <span>Analyse en cours...</span>
                  </>
                ) : (
                  <>
                    <span>Générer le devis</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14M13 5l7 7-7 7"/>
                    </svg>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ marginBottom: 24 }}>
              <div style={{ display: "flex", alignItems: "start", justifyContent: "space-between", gap: 16, marginBottom: 14, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.2 }}>{result.projet ? result.projet.description : "Devis charpente"}</h2>
                    {result._catalogSource && (
                      <span style={{
                        fontSize: 10,
                        fontWeight: 600,
                        padding: "3px 9px",
                        borderRadius: 6,
                        letterSpacing: "0.02em",
                        textTransform: "uppercase",
                        background: result._catalogSource === "perso" ? "rgba(16, 185, 129, 0.1)" : (result._catalogSource === "perso+marche" ? "rgba(148, 163, 184, 0.1)" : "rgba(245, 158, 11, 0.1)"),
                        color: result._catalogSource === "perso" ? cl("#10b981", "#047857") : (result._catalogSource === "perso+marche" ? cl("#94a3b8", "#58687d") : cl("#f59e0b", "#b45309")),
                        border: "1px solid " + (result._catalogSource === "perso" ? "rgba(16, 185, 129, 0.3)" : (result._catalogSource === "perso+marche" ? "rgba(148, 163, 184, 0.3)" : "rgba(245, 158, 11, 0.3)")),
                        display: "inline-flex", alignItems: "center", gap: 5
                      }}>
                        <span style={{ width: 5, height: 5, borderRadius: "50%", background: result._catalogSource === "perso" ? "#10b981" : (result._catalogSource === "perso+marche" ? "#94a3b8" : "#f59e0b") }}></span>
                        {result._catalogSource === "perso" ? "Catalogue perso" : (result._catalogSource === "perso+marche" ? "Perso + marche" : "Marché DEVIA")}
                      </span>
                    )}
                  </div>
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    {result.projet && result.projet.commune && (<>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/>
                      </svg>
                      <span>{result.projet.commune}</span>
                      <span style={{ opacity: 0.4 }}>&bull;</span>
                    </>)}
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    <span>{new Date().toLocaleDateString("fr-FR")}</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                  <button style={btnSecondary} onClick={() => {
                    // Reset complet pour accueillir un nouveau devis
                    setResult(null);
                    setPrompt("");
                    setNomProjet("");
                    setCommune("");
                    setCommuneSuggestions([]);
                    setAltitude("200");
                    altitudeManuelle.current = false;
                    setFiles([]);
                    setMetreData(null);
                    setMetreBrut(null);
                    setDetectedParams({});
                    setActiveResultTab("devis");
                    setFormType("");
                    setFormCouverture("");
                    setFormEssence("");
                    setFormFinition("");
                    setFormCombles("");
                    setFormLongueur("");
                    setFormLargeur("");
                    setFormHauteur("");
                    setFormPente("");
                    setFormGroupe("");
                    setFormSousType("");
                    setFormMurs("");
                    setFormSolaire("");
                    setFormStructures([]);
                  }}>Nouveau</button>
                  <button style={btnPrimary} onClick={() => generatePDF(result, params, zoneInfo, nomProjet, view3DParams)}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                      </svg>
                      PDF
                    </span>
                  </button>
                </div>
              </div>
              {result._catalogSource === "perso" && (
                <div style={{ padding: 14, background: "rgba(249, 115, 22, 0.06)", border: "1px solid rgba(249, 115, 22, 0.25)", borderRadius: 8, display: "flex", alignItems: "start", gap: 12 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
                    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                  </svg>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: cl("#fb923c", "#c2410c"), marginBottom: 3 }}>Devis partiel</div>
                    <div style={{ fontSize: 12, color: "#fdba74", lineHeight: 1.5 }}>
                      Ce devis ne contient que les materiaux presents dans votre catalogue d&apos;entreprise.
                      Pour un devis complet, cochez &quot;Compléter avec marche&quot; lors de la prochaine generation.
                    </div>
                  </div>
                </div>
              )}
            </div>
            {result && result._ouvrages3D && result._ouvrages3D.length > 1 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                {[{ idx: -1, label: "Tous les ouvrages" }, ...result._ouvrages3D.map((o, i) => ({ idx: i, label: "Ouvrage " + (i + 1) }))].map(opt => (
                  <button key={opt.idx} onClick={() => setOuvrageActif(opt.idx)}
                    style={{
                      background: ouvrageActif === opt.idx ? "rgba(245, 158, 11,0.12)" : cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"),
                      border: ouvrageActif === opt.idx ? "1px solid rgba(245, 158, 11,0.5)" : cl("1px solid rgba(255,255,255,0.07)", "1px solid rgba(15, 23, 42, 0.14)"),
                      color: ouvrageActif === opt.idx ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")),
                      borderRadius: 6, padding: "6px 14px", cursor: "pointer",
                      fontSize: 12, fontWeight: 600, transition: "all 0.15s"
                    }}>
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <div style={{ display: "inline-flex", gap: 2, marginBottom: 20, background: cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"), border: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"), borderRadius: 6, padding: 4 }}>
              {[{ id: "devis", label: "Devis" }, { id: "3d", label: "Vue 3D" }, { id: "calcul", label: "Calcul" }].map(t => (
                <button key={t.id} onClick={() => setActiveResultTab(t.id)}
                  style={{
                    background: activeResultTab === t.id ? cl("#334155", "#0f172a") : "transparent",
                    border: "none",
                    color: activeResultTab === t.id ? "#ffffff" : cl("#8391a7", "#58687d"),
                    borderRadius: 6,
                    padding: "7px 18px",
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: activeResultTab === t.id ? 600 : 500,
                    letterSpacing: "-0.005em",
                    transition: "all 0.15s",
                    boxShadow: activeResultTab === t.id ? "0 1px 0 rgba(255,255,255,0.06) inset" : "none"
                  }}
                  onMouseEnter={(e) => { if (activeResultTab !== t.id) e.currentTarget.style.color = cl("#e2e8f0", "#334155"); }}
                  onMouseLeave={(e) => { if (activeResultTab !== t.id) e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                  {t.label}
                </button>
              ))}
            </div>

            {activeResultTab === "devis" && result.projet && (
              <div style={cardStyle}>
                <div className="devia-grille-4" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginBottom: 24 }}>
                  {[
                    { label: "Surface", val: (result.projet.surface || "?") + "m²" },
                    { label: "Dimensions", val: (result.projet.longueur || "?") + "×" + (result.projet.largeur || "?") + "m" },
                    { label: "Pente", val: (result.projet.pente || "?") + "°" },
                    { label: "Type", val: result.projet.type || "?" }
                  ].map(info => (
                    <div key={info.label} style={{
                      background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
                      borderRadius: 8,
                      padding: "14px 16px",
                      border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
                      transition: "border-color 0.15s"
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.1)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.05)", "rgba(0, 0, 0, 0.08)"); }}>
                      <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 6 }}>{info.label}</div>
                      <div style={{ color: cl("#f1f5f9", "#162032"), fontWeight: 700, fontSize: 18, letterSpacing: "-0.01em" }}>{info.val}</div>
                    </div>
                  ))}
                </div>
                {result._ouvrages && result._ouvrages.length > 1 ? (
                  <>
                    {result._ouvrages.map((ouv, oi) => {
                      if (ouvrageActif >= 0 && oi !== ouvrageActif) return null;
                      const postesO = (ouv.postes || []).map(p => ({ ...p, designation: (p.designation || "").replace(/^Ouvrage \d+ - /, "") }));
                      const sousHT = postesO.reduce((acc, p) => acc + (Number(p.totalHT) || 0), 0);
                      return (
                        <div key={oi} style={{ marginBottom: 24 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                            <span style={{ background: "rgba(245, 158, 11,0.12)", border: "1px solid rgba(245, 158, 11,0.4)", color: cl("#f59e0b", "#b45309"), borderRadius: 6, padding: "4px 12px", fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Ouvrage {oi + 1}</span>
                            <span style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12.5 }}>{(ouv.projet && ouv.projet.description) || ""}</span>
                          </div>
                          <div className="devia-tableau" style={{ borderRadius: 8, overflow: "hidden", border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"), marginBottom: 10 }}>
                            <table style={{ width: "100%", borderCollapse: "collapse" }}>
                              <thead>
                                <tr style={{ background: "rgba(255, 255, 255, 0.025)", borderBottom: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)") }}>
                                  {[
                                    { label: "Categorie", align: "left" },
                                    { label: "Designation", align: "left" },
                                    { label: "U", align: "left" },
                                    { label: "Pieces", align: "right" },
                                    { label: "Qte", align: "right" },
                                    { label: "PU HT", align: "right" },
                                    { label: "Total HT", align: "right" }
                                  ].map(h => (
                                    <th key={h.label} style={{ padding: "12px 16px", textAlign: h.align, color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{h.label}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {postesO.map((p, i) => (
                                  <tr key={i} style={{ borderBottom: i < postesO.length - 1 ? cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)") : "none", transition: "background 0.12s" }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                                    <td style={{ padding: "12px 16px", fontSize: 13 }}>
                                      <span style={{ color: cl("#cbd5e1", "#334155"), fontSize: 11, fontWeight: 600, padding: "3px 8px", background: cl("rgba(148, 163, 184, 0.14)", "#f1f5f9"), border: cl("1px solid rgba(148, 163, 184, 0.18)", "1px solid #e2e8f0"), borderRadius: 4, letterSpacing: "0.02em" }}>{p.categorie}</span>
                                    </td>
                                    <td style={{ padding: "12px 16px", color: cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500 }}>{p.designation}</td>
                                    <td style={{ padding: "12px 16px", color: cl("#8391a7", "#58687d"), fontSize: 13 }}>{p.unite}</td>
                                    <td style={{ padding: "12px 16px", color: cl("#a3b1c4", "#556378"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{(p.nbPieces === undefined || p.nbPieces === null) ? "-" : p.nbPieces}</td>
                                    <td style={{ padding: "12px 16px", color: cl("#e2e8f0", "#334155"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.quantite}</td>
                                    <td style={{ padding: "12px 16px", color: cl("#e2e8f0", "#334155"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.prixUnitaireHT ? p.prixUnitaireHT.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11 }}>EUR</span></td>
                                    <td style={{ padding: "12px 16px", color: cl("#f1f5f9", "#0f172a"), fontWeight: 600, fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.totalHT ? p.totalHT.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11 }}>EUR</span></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}>
                            <span style={{ color: cl("#a3b1c4", "#556378"), fontSize: 13, fontWeight: 600 }}>Sous-total Ouvrage {oi + 1} : <span style={{ color: cl("#f59e0b", "#b45309") }}>{sousHT.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} EUR HT</span></span>
                          </div>
                        </div>
                      );
                    })}
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                      <div style={{ background: "rgba(245, 158, 11,0.06)", border: "1px solid rgba(245, 158, 11,0.3)", borderRadius: 8, padding: "14px 20px", textAlign: "right" }}>
                        {(() => {
                          const src = ouvrageActif >= 0 ? (result._ouvrages[ouvrageActif].totaux || {}) : (result.totaux || {});
                          const lbl = ouvrageActif >= 0 ? "Ouvrage " + (ouvrageActif + 1) : "general";
                          return (
                            <>
                              <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12, marginBottom: 4 }}>Total HT ({lbl}) : <span style={{ color: cl("#f1f5f9", "#0f172a"), fontWeight: 600 }}>{(src.totalHT || 0).toLocaleString("fr-FR")} EUR</span></div>
                              <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12, marginBottom: 6 }}>TVA : <span style={{ color: cl("#f1f5f9", "#0f172a"), fontWeight: 600 }}>{(src.tva || 0).toLocaleString("fr-FR")} EUR</span></div>
                              <div style={{ color: cl("#f59e0b", "#b45309"), fontSize: 18, fontWeight: 800, textShadow: "none" }}>TOTAL TTC : {(src.totalTTC || 0).toLocaleString("fr-FR")} EUR</div>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                <div className="devia-tableau" style={{ borderRadius: 8, overflow: "hidden", border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"), marginBottom: 20 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "rgba(255, 255, 255, 0.025)", borderBottom: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)") }}>
                        {[
                          { label: "Categorie", align: "left" },
                          { label: "Designation", align: "left" },
                          { label: "U", align: "left" },
                          { label: "Pieces", align: "right" },
                                    { label: "Qte", align: "right" },
                          { label: "PU HT", align: "right" },
                          { label: "Total HT", align: "right" }
                        ].map(h => (
                          <th key={h.label} style={{ padding: "12px 16px", textAlign: h.align, color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{h.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(result.postes || []).map((p, i) => (
                        <tr key={i} style={{ borderBottom: i < (result.postes || []).length - 1 ? cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)") : "none", transition: "background 0.12s" }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <td style={{ padding: "12px 16px", fontSize: 13 }}>
                            <span style={{ color: cl("#cbd5e1", "#334155"), fontSize: 11, fontWeight: 600, padding: "3px 8px", background: cl("rgba(148, 163, 184, 0.14)", "#f1f5f9"), border: cl("1px solid rgba(148, 163, 184, 0.18)", "1px solid #e2e8f0"), borderRadius: 4, letterSpacing: "0.02em" }}>{p.categorie}</span>
                          </td>
                          <td style={{ padding: "12px 16px", color: cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500 }}>{p.designation}</td>
                          <td style={{ padding: "12px 16px", color: cl("#8391a7", "#58687d"), fontSize: 13 }}>{p.unite}</td>
                          <td style={{ padding: "12px 16px", color: cl("#a3b1c4", "#556378"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{(p.nbPieces === undefined || p.nbPieces === null) ? "-" : p.nbPieces}</td>
                                    <td style={{ padding: "12px 16px", color: cl("#e2e8f0", "#334155"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.quantite}</td>
                          <td style={{ padding: "12px 16px", color: cl("#e2e8f0", "#334155"), fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.prixUnitaireHT ? p.prixUnitaireHT.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11 }}>EUR</span></td>
                          <td style={{ padding: "12px 16px", color: cl("#f1f5f9", "#0f172a"), fontWeight: 600, fontSize: 13, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.totalHT ? p.totalHT.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11 }}>EUR</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <div style={{
                    background: "rgba(245, 158, 11, 0.04)",
                    border: "1px solid rgba(245, 158, 11, 0.15)",
                    borderRadius: 10,
                    padding: "18px 22px",
                    minWidth: 280,
                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.2)"
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                      <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Total HT</span>
                      <span style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{result.totaux ? result.totaux.totalHT.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, fontWeight: 500 }}>EUR</span></span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, paddingBottom: 14, borderBottom: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)") }}>
                      <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>TVA</span>
                      <span style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{result.totaux ? result.totaux.tva.toLocaleString("fr-FR") : 0} <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, fontWeight: 500 }}>EUR</span></span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <span style={{ color: cl("#f59e0b", "#b45309"), fontSize: 13, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>Total TTC</span>
                      <span style={{
                        color: cl("#f59e0b", "#b45309"),
                        fontWeight: 700,
                        fontSize: 24,
                        fontVariantNumeric: "tabular-nums",
                        letterSpacing: "-0.02em",
                        textShadow: "none"
                      }}>{result.totaux ? result.totaux.totalTTC.toLocaleString("fr-FR") : 0} <span style={{ fontSize: 14, fontWeight: 600 }}>EUR</span></span>
                    </div>
                  </div>
                </div>
                  </>
                )}

                {result.notes && result.notes.length > 0 && (
                  <div style={{ marginTop: 20, padding: 18, background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), borderRadius: 8, border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#a3b1c4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
                      </svg>
                      <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Notes techniques</div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {result.notes.map((n, i) => (
                        <div key={i} style={{ color: cl("#e2e8f0", "#334155"), fontSize: 13, lineHeight: 1.55, paddingLeft: 14, position: "relative" }}>
                          <span style={{ position: "absolute", left: 0, top: 8, width: 4, height: 4, borderRadius: "50%", background: cl("#8391a7", "#64748b") }}></span>
                          {n}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeResultTab === "3d" && (
              <div>
                <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                  {[{ id: "technique", label: "Vue technique" }, { id: "realiste", label: "Vue realiste" }].map(m => (
                    <button key={m.id} onClick={() => setMode3D(m.id)}
                      style={{
                        padding: "7px 16px", borderRadius: 6, cursor: "pointer",
                        fontSize: 13, fontWeight: mode3D === m.id ? 600 : 500,
                        border: "1px solid " + (mode3D === m.id ? "rgba(245, 158, 11,0.5)" : cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)")),
                        background: mode3D === m.id ? "rgba(245, 158, 11,0.12)" : "transparent",
                        color: mode3D === m.id ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d"),
                        transition: "all 0.12s"
                      }}>
                      {m.label}
                    </button>
                  ))}
                  <select value={fond3D} onChange={e => setFond3D(e.target.value)}
                    style={{ padding: "7px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13,
                      border: cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(0,0,0,0.10)"), background: cl("#1e293b", "#ffffff"), color: cl("#e2e8f0", "#334155") }}>
                    <option value="noir">Fond noir</option>
                    <option value="blanc">Fond blanc</option>
                    <option value="soleil">Ensoleille</option>
                    <option value="pluie">Pluie</option>
                    <option value="nuit">Nuit</option>
                  </select>
                  <select value={vue3D} onChange={e => setVue3D(e.target.value)}
                    style={{ padding: "7px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13,
                      border: cl("1px solid rgba(255,255,255,0.08)", "1px solid rgba(0,0,0,0.10)"), background: cl("#1e293b", "#ffffff"), color: cl("#e2e8f0", "#334155") }}>
                    <option value="assemble">Assemblage</option>
                    <option value="explose">Vue eclatee</option>
                    <option value="sol">Range au sol</option>
                  </select>
                  <button
                    onClick={() => {
                      if (!metreBrut || metreBrut.length === 0) { alert("Genere d'abord un devis avec une charpente."); return; }
                      const ifc = genererIFC(metreBrut, view3DParams);
                      const blob = new Blob([ifc], { type: "application/x-step" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "devia_charpente.ifc";
                      document.body.appendChild(a); a.click(); document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    style={{
                      marginLeft: "auto", padding: "7px 16px", borderRadius: 6, cursor: "pointer",
                      fontSize: 13, fontWeight: 600,
                      border: "1px solid rgba(245, 158, 11,0.5)",
                      background: "rgba(245, 158, 11,0.12)", color: cl("#f59e0b", "#b45309"),
                      transition: "all 0.12s"
                    }}>
                    Exporter IFC
                  </button>
                  {[{ id: "mini", label: "Section mini" }, { id: "conseillee", label: "Section conseillee" }].map(m => (
                    <button key={m.id} onClick={() => setSectionMode(m.id)}
                      style={{
                        padding: "7px 14px", borderRadius: 6, cursor: "pointer",
                        fontSize: 12.5, fontWeight: sectionMode === m.id ? 600 : 500,
                        border: "1px solid " + (sectionMode === m.id ? "rgba(96,165,250,0.5)" : cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)")),
                        background: sectionMode === m.id ? "rgba(96,165,250,0.12)" : "transparent",
                        color: sectionMode === m.id ? cl("#60a5fa", "#2563eb") : cl("#8391a7", "#58687d"),
                        transition: "all 0.12s"
                      }}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <div ref={viewer3DContainerRef} style={{ ...cardStyle, height: is3DFullscreen ? "100vh" : 420, padding: 0, overflow: "hidden", position: "relative", background: is3DFullscreen ? "#0f172a" : cardStyle.background }}>
                  <button onClick={toggle3DFullscreen} title={is3DFullscreen ? "Quitter le plein ecran (Echap)" : "Plein ecran"}
                    style={{
                      position: "absolute", top: 12, right: 12, zIndex: 10,
                      width: 36, height: 36, borderRadius: 6, cursor: "pointer",
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                      border: cl("1px solid rgba(255,255,255,0.14)", "1px solid rgba(15, 23, 42, 0.14)"),
                      background: "rgba(15, 23, 42,0.55)", backdropFilter: "blur(8px)",
                      color: is3DFullscreen ? cl("#f59e0b", "#b45309") : "#c2cdda",
                      transition: "all 0.15s"
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(15, 23, 42,0.8)"; e.currentTarget.style.color = "#f59e0b"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(15, 23, 42,0.55)"; e.currentTarget.style.color = is3DFullscreen ? "#f59e0b" : "#c2cdda"; }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      {is3DFullscreen
                        ? <><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></>
                        : <><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></>}
                    </svg>
                  </button>
                  {is3DFullscreen && (
                    <div style={{ position: "absolute", top: 12, left: 12, zIndex: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {[{ id: "technique", label: "Vue technique" }, { id: "realiste", label: "Vue realiste" }].map(m => (
                        <button key={"fsv-" + m.id} onClick={() => setMode3D(m.id)}
                          style={{ padding: "7px 14px", borderRadius: 6, cursor: "pointer", fontSize: 13, fontWeight: mode3D === m.id ? 600 : 500,
                            border: "1px solid " + (mode3D === m.id ? "rgba(245, 158, 11,0.5)" : "rgba(255,255,255,0.14)"),
                            background: mode3D === m.id ? "rgba(245, 158, 11,0.16)" : "rgba(15, 23, 42,0.55)", backdropFilter: "blur(8px)",
                            color: mode3D === m.id ? cl("#f59e0b", "#b45309") : "#c2cdda" }}>
                          {m.label}
                        </button>
                      ))}
                      <select value={fond3D} onChange={e => setFond3D(e.target.value)}
                        style={{ padding: "7px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13,
                          border: cl("1px solid rgba(255,255,255,0.14)", "1px solid rgba(15, 23, 42, 0.14)"), background: "rgba(15, 23, 42,0.75)", color: cl("#e2e8f0", "#334155") }}>
                        <option value="noir">Fond noir</option>
                        <option value="blanc">Fond blanc</option>
                        <option value="soleil">Ensoleille</option>
                        <option value="pluie">Pluie</option>
                        <option value="nuit">Nuit</option>
                      </select>
                      <select value={vue3D} onChange={e => setVue3D(e.target.value)}
                        style={{ padding: "7px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13,
                          border: cl("1px solid rgba(255,255,255,0.14)", "1px solid rgba(15, 23, 42, 0.14)"), background: "rgba(15, 23, 42,0.75)", color: cl("#e2e8f0", "#334155") }}>
                        <option value="assemble">Assemblage</option>
                        <option value="explose">Vue eclatee</option>
                        <option value="sol">Range au sol</option>
                      </select>
                      {[{ id: "mini", label: "Section mini" }, { id: "conseillee", label: "Section conseillee" }].map(m => (
                        <button key={"fss-" + m.id} onClick={() => setSectionMode(m.id)}
                          style={{ padding: "7px 14px", borderRadius: 6, cursor: "pointer", fontSize: 13, fontWeight: sectionMode === m.id ? 600 : 500,
                            border: "1px solid " + (sectionMode === m.id ? "rgba(245, 158, 11,0.5)" : "rgba(255,255,255,0.14)"),
                            background: sectionMode === m.id ? "rgba(245, 158, 11,0.16)" : "rgba(15, 23, 42,0.55)", backdropFilter: "blur(8px)",
                            color: sectionMode === m.id ? cl("#f59e0b", "#b45309") : "#c2cdda" }}>
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <Viewer3D params={{ ...view3DParams,
                    ouvrages: (view3DParams.ouvrages && ouvrageActif >= 0 && view3DParams.ouvrages[ouvrageActif])
                      ? [view3DParams.ouvrages[ouvrageActif]]
                      : view3DParams.ouvrages,
                    ...(view3DParams.ouvrages && ouvrageActif >= 0 && view3DParams.ouvrages[ouvrageActif]
                      ? { longueur: view3DParams.ouvrages[ouvrageActif].longueur, largeur: view3DParams.ouvrages[ouvrageActif].largeur, hauteur: view3DParams.ouvrages[ouvrageActif].hauteur, pente: view3DParams.ouvrages[ouvrageActif].pente || view3DParams.pente, type_projet: view3DParams.ouvrages[ouvrageActif].type_projet, couverture: view3DParams.ouvrages[ouvrageActif].couverture || view3DParams.couverture, debord: view3DParams.ouvrages[ouvrageActif].debord }
                      : {}),
                    vue3D, fond3D, mode3D, sectionMode, sk: (view3DParams.sk === undefined) ? (zoneInfo ? zoneInfo.sk : 0.45) : view3DParams.sk, dS: (view3DParams.dS === undefined) ? (zoneInfo ? zoneInfo.dS : 0) : view3DParams.dS }} onMetre={(agg, brut) => { setMetreData(agg); setMetreBrut(brut); }} />
                </div>
                <PanneauTechnique data={metreData} params={view3DParams} zoneInfo={zoneInfo} sectionMode={sectionMode} />
              </div>
            )}

            {activeResultTab === "calcul" && (
              <div style={cardStyle}>
                {/* SECTIONS ET HYPOTHESES : meme moteur que la 3D et le devis, mais
                    calcule ici directement, sans avoir a ouvrir l onglet Vue 3D. */}
                {(() => {
                  const vp = view3DParams;
                  const pret = ((vp === undefined) || (vp === null)) ? false : ((vp.type_projet === undefined) === false);
                  if (pret === false) return null;
                  let agg = null;
                  try {
                    const tmpG = new THREE.Group();
                    // Memes parametres et memes DEUX passages que la Vue 3D : avant, cet onglet
                    // montrait le metre du 1er passage (sections par defaut du dessin, volume
                    // faux) alors que la 3D et le devis sont dessines aux sections EC5.
                    const vpC = { ...vp, sectionMode: sectionMode || "conseillee",
                      sk: (vp.sk === undefined) ? (zoneInfo ? zoneInfo.sk : 0.45) : vp.sk,
                      dS: (vp.dS === undefined) ? (zoneInfo ? zoneInfo.dS : 0) : vp.dS };
                    const pre = buildScene3D(tmpG, vpC, { couverture: vpC.couverture, mode: "technique" });
                    agg = agregerMetre(pre.metre, pre.densiteBois || 450);
                    tmpG.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
                    const plusieursOuvrages = Array.isArray(vpC.ouvrages) && vpC.ouvrages.length > 1;
                    if (plusieursOuvrages === false) {
                      const secsC = calculerSectionsCharpente(agg, vpC, vpC.sk);
                      const tmpG2 = new THREE.Group();
                      const fin = buildScene3D(tmpG2, vpC, { couverture: vpC.couverture, mode: "technique", sections: secsC, sectionMode: vpC.sectionMode });
                      agg = agregerMetre(fin.metre, fin.densiteBois || 450);
                      tmpG2.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
                    }
                  } catch (e) { console.warn("[DEVIA] Calcul sections onglet Calcul :", e); agg = null; }
                  if (agg === null) return null;
                  return (
                    <div style={{ marginBottom: 18 }}>
                      <div style={{ fontSize: 15, fontWeight: 600, color: cl("#f1f5f9", "#0f172a") }}>Sections et descente de charge</div>
                      <PanneauTechnique data={agg} params={vp} zoneInfo={zoneInfo} sectionMode={sectionMode} />
                    </div>
                  );
                })()}
                {/* Card Estimation temps fabrication + pose */}
                {(result.temps_fabrication_h !== undefined || result.temps_pose_h !== undefined) && (() => {
                  const fab = Number(result.temps_fabrication_h) || 0;
                  const pose = Number(result.temps_pose_h) || 0;
                  const total = fab + pose;
                  return (
                    <div style={{
                      background: "rgba(96, 165, 250, 0.08)",
                      border: "1px solid rgba(96, 165, 250, 0.18)",
                      borderRadius: 10,
                      padding: 20,
                      marginBottom: 16,
                      
                      WebkitBackdropFilter: "blur(24px) saturate(140%)"
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                        <div style={{
                          width: 32, height: 32, borderRadius: 6,
                          background: "rgba(96, 165, 250, 0.12)",
                          border: "1px solid rgba(96, 165, 250, 0.2)",
                          display: "flex", alignItems: "center", justifyContent: "center"
                        }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
                          </svg>
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14, color: cl("#f1f5f9", "#0f172a") }}>Estimation temps</div>
                          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>Fabrication atelier + pose chantier</div>
                        </div>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                        <div style={{
                          background: "rgba(255, 255, 255, 0.025)",
                          border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
                          borderRadius: 8,
                          padding: 14
                        }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fb923c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/>
                            </svg>
                            <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>Fabrication</span>
                          </div>
                          <div style={{ fontSize: 22, fontWeight: 700, color: cl("#f1f5f9", "#0f172a"), letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>
                            {fab}<span style={{ fontSize: 13, color: cl("#8391a7", "#58687d"), fontWeight: 500, marginLeft: 4 }}>h</span>
                          </div>
                          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 4 }}>Atelier</div>
                        </div>
                        <div style={{
                          background: "rgba(255, 255, 255, 0.025)",
                          border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
                          borderRadius: 8,
                          padding: 14
                        }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
                            </svg>
                            <span style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>Pose</span>
                          </div>
                          <div style={{ fontSize: 22, fontWeight: 700, color: cl("#f1f5f9", "#0f172a"), letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>
                            {pose}<span style={{ fontSize: 13, color: cl("#8391a7", "#58687d"), fontWeight: 500, marginLeft: 4 }}>h</span>
                          </div>
                          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, marginTop: 4 }}>Chantier</div>
                        </div>
                        <div style={{
                          background: "rgba(245, 158, 11, 0.1)",
                          border: "1px solid rgba(245, 158, 11, 0.25)",
                          borderRadius: 8,
                          padding: 14
                        }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 8 }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                            </svg>
                            <span style={{ color: cl("#f59e0b", "#b45309"), fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>Total</span>
                          </div>
                          <div style={{ fontSize: 22, fontWeight: 700, color: cl("#f59e0b", "#b45309"), letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>
                            {total}<span style={{ fontSize: 13, color: "#b45309", fontWeight: 500, marginLeft: 4 }}>h</span>
                          </div>
                          <div style={{ color: "#b45309", fontSize: 11, marginTop: 4 }}>{Math.ceil(total / 8)} jour(s) - 8h</div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <FeuilleCalcTable devisData={result.projet || {}} zoneData={zoneInfo} />
              </div>
            )}
          </div>
        )}
      </div>
    )}

    {activeTab === "projets" && (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 4 }}>Mes projets</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>Retrouvez tous vos devis sauvegardés</div>
          </div>
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            background: "rgba(96, 165, 250, 0.08)",
            border: "1px solid rgba(96, 165, 250, 0.2)",
            borderRadius: 6,
            padding: "6px 14px",
            fontSize: 12,
            fontWeight: 600,
            color: cl("#60a5fa", "#2563eb")
          }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#60a5fa" }}></span>
            {projects.length} devis
          </div>
        </div>

        {/* Pills de filtre par groupe */}
        {(groupes.length > 0 || true) && (
          <div style={{
            display: "flex",
            gap: 6,
            marginBottom: 16,
            flexWrap: "wrap"
          }}>
            {/* Pill Tous */}
            <button
              onClick={() => setSelectedGroupe("all")}
              style={{
                background: selectedGroupe === "all" ? "rgba(245, 158, 11, 0.12)" : "rgba(255, 255, 255, 0.03)",
                border: "1px solid " + (selectedGroupe === "all" ? "rgba(245, 158, 11, 0.35)" : cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)")),
                color: selectedGroupe === "all" ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")),
                borderRadius: 6,
                padding: "7px 14px",
                fontSize: 12,
                fontWeight: selectedGroupe === "all" ? 600 : 500,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                transition: "all 0.15s",
                letterSpacing: "0.005em"
              }}
              onMouseEnter={(e) => { if (selectedGroupe !== "all") { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.05)", "rgba(0, 0, 0, 0.08)"); e.currentTarget.style.color = cl("#e2e8f0", "#334155"); } }}
              onMouseLeave={(e) => { if (selectedGroupe !== "all") { e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)"; e.currentTarget.style.color = cl("#a3b1c4", "#556378"); } }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: selectedGroupe === "all" ? "#f59e0b" : "#64748b" }}></span>
              Tous
              <span style={{ color: selectedGroupe === "all" ? "#b45309" : cl("#8391a7", "#58687d"), fontWeight: 500 }}>{projects.length}</span>
            </button>
            {/* Pills par groupe */}
            {groupes.map(g => {
              const count = projects.filter(p => p.groupe_id === g.id).length;
              const isActive = selectedGroupe === g.id;
              const menuOpen = openMenuGroupId === g.id;
              return (
                <div key={g.id} style={{ position: "relative", display: "inline-flex" }}>
                  <div
                    style={{
                      background: isActive ? "rgba(245, 158, 11, 0.12)" : "rgba(255, 255, 255, 0.03)",
                      border: "1px solid " + (isActive ? "rgba(245, 158, 11, 0.35)" : cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)")),
                      borderRadius: 6,
                      padding: "0 4px 0 14px",
                      fontSize: 12,
                      fontWeight: isActive ? 600 : 500,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      transition: "all 0.15s",
                      letterSpacing: "0.005em",
                      color: isActive ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")),
                      cursor: "pointer"
                    }}
                    onMouseEnter={(e) => { if (!isActive) { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.05)", "rgba(0, 0, 0, 0.08)"); e.currentTarget.style.color = cl("#e2e8f0", "#334155"); } }}
                    onMouseLeave={(e) => { if (!isActive) { e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)"; e.currentTarget.style.color = cl("#a3b1c4", "#556378"); } }}>
                    <span role="button" tabIndex={0} onKeyDown={appuiClavier} onClick={() => setSelectedGroupe(g.id)} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 4px 7px 0" }}>
                      <span style={{ width: 5, height: 5, borderRadius: "50%", background: isActive ? "#f59e0b" : "#64748b" }}></span>
                      {g.nom}
                      <span style={{ color: isActive ? "#b45309" : cl("#8391a7", "#58687d"), fontWeight: 500 }}>{count}</span>
                    </span>
                    <button
                      onClick={(e) => { e.stopPropagation(); setOpenMenuGroupId(menuOpen ? null : g.id); }}
                      title="Options"
                      style={{
                        background: menuOpen ? "rgba(255, 255, 255, 0.08)" : "transparent",
                        border: "none",
                        color: "inherit",
                        cursor: "pointer",
                        padding: "4px 6px",
                        borderRadius: 6,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: menuOpen ? 1 : 0.55,
                        transition: "opacity 0.15s, background 0.15s"
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.opacity = "1"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.opacity = menuOpen ? "1" : "0.55"; }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>
                      </svg>
                    </button>
                  </div>
                  {menuOpen && (
                    <div style={{
                      position: "absolute",
                      top: "calc(100% + 4px)",
                      right: 0,
                      background: "rgba(22, 32, 50, 0.98)",
                      backdropFilter: "blur(20px) saturate(140%)",
                      WebkitBackdropFilter: "blur(20px) saturate(140%)",
                      border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
                      borderRadius: 6,
                      padding: 4,
                      minWidth: 140,
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
                      zIndex: 10
                    }}>
                      <button onClick={() => {
                        setEditingGroupId(g.id);
                        setNewGroupName(g.nom);
                        setGroupError(null);
                        setShowGroupModal(true);
                        setOpenMenuGroupId(null);
                      }}
                        style={{
                          width: "100%", background: "transparent", border: "none",
                          color: cl("#f1f5f9", "#0f172a"), textAlign: "left", padding: "8px 12px",
                          fontSize: 13, cursor: "pointer", borderRadius: 6,
                          display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s"
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                        Renommer
                      </button>
                      <button onClick={() => {
                        setDeleteConfirmGroup(g);
                        setOpenMenuGroupId(null);
                      }}
                        style={{
                          width: "100%", background: "transparent", border: "none",
                          color: cl("#fca5a5", "#b91c1c"), textAlign: "left", padding: "8px 12px",
                          fontSize: 13, cursor: "pointer", borderRadius: 6,
                          display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s"
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)"; e.currentTarget.style.color = "#ef4444"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#fca5a5"; }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                        </svg>
                        Supprimer
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {/* Pill ghost : creer un nouveau groupe */}
            <button
              onClick={() => { setNewGroupName(""); setGroupError(null); setShowGroupModal(true); }}
              style={{
                background: "transparent",
                border: cl("1px dashed rgba(255, 255, 255, 0.12)", "1px dashed rgba(15, 23, 42, 0.14)"),
                color: cl("#8391a7", "#58687d"),
                borderRadius: 6,
                padding: "7px 14px",
                fontSize: 12,
                fontWeight: 500,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                transition: "all 0.15s"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "rgba(245, 158, 11, 0.4)";
                e.currentTarget.style.color = "#f59e0b";
                e.currentTarget.style.background = "rgba(245, 158, 11, 0.04)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)";
                e.currentTarget.style.color = cl("#8391a7", "#64748b");
                e.currentTarget.style.background = "transparent";
              }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
              Nouveau groupe
            </button>
          </div>
        )}

        {/* Barre de recherche */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 20 }}>
          <div style={{ position: "relative", width: "100%", maxWidth: 360, display: "flex", alignItems: "center" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8391a7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              style={{ position: "absolute", left: 14, pointerEvents: "none" }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              type="text"
              value={searchProjects}
              onChange={(e) => setSearchProjects(e.target.value)}
              placeholder="Rechercher un projet..."
              style={{
                width: "100%",
                background: "rgba(255, 255, 255, 0.025)",
                border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                borderRadius: 6,
                padding: "10px 38px 10px 40px",
                color: cl("#f1f5f9", "#0f172a"),
                fontSize: 13,
                outline: "none",
                transition: "border-color 0.15s, background 0.15s"
              }}
              onFocus={(e) => { e.target.style.borderColor = "rgba(245, 158, 11, 0.3)"; e.target.style.background = cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"); }}
              onBlur={(e) => { e.target.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.target.style.background = "rgba(255, 255, 255, 0.025)"; }}
            />
            {searchProjects && (
              <button
                onClick={() => setSearchProjects("")}
                title="Effacer"
                style={{
                  position: "absolute", right: 8,
                  background: "transparent", border: "none", color: cl("#8391a7", "#58687d"),
                  cursor: "pointer", borderRadius: 6, padding: 6,
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  transition: "color 0.15s"
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = cl("#f1f5f9", "#0f172a"); }}
                onMouseLeave={(e) => { e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            )}
          </div>
        </div>

        {projects.length === 0 ? (
          <div style={{ ...cardStyle, textAlign: "center", padding: "48px 24px" }}>
            <div style={{
              width: 56, height: 56, borderRadius: 10,
              background: "rgba(255, 255, 255, 0.03)",
              border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              marginBottom: 16
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8391a7" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/>
              </svg>
            </div>
            <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Aucun projet pour l&apos;instant</div>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, maxWidth: 360, margin: "0 auto", lineHeight: 1.5 }}>Generez votre premier devis depuis l&apos;onglet Devis et il apparaitra ici.</div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10, maxWidth: 760, margin: "0 auto", width: "100%" }}>
            {projects.filter(p => {
              // Filtre par groupe
              if (selectedGroupe !== "all" && p.groupe_id !== selectedGroupe) return false;
              // Filtre par recherche
              const s = searchProjects.trim().toLowerCase();
              if (s === "") return true;
              const nom = (p.nom || "").toLowerCase();
              const commune = (p.commune || "").toLowerCase();
              const dims = (p.dims || "").toLowerCase();
              return nom.includes(s) || commune.includes(s) || dims.includes(s);
            }).length === 0 ? (
              <div style={{ ...cardStyle, textAlign: "center", padding: "48px 24px", marginBottom: 0 }}>
                <div style={{
                  width: 56, height: 56, borderRadius: 10,
                  background: "rgba(255, 255, 255, 0.03)",
                  border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  marginBottom: 16
                }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8391a7" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                  </svg>
                </div>
                <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Aucun resultat</div>
                <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, maxWidth: 360, margin: "0 auto", lineHeight: 1.5 }}>
                  {selectedGroupe !== "all" && searchProjects.trim() !== ""
                    ? "Aucun projet ne correspond à votre recherche dans ce groupe."
                    : selectedGroupe !== "all"
                    ? "Aucun projet dans ce groupe."
                    : "Aucun projet ne correspond à votre recherche."}
                </div>
              </div>
            ) : projects.filter(p => {
              // Filtre par groupe
              if (selectedGroupe !== "all" && p.groupe_id !== selectedGroupe) return false;
              // Filtre par recherche
              const s = searchProjects.trim().toLowerCase();
              if (s === "") return true;
              const nom = (p.nom || "").toLowerCase();
              const commune = (p.commune || "").toLowerCase();
              const dims = (p.dims || "").toLowerCase();
              return nom.includes(s) || commune.includes(s) || dims.includes(s);
            }).map(p => (
              <div key={p.id} style={{
                ...cardStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                cursor: "pointer",
                marginBottom: 0,
                padding: 18,
                transition: "all 0.18s",
                gap: 14,
                minWidth: 0,
                maxWidth: "100%",
                position: "relative",
                zIndex: (openProjectGroupDropdown === p.id || openProjectMenuId === p.id) ? 50 : 1
              }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = "rgba(245, 158, 11, 0.4)";
                  e.currentTarget.style.background = "rgba(245, 158, 11, 0.025)";
                  const deleteBtn = e.currentTarget.querySelector(".devia-delete-btn");
                  if (deleteBtn) deleteBtn.style.opacity = "1";
                  // Expansion resume : apparait apres 350ms de survol
                  if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                  hoverTimerRef.current = setTimeout(() => {
                    setHoverProject(p.id);
                  }, 350);
                }}
                onMouseLeave={(e) => {
                  if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                  setHoverProject(null);
                  e.currentTarget.style.borderColor = t.cardBorder;
                  e.currentTarget.style.background = t.cardBg;
                  const deleteBtn = e.currentTarget.querySelector(".devia-delete-btn");
                  if (deleteBtn) deleteBtn.style.opacity = "0.4";
                }}
                onClick={() => loadProjectDetails(p)}>
                <div style={{ display: "flex", alignItems: "center", gap: 14, flex: 1, minWidth: 0 }}>
                  <div style={{
                    width: 44, height: 44,
                    background: "rgba(245, 158, 11, 0.18)",
                    border: "1px solid rgba(245, 158, 11, 0.15)",
                    borderRadius: 8,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0
                  }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
                    </svg>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 15, color: cl("#f1f5f9", "#0f172a"), whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginBottom: 3 }}>{p.nom}</div>
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/>
                        </svg>
                        {p.commune || "?"}
                      </span>
                      <span style={{ opacity: 0.4 }}>&bull;</span>
                      <span>{p.dims}</span>
                      <span style={{ opacity: 0.4 }}>&bull;</span>
                      <span>{new Date(p.date).toLocaleDateString("fr-FR")}</span>
                    </div>
                    {/* Badge groupe */}
                    <div style={{ position: "relative", marginTop: 8, display: "inline-block" }} onClick={(e) => e.stopPropagation()}>
                      {(() => {
                        const groupeCourant = groupes.find(g => g.id === p.groupe_id);
                        const isOpen = openProjectGroupDropdown === p.id;
                        return (
                          <>
                            <button
                              onClick={(e) => { e.stopPropagation(); setOpenProjectGroupDropdown(isOpen ? null : p.id); }}
                              style={{
                                background: groupeCourant ? "rgba(96, 165, 250, 0.08)" : "transparent",
                                border: "1px " + (groupeCourant ? "solid rgba(96, 165, 250, 0.25)" : "dashed rgba(255, 255, 255, 0.12)"),
                                color: groupeCourant ? cl("#60a5fa", "#2563eb") : cl("#8391a7", "#58687d"),
                                borderRadius: 6,
                                padding: "3px 10px",
                                fontSize: 11,
                                fontWeight: 500,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                transition: "all 0.15s",
                                letterSpacing: "0.01em"
                              }}
                              onMouseEnter={(e) => {
                                if (groupeCourant) { e.currentTarget.style.background = "rgba(96, 165, 250, 0.14)"; }
                                else { e.currentTarget.style.borderColor = "rgba(245, 158, 11, 0.4)"; e.currentTarget.style.color = "#f59e0b"; }
                              }}
                              onMouseLeave={(e) => {
                                if (groupeCourant) { e.currentTarget.style.background = "rgba(96, 165, 250, 0.08)"; }
                                else { e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.12)"; e.currentTarget.style.color = cl("#8391a7", "#64748b"); }
                              }}>
                              {groupeCourant ? (
                                <>
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/>
                                  </svg>
                                  {groupeCourant.nom}
                                </>
                              ) : (
                                <>
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                                  </svg>
                                  Ajouter à un groupe
                                </>
                              )}
                              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.7 }}>
                                <polyline points="6 9 12 15 18 9"/>
                              </svg>
                            </button>
                            {isOpen && (
                              <div style={{
                                position: "absolute",
                                top: "calc(100% + 4px)",
                                left: 0,
                                background: "rgba(22, 32, 50, 0.98)",
                                backdropFilter: "blur(20px) saturate(140%)",
                                WebkitBackdropFilter: "blur(20px) saturate(140%)",
                                border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
                                borderRadius: 6,
                                padding: 4,
                                minWidth: 200,
                                maxHeight: 280,
                                overflowY: "auto",
                                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
                                zIndex: 20
                              }}>
                                {/* Option Sans groupe */}
                                <button
                                  onClick={(e) => { e.stopPropagation(); assignProjectToGroup(p.id, null); }}
                                  style={{
                                    width: "100%", background: "transparent", border: "none",
                                    color: !p.groupe_id ? (themeMode === "light" ? "#b45309" : "#f59e0b") : (themeMode === "light" ? "#546378" : cl("#a3b1c4", "#556378")), textAlign: "left",
                                    padding: "8px 12px", fontSize: 13, cursor: "pointer", borderRadius: 6,
                                    display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s",
                                    fontWeight: !p.groupe_id ? 600 : 500
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); }}
                                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                                  <span style={{ width: 14, display: "inline-flex" }}>
                                    {!p.groupe_id && (
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="20 6 9 17 4 12"/>
                                      </svg>
                                    )}
                                  </span>
                                  Sans groupe
                                </button>
                                {/* Liste des groupes */}
                                {groupes.map(g => (
                                  <button
                                    key={g.id}
                                    onClick={(e) => { e.stopPropagation(); assignProjectToGroup(p.id, g.id); }}
                                    style={{
                                      width: "100%", background: "transparent", border: "none",
                                      color: p.groupe_id === g.id ? cl("#f59e0b", "#b45309") : cl("#f1f5f9", "#0f172a"), textAlign: "left",
                                      padding: "8px 12px", fontSize: 13, cursor: "pointer", borderRadius: 6,
                                      display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s",
                                      fontWeight: p.groupe_id === g.id ? 600 : 500
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                                    <span style={{ width: 14, display: "inline-flex" }}>
                                      {p.groupe_id === g.id && (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                          <polyline points="20 6 9 17 4 12"/>
                                        </svg>
                                      )}
                                    </span>
                                    {g.nom}
                                  </button>
                                ))}
                                <div style={{ height: 1, background: cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"), margin: "4px 0" }}></div>
                                {/* Nouveau groupe */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingAssignProjectId(p.id); // memorise le projet pour l'assigner ensuite
                                    setOpenProjectGroupDropdown(null);
                                    setNewGroupName(""); setGroupError(null); setEditingGroupId(null);
                                    setShowGroupModal(true);
                                  }}
                                  style={{
                                    width: "100%", background: "transparent", border: "none",
                                    color: cl("#8391a7", "#58687d"), textAlign: "left",
                                    padding: "8px 12px", fontSize: 13, cursor: "pointer", borderRadius: 6,
                                    display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s"
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(245, 158, 11, 0.08)"; e.currentTarget.style.color = "#f59e0b"; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                                  <span style={{ width: 14, display: "inline-flex", alignItems: "center" }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                                    </svg>
                                  </span>
                                  Nouveau groupe
                                </button>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ color: cl("#f59e0b", "#b45309"), fontWeight: 700, fontSize: 17, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>
                      {p.ttc.toLocaleString("fr-FR")} <span style={{ fontSize: 12, fontWeight: 600 }}>EUR</span>
                    </div>
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase" }}>TTC</div>
                  </div>
                  <div style={{ position: "relative", display: "inline-block" }} onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={(e) => { e.stopPropagation(); setOpenProjectMenuId(openProjectMenuId === p.id ? null : p.id); }}
                      title="Plus d'options"
                      style={{
                        background: openProjectMenuId === p.id ? "rgba(255, 255, 255, 0.08)" : "transparent",
                        border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                        color: cl("#8391a7", "#58687d"),
                        cursor: "pointer",
                        borderRadius: 6,
                        padding: "6px 8px",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "all 0.15s"
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.color = cl("#e2e8f0", "#334155"); }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = openProjectMenuId === p.id ? "rgba(255, 255, 255, 0.08)" : "transparent"; e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>
                      </svg>
                    </button>
                    {openProjectMenuId === p.id && (
                      <div style={{
                        position: "absolute",
                        top: "calc(100% + 4px)",
                        right: 0,
                        background: "rgba(22, 32, 50, 0.98)",
                        backdropFilter: "blur(20px) saturate(140%)",
                        WebkitBackdropFilter: "blur(20px) saturate(140%)",
                        border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
                        borderRadius: 6,
                        padding: 4,
                        minWidth: 160,
                        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
                        zIndex: 100
                      }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenameProjectModal(p);
                            setRenameProjectName(p.nom || "");
                            setRenameError(null);
                            setOpenProjectMenuId(null);
                          }}
                          style={{
                            width: "100%", background: "transparent", border: "none",
                            color: cl("#f1f5f9", "#0f172a"), textAlign: "left", padding: "8px 12px",
                            fontSize: 13, cursor: "pointer", borderRadius: 6,
                            display: "flex", alignItems: "center", gap: 8, transition: "background 0.12s"
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                          </svg>
                          Renommer
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    className="devia-delete-btn"
                    onClick={(e) => { e.stopPropagation(); deleteProject(p.id, p.nom); }}
                    title="Supprimer ce projet"
                    style={{
                      background: "transparent",
                      border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                      color: cl("#8391a7", "#58687d"),
                      borderRadius: 6,
                      padding: "6px 8px",
                      cursor: "pointer",
                      transition: "all 0.15s",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: 0.4
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)"; e.currentTarget.style.borderColor = "rgba(239, 68, 68, 0.4)"; e.currentTarget.style.color = "#ef4444"; e.currentTarget.style.opacity = "1"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                    </svg>
                  </button>
                </div>
                {/* BLOC DETAILS depliable au survol */}
                <div style={{
                  width: "100%",
                  display: "grid",
                  gridTemplateRows: hoverProject === p.id ? "1fr" : "0fr",
                  transition: "grid-template-rows 0.28s ease",
                  overflow: "hidden"
                }}>
                  <div style={{ minHeight: 0, overflow: "hidden" }}>
                    {(() => {
                      const dv = p.devis_data || {};
                      const pj = dv.projet || {};
                      const tot = dv.totaux || {};
                      const LT = { fermette: "Fermette", traditionnelle: "Charpente traditionnelle", carport: "Carport", monopente: "Monopente", hangar: "Hangar", appentis: "Appentis", "4_pans": "Toit 4 pans", charpente_trad: "Charpente traditionnelle" };
                      const typeLabel = LT[pj.type_projet] || LT[pj.type] || pj.type || "-";
                      const item = (lbl, val) => (
                        <div style={{ minWidth: 110 }}>
                          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 2 }}>{lbl}</div>
                          <div style={{ color: cl("#e2e8f0", "#334155"), fontSize: 12.5, fontWeight: 500 }}>{val}</div>
                        </div>
                      );
                      return (
                        <div style={{ borderTop: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"), marginTop: 4, paddingTop: 12, display: "flex", flexWrap: "wrap", gap: "10px 26px" }}>
                          {item("Type", typeLabel)}
                          {item("Dimensions", (pj.longueur || "?") + " x " + (pj.largeur || "?") + " m" + (pj.hauteur ? " - h " + pj.hauteur + " m" : ""))}
                          {pj.pente ? item("Pente", pj.pente + "\u00b0") : null}
                          {pj.couverture ? item("Couverture", String(pj.couverture).replace(/_/g, " ")) : null}
                          {pj.essence ? item("Essence", pj.essence) : null}
                          {(dv.postes && dv.postes.length) ? item("Postes", dv.postes.length) : null}
                          {(dv.temps_fabrication_h || dv.temps_pose_h) ? item("Temps estime", (dv.temps_fabrication_h || 0) + "h fab. + " + (dv.temps_pose_h || 0) + "h pose") : null}
                          {tot.totalHT ? item("Total HT", tot.totalHT.toLocaleString("fr-FR") + " EUR") : null}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )}

    {activeTab === "catalogue" && (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 4 }}>Catalogue</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>Gérez les prix de référence utilisés pour vos devis</div>
          </div>
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            background: "rgba(96, 165, 250, 0.08)",
            border: "1px solid rgba(96, 165, 250, 0.2)",
            borderRadius: 6,
            padding: "6px 14px",
            fontSize: 12,
            fontWeight: 600,
            color: cl("#60a5fa", "#2563eb")
          }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#60a5fa" }}></span>
            {activeCatalogTab === "marche" ? marchePrix.length + " materiaux" : catalogueEntreprise.length + " materiaux"}
          </div>
        </div>

        {/* Onglets internes - style pills */}
        <div style={{ display: "inline-flex", gap: 2, marginBottom: 24, background: cl("rgba(255,255,255,0.03)", "rgba(0,0,0,0.04)"), border: cl("1px solid rgba(255,255,255,0.06)", "1px solid rgba(0,0,0,0.09)"), borderRadius: 6, padding: 4 }}>
          {[
            { id: "marche", label: "Marché DEVIA", color: cl("#f59e0b", "#b45309") },
            { id: "perso", label: "Mon catalogue", color: cl("#10b981", "#047857") }
          ].map(t => (
            <button key={t.id} onClick={() => setActiveCatalogTab(t.id)}
              style={{
                background: activeCatalogTab === t.id ? cl("#334155", "#0f172a") : "transparent",
                border: "none",
                color: activeCatalogTab === t.id ? "#ffffff" : cl("#8391a7", "#58687d"),
                borderRadius: 6,
                padding: "8px 18px",
                cursor: "pointer",
                fontSize: 13,
                fontWeight: activeCatalogTab === t.id ? 600 : 500,
                letterSpacing: "-0.005em",
                transition: "all 0.15s",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                boxShadow: activeCatalogTab === t.id ? "0 1px 0 rgba(255,255,255,0.06) inset" : "none"
              }}
              onMouseEnter={(e) => { if (activeCatalogTab !== t.id) e.currentTarget.style.color = cl("#e2e8f0", "#334155"); }}
              onMouseLeave={(e) => { if (activeCatalogTab !== t.id) e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: activeCatalogTab === t.id ? t.color : "#344256", transition: "background 0.15s" }}></span>
              {t.label}
            </button>
          ))}
        </div>

        {loadingCatalogues ? (
          <div style={{ ...cardStyle, textAlign: "center", padding: 40, color: cl("#8391a7", "#58687d") }}>
            Chargement du catalogue...
          </div>
        ) : (
          <>
            {/* TAB MARCHE DEVIA */}
            {activeCatalogTab === "marche" && (
              <>
                <div style={{
                  padding: 16,
                  marginBottom: 16,
                  background: "rgba(96, 165, 250, 0.04)",
                  border: "1px solid rgba(96, 165, 250, 0.18)",
                  borderRadius: 8,
                  display: "flex",
                  alignItems: "start",
                  gap: 12
                }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 6,
                    background: "rgba(96, 165, 250, 0.12)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0
                  }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
                    </svg>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: cl("#f1f5f9", "#0f172a") }}>Catalogue marché DEVIA</div>
                    <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 13, lineHeight: 1.55 }}>
                      Prix moyens du marché français 2026, mis à jour régulièrement par DEVIA.
                      Vos prix dans &quot;Mon catalogue&quot; ont la priorité sur ces références.
                    </div>
                  </div>
                </div>
                {(() => {
                  const grouped = marchePrix.reduce((acc, m) => {
                    if (!acc[m.categorie]) acc[m.categorie] = [];
                    acc[m.categorie].push(m);
                    return acc;
                  }, {});
                  const orderedCats = ["Charpente", "Bardage", "Couverture", "Isolation", "Quincaillerie", "Outillage"];
                  const catColors = {
                    "Charpente": "#94a3b8",
                    "Bardage": "#fb923c",
                    "Couverture": "#60a5fa",
                    "Isolation": "#10b981",
                    "Quincaillerie": "#fbbf24",
                    "Outillage": "#f59e0b"
                  };
                  const renderCatIcon = (cat) => {
                    const c = catColors[cat] || cl("#8391a7", "#64748b");
                    const sw = "2";
                    switch(cat) {
                      case "Charpente":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l4 6h-2l3 5h-2l3 5H6l3-5H7l3-5H8l4-6z"/><line x1="12" y1="18" x2="12" y2="22"/></svg>;
                      case "Bardage":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>;
                      case "Couverture":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M2 12l10-9 10 9"/><path d="M5 10v10h14V10"/></svg>;
                      case "Isolation":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20"/><path d="M2 6l10 6 10-6"/><path d="M2 12l10 6 10-6"/><path d="M2 18l10 6 10-6"/></svg>;
                      case "Quincaillerie":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M5 19l3-3M16 8l3-3"/></svg>;
                      case "Outillage":
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/></svg>;
                      default:
                        return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/></svg>;
                    }
                  };
                  return orderedCats.map(cat => {
                    const items = grouped[cat] || [];
                    if (items.length === 0) return null;
                    return (
                      <div key={cat} style={{ marginBottom: 24 }}>
                        <h3 style={{ fontSize: 15, fontWeight: 700, color: cl("#f59e0b", "#b45309"), marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 22, height: 22 }}>{renderCatIcon(cat)}</span>
                          {cat} <span style={{ color: cl("#8391a7", "#58687d"), fontWeight: 400, fontSize: 13 }}>({items.length})</span>
                        </h3>
                        <div className="devia-tableau" style={{ borderRadius: 8, overflow: "hidden", border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"), background: "rgba(255, 255, 255, 0.015)" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead>
                              <tr style={{ background: "rgba(255, 255, 255, 0.025)", borderBottom: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)") }}>
                                <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Designation</th>
                                <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Dimensions</th>
                                <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Unite</th>
                                <th style={{ padding: "12px 16px", textAlign: "right", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Prix HT</th>
                              </tr>
                            </thead>
                            <tbody>
                              {items.map((m, i) => (
                                <tr key={m.id} style={{ borderBottom: i < items.length - 1 ? cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)") : "none", transition: "background 0.12s" }}
                                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)"; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                                  <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#f1f5f9", "#0f172a"), fontWeight: 500 }}>{m.designation}</td>
                                  <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#a3b1c4", "#556378") }}>{m.dimensions || "—"}</td>
                                  <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#8391a7", "#58687d") }}>{m.unite}</td>
                                  <td style={{ padding: "12px 16px", textAlign: "right", fontSize: 13, color: cl("#f59e0b", "#b45309"), fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                                    {m.prix_ht ? Number(m.prix_ht).toFixed(2) : "0.00"} <span style={{ color: "#b45309", fontSize: 11 }}>EUR</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  });
                })()}
              </>
            )}

            {/* TAB MON CATALOGUE */}
            {activeCatalogTab === "perso" && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, gap: 12 }}>
                  <div style={{
                    padding: 16,
                    background: "rgba(16, 185, 129, 0.04)",
                    border: "1px solid rgba(16, 185, 129, 0.18)",
                    borderRadius: 8,
                    flex: 1,
                    display: "flex",
                    alignItems: "start",
                    gap: 12
                  }}>
                    <div style={{
                      width: 32, height: 32, borderRadius: 6,
                      background: "rgba(16, 185, 129, 0.12)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      flexShrink: 0
                    }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 21h6"/><path d="M12 17v4"/><path d="M12 3a6 6 0 016 6c0 3-2 4-3 6H9c-1-2-3-3-3-6a6 6 0 016-6z"/>
                      </svg>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: cl("#f1f5f9", "#0f172a") }}>Mon catalogue d&apos;entreprise</div>
                      <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 13, lineHeight: 1.55 }}>
                        Vos prix personnels, prioritaires sur le catalogue marche.
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => { resetCatalogForm(); setShowAddCatalogModal(true); }}
                    style={{
                      background: "#f59e0b",
                      color: "#0f172a",
                      border: "1px solid #f59e0b",
                      borderRadius: 6,
                      padding: "11px 20px",
                      cursor: "pointer",
                      fontSize: 13,
                      fontWeight: 700,
                      letterSpacing: "0.01em",
                      whiteSpace: "nowrap",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      boxShadow: "none",
                      transition: "transform 0.1s, box-shadow 0.15s"
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = "none"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "none"; }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Ajouter un matériau
                  </button>
                </div>
                {catalogueEntreprise.length === 0 ? (
                  <div style={{ ...cardStyle, textAlign: "center", padding: "48px 24px" }}>
                    <div style={{
                      width: 56, height: 56, borderRadius: 10,
                      background: "rgba(255, 255, 255, 0.03)",
                      border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                      marginBottom: 16
                    }}>
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8391a7" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>
                      </svg>
                    </div>
                    <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Aucun matériau dans votre catalogue</div>
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, maxWidth: 360, margin: "0 auto", lineHeight: 1.5 }}>Cliquez sur &quot;Ajouter un matériau&quot; pour creer votre premier prix personnalise.</div>
                  </div>
                ) : (
                  <div className="devia-tableau" style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ background: "rgba(255, 255, 255, 0.025)", borderBottom: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)") }}>
                          <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Categorie</th>
                          <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Designation</th>
                          <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Dimensions</th>
                          <th style={{ padding: "12px 16px", textAlign: "left", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Unite</th>
                          <th style={{ padding: "12px 16px", textAlign: "right", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Prix HT</th>
                          <th style={{ padding: "12px 16px", textAlign: "right", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {catalogueEntreprise.map((m, i) => (
                          <tr key={m.id} style={{ borderBottom: i < catalogueEntreprise.length - 1 ? cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)") : "none", transition: "background 0.12s" }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.025)"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                            <td style={{ padding: "12px 16px", fontSize: 13 }}>
                              <span style={{ color: cl("#cbd5e1", "#334155"), fontSize: 11, fontWeight: 600, padding: "3px 8px", background: cl("rgba(148, 163, 184, 0.14)", "#f1f5f9"), border: cl("1px solid rgba(148, 163, 184, 0.18)", "1px solid #e2e8f0"), borderRadius: 4, letterSpacing: "0.02em" }}>{m.categorie}</span>
                            </td>
                            <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#f1f5f9", "#0f172a"), fontWeight: 500 }}>{m.designation}</td>
                            <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#a3b1c4", "#556378") }}>{m.dimensions || "—"}</td>
                            <td style={{ padding: "12px 16px", fontSize: 13, color: cl("#8391a7", "#58687d") }}>{m.unite}</td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontSize: 13, color: cl("#10b981", "#047857"), fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                              {m.prix_ht ? Number(m.prix_ht).toFixed(2) : "0.00"} <span style={{ color: "#1f7a4c", fontSize: 11 }}>EUR</span>
                            </td>
                            <td style={{ padding: "8px 12px", textAlign: "right" }}>
                              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                                <button
                                  onClick={() => openEditCatalogModal(m)}
                                  title="Modifier"
                                  style={{
                                    background: "transparent",
                                    border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                                    color: cl("#8391a7", "#58687d"),
                                    borderRadius: 6,
                                    padding: "6px 8px",
                                    cursor: "pointer",
                                    transition: "all 0.15s",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center"
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(96, 165, 250, 0.1)"; e.currentTarget.style.borderColor = "rgba(96, 165, 250, 0.4)"; e.currentTarget.style.color = "#60a5fa"; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                                  </svg>
                                </button>
                                <button
                                  onClick={() => handleDeleteMaterial(m)}
                                  title="Supprimer"
                                  style={{
                                    background: "transparent",
                                    border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                                    color: cl("#8391a7", "#58687d"),
                                    borderRadius: 6,
                                    padding: "6px 8px",
                                    cursor: "pointer",
                                    transition: "all 0.15s",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center"
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239, 68, 68, 0.1)"; e.currentTarget.style.borderColor = "rgba(239, 68, 68, 0.4)"; e.currentTarget.style.color = "#ef4444"; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                                  </svg>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    )}

    {activeTab === "parametres" && (
      <div>
        {/* Toggle Theme Sombre/Clair */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div style={{
              width: 32, height: 32, borderRadius: 6,
              background: "rgba(148, 163, 184, 0.1)",
              border: "1px solid rgba(148, 163, 184, 0.2)",
              display: "flex", alignItems: "center", justifyContent: "center"
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: t.textPrimary }}>Apparence</div>
              <div style={{ color: t.textMuted, fontSize: 12 }}>Choisissez le thème de l&apos;application</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {[
              { id: "dark", label: "Sombre", desc: "Ardoise, accents ambre", isActive: themeMode === "dark" },
              { id: "light", label: "Clair", desc: "Clair, comme le site DEVIA", isActive: themeMode === "light" }
            ].map(opt => (
              <button key={opt.id} onClick={() => setThemeMode(opt.id)}
                style={{
                  background: opt.isActive ? (opt.id === "dark" ? "rgba(245, 158, 11, 0.12)" : "rgba(148, 163, 184, 0.12)") : t.cardBg,
                  border: "1px solid " + (opt.isActive ? (opt.id === "dark" ? "rgba(245, 158, 11, 0.35)" : "rgba(148, 163, 184, 0.35)") : t.cardBorder),
                  borderRadius: 8,
                  padding: 16,
                  cursor: "pointer",
                  textAlign: "left",
                  transition: "all 0.18s",
                  display: "flex",
                  alignItems: "center",
                  gap: 12
                }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 6,
                  background: opt.id === "dark" ? "#0f172a" : cl("#f1f5f9", "#162032"),
                  border: "1px solid " + (opt.id === "dark" ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)"),
                  display: "flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0
                }}>
                  {opt.id === "dark" ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                    </svg>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: t.textPrimary }}>{opt.label}</span>
                    {opt.isActive && (
                      <span style={{
                        display: "inline-flex", alignItems: "center", justifyContent: "center",
                        width: 16, height: 16, borderRadius: "50%",
                        background: opt.id === "dark" ? "#f59e0b" : "#b45309"
                      }}>
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke={opt.id === "dark" ? "#0f172a" : "#ffffff"} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12"/>
                        </svg>
                      </span>
                    )}
                  </div>
                  <div style={{ color: t.textMuted, fontSize: 11, marginTop: 2 }}>{opt.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 4 }}>Paramètres</h2>
          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span>Configurez votre entreprise et vos tarifs par défaut</span>
            {paramsSaving && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: cl("#f59e0b", "#b45309"), fontSize: 12 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: "spin 1s linear infinite" }}>
                  <path d="M21 12a9 9 0 11-6.219-8.56"/>
                </svg>
                Sauvegarde...
              </span>
            )}
            {!paramsSaving && paramsSavedAt && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: cl("#10b981", "#047857"), fontSize: 12 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
                Enregistré
              </span>
            )}
          </div>
        </div>

        {/* Section Informations entreprise */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div style={{
              width: 32, height: 32, borderRadius: 6,
              background: "rgba(245, 158, 11, 0.1)",
              border: "1px solid rgba(245, 158, 11, 0.2)",
              display: "flex", alignItems: "center", justifyContent: "center"
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="9" y1="12" x2="9.01" y2="12"/><line x1="9" y1="15" x2="9.01" y2="15"/><line x1="9" y1="18" x2="9.01" y2="18"/>
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: cl("#f1f5f9", "#0f172a") }}>Informations entreprise</div>
              <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>Ces informations apparaîtront sur vos devis</div>
            </div>
          </div>
          {[{ label: "Nom de l'entreprise", key: "entreprise" }, { label: "SIRET", key: "siret" }, { label: "Adresse", key: "adresse" }].map(f => (
            <div key={f.key} style={{ marginBottom: 14 }}>
              <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>{f.label}</label>
              <input value={params[f.key]} onChange={e => setParams(prev => ({ ...prev, [f.key]: e.target.value }))} style={inputStyle} />
            </div>
          ))}
        </div>

        {/* Section Tarification */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div style={{
              width: 32, height: 32, borderRadius: 6,
              background: "rgba(16, 185, 129, 0.1)",
              border: "1px solid rgba(16, 185, 129, 0.2)",
              display: "flex", alignItems: "center", justifyContent: "center"
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 10h12"/><path d="M4 14h9"/><path d="M19 6.41A6.93 6.93 0 0015.89 5C12 5 9 8.13 9 12s3 7 6.89 7c1.18 0 2.29-.29 3.25-.81"/>
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: cl("#f1f5f9", "#0f172a") }}>Tarification par defaut</div>
              <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>Ces valeurs s&apos;appliquent automatiquement à vos devis</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            {[
              { label: "Taux horaire", key: "tauxHoraire", suffix: "EUR/h" },
              { label: "TVA", key: "tva", suffix: "%" },
              { label: "Marge", key: "marge", suffix: "%" }
            ].map(f => (
              <div key={f.key}>
                <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>{f.label} <span style={{ color: cl("#8391a7", "#58687d"), fontWeight: 400, textTransform: "none" }}>({f.suffix})</span></label>
                <input type="number" value={params[f.key]} onChange={e => setParams(prev => ({ ...prev, [f.key]: parseFloat(e.target.value) }))} style={inputStyle} />
              </div>
            ))}
          </div>
        </div>

        {/* Section Mentions legales */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <div style={{
              width: 32, height: 32, borderRadius: 6,
              background: "rgba(96, 165, 250, 0.1)",
              border: "1px solid rgba(96, 165, 250, 0.2)",
              display: "flex", alignItems: "center", justifyContent: "center"
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: cl("#f1f5f9", "#0f172a") }}>Mentions legales</div>
              <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>Texte affiche en bas de vos devis</div>
            </div>
          </div>
          <textarea value={params.mentions} onChange={e => setParams(prev => ({ ...prev, mentions: e.target.value }))} rows={3} style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }} />
        </div>

        {/* Suivi personnalise : formule personnalisee seulement (Mathis, 20/11) */}
        {formuleLicence === "personnalisee" ? (
          <div style={cardStyle}>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 600, fontSize: 14, color: cl("#f1f5f9", "#0f172a") }}>Suivi personnalisé</div>
              <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>Formule personnalisée</div>
            </div>
            <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer", fontSize: 13, lineHeight: 1.55, color: cl("#c6d1de", "#334155") }}>
              <input type="checkbox" checked={params.suiviPersonnalise === true}
                onChange={e => {
                  const oui = e.target.checked;
                  setParams(prev => ({ ...prev, suiviPersonnalise: oui, suiviPersonnaliseLe: oui ? new Date().toISOString() : null }));
                }}
                style={{ marginTop: 3 }} />
              <span>{"J'autorise le suivi personnalisé : l'équipe DEVIA peut consulter mon profil, mes réglages de chiffrage, mon catalogue et mes devis pour m'accompagner. Ces données ne sont jamais communiquées à des tiers. Je peux décocher cette case à tout moment."}</span>
            </label>
          </div>
        ) : null}

        {/* Bouton Sauvegardér */}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
          <button style={{
            ...btnPrimary,
            padding: "12px 28px",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            boxShadow: "none",
            transition: "transform 0.1s, box-shadow 0.15s"
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = "none"; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "none"; }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>
            </svg>
            Sauvegardér
          </button>
        </div>
      </div>
    )}

    {activeTab === "compte" && (
      <div>
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 4 }}>Mon compte</h2>
          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>Aperçu de votre activité DEVIA</div>
        </div>

        {/* Card Identite + Plan */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
            <div
              style={{
                position: "relative",
                width: 56, height: 56,
                flexShrink: 0,
                cursor: uploadingAvatar ? "wait" : "pointer"
              }}
              onMouseEnter={() => setAvatarHover(true)}
              onMouseLeave={() => setAvatarHover(false)}
              onClick={() => { if (!uploadingAvatar && avatarFileInputRef.current) avatarFileInputRef.current.click(); }}>
              {avatarUrl ? (
                <img src={avatarUrl} alt="Avatar"
                  style={{
                    width: 56, height: 56,
                    borderRadius: 10,
                    objectFit: "cover",
                    boxShadow: "none",
                    border: "2px solid rgba(245, 158, 11, 0.4)"
                  }}
                  onError={(e) => { e.target.style.display = "none"; }}
                />
              ) : (
                <div style={{
                  width: 56, height: 56,
                  background: "#f59e0b",
                  borderRadius: 10,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 22,
                  fontWeight: 700,
                  color: "#0f172a",
                  boxShadow: "none"
                }}>
                  {(params.entreprise || "M E").split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase()}
                </div>
              )}
              {/* Overlay au hover */}
              {(avatarHover || uploadingAvatar) && (
                <div style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(0, 0, 0, 0.55)",
                  borderRadius: 10,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backdropFilter: "blur(2px)",
                  transition: "opacity 0.18s"
                }}>
                  {uploadingAvatar ? (
                    <span style={{ display: "inline-block", width: 18, height: 18, border: cl("2px solid rgba(255,255,255,0.25)", "2px solid rgba(15, 23, 42, 0.14)"), borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                  ) : (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/>
                      <circle cx="12" cy="13" r="4"/>
                    </svg>
                  )}
                </div>
              )}
              {/* Input file cache */}
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarUpload}
                style={{ display: "none" }}
              />
              {/* Bouton supprimer (si photo et hover) */}
              {avatarUrl && avatarHover && !uploadingAvatar && (
                <button onClick={(e) => { e.stopPropagation(); handleAvatarDelete(); }}
                  title="Supprimer la photo"
                  style={{
                    position: "absolute",
                    top: -6, right: -6,
                    width: 22, height: 22, borderRadius: "50%",
                    background: "#ef4444",
                    border: "2px solid #0f172a",
                    color: "#fff",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 0,
                    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.3)"
                  }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                  </svg>
                </button>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 18, color: cl("#f1f5f9", "#0f172a"), marginBottom: 6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {params.entreprise || "Mon entreprise"}
              </div>
              <div style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                background: "rgba(16, 185, 129, 0.1)",
                border: "1px solid rgba(16, 185, 129, 0.25)",
                borderRadius: 6,
                padding: "4px 11px",
                fontSize: 11,
                fontWeight: 600,
                color: cl("#10b981", "#047857"),
                letterSpacing: "0.02em",
                textTransform: "uppercase"
              }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#10b981" }}></span>
                Plan Pro
              </div>
            </div>
          </div>

          {/* Accordeon Infos entreprise */}
          <div style={{
            background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
            border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
            borderRadius: 8,
            marginBottom: 16,
            overflow: "hidden",
            transition: "border-color 0.15s"
          }}>
            <button
              onClick={() => setShowInfosEntreprise(!showInfosEntreprise)}
              style={{
                width: "100%",
                background: "transparent",
                border: "none",
                padding: "14px 16px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                color: cl("#f1f5f9", "#0f172a"),
                transition: "background 0.15s"
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"); }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{
                  width: 28, height: 28, borderRadius: 6,
                  background: "rgba(245, 158, 11, 0.1)",
                  border: "1px solid rgba(245, 158, 11, 0.2)",
                  display: "inline-flex", alignItems: "center", justifyContent: "center"
                }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 21h18M3 7h18M3 14h18M5 21V3h14v18"/>
                  </svg>
                </div>
                <div style={{ textAlign: "left" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: cl("#f1f5f9", "#0f172a"), marginBottom: 1 }}>Infos entreprise</div>
                  <div style={{ fontSize: 11, color: cl("#8391a7", "#58687d") }}>{showInfosEntreprise ? "Cliquez pour replier" : "Cliquez pour déplier"}</div>
                </div>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8391a7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
                style={{ transform: showInfosEntreprise ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }}>
                <polyline points="6 9 12 15 18 9"/>
              </svg>
            </button>
            {showInfosEntreprise && (
              <div style={{
                padding: "0 16px 16px 16px",
                borderTop: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"),
                animation: "fadeInUp 0.2s ease-out"
              }}>
                {/* Bloc 1 - Identite legale */}
                <div style={{ marginTop: 16, marginBottom: 14 }}>
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 10 }}>Identite</div>
                  <div style={{ display: "grid", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6 }}>
                      <span style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12 }}>Nom de l'entreprise</span>
                      <span style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500, textAlign: "right" }}>{params.entreprise || <span style={{ color: cl("#8391a7", "#58687d"), fontStyle: "italic" }}>Non renseigne</span>}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6 }}>
                      <span style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12 }}>SIRET</span>
                      <span style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{params.siret || <span style={{ color: cl("#8391a7", "#58687d"), fontStyle: "italic" }}>Non renseigne</span>}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", padding: "10px 12px", background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6, gap: 12 }}>
                      <span style={{ color: cl("#a3b1c4", "#556378"), fontSize: 12, flexShrink: 0 }}>Adresse</span>
                      <span style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 13, fontWeight: 500, textAlign: "right" }}>{params.adresse || <span style={{ color: cl("#8391a7", "#58687d"), fontStyle: "italic" }}>Non renseignee</span>}</span>
                    </div>
                  </div>
                </div>

                {/* Bloc 2 - Parametres financiers */}
                <div style={{ marginBottom: 6 }}>
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 10 }}>Paramètres financiers</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                    <div style={{ background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6, padding: 12, textAlign: "center" }}>
                      <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.04em" }}>Taux horaire</div>
                      <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em" }}>{params.tauxHoraire}<span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, marginLeft: 2 }}>EUR/h</span></div>
                    </div>
                    <div style={{ background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6, padding: 12, textAlign: "center" }}>
                      <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.04em" }}>TVA</div>
                      <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em" }}>{params.tva}<span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, marginLeft: 2 }}>%</span></div>
                    </div>
                    <div style={{ background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), border: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), borderRadius: 6, padding: 12, textAlign: "center" }}>
                      <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.04em" }}>Marge</div>
                      <div style={{ color: cl("#f1f5f9", "#0f172a"), fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em" }}>{params.marge}<span style={{ color: cl("#8391a7", "#58687d"), fontSize: 12, marginLeft: 2 }}>%</span></div>
                    </div>
                  </div>
                </div>

                {/* Lien vers Parametres */}
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: cl("1px solid rgba(255, 255, 255, 0.04)", "1px solid rgba(15, 23, 42, 0.08)"), display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, lineHeight: 1.4 }}>
                    Pour modifier ces informations,<br/>rendez-vous dans <span style={{ color: cl("#a3b1c4", "#556378") }}>Paramètres</span>.
                  </div>
                  <button onClick={() => setActiveTab("parametres")}
                    style={{
                      background: "rgba(245, 158, 11, 0.08)",
                      border: "1px solid rgba(245, 158, 11, 0.25)",
                      color: cl("#f59e0b", "#b45309"),
                      borderRadius: 6,
                      padding: "7px 13px",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      transition: "all 0.15s",
                      flexShrink: 0
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(245, 158, 11, 0.14)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(245, 158, 11, 0.08)"; }}>
                    Modifier
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
                    </svg>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 5 stats responsive */}
          {(() => {
            // Calculs
            const now = new Date();
            const thisMonth = now.getMonth();
            const thisYear = now.getFullYear();
            const projetsThisMonth = projects.filter(p => {
              if (!p.created_at) return false;
              const d = new Date(p.created_at);
              return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
            });
            // Tokens calcules depuis usage_logs (survit à la suppression de projets)
            const tokensTotal = usageLogs.reduce((sum, l) => sum + (l.tokens_in || 0) + (l.tokens_out || 0), 0);
            const logsThisMonth = usageLogs.filter(l => {
              if (!l.created_at) return false;
              const d = new Date(l.created_at);
              return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
            });
            const tokensMonth = logsThisMonth.reduce((sum, l) => sum + (l.tokens_in || 0) + (l.tokens_out || 0), 0);
            // CO2 : approximation Anthropic ~ 0.000175 g par token (cumul in+out)
            const co2TotalG = tokensTotal * 0.000175;
            const co2MonthG = tokensMonth * 0.000175;
            const formatTokens = (n) => n >= 1000000 ? (n / 1000000).toFixed(1) + "M" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);
            const formatCO2 = (g) => g >= 1000 ? (g / 1000).toFixed(2) + " kg" : g.toFixed(1) + " g";

            // ---- Donnees et mini-graphiques SVG ----
            const joursDuMois = new Date(thisYear, thisMonth + 1, 0).getDate();
            const devisParJour = Array.from({ length: joursDuMois }, () => 0);
            projetsThisMonth.forEach(p => { const d = new Date(p.created_at); devisParJour[d.getDate() - 1] += 1; });
            const clesMois = [];
            for (let i = 11; i >= 0; i--) { const d = new Date(thisYear, thisMonth - i, 1); clesMois.push({ y: d.getFullYear(), m: d.getMonth() }); }
            const nomMois = ["Jan", "Fev", "Mar", "Avr", "Mai", "Juin", "Juil", "Aou", "Sep", "Oct", "Nov", "Dec"];
            const labelsMois = clesMois.map((c) => nomMois[c.m]);
            const dansMois = (dateStr, c) => { if (dateStr === null || dateStr === undefined) return false; const d = new Date(dateStr); return d.getMonth() === c.m && d.getFullYear() === c.y; };
            const devisParMois = clesMois.map(c => projects.filter(p => dansMois(p.created_at, c)).length);
            const debutFenetre = new Date(clesMois[0].y, clesMois[0].m, 1);
            const devisAvant = projects.filter(p => { if (p.created_at === null || p.created_at === undefined) return false; return new Date(p.created_at) < debutFenetre; }).length;
            const devisCumule = []; let accD = devisAvant;
            devisParMois.forEach(v => { accD += v; devisCumule.push(accD); });
            const tokensParMois = clesMois.map(c => usageLogs.filter(l => dansMois(l.created_at, c)).reduce((s, l) => s + (l.tokens_in || 0) + (l.tokens_out || 0), 0));
            const tokensAvant = Math.max(0, tokensTotal - tokensParMois.reduce((s, v) => s + v, 0));
            const co2Cumule = []; let accT = tokensAvant;
            tokensParMois.forEach(v => { accT += v; co2Cumule.push(accT * 0.000175); });

            const graphBarres = (valeurs, labels, couleur, formatV) => {
              const W2 = 720, H2 = 200, pB = 22, pT = 18, pL = 8, pR = 8;
              const n = Math.max(1, valeurs.length);
              const vMax = Math.max(1, Math.max.apply(null, valeurs));
              const zw = (W2 - pL - pR) / n;
              const bw = Math.max(2, zw * 0.65);
              return (
                <svg viewBox={"0 0 " + W2 + " " + H2} style={{ width: "100%", height: "auto", display: "block" }}>
                  {[0.5, 1].map(f2 => (
                    <line key={f2} x1={pL} y1={H2 - pB - f2 * (H2 - pB - pT)} x2={W2 - pR} y2={H2 - pB - f2 * (H2 - pB - pT)} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  ))}
                  {valeurs.map((v, i) => {
                    const h2 = (v / vMax) * (H2 - pB - pT);
                    return (
                      <rect key={i} x={pL + i * zw + (zw - bw) / 2} y={H2 - pB - Math.max(v > 0 ? 2 : 0, h2)} width={bw} height={Math.max(v > 0 ? 2 : 0, h2)} rx="1.5" fill={couleur} fillOpacity={v > 0 ? 0.85 : 0.15}>
                        <title>{(labels[i] || String(i + 1)) + " : " + formatV(v)}</title>
                      </rect>
                    );
                  })}
                  {labels.map((l, i) => (l ? <text key={"t" + i} x={pL + i * zw + zw / 2} y={H2 - 5} fill="#64748b" fontSize="11" textAnchor="middle">{l}</text> : null))}
                  <text x={W2 - pR} y={pT - 3} fill={couleur} fontSize="12" fontWeight="600" textAnchor="end">{"max " + formatV(vMax)}</text>
                </svg>
              );
            };

            const graphLigne = (valeurs, labels, couleur, formatV) => {
              const W2 = 720, H2 = 200, pB = 22, pT = 18, pL = 8, pR = 56;
              const n = Math.max(2, valeurs.length);
              const vMax = Math.max(1, Math.max.apply(null, valeurs));
              const px = (i) => pL + (i / (n - 1)) * (W2 - pL - pR);
              const py = (v) => H2 - pB - (v / vMax) * (H2 - pB - pT);
              const pts = valeurs.map((v, i) => px(i) + "," + py(v)).join(" ");
              const aire = pL + "," + (H2 - pB) + " " + pts + " " + px(valeurs.length - 1) + "," + (H2 - pB);
              const dern = valeurs.length > 0 ? valeurs[valeurs.length - 1] : 0;
              return (
                <svg viewBox={"0 0 " + W2 + " " + H2} style={{ width: "100%", height: "auto", display: "block" }}>
                  {[0.5, 1].map(f2 => (
                    <line key={f2} x1={pL} y1={H2 - pB - f2 * (H2 - pB - pT)} x2={W2 - pR} y2={H2 - pB - f2 * (H2 - pB - pT)} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  ))}
                  <polygon points={aire} fill={couleur} fillOpacity="0.10" />
                  <polyline points={pts} fill="none" stroke={couleur} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  <circle cx={px(valeurs.length - 1)} cy={py(dern)} r="3" fill={couleur} />
                  <text x={W2 - 2} y={Math.max(pT, py(dern) - 6)} fill={couleur} fontSize="12" fontWeight="600" textAnchor="end">{formatV(dern)}</text>
                  {labels.map((l, i) => (l ? <text key={"t" + i} x={px(i)} y={H2 - 5} fill="#64748b" fontSize="11" textAnchor="middle">{l}</text> : null))}
                </svg>
              );
            };

            // ---- Donnees categorielles (communes, types, couvertures, montants) ----
            const compteurVers = (obj, cle) => { obj[cle] = (obj[cle] || 0) + 1; };
            const parCommune = {};
            projects.forEach(p => { compteurVers(parCommune, (p.commune && String(p.commune).trim()) || "Non renseignee"); });
            const topCommunes = Object.keys(parCommune).map(k => ({ label: k, val: parCommune[k] })).sort((a, b) => b.val - a.val).slice(0, 6);
            const LABEL_TYPE = { charpente_trad: "Traditionnelle", traditionnelle: "Traditionnelle", fermette: "Fermette", monopente: "Monopente", carport: "Carport", hangar: "Hangar", appentis: "Appentis", "4_pans": "4 pans", terrasse: "Terrasse", etage: "Plancher etage", balcon: "Balcon", garde_corps: "Garde-corps", sas_liaison: "Sas", multi: "Multi-ouvrages", autre: "Autre" };
            const parType = {};
            projects.forEach(p => { const brut = p.type_charpente || (p.devis_data && p.devis_data.projet && p.devis_data.projet.type_projet) || ""; compteurVers(parType, LABEL_TYPE[brut] || "Autre"); });
            const topTypes = Object.keys(parType).map(k => ({ label: k, val: parType[k] })).sort((a, b) => b.val - a.val).slice(0, 7);
            const LABEL_COUV = { tuile_terre: "Tuile terre cuite", tuile_beton: "Tuile beton", ardoise: "Ardoise", bac_acier: "Bac acier", zinc: "Zinc", shingle: "Shingle", fibrociment: "Fibrociment" };
            const parCouv = {};
            projects.forEach(p => { const cv = p.devis_data && p.devis_data.projet && p.devis_data.projet.couverture; if (cv) compteurVers(parCouv, LABEL_COUV[cv] || cv); });
            const topCouv = Object.keys(parCouv).map(k => ({ label: k, val: parCouv[k] })).sort((a, b) => b.val - a.val).slice(0, 6);
            const montantsParMois = clesMois.map(c => projects.filter(p => dansMois(p.created_at, c)).reduce((s, p) => s + (Number(p.total_ttc) || 0), 0));
            const formatEuros = (v) => v >= 1000 ? (v / 1000).toFixed(1) + " k\u20ac" : Math.round(v) + " \u20ac";

            const graphBarresH = (paires, couleur, formatV) => {
              const W2 = 720, ligneH = 30, pT = 6, pL = 150, pR = 80;
              const H2 = pT + Math.max(1, paires.length) * ligneH + 6;
              const vMax = Math.max(1, Math.max.apply(null, paires.map(p2 => p2.val).concat([1])));
              return (
                <svg viewBox={"0 0 " + W2 + " " + H2} style={{ width: "100%", height: "auto", display: "block" }}>
                  {paires.map((p2, i) => {
                    const y2 = pT + i * ligneH;
                    const bw2 = Math.max(2, (p2.val / vMax) * (W2 - pL - pR));
                    return (
                      <g key={p2.label}>
                        <text x={pL - 10} y={y2 + ligneH / 2 + 4} fill="#a3b1c4" fontSize="12" textAnchor="end">{p2.label.length > 20 ? p2.label.slice(0, 19) + "\u2026" : p2.label}</text>
                        <rect x={pL} y={y2 + 6} width={bw2} height={ligneH - 12} rx="4" fill={couleur} fillOpacity="0.85"><title>{p2.label + " : " + formatV(p2.val)}</title></rect>
                        <text x={pL + bw2 + 8} y={y2 + ligneH / 2 + 4} fill={couleur} fontSize="12" fontWeight="600">{formatV(p2.val)}</text>
                      </g>
                    );
                  })}
                </svg>
              );
            };

            const stats = [
              {
                label: "Devis ce mois",
                val: projetsThisMonth.length,
                sub: null,
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11H7v8h2v-8zm6 0h-2v8h2v-8zM11 11v8h2v-8h-2zM4 7h16M5 7v14h14V7M9 4h6v3H9z"/></svg>,
                color: cl("#60a5fa", "#2563eb")
              },
              {
                label: "Total devis",
                val: projects.length,
                sub: null,
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>,
                color: cl("#10b981", "#047857")
              },
              {
                label: "Eau consommee",
                val: (co2TotalG * 0.005047).toFixed(2) + " L",
                sub: co2MonthG > 0 ? (co2MonthG * 0.005047).toFixed(2) + " L ce mois" : "0 L ce mois",
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 11-11.31 0z"/></svg>,
                color: cl("#60a5fa", "#2563eb")
              },
              {
                label: "Tokens IA",
                val: formatTokens(tokensTotal),
                sub: tokensMonth > 0 ? formatTokens(tokensMonth) + " ce mois" : "0 ce mois",
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>,
                color: cl("#f59e0b", "#b45309")
              },
              {
                label: "Empreinte CO2",
                val: formatCO2(co2TotalG),
                sub: co2MonthG > 0 ? formatCO2(co2MonthG) + " ce mois" : "0 g ce mois",
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 8C8 10 5.9 16.17 3.82 21.34l1.89.66.95-2.3c.48.17.98.3 1.34.3C19 20 22 3 22 3c-1 2-8 2.25-13 3.25S2 11.5 2 13.5s1.75 3.75 1.75 3.75C7 8 17 8 17 8z"/></svg>,
                color: cl("#10b981", "#047857")
              }
            ];

            return (
              <div>
              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: 10
              }}>
                {stats.map(s => (
                  <div key={s.label} style={{
                    background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"),
                    borderRadius: 8,
                    padding: 14,
                    border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
                    transition: "border-color 0.15s",
                    display: "flex",
                    flexDirection: "column"
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.1)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = cl("rgba(255, 255, 255, 0.05)", "rgba(0, 0, 0, 0.08)"); }}>
                    <div style={{
                      width: 28, height: 28, borderRadius: 6,
                      background: cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
                      border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                      marginBottom: 10
                    }}>
                      {s.icon}
                    </div>
                    <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 500, letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 4 }}>{s.label}</div>
                    <div style={{ fontSize: 20, fontWeight: 700, color: cl("#f1f5f9", "#162032"), letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>{s.val}</div>
                    {s.sub && (
                      <div style={{ marginTop: 6, color: cl("#8391a7", "#58687d"), fontSize: 10, fontVariantNumeric: "tabular-nums" }}>{s.sub}</div>
                    )}
                  </div>
                ))}
              </div>
              {(() => {
                const LISTE_GRAPHES = [
                  { id: "devisJour", titre: "Devis - " + nomMois[thisMonth] + " " + thisYear, rendu: () => graphBarres(devisParJour, devisParJour.map((v, i) => (i + 1) % 2 === 0 ? String(i + 1) : ""), "#60a5fa", (v) => String(v)) },
                  { id: "devisCumul", titre: "Devis cumules - 12 mois", rendu: () => graphLigne(devisCumule, labelsMois, "#10b981", (v) => String(v)) },
                  { id: "montants", titre: "Montant devise par mois (TTC)", rendu: () => graphBarres(montantsParMois, labelsMois, "#94a3b8", formatEuros) },
                  { id: "tokens", titre: "Tokens IA par mois", rendu: () => graphBarres(tokensParMois, labelsMois, "#f59e0b", formatTokens) },
                  { id: "co2", titre: "Empreinte CO2 cumulee", rendu: () => graphLigne(co2Cumule, labelsMois, "#10b981", formatCO2) },
                  { id: "communes", titre: "Lieux de creation", rendu: () => graphBarresH(topCommunes, "#60a5fa", (v) => v + " devis") },
                  { id: "types", titre: "Types de structure", rendu: () => graphBarresH(topTypes, "#f59e0b", (v) => v + " devis") },
                  { id: "couvertures", titre: "Couvertures utilisees", rendu: () => graphBarresH(topCouv, "#10b981", (v) => v + " devis") },
                ];
                return (
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                      {LISTE_GRAPHES.map(gr => (
                        <button key={gr.id} onClick={() => basculerGraphe(gr.id)}
                          style={{ padding: "5px 11px", borderRadius: 12, cursor: "pointer", fontSize: 11, fontWeight: 500,
                            border: "1px solid " + (graphesActifs[gr.id] === true ? "rgba(245, 158, 11,0.5)" : cl("rgba(255,255,255,0.08)", "rgba(0,0,0,0.10)")),
                            background: graphesActifs[gr.id] === true ? "rgba(245, 158, 11,0.10)" : "transparent",
                            color: graphesActifs[gr.id] === true ? cl("#f59e0b", "#b45309") : cl("#8391a7", "#58687d"), transition: "all 0.12s" }}>
                          {gr.titre}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
                      {LISTE_GRAPHES.filter(gr => graphesActifs[gr.id] === true).map(gr => (
                        <div key={gr.id} style={{ background: cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)"), borderRadius: 8, padding: 18, border: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
                          <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 11, fontWeight: 500, letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 10 }}>{gr.titre}</div>
                          {gr.rendu()}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              </div>
            );
          })()}
        </div>

      </div>
    )}

  </main>

  {renameProjectModal && (
    <div style={{
        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 16,
        animation: "fadeInUp 0.18s ease-out"
      }}
      data-echap="fermer"
      onClick={(e) => { if (e.target === e.currentTarget && !savingRename) { setRenameProjectModal(null); setRenameProjectName(""); setRenameError(null); } }}>
      <div style={{
        background: "rgba(22, 32, 50, 0.95)",
        
        
        border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
        borderRadius: 12,
        padding: 28,
        maxWidth: 480,
        width: "100%",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: 24, gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 4 }}>Renommer le projet</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>Modifiez le nom de ce projet</div>
          </div>
          <button onClick={() => { if (!savingRename) { setRenameProjectModal(null); setRenameProjectName(""); setRenameError(null); } }}
            style={{
              background: cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
              border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
              color: cl("#8391a7", "#58687d"),
              cursor: savingRename ? "not-allowed" : "pointer",
              borderRadius: 6,
              padding: 8,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.15s",
              opacity: savingRename ? 0.5 : 1
            }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Nom du projet <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span></label>
          <input
            type="text"
            value={renameProjectName}
            onChange={(e) => setRenameProjectName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !savingRename) handleRenameProject(); }}
            placeholder="Ex: Maison Dupont, Chantier Lyon - M. Martin..."
            autoFocus
            disabled={savingRename}
            style={inputStyle}
            maxLength={120}
          />
        </div>

        {renameError && (
          <div style={{
            background: "rgba(239, 68, 68, 0.08)",
            border: "1px solid rgba(239, 68, 68, 0.25)",
            borderRadius: 6,
            padding: 14,
            color: cl("#fca5a5", "#b91c1c"),
            fontSize: 13,
            display: "flex",
            alignItems: "start",
            gap: 10,
            marginBottom: 16
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <div>{renameError}</div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12, paddingTop: 16, borderTop: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
          <button onClick={() => { setRenameProjectModal(null); setRenameProjectName(""); setRenameError(null); }}
            disabled={savingRename}
            style={{ ...btnSecondary, opacity: savingRename ? 0.5 : 1 }}>
            Annuler
          </button>
          <button onClick={handleRenameProject}
            disabled={savingRename || !renameProjectName.trim()}
            style={{
              ...btnPrimary,
              padding: "11px 22px",
              opacity: (savingRename || !renameProjectName.trim()) ? 0.5 : 1,
              cursor: (savingRename || !renameProjectName.trim()) ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              boxShadow: savingRename ? "none" : "none"
            }}>
            {savingRename ? (
              <>
                <span style={{ display: "inline-block", width: 13, height: 13, border: "2px solid rgba(15, 23, 42,0.25)", borderTopColor: "#0f172a", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                <span>Sauvegardé...</span>
              </>
            ) : (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
                Enregistrer
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )}

  {deleteConfirmGroup && (
    <div style={{
        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1001, padding: 16,
        animation: "fadeInUp 0.18s ease-out"
      }}
      data-echap="fermer"
      onClick={(e) => { if (e.target === e.currentTarget && !deletingGroup) setDeleteConfirmGroup(null); }}>
      <div style={{
        background: "rgba(22, 32, 50, 0.95)",
        
        
        border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
        borderRadius: 12,
        padding: 28,
        maxWidth: 440,
        width: "100%",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset"
      }}>
        <div style={{ display: "flex", alignItems: "start", gap: 14, marginBottom: 20 }}>
          <div style={{
            width: 40, height: 40, borderRadius: 6,
            background: "rgba(239, 68, 68, 0.1)",
            border: "1px solid rgba(239, 68, 68, 0.25)",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
          </div>
          <div style={{ flex: 1 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 4 }}>Supprimer le groupe ?</h2>
            <div style={{ color: cl("#a3b1c4", "#556378"), fontSize: 13, lineHeight: 1.55 }}>
              Le groupe <span style={{ color: cl("#f1f5f9", "#0f172a"), fontWeight: 600 }}>&quot;{deleteConfirmGroup.nom}&quot;</span> sera supprime. Les projets associes ne seront pas supprimes, ils reviendront a &quot;Tous&quot; sans groupe.
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12, paddingTop: 16, borderTop: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
          <button onClick={() => setDeleteConfirmGroup(null)}
            disabled={deletingGroup}
            style={{ ...btnSecondary, opacity: deletingGroup ? 0.5 : 1 }}>
            Annuler
          </button>
          <button onClick={handleDeleteGroup}
            disabled={deletingGroup}
            style={{
              background: "#ef4444",
              color: "#fff",
              border: "1px solid #ef4444",
              borderRadius: 6,
              padding: "11px 22px",
              fontSize: 13,
              fontWeight: 600,
              cursor: deletingGroup ? "not-allowed" : "pointer",
              opacity: deletingGroup ? 0.7 : 1,
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              transition: "background 0.15s",
              boxShadow: "0 4px 14px rgba(239, 68, 68, 0.25)"
            }}
            onMouseEnter={(e) => { if (!deletingGroup) e.currentTarget.style.background = "#dc2626"; }}
            onMouseLeave={(e) => { if (!deletingGroup) e.currentTarget.style.background = "#ef4444"; }}>
            {deletingGroup ? (
              <>
                <span style={{ display: "inline-block", width: 13, height: 13, border: cl("2px solid rgba(255,255,255,0.3)", "2px solid rgba(15, 23, 42, 0.14)"), borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                <span>Suppression...</span>
              </>
            ) : (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                </svg>
                Supprimer
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )}

  {showGroupModal && (
    <div style={{
        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 16,
        animation: "fadeInUp 0.18s ease-out"
      }}
      data-echap="fermer"
      onClick={(e) => { if (e.target === e.currentTarget && !savingGroup) { setShowGroupModal(false); setNewGroupName(""); setGroupError(null); setEditingGroupId(null); } }}>
      <div style={{
        background: "rgba(22, 32, 50, 0.95)",
        
        
        border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
        borderRadius: 12,
        padding: 28,
        maxWidth: 440,
        width: "100%",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: 24, gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 4 }}>{editingGroupId ? "Renommer le groupe" : "Nouveau groupe"}</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>{editingGroupId ? "Modifiez le nom du groupe" : "Organisez vos projets par categorie"}</div>
          </div>
          <button onClick={() => { if (!savingGroup) { setShowGroupModal(false); setNewGroupName(""); setGroupError(null); setEditingGroupId(null); } }}
            style={{
              background: cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
              border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
              color: cl("#8391a7", "#58687d"),
              cursor: savingGroup ? "not-allowed" : "pointer",
              borderRadius: 6,
              padding: 8,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.15s",
              opacity: savingGroup ? 0.5 : 1
            }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Nom du groupe <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span></label>
          <input
            type="text"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !savingGroup) handleCreateGroup(); }}
            placeholder="Ex: Maisons neuves, Rénovations..."
            autoFocus
            disabled={savingGroup}
            style={inputStyle}
            maxLength={50}
          />
        </div>

        {groupError && (
          <div style={{
            background: "rgba(239, 68, 68, 0.08)",
            border: "1px solid rgba(239, 68, 68, 0.25)",
            borderRadius: 6,
            padding: 14,
            color: cl("#fca5a5", "#b91c1c"),
            fontSize: 13,
            display: "flex",
            alignItems: "start",
            gap: 10,
            marginBottom: 16
          }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <div>{groupError}</div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12, paddingTop: 16, borderTop: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
          <button onClick={() => { setShowGroupModal(false); setNewGroupName(""); setGroupError(null); setEditingGroupId(null); }}
            disabled={savingGroup}
            style={{ ...btnSecondary, opacity: savingGroup ? 0.5 : 1 }}>
            Annuler
          </button>
          <button onClick={handleCreateGroup}
            disabled={savingGroup || !newGroupName.trim()}
            style={{
              ...btnPrimary,
              padding: "11px 22px",
              opacity: (savingGroup || !newGroupName.trim()) ? 0.5 : 1,
              cursor: (savingGroup || !newGroupName.trim()) ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              boxShadow: savingGroup ? "none" : "none"
            }}>
            {savingGroup ? (
              <>
                <span style={{ display: "inline-block", width: 13, height: 13, border: "2px solid rgba(15, 23, 42,0.25)", borderTopColor: "#0f172a", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                <span>{editingGroupId ? "Sauvegardé..." : "Creation..."}</span>
              </>
            ) : (
              <>
                {editingGroupId ? (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                ) : (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                  </svg>
                )}
                {editingGroupId ? "Enregistrer" : "Creer"}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )}

  {/* Pop-up de chargement avec progression */}
  {loading && (
    <div style={{
        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0, 0, 0, 0.65)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 2000, padding: 16,
        animation: "fadeInUp 0.18s ease-out"
      }}>
      <div style={{
        background: "rgba(22, 32, 50, 0.98)",
        
        
        border: "1px solid rgba(245, 158, 11, 0.2)",
        borderRadius: 12,
        padding: 32,
        maxWidth: 480,
        width: "100%",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255,255,255,0.04) inset"
      }}>
        {/* En-tete */}
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 24 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 8,
            background: "rgba(245, 158, 11, 0.18)",
            border: "1px solid rgba(245, 158, 11, 0.3)",
            display: "flex", alignItems: "center", justifyContent: "center"
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" style={{ display: "none" }}/>
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div style={{ flex: 1 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 4 }}>Génération en cours</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 12 }}>DEVIA prépare votre devis...</div>
          </div>
        </div>

        {/* Jauge de progression */}
        <div style={{ marginBottom: 24 }}>
          <div style={{
            width: "100%",
            height: 6,
            background: cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"),
            borderRadius: 999,
            overflow: "hidden",
            position: "relative"
          }}>
            <div style={{
              height: "100%",
              width: loadingProgress + "%",
              background: "#d97706",
              borderRadius: 6,
              transition: "width 0.4s ease-out",
              boxShadow: "none"
            }}/>
          </div>
          <div style={{ marginTop: 8, display: "flex", justifyContent: "space-between", fontSize: 11, color: cl("#8391a7", "#58687d") }}>
            <span>Progression</span>
            <span style={{ fontFamily: "ui-monospace, monospace", color: cl("#f59e0b", "#b45309"), fontWeight: 600 }}>{loadingProgress}%</span>
          </div>
        </div>

        {/* Liste des etapes */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {[
            { icon: "search", label: "Analyse de la demande" },
            { icon: "globe", label: "Calcul de la zone climatique" },
            { icon: "cube", label: "Génération du modele 3D" },
            { icon: "brain", label: "Création du devis IA" },
            { icon: "check-circle", label: "Finalisation" }
          ].map((step, idx) => {
            const status = idx < loadingStep ? "done" : idx === loadingStep ? "active" : "pending";
            const color = status === "done" ? "#10b981" : status === "active" ? "#f59e0b" : "#64748b";
            const bgColor = status === "done" ? "rgba(16, 185, 129, 0.08)" : status === "active" ? "rgba(245, 158, 11, 0.08)" : cl("rgba(255, 255, 255, 0.02)", "rgba(0, 0, 0, 0.03)");
            const borderColor = status === "done" ? "rgba(16, 185, 129, 0.2)" : status === "active" ? "rgba(245, 158, 11, 0.25)" : cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)");
            return (
              <div key={idx} style={{
                display: "flex", alignItems: "center", gap: 12,
                background: bgColor,
                border: "1px solid " + borderColor,
                borderRadius: 8,
                padding: "10px 14px",
                transition: "all 0.25s"
              }}>
                <div style={{
                  width: 30, height: 30, borderRadius: 6,
                  background: status === "active" ? "rgba(245, 158, 11, 0.15)" : status === "done" ? "rgba(16, 185, 129, 0.15)" : cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
                  display: "flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0,
                  transition: "all 0.25s"
                }}>
                  {status === "done" ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  ) : status === "active" ? (
                    <span style={{
                      display: "inline-block",
                      width: 14, height: 14,
                      border: "2px solid rgba(245, 158, 11, 0.25)",
                      borderTopColor: "#f59e0b",
                      borderRadius: "50%",
                      animation: "spin 0.7s linear infinite"
                    }}></span>
                  ) : (
                    step.icon === "search" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                      </svg>
                    ) : step.icon === "globe" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/>
                      </svg>
                    ) : step.icon === "cube" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>
                      </svg>
                    ) : step.icon === "brain" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9.5 2A2.5 2.5 0 0112 4.5v15a2.5 2.5 0 01-4.96.44 2.5 2.5 0 01-2.96-3.08 3 3 0 01-.34-5.58 2.5 2.5 0 011.32-4.24 2.5 2.5 0 014.44-1.04zM14.5 2A2.5 2.5 0 0012 4.5v15a2.5 2.5 0 004.96.44 2.5 2.5 0 002.96-3.08 3 3 0 00.34-5.58 2.5 2.5 0 00-1.32-4.24 2.5 2.5 0 00-4.44-1.04z"/>
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
                      </svg>
                    )
                  )}
                </div>
                <div style={{
                  flex: 1,
                  fontSize: 13,
                  fontWeight: status === "active" ? 600 : 500,
                  color: status === "pending" ? cl("#8391a7", "#58687d") : cl("#f1f5f9", "#0f172a"),
                  transition: "color 0.25s"
                }}>
                  {step.label}
                </div>
                {status === "active" && (
                  <span style={{ fontSize: 11, color: cl("#f59e0b", "#b45309"), fontWeight: 600, letterSpacing: "0.02em" }}>EN COURS</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Pied de page */}
        <div style={{
          marginTop: 20,
          paddingTop: 16,
          borderTop: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)"),
          fontSize: 11,
          color: cl("#8391a7", "#58687d"),
          textAlign: "center",
          letterSpacing: "0.02em"
        }}>
          Cela peut prendre quelques secondes
        </div>
      </div>
    </div>
  )}

  {showAddCatalogModal && (
    <div style={{
        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 16,
        animation: "fadeInUp 0.18s ease-out"
      }}
      data-echap="fermer"
      onClick={(e) => { if (e.target === e.currentTarget) { setShowAddCatalogModal(false); resetCatalogForm(); } }}>
      <div style={{
        background: "rgba(22, 32, 50, 0.95)",
        
        
        border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
        borderRadius: 12,
        padding: 28,
        maxWidth: 560,
        width: "100%",
        maxHeight: "90vh",
        overflowY: "auto",
        boxShadow: "0 24px 64px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: 24, gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.015em", marginBottom: 4 }}>{editingCatalogId ? "Modifier un matériau" : "Ajouter un matériau"}</h2>
            <div style={{ color: cl("#8391a7", "#58687d"), fontSize: 13 }}>{editingCatalogId ? "Mettez à jour les informations" : "Ajoutez un prix à votre catalogue personnel"}</div>
          </div>
          <button onClick={() => { setShowAddCatalogModal(false); resetCatalogForm(); }}
            style={{
              background: cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"),
              border: cl("1px solid rgba(255, 255, 255, 0.06)", "1px solid rgba(0, 0, 0, 0.09)"),
              color: cl("#8391a7", "#58687d"),
              cursor: "pointer",
              borderRadius: 6,
              padding: 8,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              transition: "all 0.15s"
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255, 255, 255, 0.08)"; e.currentTarget.style.color = cl("#f1f5f9", "#0f172a"); }}
            onMouseLeave={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.04)", "rgba(0, 0, 0, 0.04)"); e.currentTarget.style.color = cl("#8391a7", "#64748b"); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          {/* Designation - avec detection intelligente */}
          <div>
            <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Désignation <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span></label>
            <input type="text" value={catalogForm.designation}
              onChange={(e) => {
                const v = e.target.value;
                setCatalogForm({ ...catalogForm, designation: v });
                setDetectedType(detectMateriauType(v));
              }}
              placeholder="Ex: Chevron sapin C24, Tuile mecanique, Vis 6x180..."
              style={inputStyle} />
            {catalogForm.designation.trim().length >= 2 && (() => {
              const activeType = typeOverride || detectedType;
              const config = MATERIAL_TYPES[activeType];
              const cBg = activeType === "outillage" ? "251, 146, 60" : activeType === "couverture" ? "96, 165, 250" : activeType === "visserie" ? "252, 211, 77" : activeType === "isolation" ? "62, 207, 142" : activeType === "epi" ? "239, 68, 68" : activeType === "bois_structure" || activeType === "bois_ossature" ? "167, 139, 250" : "122, 125, 146";
              return (
                <div style={{ marginTop: 8, position: "relative", display: "inline-block" }}>
                  <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowTypeMenu(!showTypeMenu); }}
                    type="button"
                    style={{
                      background: "rgba(" + cBg + ", 0.12)",
                      border: "1px solid " + config.color + "40",
                      color: config.color,
                      borderRadius: 6,
                      padding: "4px 10px",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      letterSpacing: "0.02em"
                    }}>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                    Type détecté : {config.label}
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.7, marginLeft: 2 }}>
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </button>
                  {showTypeMenu && (
                    <div style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      left: 0,
                      background: "rgba(22, 32, 50, 0.98)",
                      backdropFilter: "blur(20px) saturate(140%)",
                      WebkitBackdropFilter: "blur(20px) saturate(140%)",
                      border: cl("1px solid rgba(255, 255, 255, 0.08)", "1px solid rgba(0, 0, 0, 0.10)"),
                      borderRadius: 6,
                      padding: 4,
                      minWidth: 200,
                      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4)",
                      zIndex: 100
                    }}>
                      <div style={{ padding: "6px 12px 4px 12px", color: cl("#8391a7", "#58687d"), fontSize: 10, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Changer le type</div>
                      {Object.entries(MATERIAL_TYPES).map(([t2, c]) => (
                        <button key={t2} type="button"
                          onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); setTypeOverride(t2); setShowTypeMenu(false); }}
                          style={{
                            width: "100%", background: "transparent", border: "none",
                            color: activeType === t2 ? c.color : cl("#f1f5f9", "#0f172a"),
                            textAlign: "left", padding: "7px 12px",
                            fontSize: 12, cursor: "pointer", borderRadius: 6,
                            display: "flex", alignItems: "center", gap: 7, transition: "background 0.12s",
                            fontWeight: activeType === t2 ? 600 : 500
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = cl("rgba(255, 255, 255, 0.06)", "rgba(0, 0, 0, 0.09)"); }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                          <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.color, flexShrink: 0 }}></span>
                          {c.label}
                          {activeType === t2 && (
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: "auto" }}>
                              <polyline points="20 6 9 17 4 12"/>
                            </svg>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Dimensions et Unite - conditionnels */}
          {(() => {
            const activeType = typeOverride || detectedType;
            const config = MATERIAL_TYPES[activeType] || MATERIAL_TYPES.autre;
            const labels = { ml: "ml (mètre linéaire)", m2: "m2 (mètre carré)", m3: "m3 (mètre cube)", u: "u (unite)", kg: "kg (kilo)", h: "h (heure)", forfait: "forfait" };
            const others = ["ml", "m2", "m3", "u", "kg", "h", "forfait"].filter(u => !config.suggestedUnits.includes(u));
            return (
              <div style={{ display: "grid", gridTemplateColumns: config.showDimensions ? "1fr 1fr" : "1fr", gap: 12 }}>
                {config.showDimensions && (
                  <div>
                    <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Dimensions</label>
                    <input type="text" value={catalogForm.dimensions}
                      onChange={(e) => setCatalogForm({ ...catalogForm, dimensions: e.target.value })}
                      placeholder={config.placeholder || "Ex: 75x175 mm"}
                      style={inputStyle} />
                  </div>
                )}
                <div>
                  <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Unite <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span></label>
                  <select value={catalogForm.unite}
                    onChange={(e) => setCatalogForm({ ...catalogForm, unite: e.target.value })}
                    style={{ ...inputStyle, cursor: "pointer" }}>
                    {config.suggestedUnits.map(u => <option key={u} value={u}>{labels[u]}</option>)}
                    {others.map(u => <option key={u} value={u}>{labels[u]}</option>)}
                  </select>
                </div>
              </div>
            );
          })()}

          {/* Prix HT */}
          <div>
            <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Prix HT <span style={{ color: cl("#8391a7", "#58687d"), fontWeight: 400, textTransform: "none" }}>(EUR)</span> <span style={{ color: cl("#f59e0b", "#b45309") }}>*</span></label>
            <input type="number" step="0.01" min="0" value={catalogForm.prix_ht}
              onChange={(e) => setCatalogForm({ ...catalogForm, prix_ht: e.target.value })}
              placeholder="Ex: 12.50"
              style={inputStyle} />
          </div>

          {/* Notes */}
          <div>
            <label style={{ display: "block", color: cl("#a3b1c4", "#556378"), fontSize: 11, marginBottom: 8, fontWeight: 500, letterSpacing: "0.04em", textTransform: "uppercase" }}>Notes <span style={{ color: cl("#8391a7", "#58687d"), fontWeight: 400, textTransform: "none" }}>(optionnel)</span></label>
            <input type="text" value={catalogForm.notes}
              onChange={(e) => setCatalogForm({ ...catalogForm, notes: e.target.value })}
              placeholder="Ex: Fournisseur X, classe C24..."
              style={inputStyle} />
          </div>

          {catalogFormError && (
            <div style={{
              background: "rgba(239, 68, 68, 0.08)",
              border: "1px solid rgba(239, 68, 68, 0.25)",
              borderRadius: 6,
              padding: 14,
              color: cl("#fca5a5", "#b91c1c"),
              fontSize: 13,
              display: "flex",
              alignItems: "start",
              gap: 10
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <div>{catalogFormError}</div>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12, paddingTop: 16, borderTop: cl("1px solid rgba(255, 255, 255, 0.05)", "1px solid rgba(0, 0, 0, 0.08)") }}>
            <button onClick={() => { setShowAddCatalogModal(false); resetCatalogForm(); }}
              disabled={savingCatalog}
              style={{ ...btnSecondary, opacity: savingCatalog ? 0.5 : 1 }}>
              Annuler
            </button>
            <button onClick={handleAddMaterial}
              disabled={savingCatalog}
              style={{
                ...btnPrimary,
                padding: "11px 22px",
                opacity: savingCatalog ? 0.7 : 1,
                cursor: savingCatalog ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                boxShadow: savingCatalog ? "none" : "none"
              }}>
              {savingCatalog ? (
                <>
                  <span style={{ display: "inline-block", width: 13, height: 13, border: "2px solid rgba(15, 23, 42,0.25)", borderTopColor: "#0f172a", borderRadius: "50%", animation: "spin 0.7s linear infinite" }}></span>
                  <span>{editingCatalogId ? "Sauvegardé..." : "Ajout en cours..."}</span>
                </>
              ) : (
                <>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    {editingCatalogId ? <polyline points="20 6 9 17 4 12"/> : <><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>}
                  </svg>
                  {editingCatalogId ? "Enregistrer" : "Ajouter"}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )}
</div>

);
}


// ============================================================
// DEVIA - Gate d'authentification (Micro-etape 2.2)
// Ce wrapper affiche Login si l'utilisateur n'est pas connecte.
// Il ne vérifié PAS encore la licence (c'est la micro-etape 2.3).
// ============================================================

function DeviaAuthGate() {
  const { user, loading: authLoading, recovery, finRecovery } = useAuth();
  const { license, loading: licenseLoading, refresh: refreshLicense } = useLicense();

  // Spinner pendant le chargement initial
  if (authLoading || (user && licenseLoading)) {
    return (
      <div style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: (function () { try { return localStorage.getItem("devia_theme") === "dark" ? "#0f172a" : "#e2e8f0"; } catch (e) { return "#e2e8f0"; } })(),
        color: (function () { try { return localStorage.getItem("devia_theme") === "dark" ? "#f1f5f9" : "#0f172a"; } catch (e) { return "#0f172a"; } })(),
        fontFamily: "-apple-system, sans-serif",
        fontSize: "14px",
      }}>
        Chargement...
      </div>
    );
  }

  // Pas connecte -> ecran login
  if (!user) {
    return <Login />;
  }

  // Arrive par le lien "mot de passe oublie" : on choisit le nouveau mot de passe d abord.
  if (recovery === true) {
    return <NouveauMotDePasse email={user.email} onFini={finRecovery} />;
  }

  // Connecte mais pas de licence -> ecran d'activation
  if (!license || license.status === "no_license") {
    return (
      <ActivateLicense
        userEmail={user.email}
        onActivated={refreshLicense}
      />
    );
  }

  // Licence TEMPORAIRE arrivee a echeance -> acces coupe net, compte conserve.
  // Avant, une echeance passee n affichait qu un bandeau jaune : le testeur continuait
  // d analyser des plans a 1,80 $ piece sur le compte de DEVIA. La seule coupure reelle
  // etait d effacer la ligne de licences, ce qui perdait le rattachement de la cle.
  //
  // /!\ ON TESTE "IL Y A UNE DATE *ET* ELLE EST PASSEE", jamais subscription_valid :
  // la licence de Mathis est en statut "none" SANS date d echeance, donc subscription_valid
  // vaut false pour lui. S y fier lui fermerait la porte de son propre logiciel.
  const echeanceLicence = license && license.subscription_expires_at;
  const licenceEchue = (echeanceLicence
    ? (new Date(echeanceLicence).getTime() < Date.now())
    : false);
  if (licenceEchue === true) {
    return (
      <LicenceExpiree
        userEmail={user.email}
        echeance={echeanceLicence}
        cle={license.license_key}
      />
    );
  }

  // Tout est OK : afficher l'app avec bandeau abonnement + menu user
  return (
    <>
      <SubscriptionBanner license={license} />
      <DeviaMain />
    </>
  );
}

export default DeviaAuthGate;
