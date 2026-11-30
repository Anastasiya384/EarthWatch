const net = require('net');
const os = require('os');
const path = require('path');

const DEFAULT_PIPE_PATH = process.platform === 'win32'
    ? '\\\\.\\pipe\\earthwatch-pipe'
    : path.join(os.tmpdir(), 'earthwatch-pipe.sock');
const MAX_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 3000;

class PipeClientError extends Error {
    constructor(message, code) {
        super(message);
        this.name = 'PipeClientError';
        this.code = code;
    }
}

function parseResponse(rawResponse, requestedStation) {
    let response;

    try {
        response = JSON.parse(rawResponse);
    } catch (error) {
        throw new PipeClientError(
            'Named Pipes strežnik je vrnil neveljaven JSON odgovor.',
            'INVALID_RESPONSE'
        );
    }

    if (!response || typeof response !== 'object' || Array.isArray(response)) {
        throw new PipeClientError(
            'Named Pipes strežnik je vrnil odgovor v neveljavni obliki.',
            'INVALID_RESPONSE'
        );
    }

    if (response.error) {
        throw new PipeClientError(
            response.error,
            response.code || 'PIPE_SERVER_ERROR'
        );
    }

    if (
        typeof response.station !== 'string' ||
        response.station !== requestedStation ||
        !Array.isArray(response.records) ||
        !response.records.every(record =>
            record &&
            Number.isInteger(record.year) &&
            Number.isFinite(record.stormDays)
        ) ||
        !Number.isFinite(response.totalStormDays) ||
        !Number.isFinite(response.averageStormDaysPerYear) ||
        !(
            (response.highestStormYear === null && response.highestStormDays === null) ||
            (
                Number.isInteger(response.highestStormYear) &&
                Number.isFinite(response.highestStormDays)
            )
        )
    ) {
        throw new PipeClientError(
            'Named Pipes strežnik je vrnil odgovor v neveljavni obliki.',
            'INVALID_RESPONSE'
        );
    }

    return response;
}

function requestStormData(station, options = {}) {
    const pipePath = options.pipePath || DEFAULT_PIPE_PATH;
    const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;

    if (typeof station !== 'string' || !station.trim()) {
        return Promise.reject(new PipeClientError(
            'Ime meteorološke postaje je obvezno.',
            'INVALID_REQUEST'
        ));
    }

    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ path: pipePath });
        let responseBuffer = Buffer.alloc(0);
        let settled = false;

        const timer = setTimeout(() => {
            finish(new PipeClientError(
                'Čakanje na Named Pipes strežnik je poteklo. Preverite, ali strežnik deluje.',
                'PIPE_TIMEOUT'
            ));
        }, timeoutMs);

        function finish(error, response) {
            if (settled) {
                return;
            }

            settled = true;
            clearTimeout(timer);
            socket.destroy();

            if (error) {
                reject(error);
            } else {
                resolve(response);
            }
        }

        function receiveResponse(rawResponse) {
            try {
                finish(null, parseResponse(rawResponse, station));
            } catch (error) {
                finish(error);
            }
        }

        socket.once('connect', () => {
            socket.write(`${JSON.stringify({ station })}\n`);
        });

        socket.on('data', chunk => {
            responseBuffer = Buffer.concat([responseBuffer, chunk]);

            if (responseBuffer.length > MAX_RESPONSE_BYTES) {
                finish(new PipeClientError(
                    'Named Pipes strežnik je poslal prevelik odgovor.',
                    'INVALID_RESPONSE'
                ));
                return;
            }

            const newlineIndex = responseBuffer.indexOf(0x0a);
            if (newlineIndex !== -1) {
                receiveResponse(responseBuffer
                    .subarray(0, newlineIndex)
                    .toString('utf8'));
            }
        });

        socket.once('end', () => {
            if (!settled) {
                receiveResponse(responseBuffer.toString('utf8'));
            }
        });

        socket.once('error', error => {
            finish(new PipeClientError(
                'Named Pipes strežnik ni dosegljiv. Zaženite ga z ukazom npm run start:pipes.',
                'PIPE_UNAVAILABLE'
            ));
        });
    });
}

module.exports = {
    DEFAULT_PIPE_PATH,
    PipeClientError,
    requestStormData
};
