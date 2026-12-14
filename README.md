# FEHÉR – online társasjáték

A FEHÉR (nemzetközileg Undercover / Mr. White) szókitalálós társasjáték online, böngészőben játszható változata.
A házigazda létrehoz egy szobát, elküldi a 4 betűs kódot vagy a linket, és bárki csatlakozhat, akárhol van a világon.
Telepíteni nem kell semmit: elég egy böngésző telefonon vagy gépen.

## Mit tud

- Szobák 4 betűs kóddal és megosztható linkkel (`https://domain/ABCD`), szobánként 3–20 játékossal.
- Mindenki a saját eszközén látja a kártyáját. A kártya csak addig látszik, amíg nyomva tartod, így képernyőmegosztásnál is biztonságos.
- Beállítások: a FEHÉR játékosok száma (1–3), a beépítettek száma (0–3, ők hasonló, de más szót kapnak), 11 témakör és 195 szópár, valamint az egy szóra jutó idő.
- Teljes játékmenet:
  - A kezdőt a gép sorsolja, a FEHÉR soha nem kezd.
  - Sorban mindenki beír egy szót. A szerver kiszűri az ismétlést és azt, ha valaki a saját titkos szavát írná be.
  - Titkos szavazás következik, döntetlennél újraszavazással.
  - Kiesésnél kiderül a szerep. A kiesett FEHÉR egyszer tippelhet.
  - A játék kihirdeti a győztest, és pontoz.
- Beépített csevegő a megbeszéléshez (hívás mellett is jól jön).
- Ha valakinek megszakad a kapcsolata, és újratölti az oldalt, ugyanazzal a kártyával folytathatja. A lecsatlakozott játékos körét 20 mp után a játék átugorja. A házigazda szerepe 30 mp után automatikusan átszáll egy másik játékosra.
- Házigazdai vezérlők: játékos kihagyása, szavazás lezárása, játékos eltávolítása, pontok nullázása, a játék lezárása.
- A titkos szavak csak a szerveren vannak. Minden játékos csak a saját szavát kapja meg, így a böngésző fejlesztői eszközeivel sem lehet puskázni.

## Futtatás saját gépen (kipróbáláshoz)

Node.js 18 vagy újabb kell hozzá.

```bash
npm install
npm start
```

Ezután nyisd meg a `http://localhost:3000` címet, akár több böngészőfülön is: minden fül külön játékosnak számít.
Az otthoni hálózaton a többiek a gép helyi IP-címén érik el, például `http://192.168.1.20:3000`.

Az automata teszt egy teljes, 5 fős játékot játszik végig:

```bash
npm install --include=dev
npm test
```

## Telepítés a saját szerveredre (pl. Raspberry Pi, Dockerrel)

```bash
docker compose up -d --build
```

A szerver a 3000-es porton figyel. Kívülről nginx fordított proxyn keresztül érdemes elérhetővé tenni, a meglévő
Let's Encrypt tanúsítvánnyal. A WebSocket miatt az `Upgrade` fejléceket is tovább kell adni:

```nginx
server {
    listen 443 ssl;
    server_name feher.sajatdomain.hu;
    # ssl_certificate ... (a meglévő Let's Encrypt beállításod)

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 3600s;
    }
}
```

Ha nem saját aldomainen, hanem alkönyvtárban (pl. `/feher/`) futtatnád, az most nem támogatott: aldomain vagy külön port kell hozzá.

## Telepítés ingyenes tárhelyre (Render.com)

1. Töltsd fel a mappát egy GitHub-tárolóba.
2. A Render.com-on: **New → Web Service**, majd válaszd ki a tárolót.
3. Runtime: Node · Build command: `npm install` · Start command: `npm start`.
4. Néhány perc múlva kapsz egy `https://valami.onrender.com` címet, ezt küldheted a játékosoknak.

Az ingyenes csomagban a szerver 15 perc tétlenség után elalszik. Az első megnyitás ilyenkor kb. 1 percig tart, utána rendesen működik.
Ugyanígy telepíthető a Railway-re, a Fly.io-ra vagy bármilyen más Node.js-t futtató tárhelyre is.

## Tudnivalók

- A szobák a szerver memóriájában élnek. Újraindításkor elvesznek, és az üres szobák 30 perc után törlődnek. Adatbázis nem kell hozzá.
- A szópárokat a `words.js` fájlban bővítheted vagy szerkesztheted. Új témakör egy új sor a listában.
- A beállítható időket (pl. a FEHÉR tippjére jutó 60 mp-et) a `server.js` elején lehet módosítani.
- Pontozás: nyertes civil 2 pont, nyertes beépített 10 pont, nyertes FEHÉR 6 pont.
