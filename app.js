const express = require('express');
const fs = require("fs");
const readline = require("readline");
const { XMLParser, XMLBuilder } = require("fast-xml-parser");
const path = require('path');
require('dotenv').config();
const {
    getStormDataset,
    getStormData
} = require('./weather-data');
const { createWeatherGrpcClient } = require('./grpc/client');
const { requestStormData: requestPipeStormData } = require('./pipes-client');

const OpenAI = require('openai');

const app = express();
const openai = new OpenAI({
    apiKey: process.env.OPENROUTER_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1'
});
const PORT = Number(process.env.PORT) || 3000;
const weatherGrpcClient = createWeatherGrpcClient();

// Omogočimo prikaz HTML, CSS in JS datotek iz mape public
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// API za statistične podatke
app.get('/api/storm-data', (req, res) => {
    try {
        const izbranaPostaja =
            req.query.station || 'Maribor, Tabor';
        const dataset = getStormDataset(izbranaPostaja);
        const rezultati = dataset.records.map(record => ({
            leto: record.year,
            steviloDniZNevihto: record.stormDays
        }));

        res.json({
            postaje: dataset.stations,
            izbranaPostaja: izbranaPostaja,
            rezultati: rezultati
        });
    } catch (napaka) {
        if (napaka.code === 'INVALID_STATION') {
            return res.status(400).json({
                napaka: 'Izbrana postaja ali meritev ne obstaja.'
            });
        }

        console.error(napaka);

        res.status(500).json({
            napaka: 'Napaka pri branju PC-Axis datoteke.'
        });
    }
});

app.get('/api/pipes-storm-data', async (req, res) => {
    const station = req.query.station;

    if (typeof station !== 'string' || !station.trim()) {
        return res.status(400).json({
            error: 'Izberite meteorološko postajo.'
        });
    }

    try {
        const response = await requestPipeStormData(station);
        res.json(response);
    } catch (error) {
        if (error.code === 'PIPE_UNAVAILABLE' || error.code === 'PIPE_TIMEOUT') {
            return res.status(503).json({
                error: 'Named Pipes strežnik ni dosegljiv. Zaženite ga z ukazom npm run start:pipes.'
            });
        }

        if (error.code === 'INVALID_STATION' || error.code === 'INVALID_REQUEST') {
            return res.status(400).json({ error: error.message });
        }

        console.error('Zahteva Named Pipes ni uspela:', error);
        res.status(502).json({
            error: error.message || 'Odgovora Named Pipes strežnika ni mogoče obdelati.'
        });
    }
});

function sendGrpcError(res, error) {
    const status = error.code === 3 ? 400 : error.code === 14 ? 503 : 502;
    res.status(status).json({
        napaka: error.message || 'Povezava z gRPC strežnikom ni uspela.'
    });
}

app.get('/api/grpc/stations', async (_req, res) => {
    try {
        const response = await weatherGrpcClient.getStations();
        res.json(response);
    } catch (error) {
        console.error('gRPC GetStations ni uspel:', error);
        sendGrpcError(res, error);
    }
});

app.get('/api/grpc/storm-data', async (req, res) => {
    try {
        const response = await weatherGrpcClient.getStormData(req.query.station || '');
        res.json(response);
    } catch (error) {
        console.error('gRPC GetStormData ni uspel:', error);
        sendGrpcError(res, error);
    }
});

app.get('/api/grpc/station-summary', async (req, res) => {
    try {
        const response = await weatherGrpcClient.getStationSummary(
            req.query.station || ''
        );
        res.json(response);
    } catch (error) {
        console.error('gRPC GetStationSummary ni uspel:', error);
        sendGrpcError(res, error);
    }
});

app.get('/api/grpc/storm-data/stream', (req, res) => {
    const station = req.query.station || '';

    res.status(200).set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();

    const sendEvent = (name, data) => {
        if (!res.writableEnded) {
            res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
        }
    };

    let stream;
    try {
        stream = weatherGrpcClient.streamStormData(station);
    } catch (error) {
        console.error('gRPC StreamStormData ni uspel:', error);
        sendEvent('stream-error', { message: error.message });
        res.end();
        return;
    }

    stream.on('data', record => sendEvent('record', record));
    stream.once('end', () => {
        sendEvent('complete', {});
        res.end();
    });
    stream.once('error', error => {
        console.error('gRPC StreamStormData ni uspel:', error);
        sendEvent('stream-error', { message: error.message });
        res.end();
    });

    res.once('close', () => {
        if (!res.writableEnded) {
            stream.cancel();
        }
    });
});

// API za AI analizo vremenskih podatkov
app.post('/api/ai-analysis', async (req, res) => {
    try {
        const { station, question } = req.body;

        // Preverimo uporabniški vnos
        if (!station || !question || !question.trim()) {
            return res.status(400).json({
                napaka: 'Postaja in vprašanje sta obvezna.'
            });
        }

        const vremenskiPodatki = getStormData(station).map(record => ({
            leto: record.year,
            steviloDniZNevihto: record.stormDays
        }));

        // Dinamično sestavimo prompt
        const prompt = `
            Analiziraj vremenske podatke za meteorološko postajo ${station}.

            Podatki o številu dni z nevihto po letih:
            ${JSON.stringify(vremenskiPodatki)}

            Uporabnikovo vprašanje:
            ${question}

            Analizo pripravi na podlagi podanih podatkov.
            Ne izmišljaj si podatkov, ki niso navedeni.
            Če podatki ne omogočajo zanesljivega zaključka,
            to jasno navedi.
        `;

       // Pošljemo prompt NVIDIA Nemotron modelu preko OpenRouter
const odgovor = await openai.chat.completions.create({
    model: 'nvidia/nemotron-3-ultra-550b-a55b:free',

    messages: [
        {
            role: 'system',
            content: `
                Si AI analitik okoljskih podatkov aplikacije EarthWatch.
                Odgovarjaj v slovenskem jeziku.

                Vrni izključno veljaven JSON objekt.
                Ne dodajaj Markdown oznak ali besedila zunaj JSON objekta.

                JSON mora vsebovati naslednja polja:
                - summary: string
                - possible_impacts: array of strings
                - attention_level: LOW, MODERATE ali HIGH
                - recommendations: array of strings

                Ne izmišljaj si vremenskih podatkov.
            `
        },
        {
            role: 'user',
            content: prompt
        }
    ],

    temperature: 0.2,
    max_tokens: 1500
});

// Pridobimo vsebino odgovora
const vsebina = odgovor.choices[0].message.content;

// Pretvorimo JSON besedilo v JavaScript objekt
const analiza = JSON.parse(vsebina);

// Pošljemo analizo frontendu
res.json(analiza);

    } catch (napaka) {
        if (napaka.code === 'INVALID_STATION') {
            return res.status(400).json({
                napaka: 'Izbrana postaja ali meritev ne obstaja.'
            });
        }

        console.error('Napaka pri AI analizi:', napaka);

        res.status(500).json({
            napaka: 'Prišlo je do napake pri AI analizi.'
        });
    }
});

// Za zagon strežnika
app.listen(PORT, () => {
    console.log(`EarthWatch deluje na http://localhost:${PORT}`);
});

// Pripravimo orodja za branje in ustvarjanje XML datotek
const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_"
});

const builder = new XMLBuilder({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    format: true
});

// Funkcija za branje XML datoteke.
function preberiXML(imeDatoteke) {
    const vsebina = fs.readFileSync(imeDatoteke, "utf8");
    return parser.parse(vsebina);
}

// Če XML vsebuje samo en zapis, ga pretvorimo v seznam
function vSeznam(podatki) {
    if (podatki === undefined || podatki === null) {
        return [];
    }

    return Array.isArray(podatki) ? podatki : [podatki];
}

// Preberemo XML datoteke
const obmocjaPodatki = preberiXML("data/obmocja.xml");
const dogodkiPodatki = preberiXML("data/dogodki.xml");
const obvestilaPodatki = preberiXML("data/obvestila.xml");

// Podatke iz XML pretvorimo v sezname objektov
const obmocja = vSeznam(obmocjaPodatki.obmocja.obmocje);
const dogodki = vSeznam(dogodkiPodatki.dogodki.dogodek);
const obvestila = vSeznam(obvestilaPodatki.obvestila.obvestilo);

// Povežemo dogodke z območji in obvestili prek ID-jev
const povezaniDogodki = dogodki.map(dogodek => {
    const obmocje = obmocja.find(
        obmocje => obmocje["@_id"] === dogodek.obmocjeId
    );

    const povezanaObvestila = obvestila.filter(
        obvestilo => obvestilo.dogodekId === dogodek["@_id"]
    );

    return {
        dogodek: {
            id: dogodek["@_id"],
            ime: dogodek.ime,
            kategorija: dogodek.kategorija,
            datum: dogodek.datum,
            aktivnost: dogodek.aktivnost,
            steviloZadetkov: dogodek.steviloZadetkov,
            zadnjicSpremenjeno: dogodek.zadnjicSpremenjeno
        },
        obmocje: obmocje
            ? {
                id: obmocje["@_id"],
                ime: obmocje.ime,
                drzava: obmocje.drzava,
                sirina: obmocje.sirina,
                dolzina: obmocje.dolzina
            }
            : null,
        obvestila: povezanaObvestila.map(obvestilo => ({
            id: obvestilo["@_id"],
            datumUstvarjanja: obvestilo.datumUstvarjanja,
            sporocilo: obvestilo.sporocilo,
            status: obvestilo.status
        }))
    };
});

// Preverimo, ali imajo vsi dogodki ustrezno območje
const brezObmocja = povezaniDogodki.filter(
    zapis => zapis.obmocje === null
);

if (brezObmocja.length > 0) {
    console.error("Napaka: nekateri dogodki nimajo ustreznega območja.");
    process.exit(1);
}

// Uporabnika vprašamo, v katerem mestu želi iskati dogodke
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

rl.question(
    "Vnesi mesto za filtriranje (ali * za vsa mesta): ",
    odgovor => {
        const mesto = odgovor.trim().toLowerCase();

        // Izberemo dogodke, ki ustrezajo filtru
        const filtrirani = povezaniDogodki.filter(zapis => {
            return mesto === "*" ||
                zapis.obmocje.ime.toLowerCase() === mesto;
        });

        console.log("\nFiltrirani dogodki:");

        if (filtrirani.length === 0) {
            console.log("Ni dogodkov za izbrano mesto.");
        } else {
            console.table(
                filtrirani.map(zapis => ({
                    ID: zapis.dogodek.id,
                    Dogodek: zapis.dogodek.ime,
                    Kategorija: zapis.dogodek.kategorija,
                    Datum: zapis.dogodek.datum,
                    Mesto: zapis.obmocje.ime,
                    Drzava: zapis.obmocje.drzava,
                    ZadnjicSpremenjeno: zapis.dogodek.zadnjicSpremenjeno,
                    SteviloZadetkov: zapis.dogodek.steviloZadetkov,
                    SteviloObvestil: zapis.obvestila.length
                }))
            );
        }

        // Izvozimo filtrirane rezultate v JSON
        fs.writeFileSync(
            "filtrirano.json",
            JSON.stringify(filtrirani, null, 2),
            "utf8"
        );

        // Iz istih rezultatov ustvarimo nov XML
        const xmlPodatki = {
            filtriraniDogodki: {
                rezultat: filtrirani.map(zapis => ({
                    dogodek: {
                        "@_id": zapis.dogodek.id,
                        ime: zapis.dogodek.ime,
                        kategorija: zapis.dogodek.kategorija,
                        datum: zapis.dogodek.datum,
                        aktivnost: zapis.dogodek.aktivnost,
                        steviloZadetkov: zapis.dogodek.steviloZadetkov,
                        zadnjicSpremenjeno: zapis.dogodek.zadnjicSpremenjeno
                    },
                    obmocje: {
                        "@_id": zapis.obmocje.id,
                        ime: zapis.obmocje.ime,
                        drzava: zapis.obmocje.drzava,
                        sirina: zapis.obmocje.sirina,
                        dolzina: zapis.obmocje.dolzina
                    },
                    obvestila: {
                        obvestilo: zapis.obvestila.map(obvestilo => ({
                            "@_id": obvestilo.id,
                            datumUstvarjanja: obvestilo.datumUstvarjanja,
                            sporocilo: obvestilo.sporocilo,
                            status: obvestilo.status
                        }))
                    }
                }))
            }
        };

        const xmlIzhod = builder.build(xmlPodatki);

        fs.writeFileSync(
            "filtrirano.xml",
            '<?xml version="1.0" encoding="UTF-8"?>\n' + xmlIzhod,
            "utf8"
        );

        console.log("\nIzvoz končan:");
        console.log("- filtrirano.json");
        console.log("- filtrirano.xml");

        rl.close();
    }
);
