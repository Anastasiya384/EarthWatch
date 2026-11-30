const path = require('path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const {
    getAvailableStormData,
    getStations,
    getStationSummary
} = require('../weather-data');

const PROTO_PATH = path.join(__dirname, 'weather.proto');
const DEFAULT_ADDRESS = process.env.GRPC_ADDRESS || '127.0.0.1:50051';

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
    keepCase: false,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true
});
const weatherPackage = grpc.loadPackageDefinition(packageDefinition)
    .earthwatch.weather;

function invalidStationError() {
    return {
        code: grpc.status.INVALID_ARGUMENT,
        message: 'Izbrana meteorološka postaja ne obstaja.'
    };
}

function dataError(error, logMessage, responseMessage) {
    if (error.code === 'INVALID_STATION') {
        return invalidStationError();
    }

    console.error(logMessage, error);
    return {
        code: grpc.status.INTERNAL,
        message: responseMessage
    };
}

function createWeatherGrpcServer() {
    const server = new grpc.Server();

    server.addService(weatherPackage.WeatherService.service, {
        GetStations(_call, callback) {
            try {
                callback(null, { stations: getStations() });
            } catch (error) {
                console.error('WeatherService.GetStations error:', error);
                callback({
                    code: grpc.status.INTERNAL,
                    message: 'Branje PC-Axis podatkov ni uspelo.'
                });
            }
        },

        GetStormData(call, callback) {
            try {
                callback(null, {
                    station: call.request.station,
                    records: getAvailableStormData(call.request.station)
                });
            } catch (error) {
                callback(dataError(
                    error,
                    'WeatherService.GetStormData error:',
                    'Branje PC-Axis podatkov ni uspelo.'
                ));
            }
        },

        GetStationSummary(call, callback) {
            try {
                callback(null, getStationSummary(call.request.station));
            } catch (error) {
                callback(dataError(
                    error,
                    'WeatherService.GetStationSummary error:',
                    'Izračun povzetka PC-Axis podatkov ni uspel.'
                ));
            }
        },

        async StreamStormData(call) {
            try {
                const records = getAvailableStormData(call.request.station);

                for (const record of records) {
                    if (call.cancelled) {
                        return;
                    }

                    if (!call.write(record)) {
                        await new Promise(resolve => call.once('drain', resolve));
                    }

                    await new Promise(resolve => setTimeout(resolve, 75));
                }

                call.end();
            } catch (error) {
                call.emit('error', dataError(
                    error,
                    'WeatherService.StreamStormData error:',
                    'Branje PC-Axis podatkov ni uspelo.'
                ));
            }
        }
    });

    return server;
}

function startWeatherGrpcServer(address = DEFAULT_ADDRESS) {
    const server = createWeatherGrpcServer();

    return new Promise((resolve, reject) => {
        server.bindAsync(
            address,
            grpc.ServerCredentials.createInsecure(),
            (error, port) => {
                if (error) {
                    reject(error);
                    return;
                }

                console.log(`WeatherService gRPC posluša na ${address} (port ${port})`);
                resolve(server);
            }
        );
    });
}

if (require.main === module) {
    startWeatherGrpcServer().catch(error => {
        console.error('Zagon gRPC strežnika ni uspel:', error);
        process.exitCode = 1;
    });
}

module.exports = {
    createWeatherGrpcServer,
    startWeatherGrpcServer
};
