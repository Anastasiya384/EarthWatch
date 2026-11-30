const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { test } = require('node:test');
const { getAvailableStormData } = require('../weather-data');
const { requestStormData } = require('../pipes-client');
const { startPipeServer } = require('../pipes-server');

function testPipePath(name) {
    return process.platform === 'win32'
        ? `\\\\.\\pipe\\earthwatch-${name}-${process.pid}`
        : path.join(os.tmpdir(), `earthwatch-${name}-${process.pid}.sock`);
}

function sendRawRequest(pipePath, request) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ path: pipePath });
        let response = '';

        socket.once('connect', () => socket.write(`${request}\n`));
        socket.on('data', chunk => {
            response += chunk.toString('utf8');
        });
        socket.once('end', () => {
            try {
                resolve(JSON.parse(response));
            } catch (error) {
                reject(error);
            }
        });
        socket.once('error', reject);
    });
}

function listen(server, pipePath) {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(pipePath, resolve);
    });
}

async function closeTestServer(server, pipePath, sockets = []) {
    sockets.forEach(socket => socket.destroy());

    await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    });

    if (process.platform !== 'win32') {
        try {
            fs.unlinkSync(pipePath);
        } catch (error) {
            if (error.code !== 'ENOENT') {
                throw error;
            }
        }
    }
}

test('Named Pipes returns real PC-Axis data, handles repeated clients and errors', async () => {
    const pipePath = testPipePath('test');
    const server = await startPipeServer(pipePath);

    try {
        const maribor = await requestStormData('Maribor, Tabor', {
            pipePath,
            timeoutMs: 2000
        });
        const expectedRecords = getAvailableStormData('Maribor, Tabor');
        const expectedTotal = expectedRecords.reduce(
            (total, record) => total + record.stormDays,
            0
        );
        const expectedHighest = expectedRecords.reduce((highest, record) => (
            !highest || record.stormDays > highest.stormDays
                ? record
                : highest
        ), null);

        assert.equal(maribor.station, 'Maribor, Tabor');
        assert.deepEqual(maribor.records, expectedRecords);
        assert.equal(maribor.totalStormDays, expectedTotal);
        assert.equal(
            maribor.averageStormDaysPerYear,
            expectedTotal / expectedRecords.length
        );
        assert.equal(maribor.highestStormYear, expectedHighest.year);
        assert.equal(maribor.highestStormDays, expectedHighest.stormDays);

        const bilje = await requestStormData('Bilje', { pipePath });
        assert.equal(bilje.station, 'Bilje');
        assert.deepEqual(bilje.records, getAvailableStormData('Bilje'));

        const malformed = await sendRawRequest(pipePath, 'this is not JSON');
        assert.equal(malformed.code, 'INVALID_JSON');

        await assert.rejects(
            requestStormData('Unknown station', { pipePath }),
            error => error.code === 'INVALID_STATION'
        );
    } finally {
        await closeTestServer(server, pipePath);
    }
});

test('Named Pipes client fails promptly when the server is unavailable', async () => {
    await assert.rejects(
        requestStormData('Maribor, Tabor', {
            pipePath: testPipePath('unavailable'),
            timeoutMs: 1000
        }),
        error => error.code === 'PIPE_UNAVAILABLE' ||
            error.code === 'PIPE_TIMEOUT'
    );
});

test('Named Pipes client reports malformed responses and response timeouts', async () => {
    const malformedPath = testPipePath('malformed');
    const malformedSockets = new Set();
    const malformedServer = net.createServer(socket => {
        malformedSockets.add(socket);
        socket.once('close', () => malformedSockets.delete(socket));
        socket.once('data', () => socket.end('not JSON\n'));
    });
    await listen(malformedServer, malformedPath);

    try {
        await assert.rejects(
            requestStormData('Maribor, Tabor', { pipePath: malformedPath }),
            error => error.code === 'INVALID_RESPONSE'
        );
    } finally {
        await closeTestServer(malformedServer, malformedPath, malformedSockets);
    }

    const timeoutPath = testPipePath('timeout');
    const silentSockets = new Set();
    const silentServer = net.createServer(socket => {
        silentSockets.add(socket);
        socket.once('close', () => silentSockets.delete(socket));
    });
    await listen(silentServer, timeoutPath);

    try {
        await assert.rejects(
            requestStormData('Maribor, Tabor', {
                pipePath: timeoutPath,
                timeoutMs: 100
            }),
            error => error.code === 'PIPE_TIMEOUT'
        );
    } finally {
        await closeTestServer(silentServer, timeoutPath, silentSockets);
    }
});
