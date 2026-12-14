'use strict';
// Témakörök és szópárok. Egy pár: "civil szó|beépített szó" (a sorrend köröként véletlenszerű).
// Bővíteni egyszerűen lehet: új pár a pontosvesszővel elválasztott listába, új témakör új sorba.
const RAW = [
  ['Étel és ital', 'kávé|tea;pizza|lángos;palacsinta|gofri;gulyás|pörkölt;sajt|vaj;alma|körte;csokoládé|karamell;kenyér|kifli;bor|sör;lekvár|méz;rántott hús|sült csirke;leves|főzelék;narancs|mandarin;popcorn|chips;görögdinnye|sárgadinnye;rétes|kalács;spagetti|lasagne;hamburger|hot dog;ketchup|mustár;fagylalt|jégkása'],
  ['Állatok', 'kutya|macska;ló|szamár;oroszlán|tigris;delfin|cápa;sas|bagoly;béka|gyík;méh|darázs;pingvin|jegesmedve;majom|lajhár;nyúl|hörcsög;tehén|kecske;krokodil|víziló;katica|pillangó;kígyó|giliszta;zsiráf|zebra;róka|farkas;mókus|sün;papagáj|galamb'],
  ['Helyek', 'kórház|rendelő;iskola|egyetem;tengerpart|Balaton;mozi|színház;könyvtár|könyvesbolt;repülőtér|pályaudvar;templom|múzeum;piac|szupermarket;állatkert|cirkusz;uszoda|fürdő;étterem|cukrászda;fodrászat|kozmetika;kemping|szálloda;bank|posta;játszótér|park;rendőrség|tűzoltóság;sivatag|dzsungel;hegy|vulkán'],
  ['Tárgyak', 'esernyő|napernyő;telefon|tablet;ágy|kanapé;óra|naptár;kulcs|lakat;szemüveg|napszemüveg;tükör|ablak;gyertya|zseblámpa;toll|ceruza;bőrönd|hátizsák;olló|kés;párna|takaró;fésű|fogkefe;hűtő|mosógép;létra|lift;gitár|hegedű;labda|lufi;bögre|pohár'],
  ['Foglalkozások', 'orvos|ápoló;tanár|edző;szakács|pék;pilóta|kapitány;rendőr|biztonsági őr;festő|fotós;énekes|színész;fodrász|szabó;programozó|villanyszerelő;bíró|ügyvéd;postás|futár;újságíró|író;kertész|favágó;fogorvos|állatorvos;bűvész|bohóc;tűzoltó|mentős;asztalos|kőműves;könyvelő|bankár'],
  ['Közlekedés', 'busz|villamos;kerékpár|roller;autó|taxi;vonat|metró;repülő|helikopter;hajó|tengeralattjáró;motor|robogó;rakéta|űrhajó;mentőautó|tűzoltóautó;hőlégballon|ejtőernyő;kenu|vitorlás;lift|mozgólépcső;traktor|kombájn;gördeszka|görkorcsolya;kamion|kisbusz;libegő|sikló'],
  ['Sport és szabadidő', 'foci|kosárlabda;úszás|búvárkodás;tenisz|pingpong;sakk|dáma;futás|túrázás;jóga|pilates;kártya|társasjáték;horgászat|vadászat;bowling|biliárd;karate|judo;síelés|szánkózás;golf|minigolf;grillparti|piknik;karaoke|diszkó;vízilabda|kézilabda;olimpia|világbajnokság;keresztrejtvény|sudoku;film|sorozat'],
  ['Iskola', 'dolgozat|felelés;tízperc|lyukasóra;tábla|projektor;ballagás|szalagavató;osztályfőnök|igazgató;bizonyítvány|ellenőrző;tolltartó|iskolatáska;érettségi|felvételi;matek|fizika;osztálykirándulás|erdei iskola;menza|büfé;puska|súgás;tesióra|edzés;házi feladat|beadandó;diákigazolvány|bérlet;kréta|filctoll;földrajz|történelem'],
  ['Természet és időjárás', 'eső|hó;nap|hold;villám|mennydörgés;szivárvány|felhő;folyó|tó;erdő|mező;tűz|láva;homok|kavics;tavasz|ősz;köd|harmat;csillag|bolygó;vihar|tornádó;rózsa|tulipán;gomba|moha;jégcsap|hóember;földrengés|szökőár;barlang|szikla;sziget|félsziget'],
  ['Ünnepek és szokások', 'karácsony|húsvét;születésnap|névnap;Mikulás|Jézuska;esküvő|eljegyzés;szilveszter|farsang;ajándék|meglepetés;torta|sütemény;tűzijáték|csillagszóró;locsolkodás|tojásfestés;adventi koszorú|karácsonyfa;nyaralás|kirándulás;pizsamaparti|házibuli;lufi|konfetti;anyák napja|apák napja;lakodalom|keresztelő;jelmez|maszk;bál|koncert'],
  ['Technika és média', 'YouTube|TikTok;laptop|számítógép;e-mail|SMS;wifi|Bluetooth;videójáték|mobiljáték;robot|mesterséges intelligencia;okosóra|fitneszkarkötő;fülhallgató|hangszóró;jelszó|PIN-kód;szelfi|szelfibot;podcast|rádió;Netflix|televízió;nyomtató|fénymásoló;töltő|powerbank;emoji|matrica;Google|Wikipédia;Facebook|Instagram']
];

const PAIRS = RAW.map(r => r[1].split(';').map(p => p.split('|')));
const CATS = ['Vegyes (minden témakör)', ...RAW.map(r => r[0])];
const pairsOf = cat => (cat > 0 && PAIRS[cat - 1]) ? PAIRS[cat - 1] : PAIRS.flat();

module.exports = { CATS, pairsOf };
