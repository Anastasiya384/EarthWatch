const fs = require('fs');
const path = require('path');
const Px = require('px');
const iconv = require('iconv-lite');

const STORM_MEASURE = 'Število dni z nevihto';

function readStormDataset() {
    const filePath = path.join(__dirname, 'data', 'vremenski_podatki.PX');
    const content = iconv.decode(fs.readFileSync(filePath), 'windows-1250');
    const px = new Px(content);
    const stations = px.values('METEOROLOŠKA POSTAJA');
    const periods = px.values('OBDOBJE, LETO');
    const measures = px.values('MERITVE');
    const stormMeasureIndex = measures.indexOf(STORM_MEASURE);

    if (stormMeasureIndex === -1) {
        throw new Error(`PC-Axis measure not found: ${STORM_MEASURE}`);
    }

    return {
        stations,
        periods,
        stormMeasureIndex,
        px
    };
}

function getStations() {
    return readStormDataset().stations;
}

function getStormDataset(station) {
    const dataset = readStormDataset();
    const stationIndex = dataset.stations.indexOf(station);

    if (stationIndex === -1) {
        const error = new Error('Izbrana postaja ne obstaja.');
        error.code = 'INVALID_STATION';
        throw error;
    }

    const records = dataset.periods.reduce((annualRecords, year, periodIndex) => {
        if (/^\d{4}$/.test(year)) {
            annualRecords.push({
                year,
                stormDays: dataset.px.datum([
                    stationIndex,
                    periodIndex,
                    dataset.stormMeasureIndex
                ])
            });
        }

        return annualRecords;
    }, []);

    return { stations: dataset.stations, records };
}

function getStormData(station) {
    return getStormDataset(station).records;
}

function getAvailableStormData(station) {
    return getStormData(station).reduce((records, record) => {
        const rawValue = record.stormDays;
        const hasNumericValue = (
            typeof rawValue === 'number' ||
            (typeof rawValue === 'string' && rawValue.trim() !== '')
        ) && Number.isFinite(Number(rawValue));

        if (hasNumericValue) {
            records.push({
                year: Number(record.year),
                stormDays: Number(rawValue)
            });
        }

        return records;
    }, []);
}

function getStationSummary(station) {
    const records = getAvailableStormData(station);
    const totalStormDays = records.reduce(
        (total, record) => total + record.stormDays,
        0
    );

    return {
        station,
        recordsCount: records.length,
        totalStormDays,
        averageStormDaysPerYear: records.length
            ? totalStormDays / records.length
            : 0,
        startYear: records.length ? records[0].year : 0,
        endYear: records.length ? records[records.length - 1].year : 0
    };
}

module.exports = {
    getAvailableStormData,
    getStormDataset,
    getStations,
    getStormData,
    getStationSummary
};
