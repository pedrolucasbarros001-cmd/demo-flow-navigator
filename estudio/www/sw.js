// Deixa o Caixote funcionar sem internet: rede primeiro, cópia guardada como reserva.
const LOJA = "caixote-1";
const ARQ = ["./", "estilo.css", "caixas.js", "motor.js", "fontes/familjen.woff2", "icone.svg", "app.webmanifest", ...["app", "ui", "estado", "audio", "plugins", "codec", "arranjo", "editor", "tocar", "rack", "arquivos", "afina"].map((n) => `js/${n}.js`), ...["vinil", "robo", "chuveiro", "sanfona"].map((n) => `catalogo/${n}.js`)];
self.addEventListener("install", (e) => e.waitUntil(caches.open(LOJA).then((c) => c.addAll(ARQ)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== LOJA && k.startsWith("caixote-")).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const c = r.clone();
          caches.open(LOJA).then((k) => k.put(e.request, c));
        }
        return r;
      })
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()),
  );
});
