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