const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { getAvailableStormData } = require('./weather-data');

const DEFAULT_PIPE_PATH = process.platform === 'win32'
    ? '\\\\.\\pipe\\earthwatch-pipe'
    : path.join(os.tmpdir(), 'earthwatch-pipe.sock');
const MAX_REQUEST_BYTES = 8192;

function sendResponse(socket, response) {
    if (!socket.destroyed && !socket.writableEnded) {
        socket.end(`${JSON.stringify(response)}\n`);
    }
}

function createPipeServer(pipePath = DEFAULT_PIPE_PATH) {
    const server = net.createServer(socket => {
        let requestBuffer = Buffer.alloc(0);
        let requestHandled = false;

        function handleRequest(rawRequest) {
            if (requestHandled) {
                return;
            }

            requestHandled = true;

            let request;
            try {
                request = JSON.parse(rawRequest);
            } catch (error) {
                sendResponse(socket, {
                    error: 'Zahteva mora biti veljaven JSON.',
                    code: 'INVALID_JSON'
                });
                return;
            }

            if (
                !request ||
                Array.isArray(request) ||
                typeof request !== 'object' ||
                typeof request.station !== 'string' ||
                !request.station.trim()
            ) {
                sendResponse(socket, {
                    error: 'Zahteva mora vsebovati ime meteorološke postaje.',
                    code: 'INVALID_REQUEST'
                });
                return;
            }

            try {
                const records = getAvailableStormData(request.station);
                const totalStormDays = records.reduce(
                    (total, record) => total + record.stormDays,
                    0
                );
                const highestRecord = records.reduce((highest, record) => (
                    !highest || record.stormDays > highest.stormDays
                        ? record
                        : highest
                ), null);

                sendResponse(socket, {
                    station: request.station,
                    records,
                    totalStormDays,
                    averageStormDaysPerYear: records.length
                        ? totalStormDays / records.length
                        : 0,
                    highestStormYear: highestRecord ? highestRecord.year : null,
                    highestStormDays: highestRecord
                        ? highestRecord.stormDays
                        : null
                });
            } catch (error) {
                if (error.code === 'INVALID_STATION') {
                    sendResponse(socket, {
                        error: error.message,
                        code: 'INVALID_STATION'
                    });
                    return;
                }

                console.error('Napaka pri branju PC-Axis podatkov za Named Pipes:', error);
                sendResponse(socket, {
                    error: 'Meteoroloških podatkov trenutno ni mogoče prebrati.',
                    code: 'DATA_ERROR'
                });
            }
        }

        socket.on('data', chunk => {
            if (requestHandled) {
                return;
            }

            requestBuffer = Buffer.concat([requestBuffer, chunk]);
            if (requestBuffer.length > MAX_REQUEST_BYTES) {
                requestHandled = true;
                sendResponse(socket, {
                    error: 'Zahteva je prevelika.',
                    code: 'REQUEST_TOO_LARGE'
                });
                return;
            }

            const newlineIndex = requestBuffer.indexOf(0x0a);
            if (newlineIndex !== -1) {
                handleRequest(requestBuffer
                    .subarray(0, newlineIndex)
                    .toString('utf8'));
            }
        });

        socket.on('error', error => {
            console.error('Napaka povezave Named Pipes odjemalca:', error.message);
        });
    });

    if (process.platform !== 'win32') {
        server.once('close', () => {
            try {
                fs.unlinkSync(pipePath);
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    console.error('Odstranjevanje Unix pipe datoteke ni uspelo:', error);
                }
            }
        });
    }

    return server;
}

function startPipeServer(pipePath = DEFAULT_PIPE_PATH) {
    const server = createPipeServer(pipePath);

    return new Promise((resolve, reject) => {
        let started = false;

        server.on('error', error => {
            if (!started) {
                reject(error);
                return;
            }

            console.error('Napaka Named Pipes strežnika:', error);
        });

        server.listen(pipePath, () => {
            started = true;
            console.log(`EarthWatch Named Pipes strežnik posluša na ${pipePath}`);
            resolve(server);
        });
    });
}

if (require.main === module) {
    startPipeServer()
        .then(server => {
            const stopServer = () => {
                server.close(() => {
                    console.log('Named Pipes strežnik je ustavljen.');
                });
            };

            process.once('SIGINT', stopServer);
            process.once('SIGTERM', stopServer);
        })
        .catch(error => {
            console.error('Zagon Named Pipes strežnika ni uspel:', error);
            process.exitCode = 1;
        });
}

module.exports = {
    DEFAULT_PIPE_PATH,
    createPipeServer,
    startPipeServer
};
