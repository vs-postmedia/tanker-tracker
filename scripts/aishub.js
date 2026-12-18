import Papa from 'papaparse';
import { promises as fs } from 'fs';
import saveData from './save-data.js';
import local_cache from '../data/current-ships.js';


// VARS
let local_cache_modified = false;
const data_filepath = './data/aishub.csv';
const remoteCache_filepath = './data/current-ships';
// https://www.aishub.net/api
const aisHubUrl = 'https://data.aishub.net/ws.php'; // AISHub api (max 1 request per minute)
const rateLimitRetryDelay = 65 * 1000;
const rateLimitRetries = 2;
const columns = [
	'ImoNumber', 'MMSI', 'Name', 'CallSign', 'Type', 'Dimension', 'Draught',
	'Destination', 'Eta', 'time_utc', 'latitude', 'longitude', 'NavStatus', 'terminal'
];


function isTanker(vessel) {
	// https://api.vesselfinder.com/docs/ref-aistypes.html (80+ === tanker)
	const type = Number(vessel.TYPE);
	return type >= 80 && type <= 89;
}

function validImo(vessel) {
	const imo = Number(vessel.IMO);
	return Number.isInteger(imo) && imo > 0;
}

function toRow(vessel, terminal) {
	return {
		ImoNumber: Number(vessel.IMO),
		MMSI: Number(vessel.MMSI),
		Name: vessel.NAME.trim(),
		CallSign: (vessel.CALLSIGN || '').trim(),
		Type: Number(vessel.TYPE),
		Dimension: `${Number(vessel.A) + Number(vessel.B)}:${Number(vessel.C) + Number(vessel.D)}`,
		Draught: vessel.DRAUGHT,
		Destination: (vessel.DEST || '').trim(),
		Eta: vessel.ETA,
		time_utc: vessel.TIME,
		latitude: vessel.LATITUDE,
		longitude: vessel.LONGITUDE,
		NavStatus: vessel.NAVSTAT,
		terminal
	};
}

// returns the tankers that were not already in the cache
function checkShipCache(ships) {
	const added = [];

	for (const ship of ships) {
		if (local_cache.some(cached => Number(cached.ImoNumber) === ship.ImoNumber)) continue;
		if (!Number.isInteger(ship.MMSI) || ship.MMSI <= 0 || !ship.Name) {
			throw new Error(`Cannot cache vessel with invalid MMSI or name: ${JSON.stringify(ship)}`);
		}

		local_cache.push({
			ImoNumber: ship.ImoNumber,
			MMSI: ship.MMSI,
			Name: ship.Name,
			terminal: ship.terminal
		});

		added.push(ship);
		local_cache_modified = true;
	}

	return added;
}

// drop cached ships for this terminal that weren't returned by the api
function removeMissingShips(terminalName, ships) {
	const currentImos = new Set(ships.filter(validImo).map(d => Number(d.IMO)));

	for (let i = local_cache.length - 1; i >= 0; i--) {
		const cached = local_cache[i];
		if (cached.terminal === terminalName && !currentImos.has(Number(cached.ImoNumber))) {
			console.log(`AISHUB: Removing departed ship from cache: ${cached.Name} (IMO: ${cached.ImoNumber})`);
			local_cache.splice(i, 1);
			local_cache_modified = true;
		}
	}
}

async function fetchArrivals(apiKey, bbox) {
	console.log('AISHUB: Checking terminals for moored tankers...');

	// bbox is a closed polygon of [lat, lon] points
	const lats = bbox.map(d => d[0]);
	const lons = bbox.map(d => d[1]);

	const params = new URLSearchParams({
		username: apiKey,
		format: 1,
		output: 'json',
		compress: 0,
		latmin: Math.min(...lats),
		latmax: Math.max(...lats),
		lonmin: Math.min(...lons),
		lonmax: Math.max(...lons)
	});

	for (let attempt = 0; ; attempt++) {
		const response = await fetch(`${aisHubUrl}?${params.toString()}`, { headers: { Accept: 'application/json' } });

		if (!response.ok) {
			const details = await response.text();
			throw new Error(`AISHUB: Vessel API request failed: ${response.status} ${response.statusText}${details ? ` - ${details}` : ''}`);
		}

		const body = await response.text();
		if (!body.trim()) {
			throw new Error('AISHUB: Vessel API returned an empty response');
		}

		let data;
		try {
			data = JSON.parse(body);
		} catch {
			throw new Error(`AISHUB: Vessel API returned invalid JSON (HTTP ${response.status}): ${body.slice(0, 1000)}`);
		}

		// response is [header, vessels]; on error only the header is returned
		const header = Array.isArray(data) ? data[0] : null;
		if (header?.ERROR && header.ERROR_MESSAGE === 'Too frequent requests!' && attempt < rateLimitRetries) {
			console.log(`AISHUB: Rate limit reached; retrying in ${rateLimitRetryDelay / 1000} seconds (retry ${attempt + 1}/${rateLimitRetries}).`);
			await new Promise(resolve => setTimeout(resolve, rateLimitRetryDelay));
			continue;
		}
		if (!header || header.ERROR) {
			throw new Error(`AISHUB: Vessel API returned an error: ${header?.ERROR_MESSAGE || JSON.stringify(data)}`);
		}
		if (!Array.isArray(data[1])) {
			throw new Error(`AISHUB: Vessel API returned an unexpected response: ${JSON.stringify(data)}`);
		}

		return data[1];
	}
}

// append rows to the csv, writing the header if the file is new or empty
async function saveArrivals(rows) {
	const stats = await fs.stat(data_filepath).catch(() => null);
	const hasHeader = stats && stats.size > 0;
	const csv = Papa.unparse({ fields: columns, data: rows.map(row => columns.map(col => row[col])) }, { header: !hasHeader });

	await fs.appendFile(data_filepath, `${csv}\n`);
	console.log(`AISHUB: Saved ${data_filepath}`);
}

async function init(apiKey, terminal) {
	const ships = await fetchArrivals(apiKey, terminal.bbox);
	const moored_tankers = ships.filter(vessel => isTanker(vessel) && validImo(vessel));

	if (moored_tankers.length > 0) {
		console.log(`AISHUB: Found ${moored_tankers.length} moored tanker(s) at ${terminal.name}`);
		console.log(moored_tankers)
	} else {
		console.log(`AISHUB: No moored tankers found at ${terminal.name}`);
	}

	// each bbox only covers its own terminal, so only that terminal's cached ships can be judged as departed
	removeMissingShips(terminal.name, ships);

	// check if a new ship was added to the local cache
	const new_tankers = checkShipCache(moored_tankers.map(vessel => toRow(vessel, terminal.name)));

	// save the current ships cache to disk if ships were added or removed
	if (local_cache_modified) {
		await saveData(local_cache, { filepath: remoteCache_filepath, format: 'js', append: false });
		// this is input for the web app displaying results
		await saveData(local_cache, { filepath: remoteCache_filepath, format: 'json', append: false });

		if (new_tankers.length > 0) {
			await saveArrivals(new_tankers);
		}
	}
}

export default { init };
