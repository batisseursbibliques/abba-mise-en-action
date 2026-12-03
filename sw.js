const CACHE = "abba-mea-v52";
const ASSETS = [
  "./", "./index.html", "./style.css", "./app.js", "./sync.js", "./voies.js", "./ministeres.js", "./declaration.js", "./voixNative.js", "./i18n.js", "./lang/en.json",
  "./firebase-config.js", "./manifest.json", "./logo.png", "./jspdf.umd.min.js", "/bible/index.json",
  "./icon-192.png", "./icon-512.png",
  "/abba-batisseur/habillage.css", "/abba-batisseur/habillage.js", "/abba-batisseur/barre.js", "/abba-batisseur/retour.js", "/abba-batisseur/guide.js", "/abba-batisseur/guide-data.js", "/abba-batisseur/fond-accueil.webp",
  // La bibliothèque Firebase elle-même (fichiers versionnés) : indispensable pour que l'app puisse démarrer SANS connexion.
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js",
];

// ── Ouverture rapide ────────────────────────────────────────────────────────────────────────────
// Les fichiers de l'app sont servis d'abord depuis la copie gardée dans le téléphone : instantané, même avec un réseau
// faible ou absent. Ils sont revérifiés en arrière-plan au plus toutes les 6 heures (par petits lots, sans gêner l'affichage) ;
// si l'un a changé, l'app propose « Nouvelle version prête ».
const META = "abba-meta-mea";
const INTERVALLE = 6 * 60 * 60 * 1000;
let verifEnCours = false, verifPlanifiee = false;

async function derniereVerif() {
  try { const r = await (await caches.open(META)).match("/__verif"); return r ? Number(await r.text()) || 0 : 0; } catch (e) { return 0; }
}
async function noterVerif() { try { await (await caches.open(META)).put("/__verif", new Response(String(Date.now()))); } catch (e) {} }
async function prevenir() {
  try { (await self.clients.matchAll({ type: "window" })).forEach((c) => c.postMessage({ type: "nouvelle-version" })); } catch (e) {}
}
function connexionLente() {
  const c = self.navigator && self.navigator.connection;
  return !!c && (!!c.saveData || /2g$/.test(c.effectiveType || ""));
}
// Remet un fichier à jour dans le cache ; renvoie true si son contenu a changé par rapport à la copie précédente.
async function revalider(cache, u) {
  try {
    const ancien = await cache.match(u);
    const res = await fetch(new Request(u, { cache: "no-cache" }));
    if (!res || !res.ok || res.type === "opaque") return false;
    let change = false;
    if (ancien) {
      const e1 = ancien.headers.get("etag"), e2 = res.headers.get("etag");
      change = e1 && e2 ? e1 !== e2 : ancien.headers.get("content-length") !== res.headers.get("content-length");
    }
    await cache.put(u, res);
    return !!ancien && change;
  } catch (e) { return false; }
}
// listes : [{ nom: nom du cache, urls: [...], lourd: true pour les gros fichiers rarement utilisés }]
async function verifierTout(listes, force) {
  if (verifEnCours) return;
  if (!force && Date.now() - (await derniereVerif()) < INTERVALLE) return;
  verifEnCours = true;
  let change = false;
  try {
    for (const { nom, urls, lourd } of listes) {
      if (lourd && connexionLente()) continue; // les gros fichiers attendront une meilleure connexion
      const cache = await caches.open(nom);
      for (let i = 0; i < urls.length; i += 3) {
        const lot = await Promise.all(urls.slice(i, i + 3).map(async (u) => (await revalider(cache, u)) && !/\.(png|jpe?g|webp|woff2?)(\?|$)/.test(u)));
        if (lot.some(Boolean)) change = true;
      }
    }
    await noterVerif();
  } finally { verifEnCours = false; }
  if (change) await prevenir();
}
// À chaque fichier servi : si la dernière vérification date de plus de 6 h, on la lance 8 secondes plus tard.
function planifier(e) {
  if (verifEnCours || verifPlanifiee) return;
  verifPlanifiee = true;
  e.waitUntil(
    derniereVerif()
      .then((t) => (Date.now() - t < INTERVALLE ? null : new Promise((r) => setTimeout(r, 8000)).then(() => verifierTout(listes(), false))))
      .catch(() => {})
      .then(() => { verifPlanifiee = false; })
  );
}
// La copie du téléphone d'abord ; le réseau seulement si le fichier n'y est pas encore.
async function cacheDabord(req, nomCache) {
  const nav = req.mode === "navigate";
  const cache = await caches.open(nomCache);
  const hit = await cache.match(req, nav ? { ignoreSearch: true } : undefined);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type !== "opaque") cache.put(req, res.clone());
    return res;
  } catch (err) {
    const secours = (await caches.match(req)) || (nav ? await caches.match("./index.html") : null);
    return secours || Response.error();
  }
}

// Fichiers surveillés : ceux de l'app (même adresse), pas la bibliothèque Firebase (versionnée, jamais modifiée).
function listes() { return [{ nom: CACHE, urls: ASSETS.filter((u) => !u.startsWith("https://")) }]; }

// Installation : mettre tous les fichiers en cache immédiatement
self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(u => c.match(u).then(hit => (hit ? null : fetch(new Request(u, { cache: "reload" })).then(r => (r.ok ? c.put(u, r) : null)))).catch(() => null)))) // on ne retélécharge que ce qui manque
      .then(() => self.skipWaiting())
  );
});

// Activation : supprimer les anciens caches
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("abba-mea-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Fetch : la copie du téléphone d'abord (ouverture rapide), mise à jour en arrière-plan
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);

  // Bibliothèque Firebase (fichiers versionnés) : le cache d'abord, pour démarrer sans connexion
  if (e.request.method === "GET" && url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return res; })));
    return;
  }

  // Les vraies requêtes Firebase / Google (données, connexion) : réseau uniquement, jamais en cache
  if (url.hostname.includes("firebase") ||
      url.hostname.includes("googleapis") ||
      url.hostname.includes("gstatic") ||
      url.hostname.includes("firebaseio")) {
    return; // le navigateur gère directement
  }

  // Fichiers de l'app : la copie du téléphone d'abord
  if (e.request.method !== "GET") return;
  // Les livres de la Bible sont gardés dans la base du téléphone (IndexedDB) par l'application : pas de double copie ici
  if (url.pathname.startsWith("/bible/") && url.pathname !== "/bible/index.json") return;
  if (e.request.headers.has("range")) return; // lecture audio/vidéo par morceaux : le navigateur s'en charge
  planifier(e);
  e.respondWith(cacheDabord(e.request, CACHE));
});
