const stationSelect = document.getElementById('stationSelect');
const statusElement = document.getElementById('status');

const ctx = document.getElementById('stormChart');

let stormChart = null;

// Pridobimo podatke s strežnika.
async function naloziPodatke(postaja = '') {
    try {
        statusElement.textContent = 'Nalaganje podatkov...';

        let url = '/api/storm-data';

        if (postaja) {
            url += `?station=${encodeURIComponent(postaja)}`;
        }

        const odgovor = await fetch(url);

        if (!odgovor.ok) {
            throw new Error('Podatkov ni bilo mogoče pridobiti.');
        }

        const podatki = await odgovor.json();

        // Če postaje še niso naložene, jih dodamo v select.
        if (stationSelect.options.length <= 1) {
            stationSelect.innerHTML = '';

            podatki.postaje.forEach(postaja => {
                const option = document.createElement('option');

                option.value = postaja;
                option.textContent = postaja;

                stationSelect.appendChild(option);
            });

            stationSelect.value = podatki.izbranaPostaja;
        }

        // Pripravimo podatke za graf.
        const leta = podatki.rezultati.map(
            rezultat => rezultat.leto
        );

        const steviloNeviht = podatki.rezultati.map(
            rezultat => rezultat.steviloDniZNevihto
        );

        // Če graf že obstaja, ga uničimo.
        if (stormChart !== null) {
            stormChart.destroy();
        }

        // Ustvarimo nov graf.
        stormChart = new Chart(ctx, {
            type: 'bar',

            data: {
                labels: leta,

                datasets: [{
                    label: 'Število dni z nevihto',
                    data: steviloNeviht,
                    backgroundColor: 'rgba(54, 162, 235, 0.7)',
                    borderColor: 'rgb(54, 162, 235)',
                    borderWidth: 1
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,

                plugins: {
                    title: {
                        display: true,
                        text: `Število dni z nevihto – ${podatki.izbranaPostaja}`
                    }
                },

                scales: {
                    x: {
                        title: {
                            display: true,
                            text: 'Leto'
                        }
                    },

                    y: {
                        beginAtZero: true,

                        title: {
                            display: true,
                            text: 'Število dni'
                        }
                    }
                }
            }
        });

        statusElement.textContent =
            `Prikazani so podatki za ${podatki.izbranaPostaja}.`;

    } catch (napaka) {
        console.error(napaka);

        statusElement.textContent =
            'Pri nalaganju podatkov je prišlo do napake.';
    }
}

// Ob spremembi postaje ponovno naložimo podatke.
stationSelect.addEventListener('change', () => {
    naloziPodatke(stationSelect.value);
});

// Ob odprtju strani naložimo začetne podatke.
naloziPodatke();

// Razred za shranjevanje AI analize
class EventAnalysis {
    constructor(data) {
        this.summary = data.summary;
        this.possibleImpacts = data.possible_impacts;
        this.attentionLevel = data.attention_level;
        this.recommendations = data.recommendations;
    }

    static fromJSON(data) {
        return new EventAnalysis(data);
    }
}
const aiQuestion = document.getElementById('aiQuestion');
const analyzeButton = document.getElementById('analyzeButton');
const aiStatus = document.getElementById('aiStatus');
const aiResult = document.getElementById('aiResult');

const aiSummary = document.getElementById('aiSummary');
const aiImpacts = document.getElementById('aiImpacts');
const aiAttention = document.getElementById('aiAttention');
const aiRecommendations = document.getElementById('aiRecommendations');

// Pošljemo podatke na strežnik in prikažemo AI analizo
async function analizirajPodatke() {
    try {
        const station = stationSelect.value;
        const question = aiQuestion.value.trim();

        if (!question) {
            aiStatus.textContent = 'Najprej vnesi vprašanje.';
            return;
        }

        aiStatus.textContent = 'AI analizira podatke...';
        aiResult.hidden = true;
        analyzeButton.disabled = true;

        const odgovor = await fetch('/api/ai-analysis', {
            method: 'POST',

            headers: {
                'Content-Type': 'application/json'
            },

            body: JSON.stringify({
                station: station,
                question: question
            })
        });

        const podatki = await odgovor.json();

        if (!odgovor.ok) {
            throw new Error(
                podatki.napaka || 'Napaka pri AI analizi.'
            );
        }

        // JSON pretvorimo v objekt razreda EventAnalysis
        const analiza = EventAnalysis.fromJSON(podatki);

        // Prikažemo rezultate
        aiSummary.textContent = analiza.summary;

        aiImpacts.innerHTML = '';

        analiza.possibleImpacts.forEach(vpliv => {
            const li = document.createElement('li');
            li.textContent = vpliv;
            aiImpacts.appendChild(li);
        });

        aiAttention.textContent = analiza.attentionLevel;

        aiRecommendations.innerHTML = '';

        analiza.recommendations.forEach(priporocilo => {
            const li = document.createElement('li');
            li.textContent = priporocilo;
            aiRecommendations.appendChild(li);
        });

        aiResult.hidden = false;
        aiStatus.textContent = 'Analiza je uspešno zaključena.';

    } catch (napaka) {
        console.error(napaka);

        aiStatus.textContent = napaka.message;

    } finally {
        analyzeButton.disabled = false;
    }
}

// Ob kliku na gumb izvedemo AI analizo
analyzeButton.addEventListener('click', analizirajPodatke);

const grpcStationSelect = document.getElementById('grpcStationSelect');
const grpcStatus = document.getElementById('grpcStatus');
const grpcDataButton = document.getElementById('grpcDataButton');
const grpcSummaryButton = document.getElementById('grpcSummaryButton');
const grpcStreamButton = document.getElementById('grpcStreamButton');
const grpcDataResult = document.getElementById('grpcDataResult');
const grpcSummaryResult = document.getElementById('grpcSummaryResult');
const grpcStreamResult = document.getElementById('grpcStreamResult');
const grpcDataRows = document.getElementById('grpcDataRows');
const grpcSummaryValues = document.getElementById('grpcSummaryValues');
const grpcStreamRows = document.getElementById('grpcStreamRows');
let grpcEventSource = null;
let grpcStationVersion = 0;

async function grpcFetch(url) {
    const response = await fetch(url);
    const payload = await response.json();

    if (!response.ok) {
        throw new Error(payload.napaka || 'gRPC zahteva ni uspela.');
    }

    return payload;
}

async function loadGrpcStations() {
    try {
        const response = await grpcFetch('/api/grpc/stations');
        grpcStationSelect.innerHTML = '';

        response.stations.forEach(station => {
            const option = document.createElement('option');
            option.value = station;
            option.textContent = station;
            grpcStationSelect.appendChild(option);
        });

        grpcStatus.textContent = 'gRPC storitev je pripravljena.';
    } catch (error) {
        console.error(error);
        grpcStationSelect.innerHTML = '<option value="">Postaj ni mogoče naložiti</option>';
        grpcStatus.textContent = `Napaka pri povezavi z gRPC storitvijo: ${error.message}`;
    }
}

function appendGrpcRecord(target, record) {
    const row = document.createElement('tr');
    const yearCell = document.createElement('td');
    const daysCell = document.createElement('td');
    yearCell.textContent = record.year;
    daysCell.textContent = record.stormDays;
    row.append(yearCell, daysCell);
    target.appendChild(row);
}

function clearGrpcResults() {
    grpcStationVersion++;

    if (grpcEventSource) {
        grpcEventSource.close();
        grpcEventSource = null;
    }

    grpcStreamButton.disabled = false;
    grpcDataRows.innerHTML = '';
    grpcSummaryValues.innerHTML = '';
    grpcStreamRows.innerHTML = '';
    grpcDataResult.hidden = true;
    grpcSummaryResult.hidden = true;
    grpcStreamResult.hidden = true;
    grpcStatus.textContent = 'Postaja je bila spremenjena. Izberite prikaz podatkov.';
}

grpcStationSelect.addEventListener('change', clearGrpcResults);

grpcDataButton.addEventListener('click', async () => {
    const station = grpcStationSelect.value;
    const stationVersion = grpcStationVersion;
    grpcStatus.textContent = 'Pridobivanje letnih podatkov prek gRPC...';
    grpcDataResult.hidden = true;

    try {
        const response = await grpcFetch(
            `/api/grpc/storm-data?station=${encodeURIComponent(station)}`
        );
        if (stationVersion !== grpcStationVersion) {
            return;
        }

        grpcDataRows.innerHTML = '';
        response.records.forEach(record => appendGrpcRecord(grpcDataRows, record));
        grpcDataResult.hidden = false;
        grpcStatus.textContent = `Prejetih ${response.records.length} zapisov za ${response.station}.`;
    } catch (error) {
        if (stationVersion !== grpcStationVersion) {
            return;
        }

        console.error(error);
        grpcStatus.textContent = `Napaka pri pridobivanju podatkov: ${error.message}`;
    }
});

grpcSummaryButton.addEventListener('click', async () => {
    const station = grpcStationSelect.value;
    const stationVersion = grpcStationVersion;
    grpcStatus.textContent = 'Izračun povzetka prek gRPC...';
    grpcSummaryResult.hidden = true;

    try {
        const summary = await grpcFetch(
            `/api/grpc/station-summary?station=${encodeURIComponent(station)}`
        );
        if (stationVersion !== grpcStationVersion) {
            return;
        }

        grpcSummaryValues.innerHTML = '';
        [
            ['Postaja', summary.station],
            ['Število let z razpoložljivim zapisom', summary.recordsCount],
            ['Skupno število dni z nevihto', summary.totalStormDays],
            ['Povprečje dni z nevihto na leto', summary.averageStormDaysPerYear.toFixed(2)],
            ['Obdobje', `${summary.startYear}–${summary.endYear}`]
        ].forEach(([label, value]) => {
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = label;
            description.textContent = value;
            grpcSummaryValues.append(term, description);
        });
        grpcSummaryResult.hidden = false;
        grpcStatus.textContent = `Povzetek za ${summary.station} je pripravljen.`;
    } catch (error) {
        if (stationVersion !== grpcStationVersion) {
            return;
        }

        console.error(error);
        grpcStatus.textContent = `Napaka pri izračunu povzetka: ${error.message}`;
    }
});

grpcStreamButton.addEventListener('click', () => {
    if (grpcEventSource) {
        grpcEventSource.close();
    }

    const station = grpcStationSelect.value;
    const stationVersion = grpcStationVersion;
    const stream = new EventSource(
        `/api/grpc/storm-data/stream?station=${encodeURIComponent(station)}`
    );
    grpcEventSource = stream;
    grpcStreamRows.innerHTML = '';
    grpcStreamResult.hidden = false;
    grpcStreamButton.disabled = true;
    grpcStatus.textContent = 'Pretakanje zapisov iz gRPC strežnika poteka...';

    stream.addEventListener('record', event => {
        if (stream !== grpcEventSource || stationVersion !== grpcStationVersion) {
            return;
        }

        appendGrpcRecord(grpcStreamRows, JSON.parse(event.data));
        grpcStatus.textContent = `Pretakanje poteka; prejetih zapisov: ${grpcStreamRows.rows.length}.`;
    });

    stream.addEventListener('complete', () => {
        if (stream !== grpcEventSource || stationVersion !== grpcStationVersion) {
            return;
        }

        grpcStatus.textContent = `Pretakanje zaključeno; prejetih zapisov: ${grpcStreamRows.rows.length}.`;
        stream.close();
        grpcEventSource = null;
        grpcStreamButton.disabled = false;
    });

    stream.addEventListener('stream-error', event => {
        if (stream !== grpcEventSource || stationVersion !== grpcStationVersion) {
            return;
        }

        const payload = JSON.parse(event.data);
        grpcStatus.textContent = `Pretakanje ni uspelo: ${payload.message}`;
        stream.close();
        grpcEventSource = null;
        grpcStreamButton.disabled = false;
    });

    stream.addEventListener('error', () => {
        if (stream === grpcEventSource && stationVersion === grpcStationVersion) {
            grpcStatus.textContent = 'Povezava za pretakanje je bila prekinjena.';
            stream.close();
            grpcEventSource = null;
            grpcStreamButton.disabled = false;
        }
    });
});

loadGrpcStations();

const pipesRequestButton = document.getElementById('pipesRequestButton');
const pipesStatus = document.getElementById('pipesStatus');
const pipesResult = document.getElementById('pipesResult');
const pipesStationHeading = document.getElementById('pipesStationHeading');
const pipesSummary = document.getElementById('pipesSummary');
const pipesDataRows = document.getElementById('pipesDataRows');
let pipesRequestVersion = 0;

function clearPipesResults() {
    pipesRequestVersion++;
    pipesResult.hidden = true;
    pipesStationHeading.textContent = '';
    pipesSummary.innerHTML = '';
    pipesDataRows.innerHTML = '';
    pipesStatus.textContent = '';
    pipesRequestButton.disabled = false;
}

stationSelect.addEventListener('change', clearPipesResults);

pipesRequestButton.addEventListener('click', async () => {
    const station = stationSelect.value;
    const requestVersion = ++pipesRequestVersion;

    pipesResult.hidden = true;
    pipesSummary.innerHTML = '';
    pipesDataRows.innerHTML = '';
    pipesStatus.textContent = 'Čakam na odgovor Named Pipes strežnika...';
    pipesRequestButton.disabled = true;

    try {
        const response = await fetch(
            `/api/pipes-storm-data?station=${encodeURIComponent(station)}`
        );
        const data = await response.json();

        if (requestVersion !== pipesRequestVersion) {
            return;
        }

        if (!response.ok) {
            throw new Error(data.error || 'Zahteva Named Pipes ni uspela.');
        }

        pipesStationHeading.textContent = `Postaja: ${data.station}`;
        [
            ['Skupno število dni z nevihto', data.totalStormDays],
            ['Povprečno število dni z nevihto na leto', data.averageStormDaysPerYear.toFixed(2)],
            [
                'Leto z največ dnevi z nevihto',
                data.highestStormYear === null
                    ? 'Ni podatka'
                    : `${data.highestStormYear} (${data.highestStormDays} dni)`
            ]
        ].forEach(([label, value]) => {
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = label;
            description.textContent = value;
            pipesSummary.append(term, description);
        });

        data.records.forEach(record => {
            const row = document.createElement('tr');
            const yearCell = document.createElement('td');
            const daysCell = document.createElement('td');
            yearCell.textContent = record.year;
            daysCell.textContent = record.stormDays;
            row.append(yearCell, daysCell);
            pipesDataRows.appendChild(row);
        });

        pipesResult.hidden = false;
        pipesStatus.textContent = `Prejetih ${data.records.length} letnih zapisov prek Named Pipes.`;
    } catch (error) {
        if (requestVersion !== pipesRequestVersion) {
            return;
        }

        console.error('Zahteva Named Pipes ni uspela:', error);
        pipesStatus.textContent = error.message;
    } finally {
        if (requestVersion === pipesRequestVersion) {
            pipesRequestButton.disabled = false;
        }
    }
});