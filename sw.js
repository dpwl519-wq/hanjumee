/* 동네한줌 서비스 워커 — 홈 화면 앱 · 오프라인에서도 화면은 뜨게
   - 페이지(index.html)는 항상 네트워크 먼저, 안 되면 저장해 둔 것
   - 아이콘·스티커·supabase.js 같은 고정 파일만 저장해 두고 씀
   - Supabase API 같은 다른 주소의 요청은 건드리지 않음 */
var CACHE = "hanjum-v1";
var FILES = [
  "./", "./index.html", "./manifest.json", "./supabase.js",
  "./hanjumi.png", "./hanjumi-face.png", "./hanjumi-hero.png", "./app-icon.png", "./apple-touch-icon.png",
  "./stickers/hello.png", "./stickers/thanks.png", "./stickers/welcome.png", "./stickers/goodjob.png",
  "./stickers/cheer.png", "./stickers/careful.png", "./stickers/happy.png", "./stickers/congrats.png"
];

self.addEventListener("install", function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(FILES); }).then(function(){ return self.skipWaiting(); }));
});

self.addEventListener("activate", function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k.indexOf("hanjum-") === 0 && k !== CACHE; })
      .map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});

self.addEventListener("fetch", function(e){
  var req = e.request;
  if(req.method !== "GET") return;
  var url = new URL(req.url);
  if(url.origin !== self.location.origin) return;

  if(req.mode === "navigate" || /\/(index\.html)?$/.test(url.pathname)){
    e.respondWith(
      fetch(req).then(function(res){
        var copy = res.clone();
        caches.open(CACHE).then(function(c){ c.put("./index.html", copy); });
        return res;
      }).catch(function(){ return caches.match("./index.html"); })
    );
    return;
  }

  var rel = "." + url.pathname.slice(self.registration.scope.replace(self.location.origin, "").length - 1);
  if(FILES.indexOf(rel) < 0) return;
  e.respondWith(
    caches.match(rel).then(function(hit){
      var net = fetch(req).then(function(res){
        if(res.ok){ var copy = res.clone(); caches.open(CACHE).then(function(c){ c.put(rel, copy); }); }
        return res;
      }).catch(function(){ return hit; });
      return hit || net;
    })
  );
});
