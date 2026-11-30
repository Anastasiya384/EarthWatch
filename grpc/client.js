const path = require('path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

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

function unaryCall(method, request) {
    return new Promise((resolve, reject) => {
        method(request, (error, response) => {
            if (error) {
                reject(error);
                return;
            }

            resolve(response);
        });
    });
}

function createWeatherGrpcClient(address = DEFAULT_ADDRESS) {
    const client = new weatherPackage.WeatherService(
        address,
        grpc.credentials.createInsecure()
    );

    return {
        getStations() {
            return unaryCall(client.GetStations.bind(client), {});
        },

        getStormData(station) {
            return unaryCall(client.GetStormData.bind(client), { station });
        },

        getStationSummary(station) {
            return unaryCall(client.GetStationSummary.bind(client), { station });
        },

        streamStormData(station) {
            return client.StreamStormData({ station });
        },

        close() {
            client.close();
        }
    };
}

module.exports = { createWeatherGrpcClient };
