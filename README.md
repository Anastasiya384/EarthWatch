# EarthWatch

EarthWatch je spletna aplikacija Node.js/Express za prikaz letne statistike
števila dni z nevihto iz podatkovne zbirke PC-Axis
`data/vremenski_podatki.PX`. Obstoječi graf Chart.js in analiza z umetno
inteligenco prek OpenRouterja sta še vedno na voljo. Ločena storitev gRPC v
Node.js ponuja iste vremenske podatke, Express pa povezuje brskalnik s storitvijo
prek JSON-a in strežniško poslanih dogodkov (Server-Sent Events, SSE).

## Struktura projekta

- `app.js` – obstoječa aplikacija Express, prvotne končne točke HTTP za graf in analizo AI ter most gRPC–HTTP/SSE.
- `weather-data.js` – skupno branje PC-Axis podatkov ter izračuni letnih zapisov in povzetkov.
- `grpc/weather.proto` – definicije RPC-storitve WeatherService in sporočil protobuf.
- `grpc/server.js` – strežnik gRPC, ki uporablja skupni bralnik PC-Axis podatkov.
- `grpc/client.js` – odjemalec gRPC za Node.js, ki ga uporablja most Express.
- `test/grpc.test.js` – integracijski preizkusi, ki zaženejo pravi lokalni strežnik gRPC.
- `public/index.html`, `public/script.js`, `public/style.css` – obstoječi uporabniški vmesnik z dodanim razdelkom za preizkušanje gRPC.
- `data/vremenski_podatki.PX` – izvorna datoteka z meteorološkimi podatki.

## API gRPC

Storitev `earthwatch.weather.WeatherService` je definirana v datoteki
`grpc/weather.proto`:

1. `GetStations` (enostranski RPC) vrne imena razpoložljivih postaj.
2. `GetStormData` (enostranski RPC) vrne letne zapise o številu dni z nevihto za izbrano postajo.
3. `GetStationSummary` (enostranski RPC) izračuna število uporabnih zapisov, skupno in povprečno število dni z nevihto ter prvo in zadnje razpoložljivo leto.
4. `StreamStormData` (strežniško pretakanje) pošilja letne zapise izbrane postaje posamično.

Sporočilo `AnnualStormData` vsebuje polji `int32 year` in `double storm_days`.
Oznake za manjkajoče vrednosti PC-Axis so iz gRPC zapisov in povzetka
izpuščene. Prvotni končni točki za graf in analizo AI ohranita prejšnjo obliko
izhodnih podatkov, vključno z oznakami PC-Axis za nedostopne vrednosti.
Povprečje v povzetku se izračuna iz let, za katera je na voljo številska
vrednost.

Brskalnik ne uporablja neposredno knjižnice `@grpc/grpc-js`, ker je namenjena
okolju Node.js. Namesto tega obstoječi zaledni del Express prek
`grpc/client.js` kliče ločeni strežnik gRPC. Brskalnik prejema rezultate
enostranskih klicev v obliki JSON. Pri pretakanju Express posreduje zapise iz
dejanskega strežniškega toka gRPC kot dogodke SSE, stran pa vsak prejeti zapis
takoj doda v tabelo.

## Namestitev in zagon

Potrebujete Node.js in npm. V glavni mapi projekta namestite odvisnosti:

```bash
npm install
```

V prvem terminalu zaženite strežnik gRPC:

```bash
npm run start:grpc
```

V drugem terminalu zaženite obstoječo aplikacijo Express:

```bash
npm start
```

Obstoječi `app.js` zažene tudi poziv za filtriranje mest v datotekah XML.
Vnesite `*`, če želite obdelati vsa mesta, ali ime mesta; spletni strežnik je
medtem že na voljo. Odprite `http://localhost:3000`. Privzeto Express posluša
na vratih `3000`, storitev gRPC pa na naslovu `127.0.0.1:50051`. Vrata Express
spremenite z nastavitvijo `PORT`, naslov gRPC pa z nastavitvijo `GRPC_ADDRESS`
pred zagonom obeh procesov. Obstoječa funkcija OpenRouter še naprej uporablja
vrednost `OPENROUTER_API_KEY` iz datoteke `.env`.

## Preizkus in prikaz delovanja

Zaženite integracijske preizkuse. Ti zaženejo začasni pravi strežnik gRPC in
pokličejo vse štiri metode RPC:

```bash
npm test
```

Na strani uporabite razdelek **gRPC meteorološki podatki**:

- Izbirnik postaj se napolni z rezultati metode `GetStations`.
- Gumb **Pridobi letne podatke** pokliče `GetStormData`.
- Gumb **Pridobi povzetek** pokliče `GetStationSummary`.
- Gumb **Začni pretakanje** pokliče `StreamStormData`; prejeti zapisi se sproti
  dodajajo v tabelo, stanje pretakanja pa prikazuje, ali poteka, se je zaključilo
  ali je prišlo do napake.

Ustrezne končne točke mostu Express so `GET /api/grpc/stations`,
`GET /api/grpc/storm-data?station=...`,
`GET /api/grpc/station-summary?station=...` in
`GET /api/grpc/storm-data/stream?station=...` (SSE).

## Odvisnosti in omejitve

Za funkcijo gRPC sta dodani odvisnosti `@grpc/grpc-js` in
`@grpc/proto-loader`. Aplikacija ponovno uporablja obstoječe odvisnosti,
vključno z Expressom, `px` in `iconv-lite`.

Izvorna zbirka vsebuje letne podatke za obdobje 2001–2014 ter večletna
povprečja, ki niso vključena med letne zapise. Povezava gRPC uporablja
nešifrirane poverilnice, primerne za lokalni razvoj. Pred izpostavitvijo
storitve zunaj zaupanja vrednega lokalnega okolja jo zaščitite s TLS in
ustreznimi nadzornimi mehanizmi za dostop. Za delovanje razdelka gRPC morata
biti zagnana tako strežnik gRPC kot proces Express.
