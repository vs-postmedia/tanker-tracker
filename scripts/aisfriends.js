import { promises as fs } from 'fs';
import saveData from './save-data.js';
import { point, polygon } from '@turf/helpers';
import remoteCache from '../data/current-ships.js';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';


// VARS
let bbox;
let locode = '';
const MOORED_NAVSTAT = 5;
let local_cache_modified = false;
const local_cache = [...remoteCache];
const data_filepath = './data/tanker-arrivals';
const remoteCache_filepath = './data/current-ships';
// https://api.vesselfinder.com/docs/ref-aistypes.html
const tanker_types = [80, 81, 82, 83, 84, 85, 86, 87, 88, 89]; // 80+ === tanker
const aisFriendsUrl = 'https://www.aisfriends.com/api/public/v1/'; // AisFriends api


function checkShipCache(ships) {
	for (const ship of ships) {
		const imo = Number(ship.imo);
		const mmsi = Number(ship.mmsi);
		if (!Number.isInteger(imo) || imo <= 0 || !Number.isInteger(mmsi) || mmsi <= 0 || typeof ship.name !== 'string' || !ship.name.trim()) {
			throw new Error(`Cannot cache vessel with invalid IMO, MMSI or name: ${JSON.stringify(ship)}`);
		}

		if (local_cache.some(cached => Number(cached.ImoNumber) === imo)) continue;

		local_cache.push({
			ImoNumber: imo,
			MMSI: mmsi,
			Name: ship.name.trim(),
			terminal: ship.terminal
		});

		local_cache_modified = true;
	}
}

function removeMissingShips(ships) {
	const currentImos = new Set();
	for (const ship of ships) {
		if (!ship || (typeof ship.imo !== 'number' && typeof ship.imo !== 'string') ||
			(typeof ship.imo === 'string' && !ship.imo.trim()) ||
			!Number.isInteger(Number(ship.imo)) || Number(ship.imo) < 0) {
			throw new Error(`Cannot reconcile cache: invalid vessel IMO: ${JSON.stringify(ship)}`);
		}
		currentImos.add(Number(ship.imo));
	}

	for (let i = local_cache.length - 1; i >= 0; i--) {
		const cached = local_cache[i];
		if (cached.terminal === 'Kitimat' && !currentImos.has(Number(cached.ImoNumber))) {
			console.log(`AISFRIENDS: Removing departed ship from cache: ${cached.Name} (IMO: ${cached.ImoNumber})`);
			local_cache.splice(i, 1);
			local_cache_modified = true;
		}
	}
}

async function fetchArrivals(apiKey) {
	let data;
	console.log('AISFRIENDS: Checking terminals for moored tankers...');

	const [south, west] = bbox[2];
	const [north, east] = bbox[0];

	const params = new URLSearchParams({
		lat_min: south,
		lat_max: north,
		lon_max: west,
		lon_min: east,
		format: 'json'
	});

	const vessels = await fetch(`${aisFriendsUrl}vessels/bounding-box?${params.toString()}`, 
		{ headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
	});

	if (!vessels.ok) {
		const details = await vessels.text();
		throw new Error(`Vessel API request failed: ${vessels.status} ${vessels.statusText}${details ? ` - ${details}` : ''}`);
	}

	const body = await vessels.text();
	try {
		data = JSON.parse(body);
	} catch {
		throw new Error(`Vessel API returned invalid JSON (HTTP ${vessels.status}): ${body.slice(0, 1000)}`);
	}

	if (!Array.isArray(data)) {
		throw new Error(`Vessel API returned an unexpected response: ${JSON.stringify(data)}`);
	}

	return data;
}

// unused
async function fetchDepartures(apiKey, locode) {
	console.log(`AISFRIENDS: Checking departures from ${locode}`);
	console.log(`AISFRIENDS: ${url}ports/departures/${locode}`)

	const departures = await fetch(`${aisFriendsUrl}ports/departures/${locode}`, 
		{ headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
	});

	if (!departures.ok) {
		const details = await departures.text();
		throw new Error(`Departure API request failed: ${departures.status} ${departures.statusText}${details ? ` - ${details}` : ''}`);
	}

	return await departures.json();
}

async function init(apiKey, terminal) {
	// set locode & bbox
	locode = terminal.locode
	bbox = terminal.bbox;

	// aisfriends API call
	const ships = await fetchArrivals(apiKey);
	const moored_tankers = ships.filter(vessel => vessel.type === 'Tanker');

	if (moored_tankers.length > 0) {
		console.log(`AISFRIENDS: Found ${moored_tankers.length} moored tanker(s) at ${terminal.name}`);
		moored_tankers.forEach(d => { d.terminal = terminal.name; });
	} else {
		console.log(`AISFRIENDS: No moored tankers found at ${terminal.name}`);
	}

	if (terminal.name === 'Kitimat') {
		removeMissingShips(ships);
	}
	// check if a new ship was added to the local cache
	const cacheSizeBeforeAdditions = local_cache.length;
	checkShipCache(moored_tankers);
	const shipsAdded = local_cache.length > cacheSizeBeforeAdditions;

	// save the current ships cache to disk if ships were added or removed
	if (local_cache_modified) {
		await saveData(local_cache, { filepath: remoteCache_filepath, format: 'js', append: false });
		// this is input for the web app displaying results
		await saveData(local_cache, { filepath: remoteCache_filepath, format: 'json', append: false });

		if (shipsAdded) {
			// save to disk
			await saveData(moored_tankers, { filepath: data_filepath, format: 'csv', append: true });
		}
	}

	// check for ships marked to depart (API limits requests to 1x per minute)
	// await new Promise(resolve => setTimeout(resolve, 10000));
	// const leaving_ships = await fetchDepartures(url, apiKey, locode);

	// console.log(leaving_ships)
}

export default { init };