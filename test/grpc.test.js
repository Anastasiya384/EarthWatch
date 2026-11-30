const assert = require('node:assert/strict');
const { test } = require('node:test');
const grpc = require('@grpc/grpc-js');
const {
    getAvailableStormData,
    getStations,
    getStationSummary
} = require('../weather-data');
const { createWeatherGrpcServer } = require('../grpc/server');
const { createWeatherGrpcClient } = require('../grpc/client');

test('WeatherService exposes four working RPC methods using PC-Axis data', async () => {
    const server = createWeatherGrpcServer();
    let client;

    try {
        const port = await new Promise((resolve, reject) => {
            server.bindAsync(
                '127.0.0.1:0',
                grpc.ServerCredentials.createInsecure(),
                (error, boundPort) => error ? reject(error) : resolve(boundPort)
            );
        });
        client = createWeatherGrpcClient(`127.0.0.1:${port}`);

        const stationsResponse = await client.getStations();
        assert.deepEqual(stationsResponse.stations, getStations());
        assert.ok(stationsResponse.stations.includes('Maribor, Tabor'));

        const dataResponse = await client.getStormData('Maribor, Tabor');
        const expectedRecords = getAvailableStormData('Maribor, Tabor');
        assert.equal(dataResponse.station, 'Maribor, Tabor');
        assert.deepEqual(dataResponse.records, expectedRecords);
        assert.ok(dataResponse.records.length > 0);
        assert.ok(dataResponse.records.every(record =>
            Number.isInteger(record.year) && Number.isFinite(record.stormDays)
        ));

        const summaryResponse = await client.getStationSummary('Maribor, Tabor');
        assert.deepEqual(
            summaryResponse,
            getStationSummary('Maribor, Tabor')
        );

        const unavailableData = await client.getStormData('Bovec');
        assert.deepEqual(unavailableData.records, []);
        const unavailableSummary = await client.getStationSummary('Bovec');
        assert.equal(unavailableSummary.recordsCount, 0);
        assert.equal(unavailableSummary.totalStormDays, 0);

        const stream = client.streamStormData('Maribor, Tabor');
        const streamedRecords = [];
        await new Promise((resolve, reject) => {
            stream.on('data', record => streamedRecords.push(record));
            stream.once('end', resolve);
            stream.once('error', reject);
        });
        assert.deepEqual(streamedRecords, expectedRecords);
        assert.ok(streamedRecords.length > 1);

        await assert.rejects(
            client.getStormData('Unknown station'),
            error => error.code === grpc.status.INVALID_ARGUMENT
        );

        const invalidStationStream = client.streamStormData('Unknown station');
        await new Promise((resolve, reject) => {
            invalidStationStream.once('error', error => {
                try {
                    assert.equal(error.code, grpc.status.INVALID_ARGUMENT);
                    resolve();
                } catch (assertionError) {
                    reject(assertionError);
                }
            });
            invalidStationStream.once('end', () => {
                reject(new Error('Invalid-station stream ended without an error.'));
            });
        });
    } finally {
        if (client) {
            client.close();
        }
        server.forceShutdown();
    }
});
